import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocket} from 'ws';
import {makeFamilyServer} from './family/server.mjs';
import {compatDir,previewDir,previousDir,firstDir,awardsDir,skidDir} from './family/compat.mjs';
import {client,generate,portraitFixture,securitySuite,signed} from './family/suite.mjs';
import {asset,autoGame,libraryKey,portraitKey,validGameSize,teamKey} from './family/assets.mjs';
import {FamilyCoordinator} from './family/coordinator.mjs';
import {iceConfig} from './family/credentials.mjs';
import {checkLoader,loadFamilyEngine,rejectPrivate} from './cloudflare/family-preflight.mjs';
import {LIBRARY_SIZE,packLibrary} from '../web/library.js';

test('only the private library decoder is part of the family shell',()=>{
  const env={FAMILY_AUTO_GAME:'library'};
  assert.equal(autoGame(env),true);
  assert.equal(autoGame({FAMILY_AUTO_GAME:'typo'}),false);
  const legacy={FAMILY_AUTO_GAME:'1'};
  assert.equal(autoGame(legacy),false);
  assert.equal(asset('/family/game',legacy),undefined);
  assert.equal(asset('/family/game'),undefined);
  assert.equal(asset('/game/usa-v1.sfc',env),undefined);
  assert.deepEqual(asset('/family/game',env),{private:true,game:true,file:libraryKey});
  assert.equal(validGameSize(libraryKey,LIBRARY_SIZE),true);
  assert.equal(validGameSize(libraryKey,1048576),false);
  assert.equal(asset('/'+libraryKey,env),undefined);
  assert.deepEqual(asset('/library.js'),{private:false,file:'library.js'});
  for(const path of ['/game.rnrlib','/family/game.rnrlib','/family/build/rnr.rnrlib'])
    assert.equal(asset(path),undefined);
  assert.doesNotThrow(()=>rejectPrivate(Buffer.from('RNRLIB01')));
});

