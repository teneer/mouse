import { app, db } from '../통합/spark-project.mjs';
import { getAuth, GoogleAuthProvider, onIdTokenChanged, signInWithPopup, signOut } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, runTransaction, setDoc } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';

const adminEmail = 'dongcheones@gmail.com';
const room = 'main';
const auth = getAuth(app);
const settings = doc(db, 'adminSettings', 'access');
const teachers = collection(db, 'teacherEmails');
const $ = id => document.getElementById(id);
let epoch = 0;
let policy = null;
let busy = false;

function feedback(text) {
  $('status').textContent = text;
}

function explain(error) {
  switch (error.code) {
    case 'auth/popup-blocked': return 'Google 로그인 창이 차단되었습니다. 팝업을 허용한 뒤 다시 시도하세요.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request': return 'Google 로그인을 취소했습니다.';
    case 'auth/unauthorized-domain': return '이 사이트 주소가 Firebase의 승인된 로그인 도메인에 등록되어 있는지 확인하세요.';
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found': return 'Firebase Authentication에서 Google 로그인 제공업체 설정을 확인하세요.';
    case 'auth/account-exists-with-different-credential': return '이 이메일에 다른 로그인 방법이 연결돼 있습니다. Firebase Authentication에서 계정 연결 상태를 확인하세요.';
    case 'permission-denied': return '서버가 최고관리자 접근을 허용하지 않았습니다. Google 계정과 서버 권한 설정을 확인하세요.';
    case 'auth/network-request-failed':
    case 'unavailable': return '서버와 연결할 수 없습니다. 인터넷 연결을 확인한 뒤 다시 시도하세요.';
    default: return error.code ? '작업을 완료하지 못했습니다. 오류 코드 ' + error.code : error.message;
  }
}

function clearPrivateView() {
  policy = null;
  $('management').hidden = true;
  $('teacher-list').replaceChildren();
  $('teacher-email').value = '';
  $('open-link').removeAttribute('href');
  $('link-panel').hidden = true;
  $('manual-copy').value = '';
  $('manual-copy').hidden = true;
}

function renderMode() {
  const development = policy?.requireLogin === false;
  $('initialize').hidden = !!policy;
  $('mode-form').hidden = !policy;
  $('active-mode').textContent = !policy ? '처음 설정할 때는 Google 로그인으로 시작합니다.' :
    (development ? '현재 개발용 링크로 바로 입장할 수 있습니다.' : '현재 등록된 교사의 Google 로그인이 필요합니다.');
  $('link-panel').hidden = !development;
  $('manual-copy').hidden = true;
  $('manual-copy').value = '';
  $('open-link').removeAttribute('href');
  if (policy) $('mode-form').elements.mode.value = development ? 'dev' : 'sso';
  $('apply-mode').disabled = true;
  if (development) {
    const url = new URL('index.html', location.href);
    url.hash = 'dev=' + policy.linkKey;
    $('open-link').href = url.href;
  }
}

function renderTeachers(snapshot) {
  const list = $('teacher-list');
  list.replaceChildren();
  const owner = document.createElement('li');
  owner.textContent = adminEmail + ' · 최고관리자';
  list.append(owner);
  for (const row of snapshot.docs) {
    if (row.data().room !== room || row.id === adminEmail) continue;
    const item = document.createElement('li');
    const email = document.createElement('span');
    const remove = document.createElement('button');
    email.textContent = row.id;
    remove.type = 'button';
    remove.textContent = '삭제';
    remove.setAttribute('aria-label', row.id + ' 교사 권한 삭제');
    remove.onclick = () => {
      if (!confirm(row.id + ' 계정의 교사 권한을 삭제할까요?')) return;
      mutate(() => deleteDoc(row.ref), '교사 계정을 삭제했습니다.');
    };
    item.append(email, remove);
    list.append(item);
  }
}

async function load(uid, version) {
  const [mode, list] = await Promise.all([getDocFromServer(settings), getDocsFromServer(teachers)]);
  if (uid !== auth.currentUser?.uid || version !== epoch) return;
  const next = mode.exists() ? mode.data() : null;
  if (next && (next.room !== room || typeof next.requireLogin !== 'boolean' || !/^[a-f0-9]{64}$/.test(next.linkKey))) {
    throw Error('서버의 접속 설정 형식을 확인하세요.');
  }
  policy = next;
  renderMode();
  renderTeachers(list);
  $('management').hidden = false;
  $('retry').hidden = true;
}

