// Same black-box suite against the loopback server and the local Worker.
import assert from 'node:assert/strict';
import {crc32, deflateSync} from 'node:zlib';
import {librarySize, maxTeamBytes, teamKey, maxPortraitBytes} from './assets.mjs';
import {fields,original} from '../../web/family/rules.js';

// Exercise the largest roster using only synthetic portraits and name clips.
// A complete save exceeds 128 KiB and must survive both storage backends.
function sharedRulesFixture() {
  const audio=Buffer.alloc(4095);
  audio[audio.length-9]=1;
  const drivers=Array.from({length:8},(_,i)=>({
    name:'RACER '+i,planet:'EARTH',role:i,bonus:[1,16,8,1],
    portrait:Buffer.alloc(2080,i).toString('base64'),hd:Buffer.alloc(8192,i).toString('base64'),
    voice:audio.toString('base64')
  }));
  const settings=fields.map(([key,min])=>key==='startingCash'?65:min);
  return {...original(),settings,drivers};
}

// A synthetic 1-bit PNG. Exercise the real format without reading anyone's art.
export function portraitFixture(width=384,height=384) {
  function chunk(type,data) {
    const b=Buffer.alloc(12+data.length);
    b.writeUInt32BE(data.length);
    b.write(type,4);
    data.copy(b,8);
    b.writeUInt32BE(crc32(b.subarray(4,-4)),b.length-4);
    return b;
  }
  const header=Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height,4);
  header[8]=1;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(Buffer.alloc((1+Math.ceil(width/8))*height))),chunk('IEND',Buffer.alloc(0))]);
}

export const signed = async (key, challenge) => ({
  challenge,
  publicKey: Buffer.from(await crypto.subtle.exportKey('raw', key.publicKey)).toString('base64url'),
  signature: Buffer.from(await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'},
    key.privateKey, Buffer.from(challenge))).toString('base64url')
});
export const generate = () => crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, false, ['sign','verify']);

export function client(ws) {
  const messages = [], listeners = new Map();
  let seq = 0;
  ws.addEventListener('message', event => {
    const msg = JSON.parse(event.data);
    messages.push(msg);
    listeners.get(msg.seq)?.(msg);
  });
  const rpc = (type, values = {}) => new Promise((resolve,reject) => {
    const n = ++seq;
    const timer = setTimeout(() => reject(Error('Timeout on ' + type)), 3000);
    listeners.set(n, msg => {
      clearTimeout(timer);
      listeners.delete(n);
      if (msg.error) reject(Error(msg.error));
      else resolve(msg.data);
    });
    ws.send(JSON.stringify({...values, type, seq:n}));
  });
  return {ws,rpc,messages};
}

