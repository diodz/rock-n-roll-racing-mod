import test from 'node:test';
import assert from 'node:assert/strict';
import {Session,manifest} from '../web/family/session.js';
import {original} from '../web/family/rules.js';
import {unifiedBuild,rollbackBuild} from '../web/family/storage.js';

const build='b'.repeat(64),rulesId='c'.repeat(64);
const row=[60,0,0,0,0,0,0,0,0];
const encode=new TextEncoder();
function fixture(t,leader=true,engine=build){
  const room={id:'race',epoch:3,started:false,leader:'A',seats:2,rules:manifest(engine,original(),rulesId),
    peers:[{id:'A',online:true,mask:1},{id:'B',online:true,mask:2}]};
  const packets=[],posted=[],saved=[],errors=[];
  const net={room,device:{id:leader?'A':'B'},connected:()=>true,send:b=>packets.push(JSON.parse(new TextDecoder().decode(b))),
    start:async()=>{room.started=true;},drain:async()=>{}};
  const session=new Session(net,{post:(type,fields)=>posted.push({type,...fields}),render:()=>{},persist:d=>saved.push(d),
    error:e=>errors.push(e.message),hd:()=>false});
  globalThis.document={hidden:false};
  t.after(()=>{clearInterval(session.interval);session.reset();delete globalThis.document;});
  const receive=(data,reliable=true)=>session.receive(leader?'B':'A',encode.encode(JSON.stringify({room:room.id,version:room.epoch,...data})),reliable);
  const ready=()=>{
    for(let i=0;i<3;i++)receive({type:'pong',at:performance.now()});
    receive({type:'ready',build:engine,rulesId,measured:true,worst:218,started:room.started});
  };
  session.worker({type:'loaded',build:engine,rulesId});session.update();
  return {session,room,receive,ready,posted,saved,packets,errors,net};
}

test('lobby polling sleeps during play and while hidden, then resumes for recovery',t=>{
  const {session:s}=fixture(t);
  assert.ok(s.interval);
  document.hidden=true;s.poll();
  assert.equal(s.interval,null);
  document.hidden=false;s.poll();
  assert.ok(s.interval);
  s.id='live';s.phase='playing';s.poll();
  assert.equal(s.interval,null);
  s.pause();
  assert.ok(s.interval);
  s.reset();
  assert.equal(s.interval,null);
});

test('a recovery broadcast arriving during play rearms the guest timeout',t=>{
  const {session:s,room,receive}=fixture(t,false);
  room.started=true;s.id='live';s.phase='playing';s.poll();
  assert.equal(s.interval,null);
  receive({type:'begin',id:crypto.randomUUID(),ticks:60,rows:1,hash:42,saveBuild:build,delay:2,window:10});
  assert.equal(s.phase,'restoring');
  assert.ok(s.interval);
  s.progressAt=performance.now()-31000;s.poll();
  assert.equal(s.phase,'paused');
});

test('a long replay shows only the current peers and keeps the room alive while progressing',t=>{
  const {session:s,receive,packets}=fixture(t);
  s.room.started=true;s.id='live';s.phase='restoring';
  const progress={type:'progress',id:'live',percent:45};
  receive({...progress,id:'old'});
  receive({...progress,percent:101});
  receive({...progress,percent:'bad'});
  assert.equal(s.replay.size,0);
  s.progressAt=performance.now()-32000;
  receive(progress);s.poll();
  assert.equal(s.phase,'restoring');
  assert.equal(s.replay.get('B'),45);
  s.worker({type:'progress',session:'live',percent:50});
  assert.equal(packets.at(-1).percent,50);
  assert.equal(s.replay.get('A'),50);
  s.worker({type:'aligned',session:'live',hash:1});
  assert.equal(packets.at(-1).percent,100);
  s.reset();
  assert.equal(s.replay.size,0);
});

test('input diagnostics and gameplay share a decoded packet only from the current room',t=>{
  const {session:s,receive,room,posted}=fixture(t);
  const packets=[],reports=[];
  s.diagnostics={packet:(id,d)=>packets.push([id,d]),network:(d,id)=>reports.push([id,d])};
  s.id='live';s.phase='playing';
  const input={type:'input',epoch:'live'};
  const report={type:'diagnostics',epoch:'live',body:{ping:5}};
  for(const message of [input,report]){
    receive({...message,room:'other'});
    receive({...message,version:room.epoch-1});
    receive({...message,epoch:'before-recovery'});
    s.phase='paused';receive(message);s.phase='playing';
    room.peers[1].online=false;receive(message);
    room.peers[1].online=true;receive(message,message!==input);
  }
  assert.equal(packets.length,1);
  assert.equal(packets[0][0],'B');
  assert.equal(posted.at(-1).type,'packet');
  assert.equal(packets[0][1],posted.at(-1).packet);
  receive({...input,seq:123},true);
  assert.equal(posted.at(-1).packet.seq,null,'A reliable copy must not refresh the input age estimator');
  assert.equal(packets.length,1,'Reliable input copies must not mask datagram loss');
  assert.deepEqual(reports,[['B',report.body]]);
});

