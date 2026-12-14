import createRacer from './build/rnr.js';
import {boot,prepare,atCount,catchUp} from './game.js';
import {qualify} from './benchmark.js';
import {RollbackTimeline} from './timeline.js';
import {InputLog,validateRows} from './storage.js';
import {digest,fingerprint,validateRules} from './rules.js';
import {cacheCheckpoint,restoreCheckpoint} from './checkpoint.js';

const send=(type,fields={})=>postMessage({type,...fields});
const period=1000*655171/39375000;
let game, build, rulesId, timeline, journal, seats, owner, session, generation=0;
let controls=[0,0,0,0], edges=[0,0,0,0], muted=0, mode='idle';
let sampledAt;
let target=0,lastReport=0,frames=0,latest=0,dirty=0,lastSave=0,lastMark;
let boundary=0, agreedHash, anchors=[], hashes=new Map(), mismatched=false;
const channel=new MessageChannel();
function clear(){
  sampledAt=undefined;
  controls.fill(0); edges.fill(0); muted=15;
}
function stop(){
  generation++; mode='idle';clear();
  if(timeline && !timeline.frozen)timeline.rewindToConfirmed();
}
function fail(e){
  stop();send('error',{message:e.message||String(e)});
}
function schedule(){
  const id=generation, ms=target-performance.now();
  if(ms<=1)channel.port2.postMessage(id);
  else setTimeout(()=>channel.port2.postMessage(id),ms);
}
channel.port1.onmessage=({data})=>{
  if(data!==generation || mode==='idle')return;
  try { step(); }catch(e){fail(e);}
};
function start(next){
  generation++;mode=next;lastReport=target=performance.now();frames=0;
  schedule();
}
function remember(t){
  const slot=18+((t/60)&1);
  game.save(slot);
  const hash=game.hash();
  anchors[slot-18]={tick:t,slot,hash};
  hashes.set(t,hash);
}
function advance(held,tapped,replay,tick){
  game.advance(held,tapped,replay,tick);
  if(!((tick+1)%60))remember(tick+1);
}
function publish(type='checkpoint'){
  if(!owner || !journal || boundary>journal.ticks){
    if(type==='pausedSave')send('saveUnavailable',{session});
    return;
  }
  const data={session,log:journal.slice(0,boundary),ticks:boundary,hash:agreedHash,build};
  send(type,data);
  const anchor=anchors.find(a=>a?.tick===boundary && a.hash===agreedHash);
  if(anchor)void cacheCheckpoint(game,anchor.slot,{...data,owner,seats,rulesId});
  lastSave=boundary;
}
function committed(){
  if(timeline.agreed>boundary){
    boundary=timeline.agreed; agreedHash=hashes.get(boundary);
    if(agreedHash==null)throw Error('Missing verified frame.');
    for(const t of hashes.keys())if(t<boundary)hashes.delete(t);
    if(owner && (boundary-lastSave>=1800 || (dirty && boundary>=dirty))){
      publish();dirty=0;
    }
  }
}
function step(){
  if(mode==='local'){
    game.advance(controls,edges,false,latest++);
    const {setup,seats:count}=game.status;
    if(setup){stop();send('setup',{seats:count});return;}
    frames++;
  }else if(mode==='room'){
    const result=timeline.step(controls,edges);
    if(mismatched){stop();send('mismatch',{session,boundary});return;}
    if(result.advanced){
      frames++;
      if(!game.racing()){
        const mark=game.milestone();
        if(mark!==lastMark){lastMark=mark;dirty=timeline.tick;}
      }
    }
    committed();
  }
  edges.fill(0);
  const now=performance.now();
  if(now-lastReport>=1000){
    const stats=timeline?{...timeline.stats,delay:timeline.delay,depth:timeline.tick-timeline.confirmed,
      tick:timeline.tick,agreed:boundary}:null;
    send('metrics',{session,status:game.status,stats,fps:frames*1000/(now-lastReport)});
    lastReport=now;frames=0;
  }
  target+=period;
  if(now-target>period*4)target=now;
  schedule();
}
async function load({rom,rules,qualified,hd}){
  stop();
  const response=await fetch('./build/rnr.wasm',{cache:'no-store'});
  if(!response.ok) throw Error('Game access expired. Open the invitation again.');
  const wasmBinary=new Uint8Array(await response.arrayBuffer());
  build=await digest(wasmBinary);
  rulesId=await fingerprint(rules);
  const m=await createRacer({wasmBinary});
  if(qualified!==build){
    boot(m,rom);
    const test=await qualify(m,percent=>send('progress',{message:'Testing race performance',percent}));
    send('tested',{build,test});
    if(!test.pass)throw Error(test.reason+' Close busy apps and retry, or switch devices.');
  }
  send('progress',{message:'Starting your game',percent:100});
  timeline=journal=null;anchors=[];hashes.clear();loadedSeats=0;owner=false;
  game=prepare(m,rom,validateRules(rules));
  game.display(15,hd);
  game.show();send('loaded',{build,rulesId});
}
async function align(d){
  stop();
  owner=false;
  const token=generation;
  const {mask,hd,log,hash}=d;
  if(d.build!==build || d.rulesId!==rulesId)throw Error('Different builds or gameplay settings. Refresh every device.');
  const end=validateRows(log,d.seats);
  const incoming=new InputLog(log);
  let anchor;
  if(seats===d.seats && journal && !d.fromStart){
    for(const a of anchors.filter(Boolean).sort((a,b)=>b.tick-a.tick)){
      if(a.tick>end || a.tick>journal.ticks || a.tick>boundary)continue;
      if(JSON.stringify(journal.slice(0,a.tick))===JSON.stringify(incoming.slice(0,a.tick))){
        anchor=a;break;
      }
    }
  }
  // An input log is the only portable save. A matching, authenticated
  // checkpoint can accelerate only the creator's own browser on reload.
  // Never cache or accept machine data from another participant.
  const cached=!anchor && !d.fromStart && d.owner===true && end>0 &&
    await restoreCheckpoint(game,{owner:true,build,rulesId,seats:d.seats,ticks:end,hash,log},
      ()=>generation===token);
  if(token!==generation)return;
  journal=incoming;seats=d.seats;session=d.session;
  game.display(mask,hd);
  if(anchor)game.restore(anchor.slot);
  else if(!cached) {
    if(d.seats===loadedSeats)game.restore(17);
    else {atCount(game,seats);loadedSeats=seats;}
  }
  anchors=anchor?[anchor]:[];hashes.clear();
  const at=cached ? end : (anchor?.tick||0);
  if(end>at)await catchUp(game,incoming.slice(at),at,t=>{
    if(token!==generation)throw Error('Recovery was interrupted.');
    send('progress',{session,message:'Restoring race',percent:Math.round(100*(t-at)/(end-at))});
  },()=>generation===token);
  if(token!==generation)return;
  boundary=lastSave=end; agreedHash=game.hash();dirty=0;lastMark=null;
  if(hash!=null && hash!==agreedHash) {send('mismatch',{session,boundary});return;}
  owner=d.owner;
  if(end && end%60===0)remember(end);
  mismatched=false;
  timeline=new RollbackTimeline({seats,localSeatMask:mask,startTick:end,observer:d.observer,
    epoch:session,retainLog:false,window:d.window||10,delay:d.delay||2,
    save:game.save,restore:game.restore,racing:game.racing,advance,hash:game.hash,
    onSample(tick){
      if(sampledAt!==undefined)send('sample',{tick,time:sampledAt});
      sampledAt=undefined;
    },
    onConfirm(t,h,p){journal.append(h,p);},
    onRewind(tick){send('rewind',{tick});},
    onMismatch(){mismatched=true;},
    send:(packet,reliable)=>send('packet',{packet,reliable})
  });
  send('aligned',{session,hash:agreedHash,ticks:end});
}
let loadedSeats=0;
self.onmessage=({data:d})=>{
  try {
    switch(d.type){
      case 'load':load(d).catch(fail);break;
      case 'local':timeline=null;game.restore(16);game.display(15,d.hd);clear();start('local');break;
      case 'hold':stop();break;
      case 'checkpoint':publish(d.kind);break;
      case 'align':{
        const task=align(d), token=generation;
        task.catch(e=>{if(token===generation)fail(e);});
        break;
      }
      case 'run':
        if(d.session===session && timeline && !timeline.frozen){clear();start('room');}
        break;
      case 'display':game?.display(d.mask,d.hd);break;
      case 'ack':game?.ack();break;
      case 'input':
        for(let i=0;i<4;i++){
          const next=d.masks[i]||0;
          if(muted&(1<<i)){if(!next)muted&=~(1<<i);continue;}
          const taps=(next & ~controls[i])|(d.taps?.[i]||0);
          if(taps && mode==='room' && (timeline?.localSeatMask&(1<<i)) && Number.isFinite(d.time))
            sampledAt??=d.time;
          edges[i]|=taps; controls[i]=next;
        }
        break;
      case 'packet':
        if(timeline && d.packet.epoch===session) timeline.receive(d.packet,d.mask);
        break;
    }
  }catch(e){fail(e);}
};
