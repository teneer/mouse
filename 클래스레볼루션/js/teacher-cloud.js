import { enterTeacher, logoutAccess } from "./teacher-access.mjs";
import { scoreSummary } from "../통합/score-summary.mjs";
import { doc, getDocFromServer, runTransaction, onSnapshot, Bytes } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";

export const logout = logoutAccess;

async function setTeacherQr(db, user) {
  const qrButton = document.querySelector('#settings-dialog [data-page-qr]');
  if (!qrButton) return;
  const mobile = new URL('../mobile.html', import.meta.url);
  const url = location.pathname === mobile.pathname ? mobile : new URL('../index.html', import.meta.url);
  const classroom = new URLSearchParams(location.search).get('classroom');
  if (classroom === '1' || classroom === '0') url.searchParams.set('classroom', classroom);
  qrButton.dataset.pageQrUrl = url.href;
  if (user.isAnonymous) {
    try {
      const grant = await getDocFromServer(doc(db, 'teacherSessions', user.uid));
      const key = grant.data()?.key;
      if (/^[0-9a-f]{64}$/.test(key)) {
        url.hash = 'dev=' + key;
        qrButton.textContent = '개발용 교사 접속 QR';
      }
    } catch {
      qrButton.textContent = '교사 로그인 화면 QR';
    }
  } else if (user.email) {
    url.hash = new URLSearchParams({teacher:user.email}).toString();
  }
  qrButton.dataset.pageQrUrl = url.href;
}

export async function openTeacherStore() {
  const {database: db, user} = await enterTeacher();
  void setTeacherQr(db, user);
  const head = doc(db, "teacherClasses", "main");
  const piece = i => doc(head, "parts", String(i));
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
