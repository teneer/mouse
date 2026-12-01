const encode = value => Array.from(value, byte => byte.toString(16).padStart(2,'0')).join('');
async function derive(password, salt){
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveBits']);
  return encode(new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'},key,256)));
}
const cached=new Map();
export function studentVerifier(account,password){
  const previous=cached.get(account);
  if(previous?.password===password)return previous.result;
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const result=derive(password,salt).then(hash=>encode(salt)+'.'+hash);
  cached.set(account,{password,result});
  return result;
}
export async function matchesStudentPassword(student,password){
  if(!student.verifier)return String(student.loginPw??'')===password;
  const parts=/^([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(student.verifier);
  if(!parts)return false;
  const salt=Uint8Array.from(parts[1].match(/../g),v=>parseInt(v,16));
  return await derive(password,salt)===parts[2];
}
