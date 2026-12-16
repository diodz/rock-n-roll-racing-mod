import createRacer from './build/rnr.js';
import {boot,captureTitle,createTitle,prepare,atCount,catchUp} from './game.js';
import {qualify} from './benchmark.js';
import {RollbackTimeline} from './timeline.js';
import {InputLog,validateRows,canResume,usesLegacyHash,replayPrefixes} from './storage.js';
import {digest,fingerprint,validateRules} from './rules.js';
import {cacheTitle,readTitle,cacheCheckpoint,restoreCheckpoint} from './checkpoint.js';

const send=(type,fields={})=>postMessage({type,...fields});
const period=1000*655171/39375000;
let game, build, rulesId, activeRules, timeline, journal, seats, owner, session, generation=0;
let controls=[0,0,0,0], edges=[0,0,0,0], muted=0, mode='idle';
let sampledAt;
let target=0,lastReport=0,frames=0,latest=0,dirty=0,lastSave=0,lastMark;
let boundary=0, legacyTicks=0, menuTicks=0, shopTicks=0, resultsTicks=0, reviewTicks=0, calloutTicks=0, legacyOpening=false, legacyFlow=false, agreedHash, anchors=[], mismatched=false;
const channel=new MessageChannel();
let sink, soundEpoch;
function playback(data){
  if(soundEpoch==null || mode==='idle')return;
  const bytes=data.corrections??data.audio;
  // Only a room needs tick tags. The title and solo game play plain PCM.
  const packet=mode==='room'?data:bytes;
  if(sink)sink.postMessage(packet,[bytes]);
  else postMessage({type:'sound',epoch:soundEpoch,packet},[bytes]);
}
function clear(){
  sampledAt=undefined;
  controls.fill(0); edges.fill(0); muted=15;
}
function stop(){
  generation++; mode='idle';clear();
  if(timeline && !timeline.frozen)timeline.rewindToConfirmed();
}
function fail(e){
  // A failed restore or archive must not prevent the first error reaching the UI.
  try {stop();} catch {timeline=null;}
  send('error',{message:e.message||String(e)});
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
function remember(tick,slot,hash){
  anchors[slot-18]={tick,slot,hash};
}
function publish(type='checkpoint'){
  if(!owner || !journal || boundary>journal.ticks){
    if(type==='pausedSave')send('saveUnavailable',{session});
    return;
  }
  const data={session,log:journal.slice(0,boundary),ticks:boundary,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hash:agreedHash,build};
  send(type,data);
  const anchor=anchors.find(a=>a?.tick===boundary && a.hash===agreedHash);
  if(anchor)void cacheCheckpoint(game,anchor.slot,{...data,owner,seats,rulesId});
  lastSave=boundary;
}
function committed(){
  if(timeline.agreed>boundary){
    boundary=timeline.agreed; agreedHash=timeline.agreedHash;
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
// A blocked storage request must never hold a player outside the room.
async function optionalStorage(task) {
  let timer;
  try {
    return await Promise.race([task,new Promise(resolve=>{
      timer=setTimeout(()=>resolve(null),500);
    })]);
  } finally { clearTimeout(timer); }
}
async function load({library,rules,qualified,hd,light}){
  stop();
  const response=await fetch('./build/rnr.wasm',{cache:'no-store'});
  if(!response.ok) throw Error('Game access expired. Open the invitation again.');
  const wasmBinary=new Uint8Array(await response.arrayBuffer());
  build=await digest(wasmBinary);
  rulesId=await fingerprint(rules);
  const prior=qualified===build?optionalStorage(readTitle(build)):null;
  const m=await createRacer({wasmBinary});
  let fresh;
  if(qualified!==build){
    boot(m,library);
    const test=await qualify(m,percent=>send('progress',{message:'Testing race performance',percent}),
      ()=>{fresh=captureTitle(m);});
    send('tested',{build,test});
    if(!test.pass)throw Error(test.reason+' Close busy apps and retry, or switch devices.');
  }
  send('progress',{message:'Starting your game',percent:100});
  timeline=journal=null;anchors=[];loadedSeats=0;owner=false;
  activeRules=validateRules(rules);
  const cached=await prior;
  const title=cached || fresh || createTitle(m,library);
  game=prepare(m,library,activeRules,title);
  game.setSound(playback);
  if(!cached && title)await optionalStorage(cacheTitle(build,title));
  game.display(15,hd,light);
  game.show();send('loaded',{build,rulesId});
}
async function align(d){
  stop();
  owner=false;timeline=null;
  const token=generation;
  const {mask,hd,log,hash,saveBuild}=d;
  if(d.build!==build || d.rulesId!==rulesId)throw Error('Different builds or gameplay settings. Refresh every device.');
  const end=validateRows(log,d.seats);
  const prefixes=replayPrefixes(saveBuild,end,d.legacyTicks,d.menuTicks,d.shopTicks,d.resultsTicks,d.reviewTicks,d.calloutTicks,d.legacyOpening,d.legacyFlow);
  const migrating=saveBuild!==build;
  if(!canResume({build:saveBuild,rules:activeRules},build) || (hash==null && (end || migrating || prefixes.legacyFlow)))
    throw Error('This career needs a verified save from a compatible engine.');
  const incoming=new InputLog(log);
  // Never accelerate migrations from a checkpoint. Recreate the full
  // journal and check the source engine's hash on every peer first.
  const fromStart=d.fromStart || migrating;
  let anchor;
  if(seats===d.seats && journal && !fromStart && legacyTicks===prefixes.legacyTicks &&
     menuTicks===prefixes.menuTicks && shopTicks===prefixes.shopTicks && resultsTicks===prefixes.resultsTicks &&
     reviewTicks===prefixes.reviewTicks && calloutTicks===prefixes.calloutTicks && legacyOpening===prefixes.legacyOpening &&
     legacyFlow===prefixes.legacyFlow){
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
  const cached=!anchor && !fromStart && d.owner===true && end>0 &&
    await restoreCheckpoint(game,{owner:true,build,rulesId,seats:d.seats,ticks:end,...prefixes,hash,log},
      ()=>generation===token);
  if(token!==generation)return;
  journal=incoming;seats=d.seats;session=d.session;
  ({legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow}=prefixes);
  anchors=anchor?[anchor]:[];
  game.display(mask,hd);
  if(anchor)game.restore(anchor.slot);
  else if(!cached) {
    if(seats===loadedSeats && legacyOpening===loadedLegacyOpening && legacyFlow===loadedLegacyFlow)game.restore(17);
    else {
      loadedSeats=0;
      atCount(game,seats,legacyOpening,legacyFlow);
      loadedSeats=seats;
      loadedLegacyOpening=legacyOpening;
      loadedLegacyFlow=legacyFlow;
    }
  }
  const at=cached ? end : (anchor?.tick||0);
  if(end>at)await catchUp(game,incoming.slice(at),at,t=>{
    if(token!==generation)throw Error('Recovery was interrupted.');
    send('progress',{session,message:'Restoring race',percent:Math.round(100*(t-at)/(end-at))});
  },()=>generation===token,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks);
  if(token!==generation)return;
  boundary=lastSave=end; agreedHash=game.hash();dirty=0;lastMark=null;
  if(hash!=null && hash!==(usesLegacyHash(saveBuild)?game.legacyHash():agreedHash)) {send('mismatch',{session,boundary});return;}
  // Only the current build and current hash leave the worker for votes,
  // recovery, autosaves and subsequent exports.
  owner=d.owner;
  if(end && end%60===0){
    const slot=18+((end/60)&1);
    game.save(slot);
    remember(end,slot,agreedHash);
  }
  mismatched=false;
  timeline=new RollbackTimeline({seats,localSeatMask:mask,startTick:end,observer:d.observer,
    epoch:session,retainLog:false,window:d.window||10,delay:d.delay||2,
    module:game.module,pool:game.pool,frame:game.frame,corrections:game.corrections,resetViews:game.resetViews,
    onAnchor:remember,onRuns:rows=>journal.appendRuns(rows,seats),
    onSample(tick){
      if(sampledAt!==undefined)send('sample',{tick,time:sampledAt});
      sampledAt=undefined;
    },
    onRewind(tick){send('rewind',{tick});},
    onMismatch(){mismatched=true;},
    send:(packet,reliable)=>send('packet',{packet,reliable})
  });
  if(activeRules.tour && game.status.champion!==undefined)game.show();
  send('aligned',{session,hash:agreedHash,ticks:end});
}
let loadedSeats=0, loadedLegacyOpening=false, loadedLegacyFlow=false;
self.onmessage=({data:d})=>{
  try {
    switch(d.type){
      case 'audio':
        sink?.close();sink=d.source;soundEpoch=d.epoch;
        break;
      case 'load':load(d).catch(fail);break;
      case 'local':
        timeline=null;game.restore(16);game.display(15,d.hd,d.light);clear();
        if(d.sleep){generation++;mode='sleep';}
        else start('local');
        break;
      case 'localVisibility':
        // Invalidate scheduled ticks without rewinding the solo game. The
        // fresh target on wake also prevents a burst of catch-up frames.
        if(d.sleep && mode==='local'){generation++;mode='sleep';clear();}
        else if(!d.sleep && mode==='sleep')start('local');
        break;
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
      case 'display':game?.display(d.mask,d.hd,d.light);break;
      case 'ack':game?.ack();break;
      case 'input':
        for(let i=0;i<4;i++){
          const next=d.masks[i]||0;
          if(muted&(1<<i)){
            if(next&0xfff0)continue;
            muted&=~(1<<i);
          }
          const taps=((next & ~controls[i])|(d.taps?.[i]||0))&0xfff0;
          if(taps && mode==='room' && (timeline?.localSeatMask&(1<<i)) && Number.isFinite(d.time))
            sampledAt??=d.time;
          edges[i]|=taps; controls[i]=next;
        }
        break;
      case 'packet':
        // A final vote can arrive just before hold, with no intervening tick.
        if(timeline?.receive(d.packet,d.mask) && d.packet.type==='hash')committed();
        break;
    }
  }catch(e){fail(e);}
};
