import { randomUUID } from "node:crypto";
import { defineSecret } from "firebase-functions/params";
export const driveAccounts = defineSecret("CLASSROOM_DRIVE_BRIDGES");
const fail = (code, message) => {
  throw Object.assign(Error(message), { code });
};
const settings = (room) => room.collection("private").doc("drive");
const fallback = (room) => JSON.parse(driveAccounts.value() || "{}")[room.id];
async function config(room, revision) {
  return revision
    ? (await settings(room).collection("versions").doc(revision).get()).data()
    : fallback(room);
}
export async function driveStatus(room) {
  const data = (await settings(room).get()).data();
  return {
    configured: Boolean(data?.revision || fallback(room)?.url),
    folder: data?.folder || "",
  };
}
export async function configureDrive(room, body) {
  const { url, key } = body || {};
  if (
    typeof key !== "string" ||
    key.length < 32 ||
    key.length > 512 ||
    typeof url !== "string" ||
    url.length > 512
  )
    fail(400, "웹 앱 주소와 32자 이상의 연결 키를 확인하세요.");
  const info = await bridge({ url, key }, { action: "checkFolder" });
  if (
    info.service !== "lesson-drive" ||
    typeof info.folder !== "string" ||
    !info.folder
  )
    fail(409, "통합수업용 Drive 스크립트를 배포한 뒤 연결하세요.");
  const root = settings(room),
    ref = root.collection("versions").doc();
  const batch = room.firestore.batch();
  batch.create(ref, { url, key });
  batch.set(root, { revision: ref.id, folder: info.folder });
  await batch.commit();
  return { configured: true, folder: info.folder };
}
async function bridge(cfg, body) {
  if (!cfg?.key || !cfg.url)
    fail(503, "이 학급의 교사 Google Drive를 먼저 연결하세요.");
  const url = new URL(cfg.url);
  const emulator =
    process.env.FIRESTORE_EMULATOR_HOST &&
    url.hostname === "127.0.0.1" &&
    url.protocol === "http:";
  if (
    !emulator &&
    !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(cfg.url)
  )
    fail(503, "Drive 브리지 주소 오류");
  // Apps Script ContentService returns a 302/303 to a read-only script.googleusercontent.com URL.
  let response = await fetch(url, {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...body, key: cfg.key }),
    signal: AbortSignal.timeout(30000),
  });
  if ([302, 303].includes(response.status)) {
    const result = new URL(response.headers.get("location"));
    if (result.origin !== "https://script.googleusercontent.com")
      fail(502, "Drive 응답 주소 오류");
    response = await fetch(result, {
      redirect: "error",
      signal: AbortSignal.timeout(30000),
    });
  }
  if (!response.ok) fail(502, "교사 Drive에 연결할 수 없습니다.");
  const result = await response.json();
  if (!result.ok)
    fail(409, result.error || "Drive에서 저장을 확인하지 못했습니다.");
  return result;
}
export async function beginDrive(room, actor, activity, p, origin) {
  const bytes = Number(p.bytes),
    name = String(p.name || "")
      .split(/[\\/]/)
      .pop()
      .trim()
      .slice(0, 150),
    type = String(p.type || "application/octet-stream");
  if (
    !Number.isSafeInteger(bytes) ||
    bytes <= 0 ||
    !name ||
    !/^[-\w.+]+\/[-\w.+]+$/.test(type)
  )
    fail(400, "파일 이름·형식·크기를 확인하세요.");
  if (
    activity.kind === "practice" &&
    (!["image/jpeg", "image/png"].includes(type) || bytes > 2 * 1024 * 1024)
  )
    fail(400, "실습 결과는 2 MiB 이하 PNG 또는 JPEG를 선택하세요.");
  const revision = (await settings(room).get()).data()?.revision || null;
  const id = randomUUID(),
    out = await bridge(await config(room, revision), {
      action: "begin",
      name,
      type,
      bytes,
      id,
      origin,
    });
  if (
    !/^[\w-]+$/.test(out.driveId) ||
    !/^https:\/\/(www|content)\.googleapis\.com\//.test(out.uploadUrl)
  )
    fail(502, "Drive 업로드 주소 오류");
  await room.collection("files").doc(id).create({
    kind: activity.kind,
    storage: "drive",
    ready: false,
    revision,
    driveId: out.driveId,
    session: activity.id,
    owner: actor,
    name,
    type,
    bytes,
    at: Date.now(),
  });
  return { fileId: id, uploadUrl: out.uploadUrl };
}
export async function verifyDrive(room, id, meta) {
  const info = await bridge(await config(room, meta.revision), {
    action: "inspect",
    id,
    driveId: meta.driveId,
  });
  if (
    info.driveId !== meta.driveId ||
    info.bytes !== meta.bytes ||
    info.type !== meta.type
  )
    fail(409, "Drive에 저장된 파일의 크기·형식이 일치하지 않습니다.");
}
