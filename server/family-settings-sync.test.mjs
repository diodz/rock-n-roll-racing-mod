import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {WebSocket} from 'ws';
import {makeServer} from './server.mjs';
import {makeFamilyServer} from './family/server.mjs';
import {FamilyCoordinator} from './family/coordinator.mjs';
import {readShared,saveShared} from './family/shared-settings.mjs';
import {client,generate,signed} from './family/suite.mjs';
import {fields,original,refreshFamilyDrivers} from '../web/family/rules.js';
import {decodeChoice,encodeChoice} from '../web/family/editor-presets.js';
import {familyVehicles} from '../web/motorsport.js';

async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return 'http://127.0.0.1:'+server.address().port;
}

async function signIn(server,key) {
  const origin=await listen(server);
  async function post(path,data) {
    const result=await fetch(origin+'/family/'+path,{method:'POST',body:JSON.stringify(data),
      headers:{Origin:origin,'Content-Type':'application/json'}});
    assert.equal(result.status,200);
    return result;
  }
  const {challenge}=await (await post('challenge',{})).json();
  const login=await post('login',{...await signed(key,challenge),name:'Test host',
    ...(server.adminToken?{kind:'admin',token:server.adminToken}:{})});
  assert.equal((await login.json()).device.approved,true);
  const ws=new WebSocket(origin.replace('http:', 'ws:')+'/family/rooms','rnr-family-v1',
    {origin,headers:{Cookie:login.headers.get('Set-Cookie').split(';')[0]}});
  await once(ws,'open');
  return client(ws).rpc;
}

test('only shared Phase 20 Dirt Devil defaults inherit Nitro, and a deliberate oil edit persists',async()=>{
  const revision='d'.repeat(43);
  const rules={...original(),vehicles:familyVehicles()};
  rules.vehicles[2].capacity=[4,2,3];
  rules.vehicles[2].equipment=[3,2,7];
  rules.vehicles[4].armor=[4,5,6,9];
  let text=JSON.stringify({revision,rules});
  const store={readDocument:async()=>text,writeDocument:async value=>{text=value;}};
  const next=await readShared(store);
  assert.notEqual(next.revision,revision);
  const expected=structuredClone(rules);
  expected.vehicles[2].equipment=[3,6,7];
  assert.deepEqual(next.rules,expected);
  assert.deepEqual(await readShared(store),next);
  assert.equal(text,JSON.stringify({revision,rules}));
  await assert.rejects(saveShared(store,{revision,rules}),/settings changed/);
  const saved=await saveShared(store,{revision:next.revision,rules});
  assert.deepEqual(await readShared(store),saved);
  assert.deepEqual(saved.rules,rules);
  rules.vehicles[2].equipment=[4,2,7];
  text=JSON.stringify({revision,rules});
  assert.deepEqual(await readShared(store),{revision,rules,team:null});
  text=JSON.stringify({revision,rules,equipmentVersion:3});
  await assert.rejects(readShared(store),/Invalid saved/);
});

test('existing Family dealer setups gain the hatch once and preserve later removals or edits',async()=>{
  const revision='P'.repeat(43);
  const rules={...original(),vehicles:familyVehicles().slice(0,5)};
  rules.vehicles[2].equipment=[3,2,7]; // Explicit Phase 21 edit, not a Phase 20 default
  rules.vehicles[3].armor=[4,6,7,11];
  const before=JSON.stringify({revision,rules,equipmentVersion:2,rosterVersion:2});
  let text=before;
  const store={readDocument:async()=>text,writeDocument:async value=>{text=value;}};
  const next=await readShared(store);
  assert.deepEqual(next.rules.vehicles,[...rules.vehicles,familyVehicles()[5]]);
  assert.notEqual(next.revision,revision);
  assert.deepEqual(await readShared(store),next);
  assert.equal(text,before);
  await assert.rejects(saveShared(store,{revision,rules}),/settings changed/);
  next.rules.vehicles[5].equipment=[1,2,7];
  const edited=await saveShared(store,{revision:next.revision,rules:next.rules});
  assert.deepEqual(await readShared(store),edited);
  const removed=await saveShared(store,{revision:edited.revision,rules});
  assert.deepEqual(await readShared(store),removed);
  assert.deepEqual(removed.rules,rules);
});