export async function securitySuite({url, request, connect, bootstrap, sockets, inviteOnly=false, expectTurn=false,
  putGame, putTeam, putPortrait}) {
  const origin = url;
  const post = (path, payload, cookie = '', from = origin) => request('/family/' + path, {
    method:'POST', body:JSON.stringify(payload),
    headers:{Origin:from, Cookie:cookie, 'Content-Type':'application/json'}
  });
  const get = (path, cookie = '') => request(path, {headers:{Cookie:cookie}});
  const team = JSON.stringify({version:1,values:{},drivers:[{name:'TEST'}]}).padEnd(maxTeamBytes);
  const rejectTeam = user => assert.rejects(user.rpc('team'),error => error.message !== 'Timeout on team');
  const read = user => user.rpc('familyRead');
  const save = (user,revision,rules) => user.rpc('familySave',{revision,rules});
  const changed = user => user.messages.filter(m => m.type==='familyChanged');
  async function rejectShared(user, revision) {
    await assert.rejects(read(user), /action is unavailable/);
    await assert.rejects(save(user,revision,original()), /action is unavailable/);
  }
  // Synthetic bytes test access and transport only. The browser validates the actual game digest.
  const fixture = putGame && Buffer.alloc(librarySize,0x5a);
  const portrait = portraitFixture(), id='c7'.repeat(32);
  const route='/family/portraits/'+id, key='portraits/'+id+'.png';
  async function checkPortrait(cookie='',status=403,{method='GET',path=route,site='same-origin',from=origin}={}) {
    const response=await request(path,{method,headers:{Cookie:cookie,'Sec-Fetch-Site':site,Origin:from}});
    assert.equal(response.status,status,path);
    assert.match(response.headers.get('Cache-Control'),/private, no-store/);
    const body=Buffer.from(await response.arrayBuffer());
    if(status===200) {
      assert.equal(response.headers.get('Content-Type'),'image/png');
      assert.equal(response.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
      assert.ok(body.equals(portrait));
    } else assert.equal(body.length,0);
  }
  async function checkGame(cookie = '', status = 403, {method='GET',query='',site='same-origin'} = {}) {
    if (!putGame) return;
    const response = await request('/family/game' + query, {method,headers:{
      Cookie:cookie, 'Sec-Fetch-Site':site
    }});
    assert.equal(response.status,status);
    assert.match(response.headers.get('Cache-Control'),/private, no-store/);
    const body = Buffer.from(await response.arrayBuffer());
    if (status === 200) {
      assert.equal(response.headers.get('Content-Type'),'application/octet-stream');
      assert.ok(body.equals(fixture));
    } else assert.ok(body.length < 1024);
  }
  const challenge = async () => (await (await post('challenge', {})).json()).challenge;
  const signIn = async (name, kind, token) => {
    const data = {...await signed(await generate(), await challenge()), name, kind, token};
    const result = await post('login', data);
    if (result.status !== 200) return result.status;
    const info = await result.json();
    if (info.offline) {
      assert.equal(result.headers.get('Set-Cookie'), null);
      return info;
    }
    assert.equal(info.autoGame === true,Boolean(putGame));
    const cookie = result.headers.get('Set-Cookie').split(';')[0];
    if (kind === 'admin') {
      // Login alone does not open a live connection.
      await checkGame(cookie);
      await checkPortrait(cookie);
    }
    const ws = await connect(cookie);
    sockets.push(ws);
    const live=client(ws);
    await live.rpc('ping');
    return {cookie,...info,...live};
  };

  for (const path of ['/local/engine', '/local/title', '/.local/build/rnr.wasm', '/.local/rom/foo.sfc',
    '/build/rnr.js', '/build/rnr.wasm', '/family/build/rom.sfc', '/family/build/rnr.js.map',
    '/game.rnrlib', '/family/build/game.rnrlib', '/.local/build/game.rnrlib',
    '/game/usa-v1.rnrlib', '/family/build/game/usa-v1.rnrlib',
    '/family/server.mjs', '/family/state.json', '/family/team']) assert.equal((await get(path)).status,404, path);
  assert.equal((await get('/family/build/rnr.wasm')).status,403);
  assert.equal((await get('/family/build/rnr.js')).status,403);
  await checkGame();
  await checkPortrait();
  assert.equal((await post('challenge',{},'','https://other.invalid')).status,403);
  const wrong = await signed(await generate(), await challenge());
  assert.equal((await post('login',{...wrong, signature:'E'.repeat(86)})).status,403);
  assert.equal((await post('login',wrong)).status,403, 'Challenges must expire even on an invalid signature');
  const admin = await signIn('Owner','admin',bootstrap);
  assert.equal(admin.device.admin,true);
  await checkPortrait(admin.cookie,204);
  for(const data of [portraitFixture(64),portraitFixture(384,128),portrait.subarray(0,-1),
    Buffer.concat([portrait,portrait]),Buffer.alloc(portrait.length),Buffer.alloc(maxPortraitBytes+1)]) {
    await putPortrait(key,data);
    await checkPortrait(admin.cookie,422);
  }
  await putPortrait(key,portrait);
  await checkPortrait(admin.cookie,200);
  await checkPortrait(admin.cookie,400,{path:route+'?cache=1'});
  await checkPortrait(admin.cookie,405,{method:'HEAD'});
  await checkPortrait(admin.cookie,405,{method:'POST'});
  await checkPortrait(admin.cookie,403,{site:'same-site'});
  await checkPortrait(admin.cookie,403,{from:'https://other.invalid'});
  for (const path of [route+'.png',route+'a',route.slice(0,-1),route.slice(0,-1)+'z',
    '/family/portraits/'+id.toUpperCase(),'/family/portraits/%2e%2e%2f'+id,
    '/family/build/'+key,'/'+key,'/.local/family/'+key,'/local/portraits/'+id])
    await checkPortrait(admin.cookie,404,{path});
  await checkPortrait();
  assert.equal(await admin.rpc('team'),null);
  const empty=await read(admin);
  assert.ok(empty.revision);
  assert.deepEqual(empty,{revision:empty.revision,team:null,rules:null});
  await putTeam('{');
  await rejectTeam(admin);
  await assert.rejects(read(admin), /Family settings/);
  await putTeam('{"version":1,"values":{},"drivers":[]}');
  await rejectTeam(admin);
  await putTeam(team+' ');
  await rejectTeam(admin);
  await putTeam(team);
  assert.equal(await admin.rpc('team'),team);
  const seed=await read(admin);
  assert.deepEqual(seed,{revision:seed.revision,rules:null,team});
  assert.notEqual(seed.revision,empty.revision);
  await assert.rejects(save(admin,empty.revision,original()), /settings changed/);
  for (const path of ['/family/team','/'+teamKey,'/family/build/'+teamKey,'/presets/family-shared-v1.json',
    '/family/build/presets/family-shared-v1.json','/local/family-settings'])
    assert.equal((await get(path,admin.cookie)).status,404);
  await checkGame(admin.cookie,400,{query:'?id=override'});
  await checkGame(admin.cookie,405,{method:'POST'});
  await checkGame(admin.cookie,405,{method:'HEAD'});
  await checkGame(admin.cookie,403,{site:'cross-site'});
  if (putGame) {
    await checkGame(admin.cookie,404);
    await putGame(fixture.subarray(0,32));
    await checkGame(admin.cookie,502);
    await putGame(Buffer.alloc(1048576));
    await checkGame(admin.cookie,502);
    await putGame(fixture);
    await checkGame(admin.cookie,200);
    for (const path of ['/game/usa-v1.sfc','/family/build/game/usa-v1.sfc'])
      assert.equal((await get(path,admin.cookie)).status,404);
  }
  assert.equal(await signIn('Impostor','admin',bootstrap),403);
  const build = await get('/family/build/rnr.wasm',admin.cookie);
  assert.equal(build.status,200);
  assert.match(build.headers.get('Cache-Control'), /no-store/);
  assert.equal(await build.text(),'toy');
  let visitor = await signIn('Visitor');
  if (inviteOnly) {
    assert.equal(visitor.offline,true);
    await admin.rpc('create',{seats:2,mask:1});
    const link = await admin.rpc('invite',{mask:2});
    visitor = await signIn('Visitor','race',link.token);
    await admin.rpc('leave');
  }
  await assert.rejects(visitor.rpc('create',{seats:2, mask:1}));
  await assert.rejects(visitor.rpc('approve',{id:visitor.device.id}));
  await rejectTeam(visitor);
  await rejectShared(visitor,seed.revision);
  assert.equal((await post('ice',{},visitor.cookie)).status,403);
  await admin.rpc('approve',{id:visitor.device.id});
  await checkPortrait(visitor.cookie,200);
  assert.equal(await visitor.rpc('team'),team);
  const other = await visitor.rpc('create',{seats:2, mask:3});
  assert.equal(other.leader,visitor.device.id);
  await admin.rpc('revoke',{id:visitor.device.id});
  assert.equal((await get('/family/build/rnr.wasm',visitor.cookie)).status,403);
  await checkGame(visitor.cookie);
  await checkPortrait(visitor.cookie);
  const approval = await admin.rpc('approvalLink');
  const sibling = await signIn('Sibling','device',approval.token);
  assert.equal(sibling.device.approved,true);
  assert.equal(sibling.device.admin,false);
  assert.equal(await sibling.rpc('team'),team);
  assert.equal(await signIn('Duplicate','device',approval.token),403);
  assert.deepEqual(await read(sibling),seed);
  const shared=sharedRulesFixture();
  const difficulty=shared.settings.slice();
  difficulty[fields.findIndex(([k])=>k==='difficulty')]=2;
  await assert.rejects(save(sibling,undefined,original()), /Invalid Family revision/);
  for(const invalid of [{settings:[]},{settings:difficulty},{drivers:[{...shared.drivers[0],portrait:''}]},
    {speed:110},{laps:[[1,3]]},{circuit:1},{tour:{}},{fleet:{}},{unknown:1}])
    await assert.rejects(save(sibling,seed.revision,{...original(),...invalid}), /Invalid Family settings/);
  assert.deepEqual(await read(admin),seed);
  assert.deepEqual(changed(admin),[]);
  const saved=await save(sibling,seed.revision,shared);
  assert.notEqual(saved.revision,seed.revision);
  assert.deepEqual(saved,{revision:saved.revision,rules:shared,team:null});
  assert.deepEqual(await read(admin),saved);
  assert.deepEqual(changed(admin),[{type:'familyChanged',revision:saved.revision}]);
  assert.deepEqual(changed(sibling),[]);
  await assert.rejects(save(admin,seed.revision,original()), /settings changed/);
  assert.equal(await admin.rpc('team'),team);
  const limited={rules:{...original(),hiddenDrivers:[...Array(13).keys()]}};
  await assert.rejects(sibling.rpc('create',{seats:3,mask:1,rules:limited}),/driver available/);
  await sibling.rpc('create',{seats:4, mask:0});
  await assert.rejects(sibling.rpc('update',{rules:limited}),/driver available/);
  await assert.rejects(sibling.rpc('start'));
  await sibling.rpc('assign',{mask:3});
  await assert.rejects(sibling.rpc('invite',{mask:3}));
  const invalidated = await sibling.rpc('invite',{mask:12});
  const link = await sibling.rpc('invite',{mask:12});
  assert.equal(await signIn('Invalidated','race',invalidated.token),403);
  const first = await signIn('First','race',link.token);
  const second = await signIn('Second','race',link.token);
  assert.equal(first.preview.mask,12);
  assert.equal((await get('/family/build/rnr.wasm',first.cookie)).status,403);
  await checkGame(first.cookie);
  await checkPortrait(first.cookie);
  await rejectTeam(first);
  await rejectShared(first,saved.revision);
  const claims = await Promise.allSettled([first, second].map(person => person.rpc('claim',{token:link.token})));
  assert.equal(claims.filter(c => c.status === 'fulfilled').length,1);
  const winner = claims[0].status === 'fulfilled' ? first : second;
  await checkGame(winner === first ? second.cookie : first.cookie);
  await checkGame(winner.cookie,200);
  await checkPortrait(winner.cookie,200);
  await checkPortrait(winner===first?second.cookie:first.cookie);
  await rejectTeam(winner);
  await rejectShared(winner,saved.revision);
  assert.equal((await get('/family/build/rnr.wasm',winner.cookie)).status,200);
  const ice = await post('ice',{},winner.cookie);
  assert.equal(ice.status,200);
  if (expectTurn) {
    const result = await ice.json();
    assert.equal(result.warning,undefined);
    assert.deepEqual(result.iceServers,[{urls:['turn:relay.invalid:3478'],username:'test',credential:'temporary'}]);
  }
  await assert.rejects(winner.rpc('start'));
  await assert.rejects(winner.rpc('assign',{mask:15}));
  await assert.rejects(sibling.rpc('invite',{mask:4}));
  const started = await sibling.rpc('start');
  // Changing the shared preset cannot change a running room or expose the
  // new preset to a claimed guest or a still-open invitation preview.
  await assert.rejects(save(sibling,saved.revision,original()), /action is unavailable/);
  const next=await save(admin,saved.revision,original());
  assert.deepEqual(await read(sibling),next);
  assert.deepEqual(changed(sibling),[{type:'familyChanged',revision:next.revision}]);
  for(const user of [first,second]){
    await user.rpc('ping');
    assert.deepEqual(changed(user),[]);
  }
  assert.deepEqual(sibling.messages.findLast(m=>m.type==='room').room,started);
  const {id:room,epoch} = started;
  const signal = {type:'ice', candidate:{candidate:'ice'}};
  await assert.rejects(winner.rpc('signal',{room,epoch,to:admin.device.id,signal}));
  await assert.rejects(winner.rpc('signal',{room,epoch:epoch-1,to:sibling.device.id,signal}));
  assert.equal(await winner.rpc('signal',{room,epoch,to:sibling.device.id,signal}),true);
  for (const path of ['direct','relay'])
    assert.equal(await winner.rpc('signal',{room,epoch,to:sibling.device.id,signal:{...signal,path}}),true);
  await assert.rejects(winner.rpc('signal',{room,epoch,to:sibling.device.id,signal:{...signal,path:'unknown'}}));
  await assert.rejects(winner.rpc('signal',{room,epoch,to:sibling.device.id,generation:1,signal:{...signal,path:'direct'}}));
  await winner.rpc('leave');
  assert.equal((await get('/family/build/rnr.wasm',winner.cookie)).status,403);
  await checkGame(winner.cookie);
  await checkPortrait(winner.cookie);
  assert.equal(await signIn('Duplicate','race',link.token),403);
  await sibling.rpc('leave');
  // Two hosts can finish editing the same revision at once. Only one
  // write takes effect, and both hosts must then see the winner.
  const edits=[{...original(),settings:shared.settings},{...original(),drivers:[shared.drivers[0]]}];
  const saves=await Promise.allSettled([admin,sibling].map((user,i)=>save(user,next.revision,edits[i])));
  const index=saves.findIndex(s=>s.status==='fulfilled');
  assert.notEqual(index,-1);
  assert.equal(saves[1-index].status,'rejected');
  assert.match(saves[1-index].reason.message,/settings changed/);
  assert.deepEqual(saves[index].value.rules,edits[index]);
  for(const user of [admin,sibling])assert.deepEqual(await read(user),saves[index].value);
}
