import { getFirestore } from "firebase-admin/firestore";
import { initializeApp, getApps } from "firebase-admin/app";
import { randomBytes, createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { initial } from "../통합/engine.mjs";
const newKey = () => randomBytes(24).toString("hex");
export const digest = (v) => createHash("sha256").update(v).digest("hex");
export function database(project) {
  const app = getApps()[0] || initializeApp({ projectId: project });
  return getFirestore(app, "classroom-runtime");
}
export const collection = "crLessonRooms";
export function actorFor(keys, secret) {
  if (keys.teacher === secret) return "teacher";
  if (keys.board === secret) return "board";
  return Object.entries(keys.students).find(([, k]) => k === secret)?.[0];
}
export const createKeys = () => ({
  teacher: newKey(),
  board: newKey(),
  students: {},
});
export const syncKeys = (keys, students) => {
  keys.students = Object.fromEntries(
    students.map((s) => [s.id, keys.students[s.id] || newKey()]),
  );
};
export function pack(value) {
  const bytes = gzipSync(Buffer.from(JSON.stringify(value)));
  if (bytes.length > 6 * 1024 * 1024)
    throw Error("학급 기록 보관 한도에 도달했습니다. 기록을 내보내세요.");
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 256 * 1024)
    chunks.push(bytes.subarray(i, i + 256 * 1024));
  return chunks;
}
export function unpack(chunks) {
  return JSON.parse(
    gunzipSync(Buffer.concat(chunks.map((c) => Buffer.from(c)))).toString(
      "utf8",
    ),
  );
}
export async function provision(room) {
  const keys = createKeys(),
    [first] = pack(initial());
  await room.create({ keys, first, count: 1 });
  return keys.teacher;
}
export async function readRoom(tx, room, secret) {
  const main = (await tx.get(room)).data(),
    actor = main && actorFor(main.keys, secret);
  if (!actor)
    throw Object.assign(Error("접속 권한이 없습니다."), { code: 403 });
  const parts = [main.first];
  if (main.count > 1) {
    const refs = Array.from({ length: main.count - 1 }, (_, i) =>
      room.collection("parts").doc(String(i + 1)),
    );
    for (const doc of await tx.getAll(...refs)) parts.push(doc.data().bytes);
  }
  return { actor, keys: main.keys, state: unpack(parts), parts };
}
export function persist(tx, room, record) {
  const chunks = pack(record.state);
  tx.update(room, {
    first: chunks[0],
    count: chunks.length,
    keys: record.keys,
  });
  for (let i = 1; i < chunks.length; i++)
    if (!record.parts[i] || !chunks[i].equals(record.parts[i]))
      tx.set(room.collection("parts").doc(String(i)), { bytes: chunks[i] });
  for (let i = chunks.length; i < record.parts.length; i++)
    tx.delete(room.collection("parts").doc(String(i)));
}
