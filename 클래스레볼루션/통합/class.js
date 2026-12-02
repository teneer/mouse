import {requireTeacher,teacherRoom,rememberTeacherRoom} from "./teacher-session.mjs";
import { uploadSubmission, showDriveFile } from "./submission-files.mjs";
import { chooseLibraryFile } from "./lesson-library.mjs";
import { decodeAccess, serviceUrl } from "./runtime-url.mjs";
import { roster, checks } from "./checks.js";
const root = document.querySelector("#app"),
  status = document.querySelector("#status"),
  nav = document.querySelector("#nav");
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const token =
  location.hash.slice(1) || sessionStorage.getItem("class-access") || teacherRoom() || "";
if (token) {
  sessionStorage.setItem("class-access", token);
  history.replaceState(null, "", location.pathname + location.search);
}
let data,
  actor,
  tab =
    new URLSearchParams(location.search).get("tab") === "manage" ? "관리" : "",
  selected = "",
  activity = crypto.randomUUID(),
  latest = "",
  busy = false,
  studentScreen = "";
const tabs = ["수업", "점수판", "체크판", "인정?", "성장", "기록", "관리"];
const input = (key, title, type = "text", val = "") =>
  "<label>" +
  esc(title) +
  '<input id="' +
  key +
  '" type="' +
  type +
  '" value="' +
  esc(val) +
  '"></label>';
const opts = (rows, val = "") =>
  rows
    .map(
      (x) =>
        '<option value="' +
        esc(x.id) +
        '" ' +
        (x.id === val ? "selected" : "") +
        ">" +
        esc(x.name) +
        "</option>",
    )
    .join("");
const select = (key, title, rows, val = "") =>
  "<label>" +
  title +
  '<select id="' +
  key +
  '">' +
  opts(rows, val) +
  "</select></label>";
const btn = (op, text, value = "", disabled = false) =>
  '<button data-op="' +
  op +
  '" data-value="' +
  esc(value) +
  (disabled ? '" disabled>' : '">') +
  esc(text) +
  "</button>";
const val = (k) => document.getElementById(k)?.value || "";
const link = (url, text) =>
  '<a target="_blank" rel="noopener" href="' +
  esc(url) +
  '">' +
  esc(text) +
  "</a>";
const teacher = () => actor === "teacher";
const name = (k) =>
  data.state.students?.find((x) => x.id === k)?.name ||
  data.state.peers?.find((x) => x.id === k)?.name ||
  k;
