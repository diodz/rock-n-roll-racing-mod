import assert from 'node:assert/strict';
import test from 'node:test';
import {FamilyCoordinator} from './family/coordinator.mjs';
import {Session,manifest} from '../web/family/session.js';
import {FamilyNet} from '../web/family/net.js';
import {routeMode,configurations} from '../web/family/routes.js';
import {original} from '../web/family/rules.js';

const build='b'.repeat(64),rulesId='c'.repeat(64);
function interrupted(t){
  const room={id:'room',epoch:4,started:true,leader:'a',seats:3,rules:manifest(build,original(),rulesId),
    peers:['a','b','c'].map((id,i)=>({id,online:true,mask:1<<i}))};
  const commands=[],messages=[],saves=[],events=[];
  const net={room,device:{id:'a'},connected:()=>true,drain:async()=>{},
    send:bytes=>messages.push(JSON.parse(new TextDecoder().decode(bytes)))};
  const s=new Session(net,{post:(name,value)=>commands.push({name,value}),render:()=>{},persist:d=>saves.push(d),
    error:assert.fail,hd:()=>false,diagnostics:{interrupt:()=>events.push('interrupt')}});
  globalThis.document={hidden:false};
  t.after(()=>{s.reset();delete globalThis.document;});
  s.update();s.loaded={build,rulesId};s.id=crypto.randomUUID();s.phase='playing';
  const receive=(id,data,standby=false)=>s.receive(id,new TextEncoder().encode(JSON.stringify({room:room.id,version:room.epoch,...data})),true,standby);
  const resume=s.id;
  const ready=(id,recovery=resume)=>{
    for(let i=0;i<3;i++)receive(id,{type:'pong',at:performance.now()});
    receive(id,{type:'ready',build,rulesId,started:true,measured:true,worst:155,recovery});
  };
  // Only the two guests lost their link. The creator is still connected.
  receive('b',{type:'pause',recovery:resume});
  receive('c',{type:'pause',recovery:resume});
  const checkpoint={type:'pausedSave',session:resume,ticks:60,build,hash:101,log:[[60,0,0,0,0,0,0,0,0]]};
  return {s,commands,messages,saves,events,ready,receive,checkpoint,net};
}

test('three-player recovery waits for the creator checkpoint and every original browser',async t=>{
  const {s,commands,messages,saves,events,ready,receive,checkpoint,net}=interrupted(t);
  assert.deepEqual(events,['interrupt']);
  assert.deepEqual(commands.map(c=>c.name),['hold','checkpoint']);
  ready('b');ready('c');s.poll();
  assert.equal(s.phase,'paused');
  s.peer('c',false);
  s.worker(checkpoint);
  assert.equal(s.phase,'paused');
  assert.deepEqual(saves,[checkpoint]);
  ready('c');
  net.available=false;s.poll();
  assert.equal(s.phase,'paused');
  net.available=true;s.poll();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.phase,'restoring');
  const starts=messages.filter(m=>m.type==='begin');
  assert.equal(starts.length,2);
  for(const start of starts){
    assert.equal(start.recovery,checkpoint.session);
    assert.equal(start.hash,checkpoint.hash);
    assert.equal(start.ticks,checkpoint.ticks);
  }
  assert.equal(commands.at(-1).name,'align');
  receive('b',{type:'pause',recovery:crypto.randomUUID()});
  assert.equal(s.phase,'restoring');
});

for(const reason of ['page reload','manual pause','lost checkpoint','hidden page']){
  test(reason+' prevents automatic recovery',t=>{
    const {s,messages,ready,checkpoint}=interrupted(t);
    if(reason==='manual pause')s.pause();
    if(reason==='hidden page')document.hidden=true;
    s.worker(reason==='lost checkpoint'?{type:'saveUnavailable',session:s.id}:checkpoint);
    ready('b');ready('c',reason==='page reload'?null:checkpoint.session);
    s.interrupt();s.poll();
    assert.equal(s.phase,'paused');
    assert.equal(messages.some(m=>m.type==='begin'),false);
  });
}

test('waking phone waits for all visible drivers, including one who just left again',async t=>{
  const {s,commands,ready,receive,checkpoint}=interrupted(t);
  document.hidden=true;
  ready('b');ready('c');s.worker(checkpoint);
  receive('b',{type:'pause',session:s.id,recovery:s.id});
  document.hidden=false;
  s.poll();
  assert.equal(s.phase,'paused');
  assert.equal(s.rejoining.has('b'),false);
  ready('b');s.poll();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.phase,'restoring');
  assert.equal(commands.filter(c=>c.name==='checkpoint').length,1);
  assert.equal(commands.at(-1).name,'align');
});