test('family preflight detects an embedded private package even without a cartridge',
  {skip:process.env.RNR_FAMILY_TEST_GAME!=='1'},async()=>{
    const raw=await readFile(new URL("../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url));
    const binary=Buffer.concat([Buffer.from('wasm RNRLIB01 '),packLibrary(raw),Buffer.from('end')]);
    assert.throws(()=>rejectPrivate(binary),/Embedded private library/);
  });

test('family preflight checks initialized Wasm memory for segmented private data before boot',
  {skip:process.env.RNR_FAMILY_TEST_GAME!=='1'},async()=>{
    const {default:privateLoader}=await import('../web/build/native/rnr.js');
    const binary=await readFile(new URL('../.local/build/native/rnr.wasm',import.meta.url));
    await assert.rejects(loadFamilyEngine(privateLoader,binary),/Embedded private library/);
    const {default:familyLoader}=await import(new URL('rnr.js',compatDir));
    const family=await readFile(new URL('rnr.wasm',compatDir));
    await assert.doesNotReject(loadFamilyEngine(familyLoader,family));
  });

test('family release refuses a private loader, a missing rollback ABI and embedded game data',()=>{
  assert.throws(()=>checkLoader('m._rnr_boot()'),/Wrong game engine/);
  assert.throws(()=>checkLoader('m._rnr_boot_from_bytes()'),/Wrong game engine/);
  const previous=['boot_from_bytes','step_replay','state_write','state_read','state_hash',
    'play_step','play_view','play_select','legacy_hash'].map(name=>'_rnr_'+name).join(' ');
  assert.throws(()=>checkLoader(previous),/Wrong game engine/);
  const rollback=previous+' '+['open','step_frame','packet','controls','accept','stop','replay']
    .map(name=>'_rnr_timeline_'+name).join(' ');
  assert.throws(()=>checkLoader(rollback),/Wrong game engine/);
  const graphics=rollback+' _rnr_camera_reset _rnr_camera_begin _rnr_camera_draw';
  assert.throws(()=>checkLoader(graphics),/Wrong game engine/);
  const modular=graphics+' _rnr_series _rnr_series_round _rnr_series_busy _rnr_series_restart'+
    ' _rnr_fleet _rnr_body _rnr_tour _rnr_tour_view';
  assert.throws(()=>checkLoader(modular),/Wrong game engine/);
  const nativeRace=modular+' _rnr_title _rnr_save';
  assert.throws(()=>checkLoader(nativeRace),/Wrong game engine/);
  const nativeMenu=nativeRace+' _rnr_menu_view _rnr_menu_pixels _rnr_count_gold _rnr_play_status _rnr_play_milestone';
  assert.throws(()=>checkLoader(nativeMenu),/Wrong game engine/);
  const profiles=nativeMenu+' _rnr_opponents';
  assert.throws(()=>checkLoader(profiles),/Wrong game engine/);
  const race=['_rnr_independent','_rnr_legacy_callouts','_rnr_race_active','_rnr_finish_light','_rnr_ring_stride','_rnr_ring_save','_rnr_ring_load'];
  const engine=[...race,'_rnr_native_flow','_rnr_native_opening','_rnr_opening_active','_rnr_native_menu','_rnr_menu_active','_rnr_native_shop','_rnr_shop_active','_rnr_native_results','_rnr_results_active','_rnr_native_review','_rnr_review_active','_rnr_launch_active','_rnr_champion_active'];
  const current=profiles+' '+engine.join(' ');
  for(const key of engine)assert.throws(()=>checkLoader(current.replace(key,'')),/Wrong game engine/);
  assert.doesNotThrow(()=>checkLoader(current));
  assert.throws(()=>checkLoader(current.replace('_rnr_menu_view','')),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_rom_audit'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_native_only'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_track_audit'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_track_window'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_physics_stats'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_physics_native'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current+' _rnr_physics_test_input'),/Wrong game engine/);
  assert.throws(()=>checkLoader(current.replace('_rnr_camera_draw','')),/Wrong game engine/);
  assert.throws(()=>checkLoader(current.replace('_rnr_timeline_accept','')),/Wrong game engine/);
  const bytes=Buffer.from('synthetic cartridge');
  assert.throws(()=>rejectPrivate(Buffer.concat([Buffer.from('wasm'),bytes]),bytes),/Embedded cartridge/);
  rejectPrivate(Buffer.from('test'),bytes);
});

test('family loopback service gates private artifacts and authenticates each device and seat', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'family-'));
  const sockets = [];
  const options = {stateDir:dir, buildDir:dir, env:{}};
  await mkdir(join(dir,'presets'));
  await mkdir(join(dir,'portraits'));
  await writeFile(join(dir,'rnr.wasm'),'toy');
  const server = await makeFamilyServer(options);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try {
    const url = 'http://127.0.0.1:' + server.address().port;
    const connect = async (cookie, origin = url) => {
      const ws = new WebSocket(url.replace('http:', 'ws:') + '/family/rooms', 'rnr-family-v1',
        {origin, headers:{Cookie:cookie}});
      await once(ws, 'open');
      return ws;
    };
    await assert.rejects(connect('','https://other.invalid'), /403/);
    await assert.rejects(connect(''), /403/);
    await securitySuite({url, request:(path,options) => fetch(url + path, options),
      connect, bootstrap:server.adminToken, sockets, putTeam:bytes => writeFile(join(dir,teamKey),bytes),
      putPortrait:(key,bytes) => writeFile(join(dir,key),bytes)});
    const restarted = await makeFamilyServer(options);
    assert.equal(restarted.adminToken,null);
    restarted.closeFamily();
  } finally {
    for (const ws of sockets) ws.terminate();
    server.closeFamily();
    await rm(dir, {recursive:true, force:true});
  }
});