test('Family swaps only the previous Pocket Rocket kit and respects later Nitro choices',async()=>{
  const revision='H'.repeat(43);
  const rules={...original(),vehicles:familyVehicles()};
  rules.vehicles[2].equipment=[3,2,7];
  rules.vehicles[5].equipment=[8,6,7];
  rules.vehicles[5].capacity=[4,2,3];
  rules.vehicles[5].armor=[4,5,7,9];
  const document=rules=>JSON.stringify({revision,rules,equipmentVersion:3,rosterVersion:2});
  let text=document(rules);
  const store={readDocument:async()=>text,writeDocument:async value=>{text=value;}};
  const next=await readShared(store);
  const expected=structuredClone(rules);
  expected.vehicles[5].equipment=[8,9,7];
  assert.deepEqual(next.rules,expected);
  assert.notEqual(next.revision,revision);
  assert.deepEqual(await readShared(store),next);
  assert.equal(text,document(rules));
  await assert.rejects(saveShared(store,{revision,rules}),/settings changed/);
  const saved=await saveShared(store,{revision:next.revision,rules});
  assert.deepEqual(await readShared(store),saved);
  assert.deepEqual(saved.rules,rules);

  rules.vehicles[5].equipment=[3,6,7];
  text=document(rules);
  assert.deepEqual(await readShared(store),{revision,rules,team:null});
  rules.vehicles.pop();
  text=document(rules);
  assert.deepEqual(await readShared(store),{revision,rules,team:null});
  text=document(original());
  assert.notEqual((await readShared(store)).revision,revision);
});

test('the previous Family lineup gains one driver and respects later removals',async()=>{
  const team=Array.from({length:7},(_,i)=>({
    name:'RACER '+i,planet:'EARTH',role:0,bonus:[0,16,0,1],
    portrait:Buffer.alloc(2080,i).toString('base64'),voice:''
  }));
  const seed=JSON.stringify({version:1,values:{},drivers:team});
  const rules={...original(),vehicles:familyVehicles(),drivers:structuredClone(team.slice(0,6)).reverse()};
  rules.drivers[0].bonus=[1,0,8,0];
  rules.drivers[2].voice=Buffer.from([1,0,0,0,0,0,0,0,0]).toString('base64');
  const expected={...rules,drivers:[...rules.drivers,team[6]]};
  const revision='x'.repeat(43);
  const before=JSON.stringify({revision,rules,equipmentVersion:2});
  let text=before;
  const store={readDocument:async()=>text,writeDocument:async value=>{text=value;},
    readTeam:async()=>Buffer.from(seed)};
  const next=await readShared(store);
  assert.notEqual(next.revision,revision);
  assert.deepEqual(next.rules,expected);
  assert.deepEqual(await readShared(store),next);
  assert.equal(text,before);
  await assert.rejects(saveShared(store,{revision,rules}),/settings changed/);
  const removed=await saveShared(store,{revision:next.revision,rules});
  assert.deepEqual(await readShared(store),removed);
  assert.deepEqual(removed.rules,rules);

  const browser=decodeChoice(JSON.stringify(rules));
  assert.deepEqual(await refreshFamilyDrivers(browser.rules,async()=>seed,browser),expected);
  const edited=decodeChoice(JSON.stringify(encodeChoice(rules)));
  assert.equal(await refreshFamilyDrivers(edited.rules,()=>assert.fail(),edited),edited.rules);
  assert.equal(await refreshFamilyDrivers(expected,()=>assert.fail(),browser),expected);
  const custom=structuredClone(rules);
  custom.drivers[0].name='CUSTOM';
  text=JSON.stringify({revision,rules:custom});
  assert.deepEqual(await readShared(store),{revision,rules:custom,team:null});
  text=JSON.stringify({revision,rules,equipmentVersion:2,rosterVersion:99});
  await assert.rejects(readShared(store),/Invalid saved/);
});

