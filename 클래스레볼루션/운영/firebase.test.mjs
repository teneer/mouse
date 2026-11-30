import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, mkdir, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { fileServer } from "./파일저장소.mjs";
import {
  database,
  collection,
  provision,
  readRoom,
  pack,
  unpack,
} from "./repository.mjs";

test("압축된 수업 기록 분할 및 복원", () => {
  const fixture = { data: randomBytes(440000).toString("base64") };
  const chunks = pack(fixture);
  assert.ok(chunks.length > 1);
  assert.deepEqual(unpack(chunks), fixture);
});
test(
  "Firebase 수업 상태와 PC 파일 분리",
  { skip: !process.env.FIRESTORE_EMULATOR_HOST },
  async () => {
    const project = "demo-classroom";
    process.env.GCLOUD_PROJECT = project;
    const dir = await mkdtemp(join(tmpdir(), "class-fb-")),
      roomId = "test-" + randomUUID();
    process.env.CLASSROOM_FILES_KEY = randomBytes(32).toString("hex");
    const files = fileServer(dir, process.env.CLASSROOM_FILES_KEY);
    files.listen(0, "127.0.0.1");
    await once(files, "listening");
    process.env.CLASSROOM_FILES_ORIGIN =
      "http://127.0.0.1:" + files.address().port;
    let saved = false;
    const mockDrive = createServer(async (req, res) => {
      let text = "";
      for await (const chunk of req) text += chunk;
      const p = JSON.parse(text);
      const ok = p.key === "k".repeat(32);
      res.end(
        JSON.stringify(
          p.action === "checkFolder"
            ? { ok, service: "lesson-drive", folder: "테스트 학급" }
            : p.action === "begin"
              ? {
                  ok,
                  driveId: "drive-file",
                  uploadUrl: "https://www.googleapis.com/upload/test",
                }
              : {
                  ok: ok && saved,
                  driveId: "drive-file",
                  type: "image/png",
                  bytes: 68,
                },
        ),
      );
    }).listen(0, "127.0.0.1");
    await once(mockDrive, "listening");
    process.env.CLASSROOM_DRIVE_BRIDGES = "{}";
    const { classroom } = await import("./functions.mjs");
    const require = createRequire(import.meta.url),
      express = createRequire(require.resolve("firebase-functions"))("express"),
      app = express();
    app.use(express.raw({ type: () => true, limit: "3mb" }));
    app.use((req, res) => {
      req.rawBody = req.body;
      if (req.is("application/json")) req.body = JSON.parse(req.body);
      return classroom(req, res);
    });
    const http = app.listen(0, "127.0.0.1");
    await once(http, "listening");
    const base = "http://127.0.0.1:" + http.address().port,
      db = database(project),
      room = db.collection(collection).doc(roomId),
      secret = await provision(room);
    const key = ["FB1", project, "asia-northeast3", roomId, secret].join(".");
    const get = (path, k) =>
      fetch(base + path, { headers: { Authorization: "Bearer " + k } });
    const post = (path, k, body, type = "application/json") =>
      fetch(base + path, {
        method: "POST",
        headers: { Authorization: "Bearer " + k, "Content-Type": type },
        body: type === "application/json" ? JSON.stringify(body) : body,
      });
    const action = (op, p, k = key, request = randomUUID()) =>
      post("/api/action", k, { op, p, request });
    const ok = async (r) => {
      const data = await r.json();
      assert.ok(r.ok, JSON.stringify(data));
      return data;
    };
    try {
      await ok(
        await action("roster", {
          students: [
            { id: "s1", name: "가상1" },
            { id: "s2", name: "가상2" },
          ],
          groups: [],
          eggs: 8,
        }),
      );
      const teacher = await ok(await get("/api/state", key)),
        student = teacher.tokens.s1;
      const settings = "/api/settings/drive",
        params = {
          url: "http://127.0.0.1:" + mockDrive.address().port,
          key: "k".repeat(32),
        };
      assert.equal((await get(settings, student)).status, 403);
      assert.equal((await post(settings, student, params)).status, 403);
      assert.deepEqual(await ok(await get(settings, key)), {
        configured: false,
        folder: "",
      });
      const expected = { configured: true, folder: "테스트 학급" };
      assert.deepEqual(await ok(await post(settings, key, params)), expected);
      assert.equal(
        (await post(settings, key, { ...params, key: "x".repeat(32) })).status,
        409,
      );
      assert.deepEqual(await ok(await get(settings, key)), expected);
      const before = await ok(await get("/api/state", student));
      assert.equal(before.actor, "s1");
      assert.equal(before.tokens, undefined);
      const bytes = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jh1EAAAAASUVORK5CYII=",
        "base64",
      );
      const asset = await ok(await post("/api/media", key, bytes, "image/png"));
      const u = new URL(asset.url);
      const served = await fetch(
        base + u.pathname.replace(/^\/classroom/, "") + u.search,
      );
      assert.deepEqual(Buffer.from(await served.arrayBuffer()), bytes);
      await ok(
        await action("start", {
          kind: "practice",
          title: "실습",
          url: "https://example.org/",
        }),
      );
      const active = (await ok(await get("/api/state", student))).state.session
        .id;
      await mkdir(join(dir, "수업자료", roomId), { recursive: true });
      await writeFile(join(dir, "수업자료", roomId, "장면.png"), bytes);
      const list = await ok(await get("/api/library", key));
      assert.equal(list.items[0].name, "장면.png");
      assert.equal((await get("/api/library", student)).status, 403);
      const selected = new URL(
        (await ok(await post("/api/library/link", key, { name: "장면.png" })))
          .url,
      );
      const part = await fetch(
        base + selected.pathname.replace(/^\/classroom/, "") + selected.search,
        { headers: { Range: "bytes=1-3" } },
      );
      assert.equal(part.status, 206);
      assert.deepEqual(
        Buffer.from(await part.arrayBuffer()),
        bytes.subarray(1, 4),
      );
      assert.equal(
        (
          await post(
            "/api/media?session=" + active,
            student,
            bytes,
            "image/png",
          )
        ).status,
        409,
      );
      await new Promise((r) => files.close(r));
      const file = await ok(
        await post("/api/drive/start", student, {
          session: active,
          name: "제출.png",
          type: "image/png",
          bytes: 68,
        }),
      );
      assert.equal(
        (await post("/api/drive/finish", student, file)).status,
        409,
      );
      assert.equal(
        (await post("/api/drive/finish", teacher.tokens.s2, file)).status,
        403,
      );
      saved = true;
      await ok(await post("/api/drive/finish", student, file));
      await ok(await post("/api/drive/finish", student, file));
      const rec = await db.runTransaction((tx) => readRoom(tx, room, secret));
      assert.deepEqual(rec.state.sessions[0].answers.s1.value, {
        fileId: file.fileId,
        name: "제출.png",
        storage: "drive",
      });
      assert.equal(
        (await get("/api/drive/links/" + file.fileId, student)).status,
        403,
      );
      const links = await ok(await get("/api/drive/links/" + file.fileId, key));
      assert.ok(links.download.includes("drive-file"));
      assert.ok(links.preview.endsWith("/preview"));
      assert.equal((await readdir(dir)).length, 2);
      await ok(await action("close", {}));
      await ok(
        await action("start", { kind: "text", title: "파일 저장소 오프라인" }),
      );
      const id = (await ok(await get("/api/state", student))).state.session.id;
      await ok(
        await action("answer", { session: id, value: "텍스트 저장" }, student),
      );
      assert.equal(
        (await post("/api/media", key, bytes, "image/png")).status,
        503,
      );
    } finally {
      mockDrive.close();
      http.closeAllConnections();
      http.close();
      files.close();
      await db.terminate();
    }
  },
);
