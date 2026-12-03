const sessionKey = 'classrevolution.teacher.signed-in';
const roomKey = 'classrevolution.teacher.room';
let pending;
let protectedPage = false;
export function teacherRoom() {
  return localStorage.getItem(sessionKey) ? localStorage.getItem(roomKey) || '' : '';
}
export function rememberTeacherRoom(key) {
  if (!localStorage.getItem(sessionKey)) return;
  if(key) localStorage.setItem(roomKey,key);
  else localStorage.removeItem(roomKey);
}
export function requireTeacher(){
  protectedPage=true;
  if (location.protocol === 'https:') {
    if (!pending) pending = import('../js/teacher-access.mjs').then(async ({enterTeacher}) => {
      await enterTeacher();
      acceptTeacherSession();
    }).catch(error => {pending = undefined; throw error;});
    return pending;
  }
  if(localStorage.getItem(sessionKey))return Promise.resolve();
  if(pending)return pending;
  pending=new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.setAttribute('aria-label','교사 로그인');
    dialog.className='cr-login';
    dialog.innerHTML='<div class="cr-brand-band"><span class="cr-sprout" aria-hidden="true"></span>클래스레볼루션</div><form><h2>교사 로그인</h2><label>아이디<input name="username" autocomplete="username" required autofocus></label><label>비밀번호<input type="password" name="password" autocomplete="current-password" required></label><p role="status"></p><button class="cr-primary">로그인</button><details class="qr-options"><summary>다른 기기에서 열기</summary><button type="button" data-page-qr>이 화면 접속 QR</button></details></form>';
    document.body.append(dialog);dialog.showModal();dialog.oncancel=e=>e.preventDefault();
    const form=dialog.querySelector('form');
    function complete(){
      if(!localStorage.getItem(sessionKey))return;
      window.removeEventListener('storage',complete);dialog.close();dialog.remove();resolve();
    }
    window.addEventListener('storage',complete);
    form.onsubmit=e=>{
      e.preventDefault();
      if(form.elements.username.value.trim()!=='admin'||form.elements.password.value!=='admin'){
        form.querySelector('[role=status]').textContent='아이디와 비밀번호를 확인하세요.';return;
      }
      localStorage.setItem(sessionKey,'1');complete();
    };
    complete();
  });
  return pending;
}
export function acceptTeacherSession(){
  protectedPage = true;
  localStorage.setItem('classrevolution.teacher.firebase', '1');
  localStorage.setItem(sessionKey, '1');
}
export async function logoutTeacher(){
  if (localStorage.getItem('classrevolution.teacher.firebase')) {
    try { await (await import('../js/teacher-cloud.js')).logout(); }
    catch { window.alert('로그아웃하지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.'); return; }
    localStorage.removeItem('classrevolution.teacher.firebase');
  }
  sessionStorage.removeItem("class-access");
  localStorage.removeItem(roomKey);localStorage.removeItem(sessionKey);
  location.reload();
}
window.addEventListener('storage',e=>{
  if(protectedPage && (e.key===sessionKey||e.key===null) && !localStorage.getItem(sessionKey)){sessionStorage.removeItem("class-access");location.reload();}
});
