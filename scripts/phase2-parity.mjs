// Run after python scripts/web.py family. No game data or network required.
// Exercise the worker's compiled timeline and its pre-migration JS reference
// with the same simulated inputs, routing, clocks and local snapshot callbacks.
// Freeze delay for both versions. The Phase 18 adaptation policy has its own
// trace comparisons in rollback-adaptation.mjs. Pacing remains enabled.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createRacer from '../.local/family/rnr.js';
import {RollbackTimeline as Native} from '../web/family/timeline.js';
import {RollbackTimeline as Reference} from './timeline-reference.mjs';

const wasmBinary=readFileSync(new URL('../.local/family/rnr.wasm',import.meta.url));
const modules=[];
const gas=0x8000,left=0x200,right=0x100,action=0x4000;
const initial=2166136261;
const digest=(s,row,t)=>[...row,t].reduce((h,n)=>Math.imul(h^n,16777619)>>>0,s);
const tally={steps:0,packets:0,rewinds:0,replayed:0,repairs:0,paced:0};

function simulator(Timeline,config,racing,module) {
  const slots=Array(16), events=[], sent=[];
  let state=initial, timeline;
  timeline=new Timeline({
    ...config,module,adaptive:false,
    save(i){
      assert.ok(i>=0 && i<slots.length);
      slots[i]=state;
      events.push(['save',i,state]);
    },
    restore(i){
      assert.notEqual(slots[i],undefined,'rollback needs a saved slot');
      state=slots[i];
      events.push(['restore',i,state]);
    },
    advance(held,taps,replay,tick){
      const row=[...held,...taps];
      state=digest(state,row,tick);
      events.push(['advance',tick,replay,row,state]);
    },
    hash:()=>state,
    racing:()=>racing(timeline?.tick??config.startTick??0,state),
    // Compare the actual wire representation. JS can round lag to -0,
    // which the JSON transport and native integer both transmit as 0.
    send:(packet,reliable)=>sent.push({packet:JSON.parse(JSON.stringify(packet)),reliable}),
    onSample:t=>events.push(['sample',t]),
    onConfirm:(t,h,p)=>events.push(['confirm',t,...h,...p]),
    onRewind:t=>events.push(['rewind',t]),
    onMismatch:(...args)=>events.push(['mismatch',...args])
  });
  function call(method,args){
    const result=timeline[method](...args);
    const {tick,agreed,confirmed,frozen,delay,stats,log}=timeline;
    return {result,state,tick,agreed,confirmed,frozen,delay,stats,logLength:log.length,
      events:events.splice(0),sent:sent.splice(0)};
  }
  return {timeline,call};
}

async function device(id,config,racing=()=>true) {
  // Each browser worker owns one module, including its input history.
  const m=modules[id]??=await createRacer({wasmBinary});
  assert.equal(typeof m._rnr_timeline_step_frame,'function','Rebuild the phase 2 family engine.');
  const js=simulator(Reference,config,racing);
  const wasm=simulator(Native,config,racing,m);
  assert.ok(m.rnrTimeline,'timeline did not attach to the compiled module');
  const outbound=[],hashes=new Map();
  function call(method,...args) {
    const expected=js.call(method,args);
    const actual=wasm.call(method,args);
    try { assert.deepEqual(actual,expected); }
    catch(error) {
      console.error('Timeline divergence on device',id,'at',expected.tick,method,args);
      throw error;
    }
    if(method==='reset') hashes.clear();
    for(const {packet} of expected.sent)
      if(packet.type==='hash') hashes.set(packet.tick,packet.hash);
    if(hashes.has(expected.agreed))
      assert.equal(wasm.timeline.agreedHash,hashes.get(expected.agreed),'agreed save hash');
    outbound.push(...expected.sent);
    if(method==='step') tally.steps++;
    if(method==='receive') tally.packets++;
    return actual.result;
  }
  return {tl:wasm.timeline,outbound,call,
    finish(){
      const {stats,log}=wasm.timeline;
      assert.deepEqual(log,js.timeline.log);
      tally.rewinds+=stats.rollbacks;
      for(const key of ['replayed','repairs','paced']) tally[key]+=stats[key];
      wasm.timeline.dispose?.();
    }
  };
}