test('a second drop before or after go keeps the original recovery identity',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {s,commands,ready,receive,checkpoint}=interrupted(t);
  const original=s.id;
  s.worker(checkpoint);
  for(const started of [false,true]){
    ready('b');ready('c');s.poll();
    await new Promise(resolve=>setImmediate(resolve));
    const id=s.id;
    for(const player of ['a','b','c'])s.vote(player,checkpoint.hash);
    if(started)t.mock.timers.tick(900);
    assert.equal(s.phase,started?'playing':'restoring');
    if(started){
      receive('c',{type:'ready',build,rulesId,started:true,session:original,paused:true,recovery:original});
      receive('c',{type:'pause',session:original,recovery:original});
      receive('c',{type:'pause',session:original,recovery:null});
      assert.equal(s.phase,'playing','stale messages stopped a newer race');
    }
    s.peer('b',false);t.mock.timers.tick(1000);
    assert.equal(s.phase,'paused');
    assert.equal(s.recovery,original);
    assert.equal(s.suspended,false);
    if(started)s.worker({...checkpoint,session:id});
  }
  assert.equal(commands.filter(c=>c.name==='run').length,1);
  assert.equal(commands.filter(c=>c.name==='checkpoint').length,2);
});

test('an interrupted automatic save transfer relinks the stalled phone and retries the same checkpoint',async t=>{
  const {s,commands,ready,checkpoint,net}=interrupted(t);
  const repaired=[];
  net.repair=id=>repaired.push(id);
  net.drain=async id=>{if(id==='c')throw Error('History transfer stalled.');};
  s.worker(checkpoint);ready('b');ready('c');s.poll();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(repaired,['c']);
  assert.equal(s.phase,'paused');
  assert.equal(s.recovery,checkpoint.session);
  assert.equal(s.save,checkpoint);
  assert.ok(!commands.some(cmd=>cmd.name==='align'));
  net.drain=async()=>{};
  ready('b');ready('c');s.poll();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(s.phase,'restoring');
  assert.equal(commands.at(-1).name,'align');
});

test('a silent reconnection repairs only the nonresponding link, never a hidden phone answering pings',t=>{
  const {s,net,receive}=interrupted(t);
  const repairs=[];
  net.repair=id=>repairs.push(id);
  for(const id of ['b','c'])s.replies.set(id,performance.now()-6100);
  receive('b',{type:'pong',at:performance.now()});
  s.poll();
  assert.deepEqual(repairs,['c']);
  assert.equal(s.phase,'paused');
  assert.equal(s.rejoining.size,0);
  s.pause();
  s.replies.set('b',performance.now()-6100);
  s.poll();
  assert.deepEqual(repairs,['c']);
});

test('standby traffic fills only live input history, never readiness, timing or votes',t=>{
  const {s,commands,receive}=interrupted(t);
  s.diagnostics.packet=()=>assert.fail('copy affected active input metrics');
  const input={type:'input',epoch:s.id,seq:19};
  const before=commands.length;
  for(const phase of ['paused','restoring','playing']){
    s.phase=phase;
    receive('b',input,true);
    receive('b',{...input,epoch:'previous'},true);
    receive('b',{type:'pause'},true);
    receive('b',{type:'hash',epoch:s.id},true);
    assert.equal(s.phase,phase);
  }
  assert.deepEqual(commands.slice(before),[{name:'packet',value:{mask:2,packet:{
    ...input,seq:null,room:s.room.id,version:s.room.epoch}}}]);
});

test('backup copies are sparse and skip congestion, pauses and control messages',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const channel=()=>({sent:0,readyState:'open',bufferedAmount:0,send(){this.sent++;}});
  const path=()=>({control:channel(),inputs:channel(),health:{history:[]}});
  const a=path(),b=path();
  const peer={connected:true,...a,path:'direct',paths:new Map([['direct',a],['relay',b]])};
  const net=Object.assign(Object.create(FamilyNet.prototype),{peers:new Map([['b',peer]])});
  const burst=(kind='input')=>{for(let i=0;i<12;i++)net.send(new Uint8Array([1]),kind!=='input',null,kind);};
  net.monitor(true);
  burst();burst('hash');
  assert.equal(b.control.sent,2);
  assert.equal(peer.votes.length,8);
  b.control.bufferedAmount=8192;burst();
  b.control.bufferedAmount=0;net.monitor(false);burst();
  assert.equal(peer.votes.length,0);
  assert.deepEqual([a.inputs.sent,a.control.sent,b.inputs.sent,b.control.sent],[36,12,0,2]);
});

test('active inputs never trigger a repair request, short gaps repair without a relink',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const events=[],peer={connected:true,requestBridge:()=>events.push('copy'),failed:()=>events.push('lost')};
  const net=Object.assign(Object.create(FamilyNet.prototype),{peers:new Map([['b',peer]]),
    onEvent:e=>events.push(e.reason)});
  net.monitor(true);
  t.after(()=>net.monitor(false));
  for(let i=0;i<8;i++){peer.quiet=peer.controlQuiet=0;t.mock.timers.tick(500);}
  assert.deepEqual(events,[]);
  for(let i=0;i<6;i++){peer.controlQuiet=0;t.mock.timers.tick(500);}
  assert.deepEqual(events,['inputs-late','copy']);
  peer.quiet=0;t.mock.timers.tick(500);
  assert.deepEqual(events,['inputs-late','copy']);
});

