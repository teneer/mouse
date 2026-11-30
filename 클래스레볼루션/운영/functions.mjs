import { signedAsset, validPath } from "./lesson-library.mjs";
import {
  driveAccounts,
  configureDrive,
  driveStatus,
  beginDrive,
  verifyDrive,
} from "./drive-submissions.mjs";
import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { defineSecret, defineString } from "firebase-functions/params";
import { randomBytes, randomUUID } from "node:crypto";
import { apply, view } from "../통합/engine.mjs";
import { decodeAccess } from "../통합/runtime-url.mjs";
import {
  collection,
  database,
  readRoom,
  persist,
  syncKeys,
  digest,
} from "./repository.mjs";
const region = "asia-northeast3";
const fileOrigin = defineString("CLASSROOM_FILES_ORIGIN", { default: "" });
const fileKey = defineSecret("CLASSROOM_FILES_KEY");
const types = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
  "video/mp4",
  "audio/mpeg",
  "audio/wav",
]);
const deny = (code, msg) => {
  throw Object.assign(Error(msg), { code });
};
const binding = () => {
  const project =
    process.env.GCLOUD_PROJECT ||
    process.env.GOOGLE_CLOUD_PROJECT ||
    JSON.parse(process.env.FIREBASE_CONFIG || "{}").projectId;
  return { project, db: database(project) };
};
function fileTarget(id) {
  const url = new URL(fileOrigin.value());
  if (
    url.protocol !== "https:" &&
    !(
      process.env.FIRESTORE_EMULATOR_HOST &&
      url.protocol === "http:" &&
      url.hostname === "127.0.0.1"
    )
  )
    deny(503, "파일 저장소 HTTPS 주소를 확인하세요.");
  return new URL("/files/" + id, url);
}
async function fileFetch(id, method, body) {
  if (!fileOrigin.value()) deny(503, "파일 저장소 연결 대기");
  try {
    const r = await fetch(fileTarget(id), {
      method,
      body,
      headers: { Authorization: "Bearer " + fileKey.value() },
      redirect: "error",
      signal: AbortSignal.timeout(45000),
    });
    if (!r.ok) throw Error();
    return r;
  } catch {
    deny(503, "교사용 파일 저장소 연결 대기");
  }
}
function requirePractice(state, actor, id) {
  const r = state.sessions.find((r) => r.id === id);
  if (
    !r ||
    state.active !== id ||
    r.closed ||
    !["practice", "attachment"].includes(r.kind) ||
    !r.targets.includes(actor) ||
    (r.until && Date.now() >= r.until)
  )
    deny(409, "제출할 실습이 열려 있지 않습니다.");
}
function nextDue(s) {
  if (s.active) return null;
  const pending = (s.schedules || []).filter((x) => !x.done);
  if (!pending.length || pending.filter((x) => x.at <= Date.now()).length > 1)
    return null;
  return Math.min(...pending.map((x) => x.at));
}
export const classroom = onRequest(
  {
    region,
    cors: true,
    secrets: [fileKey, driveAccounts],
    maxInstances: 8,
    timeoutSeconds: 90,
  },
  async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      const { db, project } = binding(),
        path = req.path;
      const publicFile = /^\/media\/([\w-]{1,64})\/([a-f0-9-]{36})$/.exec(path);
      if (publicFile && req.method === "GET") {
        const doc = (
          await db
            .collection(collection)
            .doc(publicFile[1])
            .collection("files")
            .doc(publicFile[2])
            .get()
        ).data();
        if (
          !doc ||
          doc.kind !== "asset" ||
          digest(String(req.query.k || "")) !== doc.access
        )
          deny(403, "자료 접근 권한 오류");
        if (doc.storage === "pc-library") {
          const origin = fileTarget(publicFile[2]).origin;
          return res.redirect(
            307,
            signedAsset(origin, publicFile[1], doc.path, fileKey.value()),
          );
        }
        const r = await fileFetch(publicFile[2], "GET");
        res.set("X-Content-Type-Options", "nosniff");
        return res.type(doc.type).send(Buffer.from(await r.arrayBuffer()));
      }
      const access = decodeAccess(
        req.get("authorization")?.replace(/^Bearer /, ""),
      );
      if (!access || access.project !== project || access.region !== region)
        deny(403, "학급 링크를 확인하세요.");
      const room = db.collection(collection).doc(access.room);
      const snapshot = () =>
        db.runTransaction((tx) => readRoom(tx, room, access.key), {
          readOnly: true,
        });
      const fullKey = (k) => ["FB1", project, region, access.room, k].join(".");
      if (path === "/api/state" && req.method === "GET") {
        const { actor, keys, state } = await snapshot();
        return res.json({
          actor,
          state: view(state, actor),
          ...(actor === "teacher"
            ? {
                tokens: Object.fromEntries(
                  Object.entries(keys.students).map(([id, k]) => [
                    id,
                    fullKey(k),
                  ]),
                ),
                board: fullKey(keys.board),
              }
            : {}),
        });
      }
      if (
        path === "/api/settings/drive" &&
        ["GET", "POST"].includes(req.method)
      ) {
        const { actor } = await snapshot();
        if (actor !== "teacher") deny(403, "교사 전용입니다.");
        return res.json(
          req.method === "GET"
            ? await driveStatus(room)
            : await configureDrive(room, req.body),
        );
      }
      if (path === "/api/library" && req.method === "GET") {
        const { actor } = await snapshot();
        if (actor !== "teacher") deny(403, "교사 전용입니다.");
        if (!fileOrigin.value())
          deny(503, "PC 수업자료 폴더를 먼저 연결하세요.");
        const origin = fileTarget("library").origin;
        const result = await fetch(new URL("/library/" + access.room, origin), {
          headers: { Authorization: "Bearer " + fileKey.value() },
          redirect: "error",
          signal: AbortSignal.timeout(15000),
        });
        if (!result.ok) deny(503, "PC 수업자료 폴더를 확인하세요.");
        return res.json({ items: await result.json() });
      }
      if (path === "/api/library/link" && req.method === "POST") {
        const { actor } = await snapshot();
        if (actor !== "teacher") deny(403, "교사 전용입니다.");
        const name = req.body?.name;
        if (!validPath(name)) deny(400, "자료 경로 오류");
        const id = digest(name)
          .slice(0, 32)
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
        const key = digest(fileKey.value() + ":" + access.room + ":" + id);
        await room
          .collection("files")
          .doc(id)
          .set({
            storage: "pc-library",
            kind: "asset",
            path: name,
            access: digest(key),
          });
        return res.json({
          url: access.base + "/media/" + access.room + "/" + id + "?k=" + key,
        });
      }
      if (path === "/api/drive/start" && req.method === "POST") {
        const { actor, state } = await snapshot(),
          p = req.body || {};
        requirePractice(state, actor, p.session);
        const r = state.sessions.find((x) => x.id === p.session);
        if (r.answers[actor]) deny(409, "이미 제출했습니다.");
        return res.json(
          await beginDrive(room, actor, r, p, req.get("origin") || ""),
        );
      }
      if (path === "/api/drive/finish" && req.method === "POST") {
        const { actor } = await snapshot(),
          id = req.body?.fileId;
        if (!/^[a-f0-9-]{36}$/.test(id)) deny(400, "파일 ID 오류");
        const ref = room.collection("files").doc(id),
          meta = (await ref.get()).data();
        if (!meta || meta.storage !== "drive" || meta.owner !== actor)
          deny(403, "제출 권한이 없습니다.");
        if (!meta.ready) await verifyDrive(room, id, meta);
        await db.runTransaction(async (tx) => {
          const record = await readRoom(tx, room, access.key),
            current = (await tx.get(ref)).data();
          if (record.actor !== meta.owner) deny(403, "제출 권한이 없습니다.");
          if (current.ready) return;
          requirePractice(record.state, record.actor, meta.session);
          apply(
            record.state,
            record.actor,
            "answer",
            {
              session: meta.session,
              value: { fileId: id, name: meta.name, storage: "drive" },
            },
            { storedFile: true },
          );
          persist(tx, room, record);
          tx.update(ref, { ready: true, submittedAt: Date.now() });
        });
        return res.json({ ok: true });
      }
      const driveLinks = /^\/api\/drive\/links\/([a-f0-9-]{36})$/.exec(path);
      if (driveLinks && req.method === "GET") {
        const { actor } = await snapshot();
        if (actor !== "teacher") deny(403, "교사 권한이 필요합니다.");
        const file = (
          await room.collection("files").doc(driveLinks[1]).get()
        ).data();
        if (!file?.ready || file.storage !== "drive")
          deny(404, "Drive 제출물을 찾을 수 없습니다.");
        const id = encodeURIComponent(file.driveId);
        return res.json({
          name: file.name,
          preview: "https://drive.google.com/file/d/" + id + "/preview",
          view: "https://drive.google.com/open?id=" + id,
          download: "https://drive.google.com/uc?export=download&id=" + id,
        });
      }
      if (path === "/api/media" && req.method === "POST") {
        const { actor } = await snapshot();
        if (actor !== "teacher")
          deny(409, "학생 제출은 교사 Google Drive 업로드 화면을 사용하세요.");
        const type = req.get("content-type")?.split(";")[0];
        if (
          !types.has(type) ||
          !req.rawBody?.length ||
          req.rawBody.length > 20 * 1024 * 1024
        )
          deny(400, "자료 형식 또는 크기를 확인하세요.");
        const id = randomUUID(),
          secret = randomBytes(24).toString("hex");
        await fileFetch(id, "PUT", req.rawBody);
        await room
          .collection("files")
          .doc(id)
          .create({
            kind: "asset",
            owner: actor,
            type,
            bytes: req.rawBody.length,
            access: digest(secret),
            at: Date.now(),
          });
        return res.status(201).json({
          url:
            access.base + "/media/" + access.room + "/" + id + "?k=" + secret,
        });
      }
      const download = /^\/api\/files\/([a-f0-9-]{36})$/.exec(path);
      if (download && req.method === "GET") {
        const { actor } = await snapshot();
        const ref = (
          await room.collection("files").doc(download[1]).get()
        ).data();
        if (!ref || (actor !== "teacher" && ref.owner !== actor))
          deny(403, "파일 접근 권한 오류");
        if (ref.storage === "drive")
          deny(409, "Google Drive 제출물 보기를 이용하세요.");
        const r = await fileFetch(download[1], "GET");
        return res.type(ref.type).send(Buffer.from(await r.arrayBuffer()));
      }
      if (path !== "/api/action" || req.method !== "POST")
        deny(404, "요청을 찾을 수 없습니다.");
      const { op, p, request } = req.body || {};
      if (!/^[\w-]{10,80}$/.test(request) || !p || typeof p !== "object")
        deny(400, "작업 형식 오류");
      const signature = digest(JSON.stringify([op, p]));
      await db.runTransaction(async (tx) => {
        const record = await readRoom(tx, room, access.key);
        if (record.actor === "board") deny(403, "칠판은 조회 전용입니다.");
        const receipt = room
            .collection("requests")
            .doc(digest(record.actor + ":" + request)),
          prior = (await tx.get(receipt)).data();
        if (prior) {
          if (prior.signature !== signature)
            deny(409, "다른 작업에서 사용한 요청 ID");
          return;
        }
        let storedFile = false;
        if (
          op === "answer" &&
          ["practice", "attachment"].includes(
            record.state.sessions.find((r) => r.id === p.session)?.kind,
          )
        ) {
          if (
            typeof p.value?.fileId !== "string" ||
            !/^[a-f0-9-]{36}$/.test(p.value.fileId)
          )
            deny(400, "파일 저장 완료 후 제출하세요.");
          const meta = (
            await tx.get(room.collection("files").doc(p.value.fileId))
          ).data();
          if (
            meta?.kind !== "practice" ||
            meta.storage === "drive" ||
            meta.owner !== record.actor ||
            meta.session !== p.session
          )
            deny(403, "실습 파일 소유자 불일치");
          p.value = { fileId: p.value.fileId };
          storedFile = true;
        }
        apply(record.state, record.actor, op, p, { storedFile });
        if (op === "roster") syncKeys(record.keys, record.state.students);
        persist(tx, room, record);
        tx.update(room, { nextDue: nextDue(record.state) });
        tx.create(receipt, { signature, at: Date.now() });
      });
      return res.json({ ok: true });
    } catch (e) {
      return res
        .status(
          Number.isInteger(e.code) && e.code >= 400 && e.code <= 599
            ? e.code
            : 400,
        )
        .json({ error: e.message });
    }
  },
);
export const classroomSchedule = onSchedule(
  { schedule: "every 1 minutes", region },
  async () => {
    const { db } = binding(),
      now = Date.now();
    const due = await db
      .collection(collection)
      .where("nextDue", ">=", 0)
      .where("nextDue", "<=", now)
      .limit(100)
      .get();
    for (const doc of due.docs)
      await db.runTransaction(async (tx) => {
        const main = (await tx.get(doc.ref)).data();
        if (!main || main.nextDue == null || main.nextDue > now) return;
        const rec = await readRoom(tx, doc.ref, main.keys.teacher),
          pending = (rec.state.schedules || []).filter(
            (x) => !x.done && x.at <= now,
          );
        if (!rec.state.active && pending.length === 1) {
          apply(rec.state, "teacher", "retrySchedule", { id: pending[0].id });
          persist(tx, doc.ref, rec);
        }
        tx.update(doc.ref, { nextDue: nextDue(rec.state) });
      });
  },
);
