import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {Diagnostics} from '../web/family/diagnostics.js';

// Keep the packet contract testable on source-only checkouts. After a family
// build, exercise the real controller with one isolated heap per simulated peer.
const binary=new URL('../.local/family/rnr.wasm',import.meta.url);
const built=existsSync(binary);
const {RollbackTimeline}=await import(built?'../web/family/timeline.js':'../scripts/timeline-reference.mjs');
const modules=[];
let next=0;
if(built){
  const {default:createRacer}=await import('../.local/family/rnr.js');
  const wasmBinary=readFileSync(binary);
  for(let i=0;i<5;i++)modules.push(await createRacer({wasmBinary}));
}else console.info('Source-only timeline contract. Build the family engine to test Wasm.');

const gas=0x8000, right=0x100, left=0x200, button=0x4000;
const empty=()=>[0,0,0,0];
const digest=(state,h,tap,t)=>[...h,...tap,t].reduce((n,v)=>Math.imul(n^v,16777619)>>>0,state);
function simulate(options={}) {
  const slots=Array(16);
  let state=2166136261;
  const sent=[],shown=[],confirmed=[],rewound=[],mismatches=[];
  const tl=new RollbackTimeline({
    module:modules[next++%5],seats:2,localSeatMask:1,
    save(i) {
      assert.ok(i>=0 && i<16);
      slots[i]=state;
    },
    restore(i) {
      assert.notEqual(slots[i],undefined,'rewind must use a saved checkpoint');
      state=slots[i];
    },
    advance(h,tap,replay,tick) {
      state=digest(state,h,tap,tick);
      if(!replay) shown.push(tick);
    },
    hash:()=>state,
    racing:()=>true,
    onRewind:t=>rewound.push(t),
    onConfirm:(t,h,p)=>confirmed.push([t,h.slice(),p.slice()]),
    onMismatch:(...args)=>mismatches.push(args),
    send:(packet,reliable)=>sent.push({packet,reliable}),
    ...options,
  });
  return {tl,sent,shown,confirmed,rewound,mismatches,state:()=>state};
}
const input=(start,rows,mask=2,epoch=0)=>({
  type:'input',epoch,mask,start,tick:start,ack:start,rows
});

test('sample each device once and preserve short local taps during menu stalls',()=>{
  const {tl,sent}=simulate({seats:4,localSeatMask:5,delay:2,menuDelay:3,racing:()=>false});
  assert.ok(tl.step([gas,left,right,button]).waiting);
  const first=sent[0];
  assert.equal(first.reliable,false);
  assert.deepEqual(first.packet.rows,[[0,0],[0,0],[gas*65537,right*65537]]);
  tl.step();
  tl.step([button]);
  tl.step();
  assert.equal(tl.tick,0);
  assert.ok(tl.receive(input(0,Array.from({length:7},()=>[0,0]),10),10));
  for(let i=0;i<6;i++) assert.ok(tl.step().advanced);
  assert.deepEqual(tl.log[2],[gas,0,right,0,gas,0,right,0]);
  assert.deepEqual(tl.log[4],[0,0,0,0,button,0,0,0]);
  assert.deepEqual(tl.log[5],Array(8).fill(0));
  assert.equal(tl.stats.predicted,0);
});

test('predict continuous controls, never repeat actions, and batch corrections',()=>{
  const {tl,shown,confirmed,rewound,state}=simulate();
  assert.ok(tl.receive(input(0,[[gas|button|left]]),2));
  for(let i=0;i<7;i++) tl.step([gas]);
  assert.equal(tl.confirmed,1);
  assert.equal(tl.rows.get(1).held[1],gas|left);
  assert.equal(tl.rows.get(1).tapped[1],0);
  assert.ok(tl.receive(input(3,[[gas|right],[gas|right],[0],[0],[0]]),2));
  assert.ok(tl.receive(input(1,[[gas|left],[gas|right]]),2));
  const result=tl.step();
  assert.equal(result.replayed,5);
  assert.deepEqual(rewound,[2]);
  assert.equal(tl.stats.rollbacks,1);
  assert.deepEqual(shown,[0,1,2,3,4,5,6,7]);
  assert.equal(confirmed.length,8);
  assert.equal(state(),confirmed.reduce((s,[t,h,p])=>digest(s,h,p,t),2166136261));
});

