import test from "node:test";
import assert from "node:assert/strict";
import { apply, initial, view } from "./engine.mjs";
const make = () => {
  const s = initial();
  apply(s, "teacher", "roster", {
    students: ["a", "b", "c"].map((id) => ({ id, name: id, group: "g" })),
    groups: [{ id: "g", name: "모둠", score: 7 }],
    eggs: 3,
  });
  return s;
};
test("학생 제출 재시도 및 기록 분리", () => {
  const s = make(),
    t = (op, p) => apply(s, "teacher", op, p);
  t("start", {
    kind: "presentation",
    decision: "인정?",
    title: "질문",
    subject: "a",
    activity: "q1",
    seconds: 60,
  });
  const sid = s.active;
  t("oral", { subject: "a", value: "상", activity: "q1" });
  for (const k of ["b", "c"])
    apply(s, k, "answer", { session: sid, value: "O" });
  apply(s, "b", "answer", { session: sid, value: "O" });
  assert.throws(() => apply(s, "b", "answer", { session: sid, value: "X" }));
  assert.throws(() => apply(s, "a", "close", {}));
  t("close", {});
  t("settle", {
    session: sid,
    basis: "참여자",
    minimum: 2,
    reward: 1,
    unanimous: 2,
    match: 1,
    miss: 1,
    silent: 1,
  });
  assert.equal(s.sessions[0].result, "O");
  assert.equal(s.ledger.length, 4);
  assert.equal(s.eggs, 3);
  assert.equal(s.groups[0].score, 7);
  assert.throws(() => t("settle", { session: sid }));
  assert.equal(view(s, "board").session, null);
  assert.equal(view(s, "b").ledger, undefined);
});
test("스티커 예산 · 역할 대상자 · 자기 호출 권한", () => {
  const s = make(),
    t = (op, p) => apply(s, "teacher", op, p);
  t("start", { kind: "sticker", title: "모둠", budget: 2 });
  const send = (value) => apply(s, "a", "answer", { session: s.active, value });
  assert.throws(() => send({ a: 1 }));
  assert.throws(() => send({ b: 3 }));
  send({ b: 2 });
  t("close", {});
  t("role", { student: "a", title: "임원", task: "정리", evaluators: ["b"] });
  t("roleSchedule", { subject: "a", at: Date.now() + 60000 });
  t("retrySchedule", { id: s.schedules[0].id });
  assert.equal(view(s, "c").session, null);
  assert.ok(view(s, "b").session);
  t("close", {});
  assert.throws(() => apply(s, "a", "selfPresentation", {}));
  t("selfAllowed", { value: true });
  apply(s, "a", "selfPresentation", {});
  assert.equal(s.sessions.at(-1).subject, "a");
});
test("추천은 교사 승인 후 이동하고 정답은 제출 기기에 내려가지 않는다", () => {
  const s = make(),
    t = (op, p) => apply(s, "teacher", op, p);
  for (const title of ["시작", "다음"]) t("scene", { title });
  t("navigate", { index: 0 });
  t("start", {
    kind: "choice",
    title: "퀴즈",
    choices: ["A", "B"],
    correct: "B",
  });
  const k = s.active;
  assert.equal(view(s, "a").session.correct, null);
  apply(s, "a", "answer", { session: k, value: "B" });
  t("close", {});
  t("recommend", { session: k, threshold: 70, high: 1, low: 0 });
  assert.equal(s.scene, 0);
  t("approve", { session: k });
  assert.equal(s.scene, 1);
});
test("칭찬 미참여 무감점 · 수집 보상 별도", () => {
  const s = make();
  apply(s, "a", "praise", { subject: "b", text: "도와줌" });
  const card = s.praise[0].id;
  apply(s, "b", "react", { card, value: "인정" });
  apply(s, "teacher", "praiseSettle", {
    card,
    basis: "참여자",
    participation: 1,
    minimum: 1,
    cap: 20,
    bonus: 2,
  });
  assert.equal(s.ledger.length, 1);
  assert.equal(s.ledger[0].student, "b");
  apply(s, "teacher", "award", {
    student: "c",
    type: "칭호",
    title: "친절",
    rarity: "레어",
  });
  assert.equal(view(s, "c").awards.length, 1);
  assert.equal(s.eggs, 3);
});

test("PC 자료와 복수 캐릭터 패키지를 장면에 연결한다", () => {
  const s = make();
  const teacher = (op, p) => apply(s, "teacher", op, p);
  teacher("lessonImport", {scenes:[{title:"대화", mediaType:"youtube", media:"https://youtu.be/abcdefghijk",startSec:5,endSec:15,cast:[{name:"서당개",line:"관찰해 보세요.",poses:["/media/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"]}]}]});
  teacher("navigate",{index:0});
  teacher("characterCue",{scene:s.scenes[0].id,index:0});
  assert.equal(view(s,"board").cue.name,"서당개");
  assert.equal(s.ledger.length,0);
  teacher("video",{command:"seek",time:8});
  assert.equal(view(s,"board").video.time,8);
  assert.throws(()=>teacher("scene",{title:"범위 오류",mediaType:"video",startSec:12,endSec:1}));
});
