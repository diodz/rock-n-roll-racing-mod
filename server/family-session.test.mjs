import test from 'node:test';
import assert from 'node:assert/strict';
import {Session,manifest} from '../web/family/session.js';
import {original} from '../web/family/rules.js';

const build='b'.repeat(64),rulesId='c'.repeat(64);
const row=[60,0,0,0,0,0,0,0,0];
const encode=new TextEncoder();
function fixture(t,leader=true){
  const room={id:'race',epoch:3,started:false,leader:'A',seats:2,rules:manifest(build,original(),rulesId),
    peers:[{id:'A',online:true,mask:1},{id:'B',online:true,mask:2}]};
  const packets=[],posted=[],saved=[],errors=[];
  const net={room,device:{id:leader?'A':'B'},connected:()=>true,send:b=>packets.push(JSON.parse(new TextDecoder().decode(b))),
    start:async()=>{room.started=true;},drain:async()=>{}};
  const session=new Session(net,{post:(type,fields)=>posted.push({type,...fields}),render:()=>{},persist:d=>saved.push(d),
    error:e=>errors.push(e.message),hd:()=>false});
  globalThis.document={hidden:false};
  t.after(()=>{clearInterval(session.interval);session.reset();delete globalThis.document;});
  const receive=data=>session.receive(leader?'B':'A',encode.encode(JSON.stringify({room:room.id,version:room.epoch,...data})),true);
  const ready=()=>{
    for(let i=0;i<3;i++)receive({type:'pong',at:performance.now()});
    receive({type:'ready',build,rulesId,measured:true,worst:218,started:room.started});
  };
  session.worker({type:'loaded',build,rulesId});session.update();
  return {session,room,receive,ready,posted,saved,packets,errors,net};
}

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
  s.save={log:[row],hash:42,ticks:60};
  net.drain=async()=>{throw Error('Connection lost');};
  await assert.rejects(s.begin(),/Connection lost/);
  assert.equal(s.phase,'paused');assert.equal(s.starting,false);assert.equal(s.pendingSave,null);
  s.phase='restoring';s.progressAt=performance.now()-31000;s.poll();assert.equal(s.phase,'paused');
});

test('guest rejects partial history and cannot persist a remote checkpoint',t=>{
  const {session:s,room,receive,saved,posted,errors}=fixture(t,false);
  room.started=true;s.update();
  const id=crypto.randomUUID();
  receive({type:'begin',id,ticks:60,rows:1,hash:42,delay:2,window:10});
  receive({type:'end',id});
  assert.equal(s.phase,'paused');assert.equal(errors.length,1);
  assert.ok(!posted.some(p=>p.type==='align'));
  s.worker({type:'checkpoint',session:id,ticks:60,hash:42,log:[row]});
  assert.equal(saved.length,0);
});