// Use one seeded delivery schedule. Only packets that both implementations
// emitted identically get queued. Reliable replies still incur network delay.
async function mesh({masks,rtt,jitter=0,loss=0,burst=false,asymmetric=false,start=0}) {
  let seed=733;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const seats=Math.log2(1+masks.reduce((a,b)=>a|b,0)), queue=new Map();
  const peers=await Promise.all(masks.map((localSeatMask,i)=>device(i,{
    seats,localSeatMask,startTick:start,epoch:'2eb5ed5b-5f59-4046-bdfd-120b4eb8ee59',
    observer:masks.includes(0)
  },t=>t-start>=65 && t-start<307 || t-start>=373)));
  const checkpoint=Math.ceil((start+600)/60)*60;
  for(let clock=0;clock<1500 && peers.some(p=>p.tl.agreed<checkpoint);clock++) {
    for(const {to,packet,mask} of queue.get(clock)??[]) peers[to].call('receive',packet,mask);
    queue.delete(clock);
    for(const [id,p] of peers.entries()) {
      if(burst && id===1 && clock>=400 && clock<434) continue;
      const pads=masksFor(clock);
      p.call('step',pads);
      for(const {packet,reliable} of p.outbound.splice(0)){
        for(let to=0;to<peers.length;to++){
          if(id===to)continue;
          if(!reliable && (random()<loss || burst&&id===0&&clock>=191&&clock<=220))continue;
          const lag=rtt*(asymmetric ? (to>id ? .2 : .8) : .5);
          const due=clock+Math.max(1,Math.round((lag+jitter*(random()-.5))/16.64));
          const pending=queue.get(due)??[];
          const item={packet,to,mask:masks[id]};
          pending.push(item);
          if(!reliable && random()<.1) pending.push(item);
          queue.set(due,pending);
        }
      }
    }
  }
  const history=peers[0].tl.log.slice(0,checkpoint-start);
  for(const {tl,finish} of peers){
    assert.ok(tl.agreed>=checkpoint,'stalled at '+tl.tick+'/'+tl.confirmed+'/'+tl.agreed);
    assert.equal(tl.stats.mismatches,0);
    assert.ok(tl.stats.maxDepth<=12);
    assert.equal(tl.log.length,tl.confirmed-start);
    assert.deepEqual(tl.log.slice(0,checkpoint-start),history);
    finish();
  }
  console.log('Matched through tick',checkpoint,'at',rtt,'ms RTT, seat masks',masks.join('/'));
}

function masksFor(t){
  return [0,1,2,3].map(i=>((t+3*i)%19<13?gas:0)|((t+7*i)%61<30?8:0)|
    ((t+5*i)%29<9?left:right)|((t+7*i)%53===0?action:0));
}