test('only accepted repairs in the current race activate a bridge to the requester',t=>{
  const {session:s,net,receive,posted,room}=fixture(t);
  const bridged=[];
  net.bridgeInputs=id=>bridged.push(id);
  s.id='live';s.phase='playing';
  receive({type:'repair',epoch:'live',start:14,mask:2,missing:1});
  assert.equal(posted.at(-1).packet.type,'repair');
  const accepted={type:'bridge',session:'live',mask:2};
  s.worker({...accepted,session:'previous'});
  s.worker({...accepted,mask:1});
  s.phase='paused';s.worker(accepted);s.phase='playing';
  room.peers[1].online=false;s.worker(accepted);room.peers[1].online=true;
  assert.deepEqual(bridged,[]);
  s.worker(accepted);
  assert.deepEqual(bridged,['B']);
});

test('a start waits for post-broadcast readiness and samples the worst guest link',async t=>{
  const {session:s,room,ready,receive,packets}=fixture(t);
  ready();assert.ok(s.canStart);
  await s.begin();s.update();
  assert.ok(room.started);assert.equal(s.canStart,false);
  receive({type:'ready',build,rulesId,measured:true,worst:30,started:false});
  s.poll();assert.equal(packets.some(p=>p.type==='begin'),false);
  ready();s.ready.set('B',performance.now()-5000);s.poll();assert.equal(s.canStart,false);
  ready();document.hidden=true;s.poll();assert.equal(s.canStart,false);
  document.hidden=false;s.poll();
  const begin=packets.find(p=>p.type==='begin');
  assert.equal(begin.delay,3);assert.equal(begin.window,12);
  assert.equal(begin.saveBuild,build);
});

test('only the expected paused checkpoint can release a creator save',t=>{
  const {session:s,saved,posted}=fixture(t);
  s.id='live';s.phase='playing';s.pause();
  assert.equal(s.pendingSave,'live');assert.equal(posted.at(-1).kind,'pausedSave');
  const data={type:'pausedSave',session:'live',ticks:60,hash:4,log:[row]};
  s.worker({...data,session:'stale'});assert.equal(saved.length,0);
  s.worker(data);s.worker(data);assert.equal(saved.length,1);assert.equal(s.pendingSave,null);
  s.phase='restoring';s.pause();assert.equal(s.pendingSave,null);
  s.reset();s.worker(data);assert.equal(saved.length,1);
});

test('drain failure or stalled recovery returns to a resumable pause',async t=>{
  const {session:s,room,net,ready}=fixture(t);
  room.started=true;s.suspended=true;s.update();ready();
  s.save={log:[row],hash:42,ticks:60,build};
  net.drain=async()=>{throw Error('Connection lost');};
  await assert.rejects(s.begin(),/Connection lost/);
  assert.equal(s.phase,'paused');assert.equal(s.starting,false);assert.equal(s.pendingSave,null);
  s.phase='restoring';s.progressAt=performance.now()-31000;s.poll();assert.equal(s.phase,'paused');
});

test('guest rejects partial history and cannot persist a remote checkpoint',t=>{
  const {session:s,room,receive,saved,posted,errors}=fixture(t,false);
  room.started=true;s.update();
  const id=crypto.randomUUID();
  receive({type:'begin',id,ticks:60,rows:1,hash:42,saveBuild:build,delay:2,window:10});
  receive({type:'end',id});
  assert.equal(s.phase,'paused');assert.equal(errors.length,1);
  assert.ok(!posted.some(p=>p.type==='align'));
  s.worker({type:'checkpoint',session:id,ticks:60,hash:42,log:[row]});
  assert.equal(saved.length,0);
});

const rosterBuild='7ca5c05724a5c0792d7d497964f29eb0fab9db931596d5aa51c018a60be2cff5';
for(const source of [rosterBuild,unifiedBuild]){
  test('creator and guest resume a '+(source===unifiedBuild?'native':'JS')+' journal on the rollback build',async t=>{
    const host=fixture(t,true,rollbackBuild), guest=fixture(t,false,rollbackBuild);
    for(const peer of [host,guest]){
      peer.room.started=true;peer.session.update();peer.ready();
    }
    host.session.save={build:source,log:[row],ticks:60,hash:42};
    async function sync(saveBuild,hash){
      host.packets.length=0;
      await host.session.begin();
      for(const p of host.packets)guest.receive(p);
      for(const peer of [host,guest]){
        const request=peer.posted.at(-1);
        assert.equal(request.type,'align');
        assert.equal(request.build,rollbackBuild);
        assert.equal(request.saveBuild,saveBuild);
        assert.equal(request.hash,hash);
        assert.deepEqual(request.log,[row]);
      }
    }
    await sync(source,42);
    host.session.phase='playing';host.session.pause();
    const resumedHash=source===unifiedBuild?42:84;
    host.session.worker({type:'pausedSave',session:host.session.id,build:rollbackBuild,log:[row],ticks:60,hash:resumedHash});
    host.ready();
    await sync(rollbackBuild,resumedHash);
    assert.equal(host.saved.length,1);
    assert.equal(guest.saved.length,0);
  });
}

test('unidentified, incompatible and unverified histories cannot start a guest replay',t=>{
  const {room,session,receive,posted}=fixture(t,false,rollbackBuild);
  room.started=true;session.update();
  for(const bad of [{},{saveBuild:build},{saveBuild:unifiedBuild,hash:null},{saveBuild:rollbackBuild,hash:null}]){
    const id=crypto.randomUUID();
    receive({type:'begin',id,ticks:60,rows:1,hash:42,delay:2,window:10,...bad});
    assert.equal(session.transfer,null);
  }
  assert.equal(posted.some(p=>p.type==='align'),false);
});