test('normal local play requires a live session for every pinned Family engine', async t => {
  const dir=await mkdtemp(join(tmpdir(),'family-release-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const id='a'.repeat(64), portrait=portraitFixture(), library=Buffer.alloc(LIBRARY_SIZE,76);
  await mkdir(join(dir,'portraits'));
  await mkdir(join(dir,'game'));
  await writeFile(join(dir,portraitKey(id)),portrait);
  await writeFile(join(dir,libraryKey),library);
  const recoveries=new Map([['compat',compatDir],['first',firstDir],['previous',previousDir],['awards',awardsDir],['skid',skidDir]]);
  const files=['rnr.js','rnr.wasm'];
  const routes=new Map([...recoveries].flatMap(([id,dir])=>
    files.map(file=>['/family/build/'+id+'/'+file,new URL(file,dir)])));
  for(const path of routes.keys())assert.equal(asset(path),undefined);
  async function start(buildDir) {
    const server=await makeFamilyServer({stateDir:dir,privateDir:dir,buildDir,env:{FAMILY_AUTO_GAME:'library'}});
    t.after(()=>server.closeFamily());
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    return {origin:'http://127.0.0.1:'+server.address().port,server};
  }
  for(const other of [join(dir,'native-only'),fileURLToPath(compatDir),
    fileURLToPath(new URL('../.local/native-only/',import.meta.url))]){
    const {origin}=await start(other);
    for(const path of routes.keys())assert.equal((await fetch(origin+path)).status,404);
  }
  for(const file of files) {
    // An old or local development build beside the settings must never win.
    await writeFile(join(dir,file),'old engine');
    routes.set('/family/build/'+file,new URL(file,previewDir));
  }
  const {origin:preview}=await start(fileURLToPath(previewDir));
  for(const path of routes.keys())assert.equal((await fetch(preview+path)).status,403);
  const {origin,server}=await start();
  const post=(path,body)=>fetch(origin+'/family/'+path,{method:'POST',body:JSON.stringify(body),
    headers:{Origin:origin,'Content-Type':'application/json'}});
  const {challenge}=await (await post('challenge',{})).json();
  const login=await post('login',{...await signed(await generate(),challenge),
    name:'Family host',kind:'admin',token:server.adminToken});
  assert.equal(login.status,200);
  const headers={Cookie:login.headers.get('Set-Cookie').split(';')[0]};
  for(const path of routes.keys()){
    assert.equal((await fetch(origin+path)).status,403);
    assert.equal((await fetch(origin+path,{headers,method:'HEAD'})).status,403);
  }
  // The client can observe its close before the server has detached it.
  const detached=new Promise(resolve=>server.once('upgrade',(_req,socket)=>socket.once('close',resolve)));
  const ws=new WebSocket(origin.replace('http:', 'ws:')+'/family/rooms','rnr-family-v1',{origin,headers});
  await once(ws,'open');
  await client(ws).rpc('ping');
  for(const [path,bytes] of [['/family/game',library],['/family/portraits/'+id,portrait]]) {
    assert.equal((await fetch(origin+path)).status,403);
    const response=await fetch(origin+path,{headers});
    assert.equal(response.status,200);
    assert.ok(Buffer.from(await response.arrayBuffer()).equals(bytes));
  }
  for(const [path,source] of routes){
    assert.equal((await fetch(origin+path,{headers:{...headers,'Sec-Fetch-Site':'cross-site'}})).status,403);
    assert.equal((await fetch(origin+path,{headers,method:'PUT'})).status,405);
    const file=path.split('/').at(-1);
    // Run the security suite in a fresh checkout before preparing the engines.
    const expected=await readFile(source).catch(e=>{
      if(e.code!=='ENOENT')throw e;
    });
    const get=await fetch(origin+path,{headers});
    assert.equal(get.status,expected?200:404);
    assert.equal(get.headers.get('Cache-Control'),'private, no-store');
    if(!expected)continue;
    assert.equal(get.headers.get('Content-Type'),file==='rnr.js'?'text/javascript':'application/wasm');
    assert.equal(get.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
    assert.ok(Buffer.from(await get.arrayBuffer()).equals(expected));
    const head=await fetch(origin+path,{headers,method:'HEAD'});
    assert.equal(head.status,200);
    assert.equal(Number(head.headers.get('Content-Length')),expected.length);
    assert.equal((await head.arrayBuffer()).byteLength,0);
  }
  for(const id of [...recoveries.keys(),'unknown'])
    for(const file of ['rnr.js.map','game.rnrlib','game/usa-v1.sfc',teamKey,'worker.js','rnr.wasm/extra'])
      assert.equal((await fetch(origin+'/family/build/'+id+'/'+file,{headers})).status,404);
  assert.equal((await fetch(origin+'/family/build/unknown/rnr.wasm',{headers})).status,404);
  ws.close();
  await detached;
  for(const path of routes.keys())assert.equal((await fetch(origin+path,{headers})).status,403);
});

test('diagnostic launchers refuse the normal browser origin',()=>{
  const launcher=fileURLToPath(new URL('family/server.mjs',import.meta.url));
  for(const [args,key] of [
    [['--compat-only'],'RNR_COMPAT_PORT'],
    [['--native-only'],'RNR_NATIVE_PORT'],
    [['--native-only','--migration'],'RNR_MIGRATION_PORT']
  ]) {
    const result=spawnSync(process.execPath,[launcher,...args],{
      env:{...process.env,[key]:'8096'},windowsHide:true,timeout:5000,encoding:'utf8'
    });
    assert.equal(result.status,1);
    assert.match(result.stderr,new RegExp('separate loopback port for '+key));
  }
});

test('login accepts omitted Content-Length and limits actual bytes even across chunks', async () => {
  const origin='https://family.example';
  const headers={Origin:origin,'Content-Type':'application/json'};
  const lobby=new FamilyCoordinator({inviteOnly:true});
  const req=path=>new Request(origin+'/family/'+path,{method:'POST',headers,body:'{}'});
  const {challenge}=await (await lobby.endpoint(req('challenge'),'local')).json();
  const key=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const signed=JSON.stringify({challenge,
    publicKey:Buffer.from(await crypto.subtle.exportKey('raw',key.publicKey)).toString('base64url'),
    signature:Buffer.from(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},
      key.privateKey,Buffer.from(challenge))).toString('base64url')});
  async function login(chunks,extra={}){
    const body=new ReadableStream({start(c){for(const part of chunks)c.enqueue(Buffer.from(part));c.close();}});
    return lobby.endpoint(new Request(origin+'/family/login',
      {method:'POST',headers:{...headers,...extra},body,duplex:'half'}),'local');
  }
  assert.equal((await login([signed,' '.repeat(2049)],{'Content-Length':'32'})).status,403);
  const result=await login([signed.slice(0,10),signed.slice(10)]);
  assert.equal(result.status,200);
  assert.equal((await result.json()).offline,true);
});

test('disconnected driver keeps a reservation for 90 seconds, then the leader may fill seats', async () => {
  let now = 0;
  const device = {id:'creator', approved:true};
  const lobby = new FamilyCoordinator({registry:[device],now:() => now});
  const host = {device}, guest = {device:{id:'guest'}};
  const socket = {readyState:1, send:()=>{}};
  lobby.attach(host,socket);
  lobby.attach(guest,socket);
  const room = await lobby.action(host,{type:'create', seats:3, mask:1});
  const {token} = await lobby.action(host,{type:'invite', mask:6});
  guest.preview = {mask:6,id:room.id,rules:room.rules};
  await lobby.action(guest,{type:'claim',token});
  await lobby.action(host,{type:'start'});
  lobby.detach(guest);
  now += 89_999;
  lobby.tick();
  assert.equal(room.peers[1].until,90_000);
  assert.equal(room.started,true);
  now += 1;
  lobby.tick();
  assert.equal(room.started,false);
  assert.equal(room.peers.length,1);
  await lobby.action(host,{type:'assign', mask:7});
  await lobby.action(host,{type:'start'});
  lobby.detach(host);
  now += 90_000;
  lobby.tick();
  assert.equal(lobby.rooms.size,0);
});

test('TURN credential issuance uses server secrets only, filters blocked ports and supports local tests', async () => {
  const env = {FAMILY_TURN_API_TOKEN:'example-secret', FAMILY_TURN_KEY_ID:'example-key'};
  const result = await iceConfig(env,'participant',async (url,options) => {
    assert.ok(url.endsWith('/example-key/credentials/generate-ice-servers'));
    assert.equal(options.headers.Authorization,'Bearer example-secret');
    assert.equal(options.redirect,'manual');
    assert.deepEqual(JSON.parse(options.body), {ttl:3600});
    return Response.json({iceServers:[{urls:['turn:example.org:53','turn:example.org:3478'],
      username:'user',credential:'temporary', other:'example-secret'}]});
  });
  assert.deepEqual(result.iceServers,[{urls:['turn:example.org:3478'],username:'user',credential:'temporary'}]);
  await assert.rejects(iceConfig(env,'participant',async () =>
    Response.redirect('https://other.invalid/')), /TURN unavailable/);
  for (const urls of [['turn:example.org:53'], ['stun:example.org:3478'], ['turn:example.org:3478']]) {
    await assert.rejects(iceConfig(env,'participant',async () => Response.json({iceServers:[{urls}]})),/TURN unavailable/);
  }
  assert.deepEqual((await iceConfig({},'id')).iceServers,[]);
});

test('TURN is room-only and reports remaining lifetime until the coordinator refreshes it', async () => {
  let now = 0;
  const device = {id:'creator', approved:true};
  const env = {FAMILY_TURN_URLS:'turn:example.org:3478',FAMILY_TURN_SECRET:'test'};
  const lobby = new FamilyCoordinator({env, registry:[device],now:() => now});
  const host = {device,key:'a'.repeat(43)};
  lobby.sessions.set(host.key,host);
  lobby.attach(host,{readyState:1,send:()=>{}});
  const origin = 'https://family.example';
  const request = () => lobby.endpoint(new Request(origin + '/family/ice',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json',Cookie:'rnrFamily=' + host.key}}),'local');
  assert.equal((await request()).status,403);
  await lobby.action(host,{type:'create',seats:2,mask:1});
  const first = await (await request()).json();
  assert.equal(first.ttl,3600);
  now += 40 * 60_000;
  const cached = await (await request()).json();
  assert.deepEqual(cached.iceServers,first.iceServers);
  assert.equal(cached.ttl,1200);
  now += 5 * 60_000;
  assert.equal((await (await request()).json()).ttl,3600);
  await lobby.action(host,{type:'leave'});
  assert.equal((await request()).status,403);
});

test('invalid opponent choices are rejected before publication and a profile change invalidates the preview',async()=>{
  const device={id:'creator',approved:true};
  const lobby=new FamilyCoordinator({registry:[device]});
  const host={device},guest={device:{id:'guest'}};
  const socket={readyState:1,send:()=>{}};
  lobby.attach(host,socket);
  lobby.attach(guest,socket);
  const create={type:'create',seats:2,mask:1};
  const bad={rules:{opponents:[0,0,0,10]}};
  await assert.rejects(lobby.action(host,{...create,rules:bad}),/Invalid room settings/);
  const room=await lobby.action(host,{...create,rules:{rules:{opponents:[0,0,1,9]}}});
  await assert.rejects(lobby.action(host,{type:'update',rules:bad}),/Invalid room settings/);
  const {token}=await lobby.action(host,{type:'invite',mask:2});
  guest.preview={mask:2,id:room.id,rules:room.rules};
  await lobby.action(host,{type:'update',rules:{rules:{opponents:[0,0,1,8]}}});
  await assert.rejects(lobby.action(guest,{type:'claim',token}),/settings changed/);
});

test('new settings require fresh preview, partial takeovers preserve only the other disconnected seat', async () => {
  let now = 0;
  const device = {id:'creator', approved:true};
  const lobby = new FamilyCoordinator({registry:[device],now:() => now});
  const host = {device}, guest = {device:{id:'guest'}};
  const socket = {readyState:1, send:()=>{}};
  lobby.attach(host,socket);
  lobby.attach(guest,socket);
  const room = await lobby.action(host,{type:'create', seats:4, mask:3});
  const {token} = await lobby.action(host,{type:'invite',mask:12});
  guest.preview = {mask:12,id:room.id,rules:room.rules};
  await lobby.action(host,{type:'update', rules:{version:2}});
  await assert.rejects(lobby.action(guest,{type:'claim',token}), /settings changed/);
  guest.preview.rules = room.rules;
  await lobby.action(guest,{type:'claim',token});
  await lobby.action(host,{type:'start'});
  lobby.detach(guest);
  await lobby.action(host,{type:'assign',mask:7});
  assert.equal(room.started,false);
  assert.deepEqual(room.peers.map(p => p.mask),[7,8]);
  const invite = await lobby.action(host,{type:'invite',mask:8});
  assert.equal(room.peers.length,1);
  lobby.attach(guest,socket);
  assert.equal(lobby.roomFor('guest'),undefined);
  guest.preview = {mask:8,id:room.id,rules:room.rules};
  now = invite.expires;
  lobby.tick();
  await assert.rejects(lobby.action(guest,{type:'claim',token:invite.token}), /expired/);
});
