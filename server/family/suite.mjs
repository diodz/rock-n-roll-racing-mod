// Same black-box suite against the loopback server and the local Worker.
import assert from 'node:assert/strict';
import {maxTeamBytes, teamKey} from './assets.mjs';

const signed = async (key, challenge) => ({
  challenge,
  publicKey: Buffer.from(await crypto.subtle.exportKey('raw', key.publicKey)).toString('base64url'),
  signature: Buffer.from(await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'},
    key.privateKey, Buffer.from(challenge))).toString('base64url')
});
const generate = () => crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, false, ['sign','verify']);

export async function securitySuite({url, request, connect, bootstrap, sockets, inviteOnly=false, expectTurn=false, putGame, putTeam}) {
  const origin = url;
  const post = (path, payload, cookie = '', from = origin) => request('/family/' + path, {
    method:'POST', body:JSON.stringify(payload),
    headers:{Origin:from, Cookie:cookie, 'Content-Type':'application/json'}
  });
  const get = (path, cookie = '') => request(path, {headers:{Cookie:cookie}});
  const team = JSON.stringify({version:1,values:{},drivers:[{name:'TEST'}]}).padEnd(maxTeamBytes);
  const rejectTeam = user => assert.rejects(user.rpc('team'),error => error.message !== 'Timeout on team');
  // Synthetic bytes test access and transport only. The browser validates the actual game digest.
  const fixture = putGame && Buffer.alloc(1048576,0x5a);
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
    if (kind === 'admin') await checkGame(cookie); // login alone does not open a live connection
    const ws = await connect(cookie);
    sockets.push(ws);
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
    await rpc('ping');
    return {cookie, ...info, ws, rpc, messages};
  };

  for (const path of ['/local/engine', '/local/title', '/.local/build/rnr.wasm', '/.local/rom/foo.sfc',
    '/build/rnr.js', '/build/rnr.wasm', '/family/build/rom.sfc', '/family/build/rnr.js.map',
    '/game.rnrlib', '/family/build/game.rnrlib', '/.local/build/game.rnrlib',
    '/game/usa-v1.rnrlib', '/family/build/game/usa-v1.rnrlib',
    '/family/server.mjs', '/family/state.json', '/family/team']) assert.equal((await get(path)).status,404, path);
  assert.equal((await get('/family/build/rnr.wasm')).status,403);
  assert.equal((await get('/family/build/rnr.js')).status,403);
  await checkGame();
  assert.equal((await post('challenge',{},'','https://other.invalid')).status,403);
  const wrong = await signed(await generate(), await challenge());
  assert.equal((await post('login',{...wrong, signature:'E'.repeat(86)})).status,403);
  assert.equal((await post('login',wrong)).status,403, 'Challenges must expire even on an invalid signature');
  const admin = await signIn('Owner','admin',bootstrap);
  assert.equal(admin.device.admin,true);
  assert.equal(await admin.rpc('team'),null);
  await putTeam('{');
  await rejectTeam(admin);
  await putTeam('{"version":1,"values":{},"drivers":[]}');
  await rejectTeam(admin);
  await putTeam(team+' ');
  await rejectTeam(admin);
  await putTeam(team);
  assert.equal(await admin.rpc('team'),team);
  for (const path of ['/family/team','/'+teamKey,'/family/build/'+teamKey])
    assert.equal((await get(path,admin.cookie)).status,404);
  await checkGame(admin.cookie,400,{query:'?id=override'});
  await checkGame(admin.cookie,405,{method:'POST'});
  await checkGame(admin.cookie,405,{method:'HEAD'});
  await checkGame(admin.cookie,403,{site:'cross-site'});
  if (putGame) {
    await checkGame(admin.cookie,404);
    await putGame(fixture.subarray(0,32));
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
  assert.equal((await post('ice',{},visitor.cookie)).status,403);
  await admin.rpc('approve',{id:visitor.device.id});
  assert.equal(await visitor.rpc('team'),team);
  const other = await visitor.rpc('create',{seats:2, mask:3});
  assert.equal(other.leader,visitor.device.id);
  await admin.rpc('revoke',{id:visitor.device.id});
  assert.equal((await get('/family/build/rnr.wasm',visitor.cookie)).status,403);
  await checkGame(visitor.cookie);
  const approval = await admin.rpc('approvalLink');
  const sibling = await signIn('Sibling','device',approval.token);
  assert.equal(sibling.device.approved,true);
  assert.equal(sibling.device.admin,false);
  assert.equal(await sibling.rpc('team'),team);
  assert.equal(await signIn('Duplicate','device',approval.token),403);
  await sibling.rpc('create',{seats:4, mask:0});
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
  await rejectTeam(first);
  const claims = await Promise.allSettled([first, second].map(person => person.rpc('claim',{token:link.token})));
  assert.equal(claims.filter(c => c.status === 'fulfilled').length,1);
  const winner = claims[0].status === 'fulfilled' ? first : second;
  await checkGame(winner === first ? second.cookie : first.cookie);
  await checkGame(winner.cookie,200);
  await rejectTeam(winner);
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
  assert.equal(await signIn('Duplicate','race',link.token),403);
  await sibling.rpc('leave');
}
