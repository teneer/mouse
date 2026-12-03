import assert from 'node:assert/strict';
import { randomBytes,randomUUID } from 'node:crypto';
import { test } from 'node:test';

// Isolated demo project and loopback-only Firestore emulator.
const emulator = process.env.FIRESTORE_EMULATOR_HOST;
const project = 'demo-classroom-access';
const root = 'http://' + emulator + '/v1/projects/' + project + '/databases/(default)/documents';
function emulatorIdentity(uid, provider, email, verified = true) {
  const now = Math.floor(Date.now() / 1000);
  const encode = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  return encode({alg:'none',typ:'JWT'}) + '.' + encode({
    sub:uid, user_id:uid, iat:now, exp:now+3600,
    iss:'https://securetoken.google.com/'+project, aud:project,
    firebase:{sign_in_provider:provider}, ...(email && {email,email_verified:verified}),
  }) + '.';
}
function fields(obj) {
  return Object.fromEntries(Object.entries(obj).map(([k,v]) => [k,
    typeof v === 'boolean' ? {booleanValue:v} : {stringValue:v}
  ]));
}
async function check(expected, method, path, auth, data) {
  const response = await fetch(root + '/' + path, {
    method, headers:{...(auth && {Authorization:'Bearer '+auth}), 'Content-Type':'application/json'},
    ...(data && {body:JSON.stringify({fields:fields(data)})}),
  });
  assert.equal(response.status, expected, method+' '+path+' '+await response.text());
}
test('교사 지정, SSO, 개발 링크, 회수와 관리 권한', {skip:!emulator}, async () => {
  assert.match(emulator,/^127[.]0[.]0[.]1:[0-9]+$/);
  const adminEmail='dongcheones@gmail.com', teacherEmail='teacher@example.com';
  const admin=emulatorIdentity('admin','google.com',adminEmail.toUpperCase());
  const approved=emulatorIdentity('teacher','google.com',teacherEmail.toUpperCase());
  const other=emulatorIdentity('other','google.com','other@example.com');
  const unverified=emulatorIdentity('admin','google.com',adminEmail,false);
  const password=emulatorIdentity('admin','password',adminEmail);
  const legacy=emulatorIdentity('legacy','password','prior@example.com');
  const guest=emulatorIdentity('device','anonymous');
  const stranger=emulatorIdentity('other-device','anonymous');
  const room='main', key=randomBytes(32).toString('hex'), nextKey=randomBytes(32).toString('hex');
  const policy='adminSettings/access',entry='teacherEmails/'+teacherEmail,session='teacherSessions/device';
  const head='teacherClasses/main',piece=head+'/parts/0';
  const boardKey=randomUUID();

  await check(200,'PATCH','teacherAccess/legacy','owner',{room});
  await check(200,'PATCH',head,legacy,{boardKey});
  await check(200,'GET',head,admin);
  await check(403,'GET',head,approved);
  await check(200,'PATCH',policy,admin,{room,requireLogin:false,linkKey:key});
  await check(403,'GET',head,legacy);
  await check(200,'GET',policy,admin);
  for (const who of [other,guest,unverified,password,undefined]) {
    await check(403,'GET',policy,who);
    await check(403,'PATCH',policy,who,{room,requireLogin:false,linkKey:key});
  }
  await check(403,'PATCH',entry,approved,{room});
  await check(200,'PATCH',entry,admin,{room});
  await check(200,'GET',entry,approved);
  await check(403,'GET',entry,other);
  await check(200,'GET','teacherEmails',admin);
  await check(403,'GET','teacherEmails',approved);
  await check(200,'PATCH',piece,approved,{item:'teacher'});
  await check(403,'GET',piece,other);
  await check(403,'GET',piece,guest);
  await check(403,'PATCH',session,guest,{room,key:nextKey});
  await check(403,'PATCH',session,stranger,{room,key});
  await check(200,'PATCH',session,guest,{room,key});
  await check(403,'GET',session,stranger);
  await check(200,'GET',head,guest);
  await check(200,'PATCH',piece,guest,{item:'device'});
  await check(403,'GET','teacherClasses/another',guest);
  await check(200,'PATCH',policy,admin,{room,requireLogin:false,linkKey:nextKey});
  await check(403,'GET',piece,guest);
  await check(200,'PATCH',session,guest,{room,key:nextKey});
  await check(200,'GET',piece,guest);
  await check(200,'PATCH',policy,admin,{room,requireLogin:true,linkKey:nextKey});
  await check(403,'PATCH',piece,guest,{item:'closed'});
  await check(403,'PATCH',session,guest,{room,key:nextKey});
  await check(200,'GET',piece,approved);
  await check(200,'DELETE',entry,admin);
  await check(403,'GET',head,approved);
  await check(200,'GET',head,admin);
  await check(403,'DELETE',policy,admin);
});
