import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, unlink, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
test("PC 저장·재시작 복원, 학생 링크 분리, 칠판8과 학급 진입점", async () => {
  const dir = await mkdtemp(join(tmpdir(), "lesson-test-"));
  let proc, base, key;
  async function start() {
    proc = spawn(
      process.execPath,
      [fileURLToPath(new URL("../교실서버.mjs", import.meta.url))],
      {
        env: { ...process.env, CLASSROOM_DATA: dir, PORT: "0" },
        windowsHide: true,
      },
    );
    const [log] = await once(proc.stdout, "data");
    const u = new URL(log.toString().match(/http:\/\/[^\s]+/)[0]);
    base = u.origin;
    key = u.hash.slice(1);
  }
  async function stop() {
    const p = once(proc, "exit");
    proc.kill();
    await p;
    proc = null;
  }
  const api = (path, k, p) =>
    fetch(base + "/api/" + path, {
      method: p ? "POST" : "GET",
      headers: { Authorization: "Bearer " + k },
      body: p ? JSON.stringify(p) : undefined,
    });
  const action = (k, op, p, request = randomUUID()) =>
    api("action", k, { op, p, request });
  try {
    await start();
    for (const path of [
      "/클래스레볼루션/index.html",
      "/만능칠판8/index.html",
      "/만능칠판8/score/학급온도계.html",
      "/클래스레볼루션/통합/class.js",
    ])
      assert.equal((await fetch(base + path)).status, 200);
    assert.equal((await api("state", "bad")).status, 403);
    await action(key, "roster", {
      students: [{ id: "st-1", name: "가상 학생" }],
      groups: [],
      eggs: 4,
    });
    const teacher = await (await api("state", key)).json(),
      student = teacher.tokens["st-1"];
    assert.equal((await action(student, "endRun", {})).status, 400);
    await action(key, "start", { kind: "text", title: "무엇을 배웠나요?" });
    const state = (await (await api("state", student)).json()).state;
    const request = randomUUID();
    for (let i = 0; i < 2; i++)
      assert.equal(
        (
          await action(
            student,
            "answer",
            { session: state.session.id, value: "관찰" },
            request,
          )
        ).status,
        200,
      );
    await stop();
    await start();
    const after = await (await api("state", key)).json();
    assert.equal(after.state.sessions[0].answers["st-1"].value, "관찰");
    assert.equal(after.tokens["st-1"], student);
  } finally {
    if (proc) await stop();
    await unlink(join(dir, "교실.json")).catch(() => {});
    await rmdir(dir).catch(() => {});
  }
});
