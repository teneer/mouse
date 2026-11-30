import http from "node:http";
import https from "node:https";
import {
  readFileSync,
  existsSync,
  mkdirSync,
  renameSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { homedir } from "node:os";
import { join, resolve, sep, extname, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, randomUUID } from "node:crypto";
import { initial, apply, view } from "./통합/engine.mjs";
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const dir =
  process.env.CLASSROOM_DATA ||
  join(homedir(), "Documents", "클래스레볼루션-교실기록");
mkdirSync(dir, { recursive: true });
const file = join(dir, "교실.json");
const key = () => randomBytes(24).toString("hex");
let db = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : {
      state: initial(),
      teacher: key(),
      board: key(),
      students: {},
      requests: {},
    };
function save(next) {
  writeFileSync(file + ".tmp", JSON.stringify(next), { mode: 0o600 });
  renameSync(file + ".tmp", file);
  db = next;
}
save(db);
const port = Number(process.env.PORT || 8188);
const base =
  "/" +
  encodeURIComponent("클래스레볼루션") +
  "/" +
  encodeURIComponent("통합") +
  "/";
const types = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".html": "text/html",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
  ".jpg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
};
const host = process.env.CLASSROOM_BIND || "127.0.0.1";
const tls = process.env.CLASSROOM_CERT && process.env.CLASSROOM_KEY;
if (host !== "127.0.0.1" && !tls)
  throw Error("다른 기기 연결에는 교실 HTTPS 인증서와 키가 필요합니다.");
const handler = async (req, res) => {
  const reply = (code, v) => {
    res.writeHead(code, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    res.end(JSON.stringify(v));
  };
  try {
    const url = new URL(req.url, "http://localhost");
    const path = decodeURIComponent(url.pathname);
    if (path.startsWith("/media/")) {
      const key = path.slice(7),
        media = db.media?.[key];
      if (!media || !/^[-\da-f]{36}$/.test(key))
        return reply(404, { error: "자료 없음" });
      res.writeHead(200, {
        "Content-Type": media.type,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=3600",
      });
      return res.end(readFileSync(join(dir, key)));
    }
    if (path.startsWith("/api/")) {
      const token = req.headers.authorization?.slice(7);
      const actor =
        token === db.teacher
          ? "teacher"
          : token === db.board
            ? "board"
            : Object.entries(db.students).find(([, v]) => v === token)?.[0];
      if (!actor) return reply(403, { error: "접속 링크를 확인하세요." });
      if (
        path === "/api/media" &&
        req.method === "POST" &&
        actor === "teacher"
      ) {
        const type = req.headers["content-type"];
        if (
          ![
            "image/png",
            "image/jpeg",
            "image/webp",
            "application/pdf",
            "video/mp4",
            "audio/mpeg",
            "audio/wav",
          ].includes(type)
        )
          throw Error("지원하지 않는 자료 형식");
        const parts = [];
        let bytes = 0;
        for await (const chunk of req) {
          bytes += chunk.length;
          if (bytes > 50 * 1024 * 1024)
            return reply(413, { error: "자료당 50MB 제한" });
          parts.push(chunk);
        }
        const mediaId = randomUUID();
        writeFileSync(join(dir, mediaId), Buffer.concat(parts), {
          mode: 0o600,
        });
        const next = structuredClone(db);
        (next.media ??= {})[mediaId] = { type, bytes };
        save(next);
        return reply(201, { url: "/media/" + mediaId });
      }
      if (path === "/api/state" && req.method === "GET")
        return reply(200, {
          actor,
          state: view(db.state, actor),
          ...(actor === "teacher"
            ? { tokens: db.students, board: db.board }
            : {}),
        });
      if (path !== "/api/action" || req.method !== "POST" || actor === "board")
        return reply(403, { error: "요청 권한이 없습니다." });
      let raw = "";
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 3100000)
          return reply(413, { error: "입력 크기 초과" });
      }
      const { op, p, request } = JSON.parse(raw);
      if (!/^[a-zA-Z0-9-]{10,80}$/.test(request)) throw Error("요청 ID 오류");
      const k = actor + ":" + request;
      if (db.requests[k]) return reply(200, { ok: true });
      const next = structuredClone(db);
      apply(next.state, actor, op, p);
      if (op === "roster") {
        const tokens = {};
        for (const s of next.state.students)
          tokens[s.id] = next.students[s.id] || key();
        next.students = tokens;
      }
      next.requests[k] = true;
      save(next);
      return reply(200, { ok: true });
    }
    if (req.method !== "GET") return reply(405, { error: "GET 전용" });
    const parts = path.split("/").filter(Boolean);
    if (
      !["클래스레볼루션", "만능칠판8"].includes(parts[0]) ||
      parts.some((x) => x.startsWith(".") || /[\\:]/.test(x))
    )
      return reply(404, { error: "페이지 없음" });
    const target = resolve(
      root,
      ...parts,
      path.endsWith("/") ? "index.html" : "",
    );
    if (
      !target.startsWith(root + sep) ||
      !existsSync(target) ||
      !statSync(target).isFile()
    )
      return reply(404, { error: "파일 없음" });
    res.writeHead(200, {
      "Content-Type":
        types[extname(target).toLowerCase()] || "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
    });
    res.end(readFileSync(target));
  } catch (e) {
    reply(400, { error: e.message });
  }
};
const server = tls
  ? https.createServer(
      {
        cert: readFileSync(process.env.CLASSROOM_CERT),
        key: readFileSync(process.env.CLASSROOM_KEY),
      },
      handler,
    )
  : http.createServer(handler);
setInterval(() => {
  const state = db.state;
  if (state.active) return;
  const due = (state.schedules || []).filter(
    (x) => !x.done && x.at <= Date.now(),
  );
  if (due.length !== 1) return;
  try {
    const next = structuredClone(db);
    apply(next.state, "teacher", "retrySchedule", { id: due[0].id });
    save(next);
  } catch {}
}, 1000).unref();
server.listen(port, host, () =>
  console.log(
    "교사용 시작 주소 (개인용)\n" +
      (tls ? "https://" : "http://") +
      host +
      ":" +
      server.address().port +
      base +
      "index.html#" +
      db.teacher +
      "\n종료: Ctrl+C",
  ),
);
