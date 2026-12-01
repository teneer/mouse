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
  if(localStorage.getItem(sessionKey))return Promise.resolve();
  if(pending)return pending;
  pending=new Promise(resolve=>{
    const dialog=document.createElement('dialog');
    dialog.setAttribute('aria-label','교사 로그인');
    dialog.style.cssText='border:1px solid #ccc;border-radius:12px;padding:24px;max-width:90vw;color:#252525;background:white;';
    dialog.innerHTML='<form><h2>교사 로그인</h2><p><label>아이디<br><input name="username" autocomplete="username" required autofocus></label></p><p><label>비밀번호<br><input type="password" name="password" autocomplete="current-password" required></label></p><p role="status"></p><button>로그인</button></form>';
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
export function logoutTeacher(){
  sessionStorage.removeItem("class-access");
  localStorage.removeItem(roomKey);localStorage.removeItem(sessionKey);
  location.reload();
}
window.addEventListener('storage',e=>{
  if(protectedPage && (e.key===sessionKey||e.key===null) && !localStorage.getItem(sessionKey)){sessionStorage.removeItem("class-access");location.reload();}
});
