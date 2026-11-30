import test from "node:test";
import assert from "node:assert/strict";
import { uploadSubmission } from "./submission-files.mjs";

test("일반 과제를 Drive에 분할 전송하고 완료 확인 실패 시 같은 제출을 재사용한다", async () => {
  const map = new Map();
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (k) => map.get(k),
      setItem: (k, v) => map.set(k, v),
      removeItem: (k) => map.delete(k),
    },
  });
  const chunk = 8 * 1024 * 1024;
  const file = new File([new Uint8Array(chunk + 5)], "영상.mp4", {
    type: "video/mp4",
  });
  const ranges = [],
    calls = [];
  let fail = true;
  const api = async (path, p) => {
    calls.push(path);
    if (path === "drive/start")
      return { fileId: "id", uploadUrl: "https://www.googleapis.com/test" };
    assert.equal(p.fileId, "id");
    if (fail) throw Error("연결 중단");
  };
  const transport = async (url, req) => {
    ranges.push(req.headers["Content-Range"]);
    return ranges.length === 1
      ? new Response(null, {
          status: 308,
          headers: { Range: "bytes=0-" + (chunk - 1) },
        })
      : new Response(null, { status: 201 });
  };
  try {
    await assert.rejects(
      uploadSubmission(api, file, "session", "student", () => {}, transport),
      /연결 중단/,
    );
    fail = false;
    await uploadSubmission(
      api,
      file,
      "session",
      "student",
      () => {},
      transport,
    );
    assert.deepEqual(ranges, [
      "bytes 0-" + (chunk - 1) + "/" + file.size,
      "bytes " + chunk + "-" + (file.size - 1) + "/" + file.size,
    ]);
    assert.deepEqual(calls, ["drive/start", "drive/finish", "drive/finish"]);
    assert.equal(map.size, 0);
  } finally {
    delete globalThis.sessionStorage;
  }
});