test('stop at prediction limit and rewind to confirmed state before changing seats and epoch',()=>{
  const {tl,sent,state}=simulate({window:24,startTick:147,epoch:45});
  const baseline=state();
  for(let i=0;i<20;i++) tl.step([gas]);
  assert.equal(tl.tick,147+12);
  assert.equal(tl.confirmed,147);
  assert.ok(sent.some(({packet,reliable})=>reliable&&packet.type==='repair'&&packet.start===147));
  assert.equal(tl.rewindToConfirmed(),147);
  assert.equal(state(),baseline);
  assert.equal(tl.step().waiting,true);
  tl.reset({startTick:147,epoch:46,localSeatMask:3});
  assert.equal(tl.receive(input(147,[[0]],2,45),2),false);
  for(let i=0;i<360;i++) assert.ok(tl.step([gas,left]).advanced);
  assert.equal(tl.tick,507);
  assert.equal(tl.confirmed,507);
  assert.equal(tl.agreed,480);
  assert.equal(tl.log.length,360);
  assert.deepEqual(tl.log[2],[gas,left,0,0,gas,left,0,0]);
  assert.equal(tl.delay,1);
});

test('reject spoofed seats, stale generations, conflicting duplicate inputs and invalid batches atomically',()=>{
  const {tl}=simulate();
  const good=input(0,[[left],[gas]]);
  for(const [packet,mask] of [[null,2],[good,1],[input(0,[[1]],1),1],[input(0,[[0]],4),4],
    [input(0,[[]],0),0],[input(0,[[0]],2,3),2],[input(-1,[[0]]),2],[input(2**32,[[0]]),2],
    [input(99,[[0]]),2],[input(0,[[gas],[1]]),2],[input(0,[[gas],null]),2],
    [input(0,[[gas],[NaN]]),2],[input(0,[[0,0]]),2],[input(0,Array(10).fill([0])),2],
    [{...good,ack:2},2],[{...good,type:'x'},2]]) {
    assert.equal(tl.receive(packet,mask),false);
  }
  assert.equal(tl.rows.get(0).known,1);
  assert.equal(tl.receive(good,2),true);
  assert.equal(tl.receive(good,2),true);
  assert.equal(tl.receive(input(1,[[left],[right]]),2),false);
  assert.equal(tl.rows.get(2),undefined);
  tl.step();
  assert.equal(tl.log[0][1],left);
});

test('confirmed hashes use corrected state, arrive out of order and freeze on mismatch',()=>{
  const {tl,sent,mismatches,state}=simulate({startTick:58});
  tl.step(); tl.step(); tl.step();
  assert.equal(sent.some(m=>m.packet.type==='hash'),false);
  const peerHash={type:'hash',mask:2,epoch:0,tick:60,hash:3456};
  assert.equal(tl.receive(peerHash,2),true);
  assert.equal(tl.frozen,false);
  assert.equal(tl.receive(input(58,[[left],[gas],[right]]),2),true);
  tl.step();
  assert.equal(tl.frozen,true);
  assert.equal(tl.agreed,58);
  assert.deepEqual(mismatches,[[60,state(),3456,2]]);
  assert.equal(tl.stats.mismatches,1);
  const packet=sent.find(m=>m.packet.type==='hash');
  assert.equal(packet.reliable,true);
  assert.equal(packet.packet.hash,state());
  assert.equal(tl.step().waiting,true);
});

