import { catalog, serveAsset } from "./lesson-library.mjs";
import http from "node:http";
import { join, resolve } from "node:path";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, stat, unlink } from "node:fs/promises";
import { randomUUID, timingSafeEqual, createHash } from "node:crypto";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
export function fileServer(directory, secret) {
  if (!secret || secret.length < 32)
    throw Error("CLASSROOM_FILE_KEY는 32자 이상이어야 합니다.");
  const hash = (v) => createHash("sha256").update(v).digest();
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    if (
      url.pathname === "/lesson-asset" &&
      ["GET", "HEAD"].includes(req.method)
    ) {
      try {
        await serveAsset(req, res, url, directory, secret);
      } catch {
        if (!res.headersSent) res.writeHead(404);
        res.end();
      }
      return;
    }
    if (
      !timingSafeEqual(
        hash(req.headers.authorization || ""),
        hash("Bearer " + secret),
      )
    ) {
      res.writeHead(403).end();
      return;
    }
    if (req.method === "GET" && /^\/library\/[\w-]{1,64}$/.test(url.pathname)) {
      try {
        const items = await catalog(directory, url.pathname.split("/")[2]);
        res
          .writeHead(200, { "Content-Type": "application/json" })
          .end(JSON.stringify(items));
      } catch {
        res.writeHead(503).end();
      }
      return;
    }
    const match = /^\/files\/([a-f0-9-]{36})$/.exec(req.url);
    if (!match) {
      res.writeHead(404).end();
      return;
    }
    const path = join(directory, match[1]);
    try {
      if (req.method === "PUT") {
        await mkdir(directory, { recursive: true });
        const tmp = path + "." + randomUUID() + ".part";
        let size = 0;
        const limit = new Transform({
          transform(chunk, _, done) {
            size += chunk.length;
            done(size > 20 * 1024 * 1024 ? Error("크기 초과") : null, chunk);
          },
        });
        try {
          await pipeline(
            req,
            limit,
            createWriteStream(tmp, { flags: "wx", mode: 0o600 }),
          );
          await rename(tmp, path);
        } finally {
          await unlink(tmp).catch(() => {});
        }
        res.writeHead(201).end();
        return;
      }
      if (req.method === "GET") {
        const info = await stat(path);
        res.writeHead(200, { "Content-Length": info.size });
        await pipeline(createReadStream(path), res);
        return;
      }
      res.writeHead(405).end();
    } catch {
      if (!res.headersSent) res.writeHead(404);
      res.end();
    }
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) ===
    (await import("node:url")).fileURLToPath(import.meta.url)
) {
  if (!process.env.CLASSROOM_FILE_DIR)
    throw Error(
      "교사용 PC 클래스레볼루션 폴더를 CLASSROOM_FILE_DIR로 지정하세요.",
    );
  fileServer(
    resolve(process.env.CLASSROOM_FILE_DIR),
    process.env.CLASSROOM_FILE_KEY,
  ).listen(Number(process.env.PORT || 8190), "127.0.0.1", () =>
    console.log("파일 저장소 준비됨"),
  );
}