test('normal local Family upgrade retains device approval, roster and settings across restart',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'family-sync-'));
  const options={buildDir:dir,stateDir:dir,env:{}};
  const local=await makeServer({buildDir:dir});
  let family;
  try{
    const origin=await listen(local);
    async function settings(update,status=200) {
      const result=await fetch(origin+'/local/family-settings',{method:'POST',
        headers:{Origin:origin,'Sec-Fetch-Site':'same-origin','X-RNR-Command':update?'save':'load',
          'Content-Type':'application/json'},body:JSON.stringify(update)});
      assert.equal(result.status,status);
      return result.json();
    }
    const key=await generate();
    // Model the original installation before its engines were separated from
    // settings and portraits. Restart below with the normal hosted engine set.
    family=await makeFamilyServer(options);
    const host=await signIn(family,key);
    const initial=await settings();
    assert.deepEqual(initial,await host('familyRead'));
    assert.equal(initial.team,null);
    assert.equal(initial.rules,null);
    const driver={name:'DRIVER',planet:'EARTH',role:0,bonus:[0,16,8,1],
      portrait:Buffer.alloc(2080).toString('base64'),voice:''};
    const rules={...original(),settings:fields.map(([,min])=>min),drivers:[driver],hiddenDrivers:[6,15],vehicles:familyVehicles()};
    await settings({revision:initial.revision,rules:{...rules,hiddenDrivers:[16]}},400);
    rules.weaponDamage=[1,3,0,2,2,1,0,0,1.5,5];
    await settings({revision:initial.revision,rules:{...rules,weaponDamage:rules.weaponDamage.with(9,12.5)}},400);
    rules.vehicles[1].armor=[2,5,8,10];
    rules.vehicles[3].capacity=[3,1,4];
    await settings({revision:initial.revision,rules:{...rules,opponents:[0,1,5,9]}},400);
    const first=await host('familySave',{revision:initial.revision,rules});
    assert.deepEqual(first.rules.hiddenDrivers,[6,15]);
    assert.deepEqual(await settings(),first);
    await settings({revision:initial.revision,rules:original()},409);
    family.closeFamily();
    family=await makeFamilyServer({privateDir:dir,stateDir:dir,env:{}});
    assert.equal(family.adminToken,null);
    const resumed=await signIn(family,key);
    assert.deepEqual(await resumed('familyRead'),first);
    rules.settings[0]=72;
    delete rules.hiddenDrivers;
    const second=await settings({revision:first.revision,rules});
    assert.notEqual(second.revision,first.revision);
    assert.deepEqual(second.rules,rules);
    await assert.rejects(resumed('familySave',{revision:first.revision,rules:original()}),/settings changed/);
    assert.deepEqual(await resumed('familyRead'),second);
  }finally{
    family?.closeFamily();
    await new Promise(resolve=>local.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
});

test('approval checks protect previews and repeat before a delayed shared write commits',async()=>{
  const admin={id:'owner',approved:true,admin:true},editor={id:'editor',approved:true};
  const invited={id:'invited',approved:true};
  let pause=false,writes=0;
  const entered=Promise.withResolvers(),release=Promise.withResolvers();
  const store={
    readDocument:async()=>{
      if(pause){entered.resolve();await release.promise;}
      return null;
    },
    readTeam:async()=>null,
    writeDocument:async()=>{writes++;}
  };
  const lobby=new FamilyCoordinator({registry:[admin,editor,invited],sharedSettings:{
    read:()=>readShared(store),save:(update,check)=>saveShared(store,update,check)
  }});
  function attach(device,preview=null) {
    const session={device,preview,messages:[],key:device.id};
    lobby.sessions.set(session.key,session);
    lobby.attach(session,{readyState:1,send:m=>session.messages.push(JSON.parse(m)),close:()=>{}});
    return session;
  }
  const owner=attach(admin),host=attach(editor),joining=attach(invited,{id:'another-room'});
  const read={type:'familyRead'};
  const {revision}=await lobby.action(host,read);
  const save={type:'familySave',revision,rules:original()};
  for(const action of [read,save])
    await assert.rejects(lobby.action(joining,action),/action is unavailable/);
  pause=true;
  const pending=lobby.action(host,save);
  await entered.promise;
  const queued=lobby.action(host,read);
  await lobby.action(owner,{type:'revoke',id:editor.id});
  release.resolve();
  await Promise.all([pending,queued].map(op=>assert.rejects(op,/action is unavailable/)));
  assert.equal(writes,0);
  await lobby.action(owner,save);
  assert.equal(writes,1);
  assert.ok(!joining.messages.some(m=>m.type==='familyChanged'));
});