test('correction can end the race early, waiting safely at the first menu action',()=>{
  let race=true;
  const q=simulate({racing:()=>race,advance:(h)=>{ if(h[1]&button) race=false; }});
  for(let i=0;i<9;i++) q.tl.step([gas]);
  q.tl.receive(input(0,[[0],[0],[button]]),2);
  const result=q.tl.step();
  assert.equal(result.replayed,1);
  assert.ok(result.waiting);
  assert.equal(q.tl.confirmed,3);
  assert.equal(q.tl.tick,3);
  q.tl.receive(input(3,[[0]]),2);
  assert.equal(q.tl.step().advanced,true);
});

// Deterministic clock and simulated unreliable datagrams. The reliable channel
// also has network delay. Compare each peer with an input-complete replay.
function mesh({masks,rtt,loss=0,burst=false,jitter=0,asymmetric=false,seed=733}) {
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const seats=Math.log2(1+masks.reduce((n,m)=>n|m,0));
  const queue=new Map();
  const observer=masks.includes(0);
  let time=0;
  const sims=masks.map((mask,id)=>simulate({
    seats,localSeatMask:mask,observer,
    racing:()=> {
      const t=sims[id].tl.tick;
      return t>=65 && t<307 || t>=373;
    },
    send:(packet,reliable)=>{
      for(let to=0;to<masks.length;to++) {
        if(to===id) continue;
        if(!reliable && (random()<loss || burst&&id===0&&time>=191&&time<=220)) continue;
        const lag=rtt*(asymmetric ? (to>id?.2:.8) : .5);
        const due=time+Math.max(1,Math.round((lag+jitter*(random()-.5))/16.64));
        const list=queue.get(due)??[];
        const item={packet,to,mask};
        list.push(item);
        if(!reliable && random()<.10) list.push(item);
        queue.set(due,list);
      }
    }
  }));
  for(;time<1200 && sims.some(s=>s.tl.agreed<600);time++) {
    for(const {packet,to,mask} of queue.get(time)??[]) sims[to].tl.receive(packet,mask);
    queue.delete(time);
    for(const s of sims) {
      // A temporarily slow device should recover while other peers keep
      // sending input history and pacing themselves at the prediction limit.
      if(burst && s===sims[1] && time>=400 && time<434) continue;
      const pads=empty().map((_,i)=>
        ((time+3*i)%19<13?gas:0)|((time+5*i)%29<9?left:right)|((time+7*i)%53===0?button:0));
      s.tl.step(pads);
    }
  }
  let canonical=2166136261;
  for(const [t,row] of sims[0].tl.log.slice(0,600).entries())
    canonical=digest(canonical,row.slice(0,4),row.slice(4),t);
  for(const {tl,mismatches,confirmed} of sims) {
    assert.deepEqual(mismatches,[]);
    assert.ok(tl.agreed>=600,'stalled after '+time+' clocks at '+tl.tick+'/'+tl.confirmed+'/'+tl.agreed);
    assert.equal(confirmed.length,tl.confirmed);
    assert.deepEqual(tl.log.slice(0,600),sims[0].tl.log.slice(0,600));
    assert.equal(confirmed.slice(0,600).reduce((n,[t,h,p])=>digest(n,h,p,t),2166136261),canonical);
    assert.ok(tl.stats.maxDepth<=12);
    assert.ok(tl.rows.size<160);
  }
  return sims;
}
for(const [ms,masks,loss,jitter] of [
  [5,[1,2],0,0],
  [30,[3,4],.001,6],
  [120,[3,12],.005,20],
  [175,[1,2,4,8],.01,24],
  [220,[0,1,2,4,8],.02,35],
  [300,[1,6,8],.05,50]
]) {
  test(ms+' ms RTT, '+(loss*100)+'% loss, device masks '+masks,()=>{
    const sims=mesh({masks,rtt:ms,loss,jitter});
    if(ms>=120) assert.ok(sims.every(s=>s.tl.stats.rollbacks>0));
    if(ms===5) assert.ok(sims.every(s=>s.tl.stats.stalls<=1));
  });
}

