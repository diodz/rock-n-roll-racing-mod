import createRacer from './build/rnr.js';
import {boot,captureTitle,createTitle,prepare,atCount,catchUp} from './game.js';
import {qualify} from './benchmark.js';
import {RollbackTimeline} from './timeline.js';
import {InputLog,validateRows,canResume,usesLegacyHash,replayPrefixes,replayEngine,
  flowBuild,nativeBuild,firstNativeBuild,previousBuild,awardsBuild,skidBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild} from './storage.js';
import {digest,fingerprint,validateRules} from './rules.js';
import {cacheTitle,readTitle,cacheCheckpoint,restoreCheckpoint} from './checkpoint.js';
import {raceMusic} from './music-player.js';
import {takeRocketMasters} from '../coachwork.js';

const send=(type,fields={})=>postMessage({type,...fields});
const period=1000*655171/39375000;
let game, build, rulesId, activeRules, timeline, journal, seats, owner, session, generation=0;
let engines, careerBuild, lighting, localSleep, saver=false;
let controls=[0,0,0,0], edges=[0,0,0,0], muted=0, mode='idle';
let sampledAt;
let target=0,lastReport=0,frames=0,peakDepth=0,latest=0,dirty=0,lastSave=0,lastMark;
let boundary=0, legacyTicks=0, menuTicks=0, shopTicks=0, resultsTicks=0, reviewTicks=0, calloutTicks=0, legacyOpening=false, legacyFlow=false, hookTicks, agreedHash, anchors=[], mismatched=false;
const channel=new MessageChannel();
let sink, soundEpoch;
const listening=()=>soundEpoch!=null && mode!=='idle';
function playback(data){
  if(!listening())return;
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
  musicState=null;
  generation++;mode=next;lastReport=target=performance.now();frames=peakDepth=0;
  schedule();
}
function remember(tick,slot,hash){
  const m=game.module;
  const music=m._rnr_music_restore ? new Uint32Array(m.HEAPU8.buffer,m._rnr_music_view()+4,2).slice() : null;
  anchors[slot-18]={tick,slot,hash,music};
}
function publish(type='checkpoint'){
  if(!owner || !journal || boundary>journal.ticks){
    if(type==='pausedSave')send('saveUnavailable',{session});
    return;
  }
  const data={session,log:journal.slice(0,boundary),ticks:boundary,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hash:agreedHash,build:careerBuild};
  if(hookTicks)data.hookTicks=hookTicks;
  send(type,data);
  const anchor=anchors.find(a=>a?.tick===boundary && a.hash===agreedHash);
  if(anchor)void cacheCheckpoint(game,anchor.slot,{...data,owner,seats,rulesId,music:anchor.music});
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
let musicState;
function reportMusic(){
  const m=game.module;
  if(!m._rnr_music_view)return;
  const v=new Uint32Array(m.HEAPU8.buffer,m._rnr_music_view(),7);
  if(musicState && v[0]===musicState.scene && v[1]===musicState.grid && v[2]===musicState.winner &&
    v[4]===musicState.paused && v[6]===musicState.off && Math.abs(v[5]-musicState.duck)<256 &&
    Math.abs(v[3]-musicState.tick)<12)return;
  const [scene,grid,winner,tick,paused,duck,off]=v;
  // Restore the menu score after awards, even on a slow UI thread.
  if(!raceMusic(scene) || off)m._rnr_music_volume(100);
  musicState={scene,grid,winner,tick,paused,duck,off};
  send('music',musicState);
}
function step(){
  if(mode==='local'){
    if(sampledAt!==undefined)send('sample',{tick:latest,time:sampledAt});
    sampledAt=undefined;
    game.advance(controls,edges,false,latest++);
    const {setup,seats:count}=game.status;
    if(setup){stop();send('setup',{seats:count});return;}
    frames++;
  }else if(mode==='room'){
    const result=timeline.step(controls,edges);
    peakDepth=Math.max(peakDepth,timeline.tick-timeline.confirmed);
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
  reportMusic();
  edges.fill(0);
  const now=performance.now();
  if(now-lastReport>=1000){
    const stats=timeline?{...timeline.stats,delay:timeline.delay,depth:timeline.tick-timeline.confirmed,
      peakDepth,tick:timeline.tick,agreed:boundary}:null;
    send('metrics',{session,status:game.status,stats,fps:frames*1000/(now-lastReport)});
    lastReport=now;frames=peakDepth=0;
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
async function load({library,rules,qualified,hd,light,powerSaver}){
  saver=!!powerSaver;
  stop();
  // Only a previously tested device can overlap its own encrypted title
  // cache read with the private download. A changed build never uses it.
  const prior=/^[a-f0-9]{64}$/.test(qualified)?optionalStorage(readTitle(qualified)):null;
  const response=await fetch('./build/rnr.wasm',{cache:'no-store'});
  if(!response.ok) throw Error('Game access expired. Open the invitation again.');
  const wasmBinary=new Uint8Array(await response.arrayBuffer());
  [build,rulesId]=await Promise.all([digest(wasmBinary),fingerprint(rules)]);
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
  const cached=qualified===build ? await prior : null;
  const title=cached || fresh || createTitle(m,library);
  // Only the pinned release can switch modules. Keep enough to return to
  // its own title without fetching the user's library or the primary again.
  engines=build===nativeBuild && m._rnr_native_only?.()===1
    ? {library,active:'primary',primary:{create:createRacer,wasmBinary,title}} : null;
  lighting=light;
  game=prepare(m,library,activeRules,title);
  game.setSound(playback,listening);
  if(!cached && title)await optionalStorage(cacheTitle(build,title));
  game.display(15,hd,light,saver);
  game.show();
  // This is private to the local renderer, never a peer or a save file.
  const rockets=takeRocketMasters();
  postMessage({type:'loaded',build,rulesId,rockets},rockets?[rockets.buffer]:[]);
}
async function compatibility(role,current){
  const expected={compat:flowBuild,first:firstNativeBuild,previous:previousBuild,awards:awardsBuild,skid:skidBuild}[role];
  if(!expected)throw Error('Unknown compatibility engine.');
  const response=await fetch('./build/'+role+'/rnr.wasm',{cache:'no-store'});
  if(!current())return;
  if(!response.ok)throw Error('Compatibility engine unavailable. Check your connection and reopen the game.');
  const wasmBinary=new Uint8Array(await response.arrayBuffer());
  if(await digest(wasmBinary)!==expected)
    throw Error('Unexpected compatibility engine. Restore the verified Family build.');
  if(!current())return;
  const {default:create}=await import('./build/'+role+'/rnr.js');
  return {create,wasmBinary};
}
// The validated journal chooses a fixed release, never a peer-supplied URL.
async function selectEngine(role,token,id){
  if(!engines || engines.active===role)return;
  const native=role!=='compat';
  const current=()=>token===generation;
  const progress=(message,percent=0)=>{if(current())send('progress',{session:id,message,percent});};
  if(!engines[role])progress('Loading the compatibility engine');
  const target=engines[role] ?? await compatibility(role,current);
  if(!current())return;
  const m=await target.create({wasmBinary:target.wasmBinary});
  if(!current())return;
  if((m._rnr_native_only?.()===1)!==native)throw Error('Incompatible Family engine loader.');
  if(!engines[role]){
    // Test the secondary engine independently, once per worker. Keep the
    // result out of the primary engine's title cache and qualification key.
    boot(m,engines.library);
    const test=await qualify(m,percent=>{
      if(!current())throw Error('Recovery was interrupted.');
      progress('Testing compatibility engine',percent);
    },()=>{target.title=captureTitle(m);});
    if(!current())return;
    if(!test.pass)throw Error(test.reason+' Close busy apps and retry, or switch devices.');
    engines[role]=target;
  }
  // familyEngine owns module globals. Release its pool before rebinding
  // them. No anchors, timeline or trusted slots survive a module change.
  game.dispose();
  timeline=journal=null;anchors=[];loadedSeats=0;owner=false;
  game=prepare(m,engines.library,activeRules,target.title);
  engines.active=role;
  game.setSound(playback,listening);
  game.display(15,false,lighting,saver);
}
// A reused primary engine needs the replay switches reset before restoring a
// room, a neutral player-count snapshot or the local title.
function careerMode(source){
  if(build!==nativeBuild)return;
  game.module._rnr_legacy_divisions(+(source===twoDivisionBuild));
  game.module._rnr_legacy_spin_voice(+(source===nameOnlyBuild));
  game.module._rnr_legacy_prizes(+(source===twoDivisionBuild || source===singleDivisionBuild));
}
async function align(d){
  stop();
  owner=false;timeline=null;
  const token=generation;
  const {mask,hd,log,hash,saveBuild}=d;
  if(d.build!==build || d.rulesId!==rulesId)throw Error('Different builds or gameplay settings. Refresh every device.');
  const end=validateRows(log,d.seats);
  const prefixes=replayPrefixes(saveBuild,end,d.legacyTicks,d.menuTicks,d.shopTicks,d.resultsTicks,d.reviewTicks,d.calloutTicks,d.legacyOpening,d.legacyFlow,d.hookTicks,activeRules);
  const target=replayEngine(build,saveBuild,prefixes.legacyFlow);
  if(!canResume({build:saveBuild,rules:activeRules,ticks:end,...prefixes},build) ||
     (hash==null ? end || saveBuild!==build || prefixes.legacyFlow : !Number.isInteger(hash) || hash<0 || hash>0xffffffff))
    throw Error('This career needs a verified save from a compatible engine.');
  await selectEngine(target.role,token,d.session);
  if(token!==generation)return;
  if(target.role==='primary')careerMode(target.careerBuild);
  const incoming=new InputLog(log);
  // Never accelerate migrations from a checkpoint. Recreate the full
  // journal and check the source engine's hash on every peer first.
  const fromStart=d.fromStart || saveBuild!==target.careerBuild;
  let anchor;
  if(careerBuild===target.careerBuild && seats===d.seats && journal && !fromStart && legacyTicks===prefixes.legacyTicks &&
     menuTicks===prefixes.menuTicks && shopTicks===prefixes.shopTicks && resultsTicks===prefixes.resultsTicks &&
     reviewTicks===prefixes.reviewTicks && calloutTicks===prefixes.calloutTicks && legacyOpening===prefixes.legacyOpening &&
     legacyFlow===prefixes.legacyFlow && hookTicks===prefixes.hookTicks){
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
    await restoreCheckpoint(game,{owner:true,build:target.careerBuild,rulesId,seats:d.seats,ticks:end,...prefixes,hash,log},
      ()=>generation===token);
  if(token!==generation)return;
  journal=incoming;seats=d.seats;session=d.session;
  ({legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hookTicks}=prefixes);
  anchors=anchor?[anchor]:[];
  game.display(mask,hd);
  if(anchor){
    game.restore(anchor.slot);
    if(anchor.music)game.module._rnr_music_restore(...anchor.music);
  }
  else if(!cached) {
    game.module._rnr_music_restore?.(0,0);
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
  },()=>generation===token,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,hookTicks);
  if(token!==generation)return;
  boundary=lastSave=end; agreedHash=game.hash();dirty=0;lastMark=null;
  if(hash!=null && hash!==(usesLegacyHash(saveBuild)?game.legacyHash():agreedHash)) {send('mismatch',{session,boundary});return;}
  // Persist the verified replay version independently of the room manifest.
  careerBuild=target.careerBuild;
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
  send('aligned',{session,hash:agreedHash,ticks:end,nativeOnly:game.module._rnr_native_only?.()===1,careerBuild});
}
async function local(d,token){
  owner=false;timeline=null;localSleep=d.sleep;lighting=d.light;
  await selectEngine('primary',token);
  if(token!==generation)return;
  careerMode(build);
  game.restore(16);game.display(15,d.hd,lighting);clear();
  if(localSleep)mode='sleep';
  else start('local');
}
let loadedSeats=0, loadedLegacyOpening=false, loadedLegacyFlow=false;
self.onmessage=({data:d})=>{
  try {
    switch(d.type){
      case 'musicVolume':
        game?.module._rnr_music_volume?.(raceMusic(musicState?.scene) && !musicState.off ? d.gain : 100);
        break;
      case 'audio':
        sink?.close();sink=d.source;soundEpoch=d.epoch;
        break;
      case 'load':load(d).catch(fail);break;
      case 'local':{
        stop();
        const token=generation;
        local(d,token).catch(e=>{if(token===generation)fail(e);});
        break;
      }
      case 'localVisibility':
        localSleep=d.sleep;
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
      case 'display':
        lighting=d.light;saver=!!d.powerSaver;
        game?.display(d.mask,d.hd,d.light,saver);break;
      case 'ack':game?.ack(d.recycle);break;
      case 'input':
        for(let i=0;i<4;i++){
          const next=d.masks[i]||0;
          if(muted&(1<<i)){
            if(next&0xfff0)continue;
            muted&=~(1<<i);
          }
          const taps=((next & ~controls[i])|(d.taps?.[i]||0))&0xfff0;
          if(taps && (mode==='local' || (mode==='room' && (timeline?.localSeatMask&(1<<i)))) && Number.isFinite(d.time))
            sampledAt??=d.time;
          edges[i]|=taps; controls[i]=next;
        }
        break;
      case 'packet':
        // A final vote can arrive just before hold, with no intervening tick.
        if(timeline?.receive(d.packet,d.mask)){
          if(d.packet.type==='hash')committed();
          // Only the native timeline knows whether the requested history
          // is still available and the request was accepted this tick.
          else if(d.packet.type==='repair' && !(d.packet.missing & d.mask))
            send('bridge',{session:d.packet.epoch,mask:d.mask});
        }
        break;
    }
  }catch(e){fail(e);}
};