async function api(path, body) {
  if(!token)return (await import("./device-lesson.mjs")).deviceLesson(path,body);
  const r = await fetch(serviceUrl(token, path), {
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await r.json();
  if (!r.ok) throw Error(json.error);
  return json;
}
async function post(op, p) {
  await api("action", { op, p, request: crypto.randomUUID() });
}
function score(s) {
  return (
    "<h2>학급점수 · 황금알 " +
    esc(s.eggs) +
    '</h2>' +
    (!s.groups.length ? '<p class="empty-action">표시할 모둠점수가 없습니다. ' + btn("tab", "명단·점수 관리", "관리") + "</p>" : "") +
    '<div class="grid">' + s.groups
      .map(
        (g) =>
          "<article>" + esc(g.name) + " <b>" + esc(g.score) + "</b></article>",
      )
      .join("") +
    "</div>"
  );
}
function session(s) {
  const r = s.sessions.find((x) => x.id === s.active);
  return r
    ? "<article><b>" +
        esc(r.title) +
        "</b> · 제출 " +
        Object.keys(r.answers).length +
        " / " +
        r.targets.length +
        " " +
        btn("close", "활동 종료") +
        "</article>"
    : "";
}
function presenter(s) {
  const history = (k) =>
    s.sessions.filter((r) => r.kind === "presentation" && r.subject === k);
  return (
    '<section><h3>발표자</h3><div class="row">' +
    s.students
      .map((x) => {
        const h = history(x.id);
        return btn(
          "pick",
          x.number +
            " " +
            x.name +
            " · 발표 " +
            h.length +
            " / 인정 " +
            h.filter((r) => r.result === "O").length +
            " / 불인정 " +
            h.filter((r) => r.result === "X").length,
          x.id,
        );
      })
      .join("") +
    btn("random", "발표자 추첨", "", !s.students.length) +
    "</div><b>" +
    esc(selected ? name(selected) : "발표자를 선택하세요") +
    "</b>" +
    input("prompt", "발문", "text", "발표 평가") +
    input("seconds", "제한 시간(초)", "number", 60) +
    '<div class="controls"><div>' +
    ["상", "중", "하"].map((x) => btn("oral", x, x, !selected)).join("") +
    "</div><div>" +
    ["O", "X", "인정?"].map((x) => btn("presentation", x, x, !selected || !!s.active)).join("") +
    "</div></div></section>"
  );
}
const asset = (field, title) =>
  !token ? "" : decodeAccess(token)
    ? btn("library", title + " · PC 폴더", field)
    : "<label>" +
      title +
      '<input type="file" data-asset="' +
      field +
      '"></label>';
function lesson(s) {
  const currentScene = s.scenes[s.scene];
  const sceneCount = s.scenes.length;
  const stateLabel = currentScene ? (s.paused ? "일시 정지" : "수업 중") : "수업 대기";
  const nextIndex = currentScene ? s.scene + 1 : 0;
  const hasVideo = !!currentScene?.media && ["youtube", "video"].includes(currentScene.mediaType);
  const boardUrl = "../../만능칠판8/index.html#" + data.board;
  return (
    `<div class="lesson-heading">
      <h1>수업 리모컨</h1>
      <a class="board-link" href="${esc(boardUrl)}" target="_blank" rel="noopener">만능칠판8 열기 <span aria-hidden="true">↗</span></a>
    </div>` +
    session(s) +
    `<section class="scene-console" aria-label="수업 장면">
      ${!currentScene?.character && !(currentScene && s.cue?.scene === currentScene.id && s.cue.pose) ? '<span class="teacher-portrait"><img src="../../만능칠판8/assets/default-teacher.webp" alt="온라인교생쌤 기본 캐릭터"></span>' : ''}
      <div class="scene-context"><span class="scene-state">${stateLabel}</span><span>${currentScene ? (s.scene + 1) + " / " + sceneCount + " 장면" : "등록된 장면 " + sceneCount + "개"}</span></div>
      <h2>${esc(currentScene?.title || (sceneCount ? "시작할 장면을 선택하세요" : "등록된 장면이 없습니다"))}</h2>
      ${!sceneCount ? '<p>아래 ‘장면 만들기’에서 첫 장면을 추가하세요.</p>' : ''}
      ${sceneCount ? `<div class="scene-stepper">
        <button type="button" data-op="navigate" data-value="${s.scene - 1}" ${s.scene < 1 || s.active ? "disabled" : ""}><span aria-hidden="true">‹</span> 이전 장면</button>
        <button type="button" data-op="navigate" data-value="${nextIndex}" ${nextIndex >= sceneCount || s.active ? "disabled" : ""}>${currentScene ? "다음 장면" : "첫 장면 시작"} <span aria-hidden="true">›</span></button>
      </div>
      <details data-panel="scene-list" class="scene-list"><summary>장면 목록</summary><div class="scene-choices">${s.scenes.map((scene, i) =>
        `<button type="button" data-op="navigate" data-value="${i}" aria-current="${i === s.scene ? "step" : "false"}" ${s.active ? "disabled" : ""}><span>${i + 1}</span>${scene.optional ? "[선택] " : ""}${esc(scene.title)}</button>`
      ).join("")}</div></details>` : ""}
    </section>
    <section class="run-controls" aria-label="수업 제어">
      <button type="button" data-op="pause" aria-pressed="${s.paused}">${s.paused ? "수업 재개" : "교사 개입"}</button>
      <button type="button" data-op="curtain" aria-pressed="${s.curtain}">${s.curtain ? "학생 화면 열기" : "학생 깜깜이"}</button>
      <button type="button" data-op="endRun" ${!s.run || s.active ? "disabled" : ""}>수업 종료</button>
    </section>
    ` + studentQuestions(s) +
    btn("tab", "발표·동료평가 열기", "인정?") +
    `<details class="lesson-tools" data-panel="scene-edit"><summary>장면 만들기</summary><div class="scene-form">` +
    input("title", "장면 제목") +
    input("text", "자료·대사") +
    input("media", "학습자료 URL") +
    asset("media", "PC 자료 선택") +
    select(
      "mediaType",
      "자료 유형",
      ["image", "video", "pdf", "youtube"].map((id) => ({ id, name: id })),
    ) +
    input("startSec", "영상 시작 초", "number", 0) +
    input("endSec", "영상 종료 초 (0은 끝까지)", "number", 0) +
    input("character", "캐릭터 이미지 URL (비워 두면 기본 교생쌤)") +
    asset("character", "캐릭터 선택") +
    input("audio", "대사 음성 URL") +
    asset("audio", "음성 파일 선택") +
    input("x", "캐릭터 가로 위치 (%)", "number", 75) +
    input("y", "세로 위치 (%)", "number", 45) +
    input("size", "크기 (%)", "number", 22) +
    '<label><input id="optional" type="checkbox">선택 장면</label>' +
    btn("scene", "장면 저장") +
    btn("position", "현재 캐릭터 위치·크기 적용", "", !currentScene) +
    "</div></details>" +
    '<details class="lesson-tools" data-panel="package"><summary>수업 제작 · 패키지</summary><p>외부 제작용 프롬프트</p><blockquote>학년·교과·목표·수업 시간을 기준으로 장면 목록을 JSON으로 작성해 주세요. 각 장면에는 title, text, optional, media, mediaType, character, audio, cast를 넣으세요. cast에는 인물마다 name, role, line, poses(포즈 이미지 주소 배열), audio를 넣으세요. 기존 공통 음성과 새로 제작할 음성을 구분하고 교사가 검토할 발문·분기 조건을 제안하세요.</blockquote>' +
    btn("planExport", "장면 JSON 내보내기") +
    (decodeAccess(token)
      ? btn("library", "PC 폴더에서 장면 패키지 불러오기", "pack")
      : '<label>장면 패키지 가져오기<input type="file" id="planFile" accept=".json"></label>') +
    '</details><details class="lesson-tools" data-panel="media"><summary>캐릭터 · 영상 제어</summary><div class="media-controls">' +
    (s.scenes[s.scene]?.cast || [])
      .map((c, i) => btn("cue", c.name + " 호출", i))
      .join("") +
    btn("video", "영상 재생", "play", !hasVideo) +
    btn("video", "영상 정지", "pause", !hasVideo) +
    input("videoTime", "이동할 초", "number", 0) +
    btn("video", "구간 이동", "seek", !hasVideo) +
    "</div></details>"
  );
}
function studentQuestions(s) {
  return (
    '<details class="lesson-tools" data-panel="question"><summary>태블릿 발문</summary><div class="scene-form">' +
    input("question", "질문") +
    input("choices", "객관식 선택지 (|로 구분)") +
    input("correct", "정답") +
    btn("choice", "객관식 시작", "", !!s.active) +
    btn("text", "서술형 시작", "", !!s.active) +
    (decodeAccess(token)
      ? input("practiceUrl", "웹 실습 URL") + btn("practice", "실습 · 결과 이미지 제출", "", !!s.active) +
        btn("attachment", "파일 과제 열기", "", !!s.active)
      : "") +
    "</div></details>"
  );
}
function recognition(s) {
  return (
    "<h2>발표·동료평가</h2>" + session(s) +
    (!s.students.length ? '<p class="empty-action">연결된 학생이 없습니다. ' + btn("tab", "명단 관리", "관리") + "</p>" : "") +
    presenter(s) +
    "<section><h3>학급 평가</h3>" +
    btn(
      "selfAllowed",
      s.selfVote ? "학생 자기 호출 끄기" : "학생 자기 호출 허용",
    ) +
    input("budget", "학생별 스티커 수", "number", 3) +
    btn("sticker", "모둠 배분 시작", "", !!s.active) +
    btn("role", "선택한 학생 역할 평가", "", !!s.active || !s.roles[selected]) +
    btn("praise", "종례 칭찬 화면 열기", "", !!s.active) +
    "</section>" +
    s.praise
      .map(
        (x) =>
          "<article>" +
          esc(name(x.subject)) +
          " · " +
          esc(x.text) +
          " · 인정 " +
          Object.values(x.votes).filter((v) => v === "인정").length +
          " / 불인정 " +
          Object.values(x.votes).filter((v) => v === "불인정").length +
          " " +
          esc(x.result || "") +
          btn("praiseYes", "교사 인정", x.id) +
          btn("praiseNo", "교사 불인정", x.id) +
          "</article>",
      )
      .join("")
  );
}
function manage(s) {
  return (
    "<h2>수업 관리</h2><section>" +
    '<h3>리모컨 접속</h3><button type="button" data-page-qr>이 화면 접속 QR</button></section><section><h3>Firebase 수업 서버</h3><p><a href="../index.html?settings=server">연결 설정 및 안내</a></p></section><section>' +
    btn("roster", "이 브라우저의 기존 학급 명단·점수 가져오기", "", !!s.active) +
    (token?"<p>학생에게 본인의 링크만 전달하세요.</p>":"<p>이 기기의 수업 리모컨입니다. 학생 기기와 실시간 수업을 하려면 학급 홈에서 수업 서버를 연결하세요.</p>") +
    s.students.filter(x=>data.tokens[x.id])
      .map(
        (x) =>
          "<p>" +
          link("index.html#" + data.tokens[x.id], x.name + " 수업 화면") +
          "</p>",
      )
      .join("") +
    "</section><section><h3>1인 1역</h3>" +
    select("subject", "담당 학생", s.students) +
    input("roleTitle", "역할") +
    input("task", "수행 내용") +
    "<fieldset><legend>평가 권한</legend>" +
    s.students
      .map(
        (x) =>
          '<label><input type="checkbox" name="ev" value="' +
          esc(x.id) +
          '">' +
          esc(x.name) +
          "</label>",
      )
      .join("") +
    "</fieldset>" +
    btn("saveRole", "역할 저장") +
    input("at", "예약 시각", "datetime-local") +
    btn("schedule", "평가 예약") +
    (s.schedules || [])
      .filter((x) => !x.done)
      .map(
        (x) =>
          "<p>" +
          esc(name(x.subject)) +
          " " +
          esc(new Date(x.at).toLocaleString()) +
          btn("retrySchedule", "교사 실행", x.id) +
          "</p>",
      )
      .join("") +
    Object.entries(s.roles)
      .map(
        ([k, r]) =>
          "<p>" +
          esc(name(k)) +
          " · " +
          esc(r.title) +
          " · " +
          esc(r.task) +
          "</p>",
      )
      .join("") +
    "</section>"
  );
}
function rules(s) {
  const types = ["참여자", "대상자"].map((id) => ({ id, name: id }));
  return (
    "<details><summary>정산 기준 입력</summary><p>이번 활동의 기준과 지급량을 지정하세요. 지급 단위는 인정점수입니다.</p>" +
    select("basis", "분모", types) +
    input("minimum", "필요 인정 인원", "number") +
    input("reward", "발표 인정", "number") +
    input("unanimous", "만장일치", "number") +
    '<label><input type="checkbox" id="stack">만장일치와 기본 보상 합산</label>' +
    input("match", "청중 일치", "number") +
    input("miss", "불일치 감점량", "number") +
    input("silent", "미응답 감점량", "number") +
    btn("settle", "선택 발표 정산") +
    "<hr>" +
    select(
      "card",
      "칭찬 카드",
      s.praise.map((c) => ({ id: c.id, name: c.text })),
    ) +
    input("participation", "최소 참여 인원", "number") +
    input("cap", "불인정 상한 (%)", "number") +
    input("bonus", "일치 보너스", "number") +
    btn("praiseSettle", "선택 칭찬 정산") +
    "</details>"
  );
}
function summary(r) {
  const answers = Object.values(r.answers);
  if (r.kind === "sticker") {
    const counts = {};
    for (const a of answers)
      for (const [k, n] of Object.entries(a.value))
        counts[k] = (counts[k] || 0) + Number(n);
    return r.roster
      .map((x) => esc(x.name) + " " + (counts[x.id] || 0) + "개")
      .join(" · ");
  }
  if (r.kind === "role") {
    const values = answers.map((a) => a.value);
    let pairs = 0,
      same = 0;
    for (let i = 0; i < values.length; i++)
      for (let j = i + 1; j < values.length; j++) {
        pairs++;
        if (values[i] === values[j]) same++;
      }
    return (
      "평가자 쌍 일치 " +
      same +
      "/" +
      pairs +
      (r.result
        ? " · 교사와 일치 " +
          values.filter((v) => v === r.result).length +
          "/" +
          values.length
        : "")
    );
  }
  if (r.kind === "choice")
    return (
      "정답 " +
      answers.filter((a) => a.correct).length +
      " / 제출 " +
      answers.length
    );
  return "";
}
function csv(s, student) {
  const rows = [
    [
      "활동 ID",
      "장면",
      "학생 ID",
      "학생 이름",
      "기록 유형",
      "발문",
      "응답",
      "정답",
      "정오",
      "시각",
    ],
  ];
  for (const r of s.sessions) {
    for (const k of r.targets) {
      if (student && k !== student) continue;
      const a = r.answers[k];
      rows.push([
        r.activity,
        r.scene,
        k,
        r.roster.find((x) => x.id === k)?.name,
        r.kind,
        r.title,
        a?.value?.storage === "drive"
          ? a.value.name
          : r.kind === "practice" && a
            ? "이미지 제출"
            : typeof a?.value === "object"
              ? JSON.stringify(a.value)
              : (a?.value ?? "미응답"),
        r.correct,
        a?.correct ?? "",
        a?.at ? new Date(a.at).toISOString() : "",
      ]);
    }
  }
  for (const x of s.ledger) {
    if (student && x.student !== student) continue;
    rows.push([
      x.activity || x.session || x.card,
      x.scene,
      x.student,
      name(x.student),
      x.kind,
      x.reason,
      x.value,
      "",
      "",
      new Date(x.at).toISOString(),
    ]);
  }
  const q = (v) => {
    let t = String(v ?? "");
    if (/^[=+@-]/.test(t)) t = "'" + t;
    return '"' + t.replaceAll('"', '""') + '"';
  };
  return "\uFEFF" + rows.map((row) => row.map(q).join(",")).join("\r\n");
}
function download(name, body, type) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function records(s) {
  return (
    "<h2>학습 기록</h2>" + select("filterStudent", "CSV 대상", [
      { id: "", name: "학급 전체" },
      ...s.students,
    ]) +
    btn("csv", "학습 기록 CSV") +
    btn("export", "기록 JSON 내보내기") +
    s.sessions
      .slice()
      .reverse()
      .map(
        (r) =>
          "<article><b>" +
          esc(r.title) +
          "</b> · " +
          esc(r.result || "") +
          (r.recommendation
            ? " · 추천 장면 " +
              esc(s.scenes[r.recommendation.index]?.title) +
              " (" +
              r.recommendation.percent.toFixed(1) +
              "%)"
            : "") +
          " · " +
          (r.closed ? "마감" : "진행") +
          "<p>" +
          summary(r) +
          "</p><details><summary>응답·미응답</summary>" +
          r.targets
            .map(
              (k) =>
                "<p>" +
                esc(r.roster.find((x) => x.id === k)?.name || k) +
                " · " +
                esc(
                  r.answers[k]?.value?.storage === "drive"
                    ? r.answers[k].value.name
                    : r.kind === "practice" && r.answers[k]
                      ? "결과 이미지 제출됨"
                      : typeof r.answers[k]?.value === "object"
                        ? JSON.stringify(r.answers[k].value)
                        : (r.answers[k]?.value ?? "미응답"),
                ) +
                (r.answers[k]?.value?.fileId
                  ? btn(
                      r.answers[k].value.storage === "drive"
                        ? "driveView"
                        : "storedFile",
                      r.answers[k].value.storage === "drive"
                        ? "제출물 조회 · 다운로드"
                        : "결과 이미지 받기",
                      r.answers[k].value.fileId,
                    )
                  : "") +
                "</p>",
            )
            .join("") +
          "</details></article>",
      )
      .join("") +
    s.ledger
      .map(
        (x) =>
          "<p>" +
          esc(name(x.student) || "") +
          " · " +
          esc(x.kind) +
          " " +
          esc(x.value) +
          "</p>",
      )
      .join("") +
    "<section><h3>평가 결과 기록</h3>" +
    select(
      "closed",
      "마감 활동",
      s.sessions
        .filter((x) => x.closed)
        .map((x) => ({ id: x.id, name: x.title })),
    ) +
    select("recipient", "학생", s.students) +
    input("points", "인정점수", "number", 1) +
    btn("recognition", "체크표에 인정점수 기록") +
    btn("judge", "교사 최종 O", "O") +
    btn("judge", "교사 최종 X", "X") +
    input("threshold", "제출자 정답률 기준 (%)", "number", 70) +
    select(
      "high",
      "기준 이상 장면",
      s.scenes.map((x, i) => ({ id: i, name: x.title })),
    ) +
    select(
      "low",
      "기준 미달 장면",
      s.scenes.map((x, i) => ({ id: i, name: x.title })),
    ) +
    btn("recommend", "분기 추천 확인") +
    btn("approve", "추천 장면 승인") +
    rules(s) +
    "</section>"
  );
}
function growth(s) {
  return (
    "<h2>성장 보상</h2><section><h3>보상 지급</h3>" +
    select("recipient", "학생", s.students) +
    select(
      "type",
      "보상 유형",
      ["업적", "칭호", "아이템"].map((id) => ({ id, name: id })),
    ) +
    input("title", "이름") +
    select(
      "rarity",
      "희귀도",
      ["노말", "레어", "유니크", "레전더리"].map((id) => ({ id, name: id })),
    ) +
    btn("award", "교사 지급", "", !s.students.length) +
    "</section><h3>지급 내역</h3>" +
    (!s.awards.length ? "<p>지급한 보상이 없습니다.</p>" : "") +
    s.awards
      .map(
        (x) =>
          "<article>" +
          esc(name(x.student)) +
          " · " +
          esc(x.type) +
          " · " +
          esc(x.title) +
          " · " +
          esc(x.rarity) +
          "</article>",
      )
      .join("")
  );
}
function praise(s) {
  return (
    "<section><h3>우왕굳 ㅋㅋ</h3>" +
    select(
      "subject",
      "칭찬할 학생",
      s.peers.filter((x) => x.id !== actor),
    ) +
    input("praiseText", "모범 행동") +
    btn("writePraise", "게시") +
    "</section>" +
    s.praise
      .map(
        (c) =>
          "<article>" +
          esc(name(c.subject)) +
          " · " +
          esc(c.text) +
          " " +
          (c.result
            ? esc(c.result)
            : btn("yes", "인정", c.id) + btn("no", "불인정", c.id)) +
          " " +
          esc(c.mine || "") +
          "</article>",
      )
      .join("")
  );
}
function student(s) {
  const r = s.session;
  if (!r && s.curtain)
    return '<section class="curtain" aria-label="교사 안내 대기">교사 안내 대기</section>';
  if (!r)
    return (
      "<h2>" +
      esc(name(actor)) +
      "</h2><p>" +
      esc(s.run ? (s.paused ? "교사 개입 중" : s.scene?.title) : "수업 대기") +
      "</p>" +
      (s.selfVote ? btn("self", "내 발표 평가 시작") : "") +
      praise(s) +
      s.awards
        .map((x) => "<p>" + esc(x.title) + " · " + esc(x.rarity) + "</p>")
        .join("")
    );
  if (r.kind === "praise") return praise(s);
  if (r.submitted)
    return (
      "<h2>" +
      esc(r.title) +
      (decodeAccess(token)
        ? "</h2><p>수업 서버에 제출되었습니다.</p>"
        : "</h2><p>교실 PC에 제출되었습니다.</p>") +
      (r.correct === null ? "" : "<p>" + (r.correct ? "정답" : "오답") + "</p>")
    );
  if (r.until && Date.now() >= r.until)
    return "<h2>" + esc(r.title) + "</h2><p>응답 시간이 끝났습니다.</p>";
  let content = "";
  if (["practice", "attachment"].includes(r.kind))
    content = decodeAccess(token)
      ? (r.kind === "practice"
          ? link(r.url, "실습 열기") +
            '<label>결과 이미지<input type="file" id="capture" accept="image/png,image/jpeg"></label>'
          : '<label>과제 파일<input type="file" id="capture"></label>') +
        btn("capture", "교사 Drive에 제출")
      : "<p>파일 제출은 Firebase 학급 링크에서 열어 주세요.</p>";
  else if (r.kind === "text")
    content =
      '<textarea id="answer" aria-label="서술형 답안"></textarea>' +
      btn("answerText", "제출");
  else if (r.kind === "sticker") {
    const me = s.peers.find((x) => x.id === actor);
    content =
      "<p>배분 가능 " +
      r.budget +
      "개</p>" +
      s.peers
        .filter((x) => x.group === me.group && x.id !== actor)
        .map((x) => input("st-" + x.id, x.name, "number", 0))
        .join("") +
      btn("stickers", "배분 제출");
  } else
    content = (r.kind === "choice" ? r.choices : ["O", "X"])
      .map((x) => btn("answer", x, x))
      .join("");
  return "<section><h2>" + esc(r.title) + "</h2>" + content + "</section>";
}
async function draw() {
  const s = data.state;
  root.onclick = null;
  document.querySelector("#who").textContent = teacher()
    ? "교사 리모컨"
    : name(actor);
  if (teacher() && !nav.childElementCount) {
    nav.innerHTML = tabs.map((x) => btn("tab", x, x)).join("");
  } else if (!teacher()) {
    nav.replaceChildren();
  }
  for(const button of nav.querySelectorAll("button"))button.setAttribute("aria-current",String(button.dataset.value===tab));
  if (!teacher()) {
    root.innerHTML = student(s) + '<details class="qr-options"><summary>다른 기기에서 열기</summary><button type="button" data-page-qr>이 화면 접속 QR</button></details>';
    return;
  }
  if (tab === "체크판") {
    await checks(root, esc, s.ledger);
    return;
  }
  const openPanels = [...root.querySelectorAll("details[data-panel][open]")].map(panel => panel.dataset.panel);
  root.innerHTML = (
    {
      수업: lesson,
      점수판: score,
      "인정?": recognition,
      성장: growth,
      기록: records,
      관리: manage,
    }[tab] || lesson
  )(s);
  for (const panel of root.querySelectorAll("details[data-panel]")) {
    panel.open = openPanels.includes(panel.dataset.panel);
  }
}
async function refresh(force = false) {
  const next = await api("state");
  if(next.actor==="teacher"){await requireTeacher();if(token)rememberTeacherRoom(token);}
  else document.querySelector("header a").hidden=true;
  const signature = JSON.stringify(next),
    current = next.state.session?.id || "";
  if (!force && signature === latest) return;
  if (
    !force &&
    current === studentScreen &&
    ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)
  )
    return;
  data = next;
  actor = data.actor;
  latest = signature;
  studentScreen = current;
  if (!tab) tab = "수업";
  await draw();
}
document.addEventListener("change", async (e) => {
  if (e.target.id === "planFile" && e.target.files?.length) {
    try {
      const pack = JSON.parse(await e.target.files[0].text());
      await post("lessonImport", { scenes: pack.scenes });
      await refresh(true);
    } catch (err) {
      status.textContent = err.message;
    }
    return;
  }
  const field = e.target.dataset.asset;
  if (!field || !e.target.files?.length) return;
  const file = e.target.files[0];
  try {
    const r = await fetch(serviceUrl(token, "media"), {
      method: "POST",
      headers: { Authorization: "Bearer " + token, "Content-Type": file.type },
      body: file,
    });
    const j = await r.json();
    if (!r.ok) throw Error(j.error);
    document.getElementById(field).value = j.url;
    if (field === "media")
      document.querySelector("#mediaType").value =
        file.type === "application/pdf"
          ? "pdf"
          : file.type.startsWith("video")
            ? "video"
            : "image";
    status.textContent = "파일 저장소에 자료 저장됨";
  } catch (err) {
    status.textContent = err.message;
  }
});
document.addEventListener("click", async (e) => {
  const el = e.target.closest("[data-op]");
  if (!el || busy) return;
  busy = true;
  const op = el.dataset.op,
    v = el.dataset.value,
    s = data.state;
  status.textContent = "";
  try {
    if (op === "tab") tab = v;
    else if (op === "roster") {
      const source = await roster();
      await post(op, source);
      sessionStorage.setItem("score-source", "1");
    } else if (op === "pick" || op === "random") {
      selected =
        op === "pick"
          ? v
          : s.students[Math.floor(Math.random() * s.students.length)]?.id;
      activity = crypto.randomUUID();
    } else if (op === "scene")
      await post(op, {
        ...Object.fromEntries(
          [
            "title",
            "text",
            "media",
            "mediaType",
            "startSec",
            "endSec",
            "audio",
            "character",
            "x",
            "y",
            "size",
          ].map((k) => [k, val(k)]),
        ),
        optional: document.querySelector("#optional").checked,
      });
    else if (op === "position")
      await post("character", {
        id: s.scenes[s.scene]?.id,
        x: val("x"),
        y: val("y"),
        size: val("size"),
      });
    else if (op === "cue")
      await post("characterCue", { scene: s.scenes[s.scene]?.id, index: v });
    else if (op === "planExport")
      download(
        "수업장면.json",
        JSON.stringify({ version: 1, scenes: s.scenes }, null, 2),
        "application/json",
      );
    else if (op === "video")
      await post(op, { command: v, time: val("videoTime") });
    else if (op === "curtain") await post(op, { value: !s.curtain });
    else if (op === "navigate") await post(op, { index: v });
    else if (op === "pause") await post(op, { value: !s.paused });
    else if (op === "oral")
      await post(op, { subject: selected, value: v, activity });
    else if (
      [
        "presentation",
        "choice",
        "text",
        "role",
        "sticker",
        "praise",
        "practice",
        "attachment",
      ].includes(op)
    )
      await post("start", {
        kind: op,
        activity: op === "presentation" ? activity : crypto.randomUUID(),
        subject: ["role", "presentation"].includes(op) ? selected : null,
        title:
          op === "presentation"
            ? val("prompt")
            : val("question") ||
              {
                attachment: "파일 과제",
                role: "역할 평가",
                sticker: "모둠 기여도",
                praise: "종례 칭찬",
              }[op] ||
              "",
        seconds: op === "presentation" ? val("seconds") : 0,
        decision: v,
        budget: val("budget"),
        choices: val("choices").split("|"),
        correct: val("correct"),
        url: val("practiceUrl"),
      });
    else if (op === "library") {
      const item = await chooseLibraryFile(api, v);
      if (!item) return;
      if (!item.imported) {
        document.getElementById(v).value = item.url;
        if (v === "media")
          document.getElementById("mediaType").value =
            item.type === "application/pdf"
              ? "pdf"
              : item.type.startsWith("video/")
                ? "video"
                : "image";
        status.textContent =
          "PC 자료를 선택했습니다. 장면 저장을 눌러 적용하세요.";
        return;
      }
    } else if (op === "driveView") {
      showDriveFile(await api("drive/links/" + encodeURIComponent(v)));
      return;
    } else if (op === "storedFile") {
      const response = await fetch(
        serviceUrl(token, "files/" + encodeURIComponent(v)),
        { headers: { Authorization: "Bearer " + token } },
      );
      if (!response.ok) throw Error("파일 저장소에 연결할 수 없습니다.");
      const blob = await response.blob();
      download(
        "실습결과-" + v + (blob.type === "image/jpeg" ? ".jpg" : ".png"),
        blob,
        blob.type,
      );
    } else if (op === "capture") {
      const file = document.querySelector("#capture")?.files[0];
      if (!file) throw Error("제출할 파일을 선택하세요.");
      await uploadSubmission(
        api,
        file,
        s.session.id,
        actor,
        (message) => (status.textContent = message),
      );
    } else if (op === "schedule")
      await post("roleSchedule", {
        subject: val("subject"),
        at: new Date(val("at")).getTime(),
      });
    else if (op === "retrySchedule") await post(op, { id: v });
    else if (op === "recommend")
      await post(op, {
        session: val("closed"),
        threshold: val("threshold"),
        high: val("high"),
        low: val("low"),
      });
    else if (op === "approve") await post(op, { session: val("closed") });
    else if (op === "saveRole")
      await post("role", {
        student: val("subject"),
        title: val("roleTitle"),
        task: val("task"),
        evaluators: [...document.querySelectorAll("[name=ev]:checked")].map(
          (x) => x.value,
        ),
      });
    else if (op === "selfAllowed") await post(op, { value: !s.selfVote });
    else if (["settle", "praiseSettle"].includes(op)) {
      const keys =
        op === "settle"
          ? ["minimum", "reward", "unanimous", "match", "miss", "silent"]
          : ["minimum", "participation", "cap", "bonus"];
      if (keys.some((k) => val(k) === ""))
        throw Error("모든 정산 기준을 직접 입력하세요.");
      await post(op, {
        session: val("closed"),
        card: val("card"),
        basis: val("basis"),
        stack: document.querySelector("#stack").checked,
        ...Object.fromEntries(keys.map((k) => [k, val(k)])),
      });
    } else if (op === "recognition")
      await post(op, {
        session: val("closed"),
        student: val("recipient"),
        value: val("points"),
      });
    else if (op === "judge")
      await post(op, { session: val("closed"), value: v });
    else if (op === "award")
      await post(
        op,
        Object.fromEntries(
          ["type", "rarity", "title"]
            .map((k) => [k, val(k)])
            .concat([["student", val("recipient")]]),
        ),
      );
    else if (op === "self") await post("selfPresentation", {});
    else if (op === "writePraise")
      await post("praise", {
        subject: val("subject"),
        text: val("praiseText"),
      });
    else if (op === "yes" || op === "no")
      await post("react", { card: v, value: op === "yes" ? "인정" : "불인정" });
    else if (op === "praiseYes" || op === "praiseNo")
      await post("praiseJudge", {
        card: v,
        value: op === "praiseYes" ? "인정" : "불인정",
      });
    else if (["answer", "answerText", "stickers"].includes(op))
      await post("answer", {
        session: s.session.id,
        value:
          op === "answer"
            ? v
            : op === "answerText"
              ? val("answer")
              : Object.fromEntries(
                  [...root.querySelectorAll('[id^="st-"]')].map((x) => [
                    x.id.slice(3),
                    Number(x.value),
                  ]),
                ),
      });
    else if (op === "csv")
      download(
        "학습기록.csv",
        csv(s, val("filterStudent")),
        "text/csv;charset=utf-8",
      );
    else if (op === "export") {
      const url = URL.createObjectURL(
        new Blob(
          [
            JSON.stringify(
              {
                sessions: s.sessions,
                ledger: s.ledger,
                praise: s.praise,
                awards: s.awards,
              },
              null,
              2,
            ),
          ],
          { type: "application/json" },
        ),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = "학급-활동기록.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } else await post(op, {});
    await refresh(true);
    status.textContent = "반영됨";
  } catch (err) {
    status.textContent = err.message;
  } finally {
    busy = false;
  }
});
let syncing = false;
setInterval(async () => {
  if (
    syncing ||
    !teacher() ||
    !data ||
    sessionStorage.getItem("score-source") !== "1"
  )
    return;
  syncing = true;
  try {
    const r = await roster();
    if (
      r.eggs !== data.state.eggs ||
      JSON.stringify(r.groups) !== JSON.stringify(data.state.groups)
    )
      await post("scores", { groups: r.groups, eggs: r.eggs });
  } catch (e) {
    status.textContent = e.message;
  } finally {
    syncing = false;
  }
}, 2500);
if(!token)await requireTeacher();
  refresh(true).catch(
    () =>
      (status.textContent =
        "학급 전용 Firebase 접속 링크를 여세요. 학생 링크는 교사의 관리 화면에서 발급합니다. 로컬 시험 환경에서는 터미널의 주소를 사용하세요."),
  );
setInterval(() => {
  if (!busy) refresh().catch((e) => (status.textContent = e.message));
}, 1500);

window.addEventListener("storage",e=>{if(!token && e.key==="classrevolution.teacher.room" && teacherRoom())location.reload();});