test('reliable gap repair after a burst and pacing during a stalled peer recover across four devices',()=>{
  const sims=mesh({masks:[1,2,4,8],rtt:190,burst:true,asymmetric:true,loss:.02,jitter:15});
  assert.ok(sims.some(s=>s.tl.stats.repairs>0&&s.tl.stats.stalls>0));
});

test('compensate asymmetric paths without charging every correction to the same device',()=>{
  const peers=mesh({masks:[1,2],rtt:175,asymmetric:true,jitter:25});
  const [a,b]=peers.map(s=>s.tl.stats);
  assert.ok(a.paced+b.paced>0);
  assert.ok(a.paced+b.paced<20,'hysteresis prevents schedule oscillation');
  assert.ok(a.replayed<2*b.replayed && b.replayed<2*a.replayed,
    'similar replay workload after stabilizing');
});

test('short local actions are acknowledged when actually queued, including menu backpressure',()=>{
  const samples=[];
  const {tl}=simulate({onSample:t=>samples.push(t),delay:1,menuDelay:2,racing:()=>false});
  tl.step([gas]);
  tl.step([gas]);
  tl.step([right]);
  tl.step();
  assert.deepEqual(samples,[1]);
  tl.receive(input(0,[[0],[0]]),2);
  tl.step();
  tl.step();
  assert.deepEqual(samples,[1,3]);
});

test('diagnostics summarize real tick acknowledgments, delayed packets and RTT variation without identifiers',async()=>{
  const net={
    room:{peers:[{id:'owner-key',mask:5},{id:'peer-key',mask:10}]},
    device:{id:'owner-key'},
    stats:async()=>[{id:'peer-key',route:'relay',protocol:'udp',address:'192.168.1.1',rttMs:141}]
  };
  const sent=[];
  const d=new Diagnostics(null,net,s=>sent.push(s));
  d.input([gas,0,right,0]);
  d.sample(4,performance.now()-30);
  d.frame(3);
  await d.metrics({stats:{delay:2,maxDepth:4,token:'secret'},fps:60});
  assert.equal(sent[0].p95Ms,null);
  d.frame(5);
  d.underrun();
  for(const seq of [1,4,3,4,5,6,7,8,9,11,10,12,13,14,15,null])
    d.packet('peer-key',{type:'input',epoch:1,seq});
  d.network({name:'secret',simFps:59,p95Ms:75,protocol:'secret'},'peer-key');
  net.stats=async()=>[{id:'peer-key',route:'relay',protocol:'udp',rttMs:159}];
  await d.metrics({stats:{delay:2,maxDepth:4,token:'secret'},fps:60});
  const result=d.report(), [self,peer]=result.devices;
  assert.equal(result.worstP95Ms,Math.max(self.metrics.p95Ms,75));
  assert.equal(result.devicesSampled,2);
  assert.equal(self.players,'P1 + P3');
  assert.equal(self.metrics.underruns,1);
  assert.ok(self.metrics.p95Ms>=29);
  assert.equal(peer.link.missing,1);
  assert.equal(peer.link.duplicatesOrLate,1);
  assert.equal(peer.link.jitterMs,18);
  assert.equal(peer.link.medianMs,141);
  assert.equal(peer.link.protocol,'udp');
  assert.equal(peer.link.route,'relay');
  assert.doesNotMatch(JSON.stringify([sent,result]),/secret|owner-key|peer-key|192\.168/);
  assert.equal(result.worstRaceP95Ms,null);
  assert.equal(self.metrics.menuPresses,1);
  d.sample(7,performance.now()-43);
  d.frame(7,true);
  d.network({raceP95Ms:71,menuP95Ms:241,p95Ms:241},'peer-key');
  await d.metrics({stats:{},fps:60});
  const race=d.report();
  const local=race.devices[0].metrics;
  assert.equal(local.menuP95Ms,self.metrics.menuP95Ms);
  assert.equal(local.racePresses,1);
  assert.equal(local.menuPresses,1);
  assert.ok(local.raceP95Ms>=42);
  assert.equal(race.raceDevicesSampled,2);
  assert.equal(race.worstRaceP95Ms,Math.max(local.raceP95Ms,71));
  assert.equal(race.worstP95Ms,Math.max(local.p95Ms,241));
  d.reset();
  assert.equal(d.report().worstP95Ms,null);
  assert.equal(d.report().worstRaceP95Ms,null);
});

