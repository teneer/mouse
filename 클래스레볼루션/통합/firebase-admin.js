import {teacherRoom,rememberTeacherRoom} from "./teacher-session.mjs";
import { decodeAccess, serviceUrl } from "./runtime-url.mjs";
const form = document.querySelector("#connect");
const input = document.querySelector("#access");
const feedback = document.querySelector("#feedback");
const details = document.querySelector("#details");
const enter = document.querySelector("#enter");
const clear = document.querySelector("#clear");
const stored = () => teacherRoom() || sessionStorage.getItem("class-access") || "";
let generation = 0;
let verified = "";
const byId = (id) => document.getElementById(id);
function draftKey(key) {
  const { project, room } = decodeAccess(key);
  return "drive-setup:" + project + ":" + room;
}
byId("copy-script").onclick = async () => {
  const key = verified,
    attempt = generation;
  if (!key) return;
  try {
    const response = await fetch(new URL("../운영/Drive제출.gs",import.meta.url), { cache: "no-store" });
    if (!response.ok) throw Error("스크립트를 불러오지 못했습니다.");
    const template = await response.text();
    if (
      !template.includes('const setupKey = "";') ||
      !template.includes('const setupFolder = "";')
    )
      throw Error("새로고침 후 다시 시도하세요.");
    if (attempt !== generation) return;
    const id = draftKey(key),
      secret =
        sessionStorage.getItem(id) ||
        Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
          n.toString(16).padStart(2, "0"),
        ).join("");
    sessionStorage.setItem(id, secret);
    const script = template
      .replace(
        'const setupKey = "";',
        "const setupKey = " + JSON.stringify(secret) + ";",
      )
      .replace(
        'const setupFolder = "";',
        "const setupFolder = " +
          JSON.stringify("클래스레볼루션 제출 · " + decodeAccess(key).room) +
          ";",
      );
    try {
      await navigator.clipboard.writeText(script);
      if (attempt === generation)
        byId("drive-status").textContent =
          "복사했습니다. 교사 계정의 비공개 Apps Script 편집기에 붙여넣으세요.";
    } catch {
      if (attempt !== generation) return;
      const box = byId("script-text");
      box.hidden = false;
      box.value = script;
      box.select();
      byId("drive-status").textContent =
        "선택된 코드를 복사해 교사 계정의 편집기에 붙여넣으세요.";
    }
  } catch (err) {
    if (attempt === generation) byId("drive-status").textContent = err.message;
  }
};
function resetDrive() {
  byId("script-text").hidden = true;
  byId("script-text").value = "";
  verified = "";
  byId("drive-fields").disabled = true;
  byId("drive-form").reset();
  byId("drive-status").textContent = "";
}
async function driveRequest(key, body) {
  const res = await fetch(serviceUrl(key, "settings/drive"), {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + key,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(40000),
  });
  if (res.status === 404)
    throw Error("수업 서버를 최신 버전으로 배포한 뒤 Drive를 연결하세요.");
  const result = await res.json();
  if (!res.ok) throw Error(result.error || "Drive 연결 확인 실패");
  return result;
}
function driveMessage(result) {
  return result.configured
    ? "연결된 Drive 폴더 · " + (result.folder || "기존 서버 설정")
    : "이 학급에 연결된 Drive가 없습니다.";
}
byId("project-connect").onsubmit = (e) => {
  e.preventDefault();
  let project = byId("project").value.trim();
  try {
    if (project.startsWith("{")) project = JSON.parse(project).projectId;
  } catch {
    feedback.textContent = "Firebase 설정 JSON을 확인하세요.";
    return;
  }
  verify(
    [
      "FB1",
      project,
      "asia-northeast3",
      byId("room").value.trim(),
      byId("teacher-key").value.trim(),
    ].join("."),
  );
};
byId("drive-form").onsubmit = async (e) => {
  e.preventDefault();
  const key = verified,
    attempt = generation;
  if (!key) return;
  byId("drive-fields").disabled = true;
  byId("drive-status").textContent = "Drive 폴더를 확인하고 있습니다…";
  try {
    const secret =
      byId("drive-key").value.trim() || sessionStorage.getItem(draftKey(key));
    if (!secret)
      throw Error(
        "먼저 학급용 스크립트를 복사하세요. 기존 배포는 연결 키를 입력하세요.",
      );
    const result = await driveRequest(key, {
      url: byId("drive-url").value.trim(),
      key: secret,
    });
    if (attempt !== generation) return;
    sessionStorage.removeItem(draftKey(key));
    byId("script-text").hidden = true;
    byId("script-text").value = "";
    byId("drive-form").reset();
    byId("drive-status").textContent = driveMessage(result);
  } catch (error) {
    if (attempt === generation)
      byId("drive-status").textContent = error.message;
  } finally {
    if (attempt === generation) byId("drive-fields").disabled = false;
  }
};
function parse(value) {
  const raw = value.trim();
  let key = raw;
  if (!raw.startsWith("FB1.")) {
    try {
      key = new URL(raw).hash.slice(1);
    } catch {
      key = "";
    }
  }
  if (!decodeAccess(key))
    throw Error(
      "교사용 학급 링크 또는 FB1.으로 시작하는 접속 코드를 입력하세요.",
    );
  return key;
}
async function verify(value) {
  const attempt = ++generation;
  resetDrive();
  enter.hidden = true;
  details.textContent = "";
  try {
    const key = parse(value),
      access = decodeAccess(key);
    feedback.textContent = "Firebase 수업 서버를 확인하는 중입니다…";
    const response = await fetch(serviceUrl(key, "state"), {
      headers: { Authorization: "Bearer " + key },
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok)
      throw Error(
        response.status === 403
          ? "학급 키가 거부됐습니다. 프로젝트 관리자가 발급한 교사용 링크를 확인하세요."
          : response.status === 404
            ? "수업 함수를 찾을 수 없습니다. 프로젝트와 함수 배포를 확인하세요."
            : "Firebase 수업 서버가 응답하지 않았습니다. 잠시 후 다시 시도하세요.",
      );
    const data = await response.json();
    if (data.actor !== "teacher")
      throw Error(
        "교사용 링크가 필요합니다. 학생·칠판 링크로는 관리할 수 없습니다.",
      );
    if (attempt !== generation) return;
    sessionStorage.setItem("class-access", key);rememberTeacherRoom(key);
    input.value = "";
    details.textContent =
      "프로젝트 " +
      access.project +
      " · 학급 " +
      access.room +
      " · 리전 " +
      access.region;
    feedback.textContent = "Firebase 연결 및 교사 권한을 확인했습니다.";
    clear.hidden = false;
    enter.hidden = false;
    byId("teacher-key").value = "";
    verified = key;
    try {
      const result = await driveRequest(key);
      if (attempt === generation)
        byId("drive-status").textContent = driveMessage(result);
    } catch (err) {
      if (attempt === generation)
        byId("drive-status").textContent = err.message;
    } finally {
      if (attempt === generation) byId("drive-fields").disabled = false;
    }
  } catch (error) {
    if (attempt !== generation) return;
    feedback.textContent = [
      "TypeError",
      "TimeoutError",
      "AbortError",
      "SyntaxError",
    ].includes(error.name)
      ? "서버를 확인할 수 없습니다. 인터넷 연결과 Firebase 함수 배포 상태를 확인하세요."
      : error.message;
  }
}
form.addEventListener("submit", (e) => {
  e.preventDefault();
  verify(input.value);
});
clear.addEventListener("click", () => {
  generation++;
  if (verified) sessionStorage.removeItem(draftKey(verified));
  resetDrive();
  byId("teacher-key").value = "";
  sessionStorage.removeItem("class-access");rememberTeacherRoom("");
  sessionStorage.removeItem("score-source");
  details.textContent = "";
  input.value = "";
  clear.hidden = true;
  enter.hidden = true;
  feedback.textContent = "이 탭의 연결을 해제했습니다.";
});
if (stored().startsWith("FB1.")) {
  clear.hidden = false;
  verify(stored());
} else feedback.textContent = "연결할 Firebase 학급을 선택하세요.";