async function checkUser(user) {
  const version = ++epoch;
  clearPrivateView();
  $('retry').hidden = true;
  $('sign-in').hidden = false;
  $('sign-out').hidden = !user;
  $('sign-in').textContent = user ? 'Google 계정 전환' : 'Google 계정으로 로그인';
  $('identity').textContent = user ? 'Google 계정 권한을 확인하고 있습니다.' : '등록된 최고관리자 Google 계정으로 로그인하세요.';
  feedback('');
  if (!user) return;
  try {
    const { claims } = await user.getIdTokenResult();
    if (version !== epoch) return;
    if (String(claims.email || '').toLowerCase() !== adminEmail || claims.email_verified !== true ||
        claims.firebase?.sign_in_provider !== 'google.com') {
      $('identity').textContent = '이 화면은 최고관리자 Google 계정으로 이용할 수 있습니다.';
      return;
    }
    $('identity').textContent = adminEmail;
    $('sign-in').hidden = true;
    await load(user.uid, version);
  } catch (error) {
    if (version === epoch) {
      feedback(explain(error));
      $('retry').hidden = false;
    }
  }
}

onIdTokenChanged(auth, checkUser, error => feedback(explain(error)));
$('sign-in').onclick = async () => {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  $('sign-in').disabled = true;
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    feedback(explain(error));
  } finally {
    $('sign-in').disabled = false;
  }
};
$('sign-out').onclick = async () => {
  try { await signOut(auth); } catch (error) { feedback(explain(error)); }
};
$('retry').onclick = () => checkUser(auth.currentUser);

async function mutate(write, success) {
  if (busy || $('management').hidden || !auth.currentUser) return;
  const uid = auth.currentUser.uid, version = epoch;
  busy = true;
  $('management').inert = true;
  feedback('저장 중입니다.');
  try {
    await write();
    await load(uid, version);
    if (version === epoch) feedback(success);
  } catch (error) {
    if (version === epoch) {
      feedback(explain(error));
      clearPrivateView();
      $('retry').hidden = false;
    }
  } finally {
    busy = false;
    $('management').inert = false;
  }
}

function writeMode(requireLogin) {
  const previous = policy;
  const linkKey = Array.from(crypto.getRandomValues(new Uint8Array(32)), value => value.toString(16).padStart(2, '0')).join('');
  return runTransaction(db, async transaction => {
    const latest = await transaction.get(settings);
    if (latest.exists() !== Boolean(previous) || (previous && (latest.data().linkKey !== previous.linkKey || latest.data().requireLogin !== previous.requireLogin))) {
      throw Error('다른 창에서 접속 방식을 변경했습니다. 다시 불러온 뒤 확인하세요.');
    }
    transaction.set(settings, { room, requireLogin, linkKey });
  });
}
$('initialize').onclick = () => mutate(() => writeMode(true), 'Google 로그인으로 관리가 시작되었습니다.');
$('mode-form').onchange = () => {
  $('apply-mode').disabled = !policy || policy.requireLogin === ($('mode-form').elements.mode.value === 'sso');
};
$('mode-form').onsubmit = event => {
  event.preventDefault();
  if (!policy || $('apply-mode').disabled) return;
  const requireLogin = $('mode-form').elements.mode.value === 'sso';
  mutate(() => writeMode(requireLogin), requireLogin ? 'Google 로그인 필수로 변경했습니다. 기존 개발 링크는 만료되었습니다.' : '개발용 교사 링크를 발급했습니다.');
};
$('rotate').onclick = () => {
  if (policy?.requireLogin !== false || !confirm('기존 개발 링크와 그 링크로 연결한 기기의 접근이 만료됩니다. 새 링크를 발급할까요?')) return;
  mutate(() => writeMode(false), '새 개발 링크를 발급했습니다.');
};
$('copy-link').onclick = async () => {
  if (policy?.requireLogin !== false) return;
  const url = $('open-link').href;
  try {
    await navigator.clipboard.writeText(url);
    feedback('개발용 교사 링크를 복사했습니다.');
  } catch {
    $('manual-copy').value = url;
    $('manual-copy').hidden = false;
    $('manual-copy').select();
    feedback('선택한 주소를 복사하세요.');
  }
};
$('add-form').onsubmit = event => {
  event.preventDefault();
  const email = $('teacher-email').value.trim().toLowerCase();
  if (!email || !event.currentTarget.reportValidity()) return;
  if (email === adminEmail) { feedback('이미 최고관리자로 등록된 계정입니다.'); return; }
  if (email.includes('/')) { feedback('이메일 주소를 확인하세요.'); return; }
  mutate(async () => {
    await setDoc(doc(teachers, email), { room });
    $('teacher-email').value = '';
  }, '교사 Google 계정을 등록했습니다.');
};
