import { readdir, stat, realpath } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { join, relative, resolve, sep, isAbsolute, extname } from "node:path";
import { createHmac, timingSafeEqual } from "node:crypto";
import { pipeline } from "node:stream/promises";
const mime = {
  ".json": "application/json",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".pdf": "application/pdf",
  ".mp4": "video/mp4",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};
export function validPath(name) {
  return (
    typeof name === "string" &&
    name.length <= 900 &&
    !!mime[extname(name).toLowerCase()] &&
    name
      .split("/")
      .every((s) => s && s !== "." && s !== ".." && !/[\\:\x00-\x1f]/.test(s))
  );
}
function roomDir(directory, room) {
  if (!/^[\w-]{1,64}$/.test(room)) throw Error("학급 ID 오류");
  return join(directory, "수업자료", room);
}
function inside(root, path) {
  const r = relative(root, path);
  return !!r && r !== ".." && !r.startsWith(".." + sep) && !isAbsolute(r);
}
async function safeRoot(dir, room) {
  const root = await realpath(roomDir(dir, room));
  if (!inside(await realpath(dir), root)) throw Error("폴더 오류");
  return root;
}
export async function catalog(dir, room) {
  let root;
  try {
    root = await safeRoot(dir, room);
  } catch (e) {
    if (e.code === "ENOENT") return [];
    throw e;
  }
  const result = [];
  async function walk(path) {
    for (const entry of await readdir(path, { withFileTypes: true })) {
      if (entry.isSymbolicLink() || entry.name.startsWith(".")) continue;
      const file = join(path, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (entry.isFile()) {
        const name = relative(root, file).split(sep).join("/");
        if (validPath(name))
          result.push({ name, type: mime[extname(name).toLowerCase()] });
      }
    }
  }
  await walk(root);
  return result.sort((a, b) => a.name.localeCompare(b.name, "ko"));
}
function seal(room, name, expires, key) {
  return createHmac("sha256", key)
    .update(JSON.stringify([room, name, expires]))
    .digest("hex");
}
export function signedAsset(origin, room, name, key) {
  const u = new URL("/lesson-asset", origin),
    expires = String(Date.now() + 3600000);
  u.search = new URLSearchParams({
    room,
    name,
    expires,
    sig: seal(room, name, expires, key),
  });
  return u.toString();
}
export async function serveAsset(req, res, url, dir, key) {
  const room = url.searchParams.get("room"),
    name = url.searchParams.get("name"),
    expires = url.searchParams.get("expires"),
    sig = url.searchParams.get("sig") || "";
  if (
    !validPath(name) ||
    !/^\d{13}$/.test(expires) ||
    Date.now() > Number(expires) ||
    !/^[a-f0-9]{64}$/.test(sig) ||
    !timingSafeEqual(
      Buffer.from(sig),
      Buffer.from(seal(room, name, expires, key)),
    )
  )
    return res.writeHead(403).end();
  const root = await safeRoot(dir, room),
    file = await realpath(resolve(root, name));
  if (!inside(root, file)) return res.writeHead(403).end();
  const info = await stat(file);
  if (!info.isFile()) return res.writeHead(404).end();
  const total = info.size;
  const headers = {
    "Content-Type": mime[extname(name).toLowerCase()],
    "Accept-Ranges": "bytes",
    "Access-Control-Allow-Origin": "*",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "private, max-age=60",
  };
  let start = 0,
    end = total - 1;
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!m || (!m[1] && !m[2]))
      return res.writeHead(416, { "Content-Range": "bytes */" + total }).end();
    start = m[1] ? Number(m[1]) : Math.max(0, total - Number(m[2]));
    end = m[1] && m[2] ? Math.min(end, Number(m[2])) : end;
    if (start > end || start >= total)
      return res.writeHead(416, { "Content-Range": "bytes */" + total }).end();
    headers["Content-Range"] = "bytes " + start + "-" + end + "/" + total;
  }
  res.writeHead(range ? 206 : 200, {
    ...headers,
    "Content-Length": Math.max(0, end - start + 1),
  });
  if (req.method === "HEAD" || !total) return res.end();
  await pipeline(createReadStream(file, { start, end }), res);
}
