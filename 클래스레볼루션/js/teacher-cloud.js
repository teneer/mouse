import {app,db} from "../통합/spark-project.mjs";
import {scoreSummary} from "../통합/score-summary.mjs";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import {
  doc,
  getDocFromServer,
  runTransaction,
  onSnapshot,
  Bytes,
} from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

const auth = getAuth(app);

export const logout = () => signOut(auth);
function login() {
  return new Promise((resolve, reject) => {
    const dialog = document.createElement("dialog");
    dialog.className="cr-login";
    dialog.setAttribute("aria-label","Firebase 교사 로그인");
    dialog.innerHTML =
      '<div class="cr-brand-band"><span class="cr-sprout" aria-hidden="true"></span>클래스레볼루션</div><form><h2>Firebase 교사 로그인</h2><label>이메일 <input type="email" autocomplete="username" required></label><label>비밀번호 <input type="password" autocomplete="current-password" required></label><p role="status"></p><button class="cr-primary">로그인</button><button class="cr-secondary" type="button">비밀번호 설정 메일 받기</button><details class="qr-options"><summary>다른 기기에서 열기</summary><button type="button" data-page-qr>이 화면 접속 QR</button></details></form>';
    document.body.append(dialog);
    dialog.showModal();
    const [email, password] = dialog.querySelectorAll("input"),
      status = dialog.querySelector("p");
    const unsubscribe = onAuthStateChanged(auth, user => {
      if (user) {
        unsubscribe();
        dialog.close();
        dialog.remove();
        resolve();
      }
    });
    dialog.oncancel = () => {
      unsubscribe();
      dialog.remove();
      reject(Error("로그인이 취소되었습니다."));
    };
    dialog.querySelector("form").onsubmit = async (e) => {
      e.preventDefault();
      try {
        await signInWithEmailAndPassword(
          auth,
          email.value.trim(),
          password.value,
        );
      } catch {
        status.textContent = "교사 이메일과 비밀번호를 확인하세요.";
      }
    };
    dialog.querySelector("[type=button]").onclick = async () => {
      if (!email.reportValidity()) return;
      try {
        await sendPasswordResetEmail(auth, email.value.trim());
        status.textContent =
          "등록된 교사 계정이면 비밀번호 설정 메일이 발송됩니다.";
      } catch {
        status.textContent = "메일 발송 요청을 처리하지 못했습니다.";
      }
    };
  });
}
export async function openTeacherStore() {
  await auth.authStateReady();
  if (!auth.currentUser) await login();
  const member = await getDocFromServer(
    doc(db, "teacherAccess", auth.currentUser.uid),
  );
  if (!member.exists()) {
    await logout();
    throw Error("등록된 교사 계정으로 로그인하세요.");
  }
  const head = doc(db, "teacherClasses", member.data().room),
    piece = (i) => doc(head, "parts", String(i));
  let boardKey;
  async function read() {
    return runTransaction(db, async (tx) => {
      const meta = (await tx.get(head)).data();
      if (!meta) return null;
      boardKey=meta.boardKey;
      const parts = await Promise.all(
        Array.from({ length: meta.count }, (_, i) => tx.get(piece(i))),
      );
      const decoder = new TextDecoder();
      const json =
        parts
          .map((p) =>
            decoder.decode(p.data().bytes.toUint8Array(), { stream: true }),
          )
          .join("") + decoder.decode();
      return { version: meta.version, state: JSON.parse(json) };
    });
  }
  async function save(state, version) {
    const payload = { ...state };
    delete payload.cloudConfig;
    const json = JSON.stringify(payload);
    if (/"data:[^"]{0,120};base64,/i.test(json))
      throw Error(
        "첨부 파일이 포함되어 있습니다. 기존 파일을 Drive로 이관한 뒤 동기화하세요.",
      );
    const bytes = new TextEncoder().encode(json),
      size = 256 * 1024,
      count = Math.ceil(bytes.length / size);
    if (bytes.length > 6 * 1024 * 1024)
      throw Error("학급 운영 자료가 6 MiB를 넘습니다.");
    return runTransaction(db, async (tx) => {
      const old = (await tx.get(head)).data();
      if ((old?.version || 0) !== version)
        throw Error(
          "다른 기기가 학급을 수정했습니다. 최신 내용을 확인하고 다시 시도하세요.",
        );
      for (let i = 0; i < count; i++)
        tx.set(piece(i), {
          bytes: Bytes.fromUint8Array(bytes.subarray(i * size, (i + 1) * size)),
        });
      for (let i = count; i < (old?.count || 0); i++) tx.delete(piece(i));
      const key=old?.boardKey || crypto.randomUUID();
      const scores=scoreSummary(state),signature=JSON.stringify(scores);
      if(!old?.boardKey || old.scoreSignature!==signature)
        tx.set(doc(db,"boardScores",key),{room:head.id,...scores});
      tx.set(head, { count, version: version + 1,boardKey:key,scoreSignature:signature });
      boardKey=key;
      return version + 1;
    });
  }
  return {
    get boardKey(){return boardKey;},
    read,
    save,
    listen: (receive, error) =>
      onSnapshot(
        head,
        (snap) => {
          if (!snap.metadata.hasPendingWrites)
            receive(snap.data()?.version || 0);
        },
        error,
      ),
  };
}