test('replacing a signaling socket retires exactly its links, stale offers and duplicate relinks',async()=>{
  const host={device:{id:'a',approved:true}},guest={device:{id:'b'}},other={device:{id:'c'}};
  const socket={readyState:1,send(){},close(){}};
  const lobby=new FamilyCoordinator({registry:[host.device]});
  lobby.attach(host,socket);
  const room=await lobby.action(host,{type:'create',seats:3,mask:1});
  for(const [session,mask] of [[guest,2],[other,4]]){
    lobby.attach(session,socket);
    const {token}=await lobby.action(host,{type:'invite',mask});
    session.preview={mask,id:room.id,rules:room.rules};
    await lobby.action(session,{type:'claim',token});
  }
  await lobby.action(host,{type:'start'});
  const request={room:room.id,epoch:room.epoch,to:'b',generation:0};
  const replacement={device:{id:'b'}};
  lobby.attach(replacement,socket);
  lobby.detach(guest);
  assert.equal(room.started,true);
  assert.equal(room.epoch,request.epoch);
  assert.equal(room.peers[1].online,true);
  assert.equal(room.peers[1].mask,2);
  assert.deepEqual(room.links,{'a:b':1,'b:c':1});
  const signal={path:'direct',type:'offer',sdp:'test'};
  await assert.rejects(lobby.action(host,{...request,type:'signal',signal}));
  await lobby.action(host,{...request,type:'signal',signal,generation:1});
  await Promise.all([host,replacement].map(session=>lobby.action(session,{...request,type:'relink',
    to:session===host?'b':'a',generation:1})));
  assert.deepEqual(room.links,{'a:b':2,'b:c':1});
});

test('silent race monitor stops on pause and restarts with a fresh budget',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const events=[];
  const peer={connected:true,failed:()=>events.push('lost')};
  const net=Object.assign(Object.create(FamilyNet.prototype),{peers:new Map([['b',peer]])});
  net.monitor(true);t.mock.timers.tick(1500);net.monitor(false);t.mock.timers.tick(30000);
  assert.deepEqual(events,[]);
  net.monitor(true);t.mock.timers.tick(1500);
  assert.deepEqual(events,[]);
  t.mock.timers.tick(500);
  assert.deepEqual(events,['lost']);
  net.monitor(false);
});

test('arriving steering inputs cannot hide a silent reliable channel',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  let failures=0;
  const peer={connected:true,failed:()=>failures++};
  const net=Object.assign(Object.create(FamilyNet.prototype),{peers:new Map([['b',peer]])});
  net.monitor(true);
  for(let i=0;i<11;i++){peer.quiet=0;t.mock.timers.tick(500);}
  assert.equal(failures,0);
  t.mock.timers.tick(500);
  assert.equal(failures,1);
  net.monitor(false);
});

test('repair copies use only the requesting link, stay bounded and yield to control traffic',t=>{
  t.mock.timers.enable({apis:['setInterval']});
  const channel=()=>({sent:0,bufferedAmount:0,readyState:'open',send(){this.sent++;}});
  const link=()=>({connected:true,inputs:channel(),control:channel()});
  const a=link(),b=link(),net=Object.assign(Object.create(FamilyNet.prototype),{peers:new Map([['a',a],['b',b]])});
  const send=n=>{for(let i=0;i<n;++i)net.send(new Uint8Array([1]));};
  net.monitor(true);
  net.bridgeInputs('a');
  send(3);net.bridgeInputs('a');send(150);
  assert.deepEqual([a.inputs.sent,a.control.sent,b.inputs.sent,b.control.sent],[153,40,153,0]);
  a.control.bufferedAmount=8192;net.bridgeInputs('a');send(3);
  assert.equal(a.control.sent,40);
  net.monitor(false);
  assert.equal(a.bridge,0);
  net.monitor(true);
  a.control.bufferedAmount=0;send(6);
  assert.equal(a.control.sent,40);
  net.monitor(false);
});

test('a direct test negotiates no relay transport unless one peer requires relay',()=>{
  const room={peers:['direct','auto','forced'].map((routes,id)=>({id,routes}))};
  assert.equal(routeMode(room,0,1),'direct');
  assert.equal(routeMode(room,1,0),'direct');
  assert.equal(routeMode(room,0,2),'forced');
  const mixed=[{urls:['stun:example.org','turn:example.org'],username:'u',credential:'c'}];
  assert.deepEqual(configurations(mixed,'direct'),[
    {path:'direct',iceTransportPolicy:'all',iceServers:[{urls:['stun:example.org']}]}]);
  assert.equal(configurations(mixed,'forced',false,true)[0].iceTransportPolicy,'relay');
});
