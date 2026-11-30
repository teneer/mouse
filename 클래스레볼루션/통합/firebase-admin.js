import { decodeAccess, serviceUrl } from "./runtime-url.mjs";
const form = document.querySelector("#connect");
const input = document.querySelector("#access");
const feedback = document.querySelector("#feedback");
const details = document.querySelector("#details");
const enter = document.querySelector("#enter");
const clear = document.querySelector("#clear");
const stored = () => sessionStorage.getItem("class-access") || "";
let generation = 0;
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
    sessionStorage.setItem("class-access", key);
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
  sessionStorage.removeItem("class-access");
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