async function boundaries(){
  const {call,tl,outbound,finish}=await device(0,{seats:2,localSeatMask:1,epoch:3,startTick:58,window:12});
  const input=(start,rows)=>({type:'input',mask:2,epoch:3,start,tick:start,ack:58,rows});
  const receive=packet=>call('receive',packet,2);
  const good=input(58,[[left|8],[gas|8]]);
  for(const packet of [null,{...good,epoch:2},{...good,mask:1},{...good,tick:123},
    {...good,ack:59},{...good,start:57},{...good,rows:[[gas],[1]]},
    {...good,rows:[[8<<16]]},
    {...good,rows:[[left],[NaN]]},{...good,rows:[[2**32]]},
    {...good,rows:[[gas,gas]]},{...good,rows:[[gas],null]},
    {...good,rows:Array(10).fill([gas])}])assert.equal(receive(packet),false);
  assert.equal(receive(good),true);
  assert.equal(receive(input(59,[[left],[action]])),false);
  assert.equal(receive(input(60,[[right]])),true);
  const repair={type:'repair',epoch:3,mask:2,start:58,missing:1};
  assert.ok(receive(repair));
  assert.equal(receive(repair),false,'one repair reply per clock');
  assert.ok(outbound.some(r=>r.reliable&&r.packet.type==='input'));
  for(let i=0;i<20;i++)call('step',[gas],[i===3?action:0]);
  assert.equal(tl.tick,73);
  assert.equal(call('rewindToConfirmed'),61);
  assert.ok(tl.frozen);
  call('reset',{epoch:4,startTick:58,localSeatMask:1});
  assert.equal(receive(good),false);
  for(let i=0;i<3;i++)call('step');
  // Receive a wrong hash before knowing what the remote player pressed.
  // Detect it only once the corrected state has reached tick 60.
  assert.ok(receive({type:'hash',epoch:4,mask:2,tick:60,hash:0xffffffff}));
  assert.equal(tl.frozen,false);
  assert.ok(receive({...good,epoch:4}));
  assert.ok(call('step').waiting);
  assert.ok(tl.frozen);
  assert.equal(tl.stats.mismatches,1);
  assert.equal(tl.agreed,58);
  finish();
}

// When reliable votes cross, a newer vote can be held but cannot move the
// agreement boundary past an earlier period without the earlier vote.
async function votes(){
  const {call,tl,outbound,finish}=await device(0,{
    seats:4,localSeatMask:5,delay:1,epoch:42,adaptive:false
  });
  for(let t=0;t<120;t++){
    assert.ok(call('receive',{type:'input',epoch:42,mask:10,start:t,tick:t,ack:t,
      rows:[[gas,left]]},10));
    assert.ok(call('step',masksFor(t)).advanced);
  }
  const hashes=outbound.filter(s=>s.packet.type==='hash').map(s=>s.packet);
  assert.deepEqual(hashes.map(h=>h.tick),[60,120]);
  assert.ok(call('receive',{...hashes[1],mask:10},10));
  assert.equal(tl.agreed,0);
  assert.ok(call('receive',{...hashes[0],mask:10},10));
  assert.equal(tl.agreed,120);
  assert.equal(call('receive',{...hashes[1],mask:10},10),false);
  finish();
}

// A new action received late can take the race into a menu. Replay must
// stop there, wait for real input, and preserve the one-frame local tap.
async function transition(){
  const inMenu=digest(digest(digest(initial,Array(8).fill(0),0),Array(8).fill(0),1),
    [gas,action,0,0,gas,0,0,0],2);
  const {call,tl,finish}=await device(0,{seats:2,localSeatMask:1},(_,s)=>s!==inMenu);
  for(let t=0;t<9;t++)call('step',[gas]);
  const input=(start,rows)=>({type:'input',epoch:0,mask:2,start,tick:start,ack:start,rows});
  assert.ok(call('receive',input(0,[[0],[0],[action]]),2));
  assert.deepEqual(call('step',[],[action]),{advanced:false,replayed:1,waiting:true});
  assert.equal(tl.tick,3);
  assert.equal(tl.confirmed,3);
  assert.ok(call('receive',input(3,Array(9).fill([0])),2));
  for(let i=0;i<9;i++)assert.ok(call('step').advanced);
  assert.equal(tl.log[11][4],action);
  finish();
}

await boundaries();
await votes();
await transition();
for(const scenario of [
  {masks:[1,2],rtt:5},
  {masks:[3,4],rtt:30,jitter:6,loss:.001},
  {masks:[3,12],rtt:120,jitter:20,loss:.005,start:1998527},
  {masks:[1,2,4,8],rtt:190,jitter:15,loss:.02,burst:true,asymmetric:true},
  {masks:[0,1,2,4,8],rtt:220,jitter:35,loss:.02},
  {masks:[1,6,8],rtt:300,jitter:50,loss:.05},
  {masks:[1,2],rtt:175,jitter:25,asymmetric:true}
]) await mesh(scenario);
for(const n of Object.values(tally))assert.ok(n>0);
console.log('PASS compiled timeline matched JS reference',tally);
