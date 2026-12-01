import {initial,apply,view} from './engine.mjs';
const key='classrevolution.device-lesson.v1';
function read(){
  const value=localStorage.getItem(key);
  return value ? JSON.parse(value) : initial();
}
export function deviceBoard(){
  return {actor:'board',state:view(read(),'board')};
}
export async function deviceLesson(path,body){
  if(path==='state')return {actor:'teacher',state:read(),board:'device-lesson',tokens:{}};
  if(path!=='action')throw Error('학급 서버를 연결한 뒤 이용하세요.');
  return navigator.locks.request(key,()=>{
    const state=read();
    apply(state,'teacher',body.op,body.p);
    localStorage.setItem(key,JSON.stringify(state));
    return {ok:true};
  });
}
