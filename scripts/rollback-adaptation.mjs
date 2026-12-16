// Exercise the production controller in independent Wasm heaps, with no ROM.
// Optional --reference DIR replays identical pad traces and network conditions
// through a prior release. Input lead changes when pads are consumed, so each
// run must agree internally rather than matching the previous game's digest.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {RollbackTimeline} from '../web/family/timeline.js';

const {values}=parseArgs({options:{candidate:{type:'string'},reference:{type:'string'}}});
async function engines(dir){
  const loader=dir?pathToFileURL(resolve(dir,'rnr.js')):new URL('../.local/family/rnr.js',import.meta.url);
  const {default:create}=await import(loader);
  const wasmBinary=readFileSync(new URL('rnr.wasm',loader));
  return Promise.all(Array.from({length:4},()=>create({wasmBinary})));
}

const traces=[
  {name:'nearby',seats:2,lag:()=>1,delay:1},
  {name:'moderate',seats:2,lag:()=>3,delay:2},
  {name:'asymmetric',seats:2,lag:(_,from)=>from?8:2,jitter:1,loss:1,delay:3},
  {name:'one distant',seats:3,lag:(_,from,to)=>from===2 || to===2?6:1,jitter:2,loss:2,delay:3},
  {name:'jitter',seats:4,lag:()=>7,jitter:3,loss:4,delay:3},
  {name:'high RTT at setup',seats:4,lag:()=>7,jitter:3,loss:4,delay:3,high:true},
  {name:'recovery',seats:4,lag:t=>t>=420 && t<900?8:1,delay:1}
];
const digest=(state,row,t)=>[...row,t].reduce((n,v)=>Math.imul(n^v,16777619)>>>0,state);
const initial=2166136261;
// Address pseudo-randomness by time and directed edge. Extra repair packets
// or a different number of hash messages cannot move the loss/jitter trace.
function noise(t,from,to){
  let n=Math.imul(16*t+4*from+to+101,0x45d9f3b);
  n=Math.imul(n^(n>>>16),0x45d9f3b);
  return (n^(n>>>16))>>>0;
}
function run(modules,{name,seats,lag,jitter=0,loss=0,high=false}){
  const queue=new Map(), duration=1920;
  let clock=0;
  const peers=Array.from({length:seats},(_,from)=>{
    let state=initial,committed=initial;
    const slots=[],mask=1<<from,changes=[];
    const tl=new RollbackTimeline({
      module:modules[from],seats,localSeatMask:mask,delay:high?3:2,window:high?12:10,
      racing:()=>true,hash:()=>state,
      save:i=>{slots[i]=state;},restore:i=>{state=slots[i];},
      advance:(held,taps,_,tick)=>{state=digest(state,[...held,...taps],tick);},
      onConfirm:(tick,held,taps)=>{committed=digest(committed,[...held,...taps],tick);},
      onMismatch:t=>assert.fail(name+' divergent state at '+t),
      send(packet,reliable){
        for(let to=0;to<seats;to++){
          if(from===to)continue;
          const n=noise(clock,from,to);
          if(!reliable && n%100<loss)continue;
          const variation=(n>>>8)%(2*jitter+1)-jitter;
          const due=clock+Math.max(1,lag(clock,from,to)+variation);
          const inbox=queue.get(due)??[];
          inbox.push({packet,mask,to});
          if(!reliable && n%19===0)inbox.push({packet,mask,to});
          queue.set(due,inbox);
        }
      }
    });
    return {tl,changes,check(){tl.rewindToConfirmed();assert.equal(state,committed);}};
  });
  for(;clock<duration;clock++){
    for(const {packet,mask,to} of queue.get(clock)??[])peers[to].tl.receive(packet,mask);
    queue.delete(clock);
    const pads=[0,1,2,3].map(i=>((clock+7*i)%23<15?0x8000:8) |
      ((clock+5*i)%17<8?0x100:0x200) | ((clock+3*i)%53===0?0x4000:0));
    for(const {tl,changes} of peers){
      const old=tl.delay;
      tl.step(pads);
      assert.ok(tl.delay>=1 && tl.delay<=3 && Math.abs(tl.delay-old)<=1);
      if(tl.delay!==old)changes.push([clock+1,tl.delay]);
    }
  }
  const agreed=Math.min(...peers.map(p=>p.tl.agreed));
  assert.ok(agreed>=duration-120,name+' stalled at '+agreed);
  const log=peers[0].tl.log.slice(0,agreed);
  for(const {tl,check} of peers){
    assert.equal(tl.stats.mismatches,0);
    assert.ok(tl.stats.maxDepth<=tl.window);
    assert.deepEqual(tl.log.slice(0,agreed),log);
    check();
  }
  const replay=peers.map(p=>p.tl.stats.replayed);
  return {agreed,worst:Math.max(...replay),sum:replay.reduce((a,b)=>a+b,0),
    waits:peers.map(p=>p.tl.stats.stalls+p.tl.stats.paced),
    delay:peers.map(p=>p.tl.delay),changes:peers.map(p=>p.changes)};
}
const candidate=await engines(values.candidate);
const baseline=values.reference && await engines(values.reference);
for(const trace of traces){
  const current=run(candidate,trace),before=baseline && run(baseline,trace);
  console.log(trace.name,JSON.stringify({before,current}));
  assert.ok(current.delay.every(n=>n===trace.delay),trace.name+' did not settle');
  assert.ok(current.changes.every(c=>c.length<=(trace.name==='recovery'?5:1)),trace.name+' oscillation');
  if(trace.name==='recovery')assert.ok(current.changes.every(c=>c.some(([t,d])=>t<=600 && d===3)));
  if(before){
    assert.ok(current.agreed>=before.agreed && Math.max(...current.waits)<=Math.max(...before.waits),
      trace.name+' progress and waits');
  }
  if(before && trace.delay>1 && !trace.high){
    assert.ok(current.worst<before.worst,trace.name+' worst device replay budget');
    assert.ok(current.sum<before.sum,trace.name+' aggregate replay budget');
  }
}