test('lobby route comparison shows both paths and exports only measurements',async t=>{
  const original=globalThis.document;
  globalThis.document={createElement:()=>({})};
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  const display={replaceChildren(...nodes){this.text=nodes.map(n=>n.textContent).join('\n');}};
  const direct={medianMs:122.34,p90Ms:168,lossPercent:12.5,samples:8,address:'10.0.0.1'};
  const relay={medianMs:96,p90Ms:103,lossPercent:0,samples:8,token:'secret'};
  const link={id:'guest',route:'relay',comparison:{mode:'auto',reason:'faster',direct,relay,credentials:'secret'}};
  const net={room:{peers:[{id:'owner',mask:1},{id:'guest',mask:2}]},device:{id:'owner'},stats:async()=>[link]};
  const sent=[];
  const d=new Diagnostics(display,net,s=>sent.push(s));
  d.frame(1);
  const before=d.last;
  await d.refreshLinks();
  assert.equal(d.frames,1);
  assert.equal(d.last,before);
  assert.equal(sent.length,0);
  assert.match(display.text,/P2 · relay/);
  assert.match(display.text,/Direct 122\.3 ms \(12\.5% loss\) · Relay 96 ms/);
  const report=()=>d.report().devices[1].link.comparison;
  assert.deepEqual(report(),{mode:'auto',reason:'faster',
    direct:{medianMs:122.3,p90Ms:168,lossPercent:12.5,samples:8},
    relay:{medianMs:96,p90Ms:103,lossPercent:0,samples:8}});
  await d.metrics({stats:{},fps:60});
  assert.equal(sent.length,1);
  assert.ok(!('comparison' in sent[0]));
  assert.doesNotMatch(JSON.stringify(d.report()),/secret|owner|guest|10\.0\.0\.1/);
  for(const [mode,reason,route,expected] of [
    ['auto','testing','connecting',/Checking available connections/],
    ['auto','close','direct',/direct preferred/],
    ['auto','only','direct',/Only the direct route/],
    ['auto','only','relay',/Only the relay/],
    ['forced','forced','relay',/Relay-only/],
    ['legacy','legacy','direct',/older version/]
  ]){
    link.route=route;link.comparison={mode,reason};
    await d.refreshLinks();
    assert.match(display.text,expected);
  }
  link.comparison={mode:'auto',reason:'only',relay:{medianMs:'secret',p90Ms:Infinity,lossPercent:-1,samples:0.5}};
  await d.refreshLinks();
  assert.deepEqual(report().relay,{medianMs:null,p90Ms:null,lossPercent:null,samples:null});
  link.comparison.reason='untrusted text';
  await d.refreshLinks();
  assert.equal(report(),null);
});

test('late peer statistics cannot overwrite a fresh route, reset or changed room',async()=>{
  const room={epoch:1,peers:[{id:'other',mask:2}]};
  const net={room,device:{id:'self'}};
  const d=new Diagnostics(null,net);
  const read=()=>d.report().devices[0].link?.route;
  async function late(action) {
    let finish;
    net.stats=()=>new Promise(resolve=>{finish=resolve;});
    const old=d.refreshLinks();
    await action();
    finish([{id:'other',route:'relay'}]);
    await old;
  }
  await late(async()=>{
    net.stats=async()=>[{id:'other',route:'direct'}];
    await d.refreshLinks();
  });
  assert.equal(read(),'direct');
  await late(()=>d.reset());
  assert.equal(read(),undefined);
  await late(()=>room.epoch++);
  assert.equal(read(),undefined);
  await late(()=>{net.room={...room};});
  assert.equal(read(),undefined);
});
