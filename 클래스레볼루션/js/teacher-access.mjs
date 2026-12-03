import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInAnonymously, signInWithPopup, signOut } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js";
import { doc, getDocFromServer, getFirestore, onSnapshot, setDoc } from "https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js";
import { app, db } from "../통합/spark-project.mjs";

const auth = getAuth(app);
const devName = 'classroom-development';
const devApp = getApps().find(item => item.name === devName) || initializeApp(app.options, devName);
const devAuth = getAuth(devApp);
const devDb = getFirestore(devApp, 'classroom-runtime');
const mainUrl = new URL('../index.html', import.meta.url);
let entry;
let signingOut = false;

async function allowed(database) {
  try {
    await getDocFromServer(doc(database, 'teacherClasses', 'main'));
    return true; // A new classroom can have a grant before its first data record.
  } catch (error) {
    if (error.code === 'permission-denied') return false;
    throw error;
  }
}

function googleGate(message, hintedEmail) {
  return new Promise(resolve => {
    const dialog = document.createElement('dialog');
    dialog.className = 'cr-login';
    dialog.setAttribute('aria-label', '교사 접속');
    dialog.innerHTML = '<div class="cr-brand-band"><span class="cr-sprout" aria-hidden="true"></span>클래스레볼루션</div><form><h2>교사 접속</h2><p>관리자가 지정한 Google 계정으로 들어오세요. 개발 중에는 관리자가 공유한 전용 링크를 사용할 수 있습니다.</p><button type="button" class="cr-primary">Google로 로그인</button><p role="status"></p><a class="cr-secondary">최고관리자 페이지</a></form>';
    if (document.querySelector('script[data-qr-label]')) {
      dialog.querySelector('form').insertAdjacentHTML('beforeend', '<details class="qr-options"><summary>다른 기기에서 열기</summary><button type="button" data-page-qr>이 화면 접속 QR</button></details>');
    }
    dialog.querySelector('a').href = new URL('../admin.html', import.meta.url);
    const status = dialog.querySelector('[role=status]');
    status.textContent = message;
    const button = dialog.querySelector('.cr-primary');
    dialog.oncancel = e => e.preventDefault();
    document.body.append(dialog);
    dialog.showModal();
    let finished = false;
    async function check(user, database) {
      if (!user || finished) return;
      try {
        if (hintedEmail && (database !== db || user.email?.toLowerCase() !== hintedEmail)) {
          status.textContent = '교사용 주소에 지정된 Google 계정을 선택하세요.';
          return;
        }
        if (database === db && (await user.getIdTokenResult()).signInProvider !== 'google.com') return;
        if (!await allowed(database)) {
          if (database === db) status.textContent = '등록된 교사 계정을 선택하세요. 교사 등록은 최고관리자에게 요청하세요.';
          return;
        }
        if (finished) return;
        finished = true;
        stopGoogle(); stopDev();
        dialog.close(); dialog.remove();
        resolve({database, user});
      } catch { status.textContent = '학급 서버에 연결할 수 없습니다. 네트워크를 확인하고 다시 시도하세요.'; }
    }
    const stopGoogle = onAuthStateChanged(auth, user => check(user, db));
    const stopDev = onAuthStateChanged(devAuth, user => check(user, devDb));
    const storageChange = e => {
      if (e.key === 'classrevolution.teacher.grant-updated' && e.newValue) check(devAuth.currentUser, devDb);
    };
    window.addEventListener('storage', storageChange);
    dialog.addEventListener('close', () => window.removeEventListener('storage', storageChange), {once:true});
    button.onclick = async () => {
      button.disabled = true;
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters(hintedEmail ? {login_hint:hintedEmail} : {prompt:'select_account'});
      try {
        const result = await signInWithPopup(auth, provider);
        await check(result.user, db);
      } catch(error) {
        status.textContent = error.code === 'auth/popup-closed-by-user' ? '계정 선택이 취소되었습니다.' :
          error.code === 'auth/popup-blocked' ? '팝업을 허용하고 다시 눌러 주세요.' : 'Google 로그인에 실패했습니다. 계정과 네트워크를 확인해 주세요.';
      } finally { button.disabled = false; }
    };
  });
}

async function enter() {
  await Promise.all([auth.authStateReady(), devAuth.authStateReady()]);
  const url = new URL(location.href);
  const fragment = new URLSearchParams(url.hash.slice(1));
  const hint = fragment.get('teacher')?.trim().toLowerCase() || '';
  const hintedEmail = /^[^\s@]+@[^\s@]+$/.test(hint) ? hint : '';
  let message = '';
  const teacherHomes = [mainUrl.pathname, new URL('.', mainUrl).pathname, new URL('mobile.html', mainUrl).pathname];
  if (teacherHomes.includes(url.pathname) && fragment.has('dev')) {
    const key = fragment.get('dev');
    url.hash = ''; history.replaceState(history.state, '', url);
    try {
      if (!/^[a-f0-9]{64}$/.test(key)) throw Error('invalid link');
      const user = devAuth.currentUser || (await signInAnonymously(devAuth)).user;
      await setDoc(doc(devDb, 'teacherSessions', user.uid), {room:'main', key});
      if (await allowed(devDb)) {
        localStorage.setItem('classrevolution.teacher.grant-updated', crypto.randomUUID());
        return {database:devDb, user};
      }
    } catch (error) {
      message = error.code === 'unavailable' || error.code === 'auth/network-request-failed'
        ? '연결을 확인한 뒤 원래의 개발 링크를 다시 여세요.'
        : '개발 링크가 만료되었거나 로그인이 필요한 학급입니다. 관리자에게 새 링크를 요청하세요.';
    }
  }
  const user = auth.currentUser;
  if (user && (!hintedEmail || user.email?.toLowerCase() === hintedEmail) &&
      (await user.getIdTokenResult()).signInProvider === 'google.com' && await allowed(db)) return {database:db, user};
  if (!hintedEmail && devAuth.currentUser && await allowed(devDb)) return {database:devDb, user:devAuth.currentUser};
  return googleGate(message, hintedEmail);
}

export function enterTeacher() {
  if (!entry) entry = enter().then(access => {
    const activeAuth = access.database === db ? auth : devAuth;
    let locking = false;
    const lock = () => {
      if (signingOut || locking) return;
      locking = true;
      localStorage.removeItem('classrevolution.teacher.signed-in');
      localStorage.removeItem('classrevolution.teacher.room');
      sessionStorage.removeItem('class-access');
      location.reload();
    };
    onAuthStateChanged(activeAuth, user => { if (user?.uid !== access.user.uid) lock(); });
    onSnapshot(doc(access.database,'teacherClasses','main'), () => {}, error => {
      if (error.code === 'permission-denied') lock();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) allowed(access.database).then(ok => {if (!ok) lock();}).catch(()=>{});
    });
    return access;
  }).catch(error => {entry = undefined;throw error;});
  return entry;
}

export async function logoutAccess() {
  signingOut = true;
  try {
    await Promise.all([signOut(auth), signOut(devAuth)]);
  } catch (error) {
    signingOut = false;
    throw error;
  }
}
