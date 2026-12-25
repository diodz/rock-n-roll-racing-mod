import {createSoundtrack} from './soundtrack.js';
import {drawStandings} from '../standings.js';
import {drawPrizeWheel} from '../prize-wheel.js';
import {worldEffects} from '../world-fx.js';
import {FamilyNet} from './net.js';
import {Session,manifest,verify} from './session.js';
import {Diagnostics} from './diagnostics.js';
import {readGame,importGame,downloadGame,removeGame,persistentStorage,careers,saveCareer,readCareer,
        deleteCareer,exportCareer,importCareer,canResume,careerRules,nativeBuild} from './storage.js';
import {original,validateRules,validatePreview,selectableCount,describe,details,refreshFamilyDrivers} from './rules.js';
import {parsePreset,readChoice,refreshChoice,setApplied} from './editor-presets.js';
import {driverMedia,builtInDrivers} from '../characters.js';
import * as input from '../input.js';
import {frameLoop,idleAudio} from '../lifecycle.js';
import {presenter,preferences,racePreferences} from '../display.js';
import {remaster} from '../remaster.js';
import {familyPortrait} from '../portraits.js';
import {lightFlags} from '../race-light.js';
import {drawTitleNumber} from '../hd-labels.js';
import {palette} from '../showroom.js';
import {useRocketMasters} from '../coachwork.js';

const $=id=>document.getElementById(id);
const make=(tag,text,cls)=>{
  const el=document.createElement(tag);
  if(text!=null)el.textContent=text;
  if(cls)el.className=cls;
  return el;
};
const show=(id,visible)=>{$(id).hidden=!visible;};
const panel=$('panel'), body=$('body'), stage=$('stage');
let editor;
const info=message=>{$('note').textContent=message;};
const status=message=>{$('line').textContent=message;};
let alertTimer;
function error(e){
  const msg=e.message||String(e);
  if(panel.open)info(msg);
  else {
    clearTimeout(alertTimer);$('alert').textContent=msg;show('alert',true);
    alertTimer=setTimeout(()=>show('alert',false),10000);
  }
}
const safe=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(error);
const button=(text,action,cls)=>{
  const b=make('button',text,cls);b.onclick=safe(action);return b;
};
function dialog(name){
  $('heading').textContent=name;body.replaceChildren();info('');
  if(!panel.open)panel.showModal();
  clearInput();
  localVisibility();
}
$('close').onclick=()=>{if(!editor || editor.canClose())panel.close();};
panel.oncancel=e=>{if(editor && !editor.canClose())e.preventDefault();};
panel.onclose=()=>{
  music.stopPreview();
  if(editor){editor.dispose();editor=null;}
  clearInput();$('close').hidden=false;
  localVisibility();
};
function label(name,field){
  const l=make('label',name);l.append(field);return l;
}
function select(name,values,value,change){
  const el=make('select');
  for(const [id,title] of values)el.add(new Option(title,id));
  el.value=value;el.onchange=()=>change(el.value);
  return label(name,el);
}
function summary(target,r,names,abilities){
  target.replaceChildren(...describe(r,names,abilities).map(line=>make('div',line)));
  if(r.settings || r.fleet || r.vehicles || r.weaponDamage){
    const more=make('details');
    more.append(make('summary','All gameplay values'),make('pre',details(r)));target.append(more);
  }
}
function seats(mask){return [0,1,2,3].filter(i=>mask&(1<<i));}
const seatList=mask=>seats(mask).map(i=>'P'+(i+1)).join(' + ')||'Spectator';
const query=new URLSearchParams(location.search);
let worker,loaded=false,local=false,gameBytes,pending,initial=true,creator,loading=false,leaving=false;
let hostChoice,rules,prefs=preferences(JSON.parse(localStorage.getItem('family-graphics')||'null')||
  {mode:'remastered',wide:true,performance:'auto',reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches});
let shown=0,measureStart=0,slow=0,fast=0,limited=0;
let powerSaver=localStorage.getItem('family-power-saver')==='1';
const hd=()=>prefs.mode==='remastered';
// Apply race limits to the renderer and worker without changing saved choices.
const raceQuality=()=>prefs.performance==='speed' && prefs.effects!=='off'?
  {...prefs,effects:'low'}:racePreferences(prefs);
const light=()=>!powerSaver && !limited && hd()?lightFlags(raceQuality()):0;
const updateDisplay=()=>post('display',{mask:local?15:session.me?.mask??1,hd:hd(),light:light(),powerSaver});
function post(type,fields={}){
  if(type==='hold'||type==='align')routeSound(false);
  if(type==='run'||type==='local'){
    previous=[];
    routeSound(!fields.sleep);
  }
  worker?.postMessage({type,...fields});
}
const net=new FamilyNet({relayOnly:query.get('relay')==='1',directOnly:query.get('direct')==='1',onEvent:event=>safe(onEvent)(event),
  onData:(id,bytes,reliable,standby)=>{
    try{session.receive(id,bytes,reliable,standby);}catch(e){error(e);}
  }
});
const stats=make('div');stats.id='stats';
const diagnostics=new Diagnostics(()=>panel.open && stats.isConnected?stats:null,net,d=>{
  if(net.room && session.phase==='playing')session.send({type:'diagnostics',epoch:session.id,body:d});
});
const session=new Session(net,{post,render:roomView,error,persist:safe(persist),hd,diagnostics});
const screens=Array.from($('screens').children);
const screens2d=screens.map(s=>s.getContext('2d',{alpha:false}));
const plugin=remaster({get:()=>null,entry:()=>null,count:0},{load:familyPortrait});
const filters=screens.map(s=>presenter(s,{plugin,onFailure:()=>status('Original picture · GPU unavailable')}));
let audio,ctx,gain,muted=false,autoTouch=null,controller=false;
let soundWanted=false,soundEpoch=0,soundClock;
const music=createSoundtrack({stage,session,net,post,error,audio:()=>({ctx,gain}),library:()=>gameBytes});
// The audio and video queues must be independent. Rotate both ends on
// pause, room changes and worker replacement so stale ticks cannot play.
function routeSound(active){
  soundWanted=active;
  music.route(active,!muted && ctx?.state==='running');
  soundClock?.update();
  const epoch=++soundEpoch;
  if(!audio)return;
  audio.port.postMessage(null);
  if(!worker)return;
  if(!active || muted || ctx.state!=='running'){
    worker.postMessage({type:'audio',epoch:null});
    return;
  }
  const {port1,port2}=new MessageChannel();
  try{
    audio.port.postMessage({source:port1},[port1]);
    worker.postMessage({type:'audio',epoch,source:port2},[port2]);
  }catch{
    // Some browsers cannot transfer a port into an AudioWorklet.
    port1.close();port2.close();
    audio.port.postMessage(null);
    worker.postMessage({type:'audio',epoch});
  }
}
function unlock(){
  if(ctx){soundClock.unlock();return;}
  if(!window.AudioContext)return;
  ctx=new AudioContext({latencyHint:'interactive'});
  soundClock=idleAudio(ctx,()=>soundWanted && !muted);
  ctx.onstatechange=()=>routeSound(soundWanted);
  gain=ctx.createGain();gain.gain.value=muted?0:1;gain.connect(ctx.destination);
  ctx.audioWorklet.addModule('/audio.js').then(()=>{
    audio=new AudioWorkletNode(ctx,'race-audio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],
      processorOptions:{reportPlain:true}});
    audio.port.onmessage=e=>{if(e.data==='underrun')diagnostics.underrun();};
    audio.connect(gain);
    routeSound(soundWanted);
  }).catch(()=>error('Audio unavailable in this browser.'));
}
for(const name of ['pointerdown','keydown'])addEventListener(name,unlock,true);
function forwardSound({epoch,packet}){
  if(!audio||!soundWanted||epoch!==soundEpoch||ctx.state!=='running')return;
  audio.port.postMessage(packet,[packet.corrections??packet.audio??packet]);
}
const venueEffects=worldEffects(stage);
function paint(d){
  // Keep requesting the ownership maps needed for remastered cars. Shed
  // lighting first, then procedural surfaces if drawing is still slow.
  const quality=!d.cameras?prefs:limited>=2 && !hd()?{...prefs,mode:'original'}:
    limited||powerSaver?{...prefs,performance:'speed',effects:'off',reducedMotion:true,
      simpleTerrain:limited>=2}:raceQuality();
  venueEffects(d,quality);
  const count=d.cameras?.length||1,w=d.wide?342:256;
  const grid=$('screens');
  const changed=grid.dataset.count!==String(count)||grid.classList.contains('wide')!==!!d.wide;
  if(changed){grid.dataset.count=String(count);grid.classList.toggle('wide',!!d.wide);}
  const order=seats(session.me?.mask||1);
  screens.forEach((s,i)=>{
    if(i>=count){if(!s.hidden){s.hidden=true;filters[i].hide();}return;}
    s.hidden=false;
    if(s.width!==w)s.width=w;
    if(d.spin)drawPrizeWheel(screens2d[i],d.spin,quality);
    else if(!d.cameras){
      const c=screens2d[i];
      c.putImageData(new ImageData(new Uint8ClampedArray(d.pixels),w,224),0,0);
      drawTitleNumber(c,d);
      drawStandings(c,d.standings,currentRules?.drivers);
      if(d.prize && !d.standings?.[3]){
        c.fillStyle='#0a1226';c.fillRect(60,210,136,14);c.fillStyle='#ffda65';c.font='700 11px Barlow';
        c.textAlign='center';c.fillText(d.prize,128,221,132);
      }
    }
    if(changed){
      s.setAttribute('aria-label',d.cameras?'Player '+((order[i]??i)+1):'Game');
      filters[i].position();
    }
    filters[i].paint(quality,
      {view:d.views?.[i],pixels:d.cameras?.[i],scene:d.scene,spin:d.spin,frame:d.frame,finishLight:d.finishLight,
       menuPixels:d.scene&&d.pixels?new Uint32Array(d.pixels):undefined});
  });
  diagnostics.frame(d.tick,!!d.cameras);
  if(d.cameras && prefs.performance==='auto' && !powerSaver){
    const now=performance.now();
    if(!measureStart)measureStart=now;
    if(++shown && now-measureStart>=1000){
      const rate=shown*1000/(now-measureStart),prior=limited;
      slow=rate<55?slow+1:0;fast=rate>=58?fast+1:0;
      if(slow>=2){limited=Math.min(2,limited+1);slow=0;}
      if(fast>=30){limited=Math.max(0,limited-1);fast=0;}
      if(limited!==prior)updateDisplay();
      shown=0;measureStart=now;
    }
  }else{measureStart=shown=slow=fast=0;}
}
const touch=input.touchController($('touch'),sample);
const coarse=matchMedia('(pointer: coarse), (any-pointer: coarse)');
const primaryCoarse=matchMedia('(pointer: coarse)');
let previous=[],lastMask=0,lastPad=false;
function clearInput(){
  input.clear();touch.clear();previous=[];lastPad=false;
  post('input',{masks:[0,0,0,0]});
}
function setTouch(){
  // Keep the pad's space reserved on portrait phones while the race is held.
  const active=local||session.phase==='playing'||!$('recovery').hidden;
  show('touch',active && !!lastMask && (autoTouch??(coarse.matches&&!controller)));
  $('touch').inert=!$('recovery').hidden;
  if($('touch').hidden || $('touch').inert)touch.clear();
  $('touchToggle').setAttribute('aria-pressed',String(!$('touch').hidden));
  updateGasTouch();
}
function updateGasTouch(){
  $('gasTouch').textContent=input.gasLabel(0);
  $('gasTouch').setAttribute('aria-pressed',String(input.autoGas(0)));
  document.querySelector('#touch [data-bit="32768"]').setAttribute('aria-label',
    input.autoGas(0)?'Hold to coast or press to confirm':'Hold to accelerate or press to confirm');
}
$('gasTouch').onclick=()=>{
  input.setAutoGas(0,!input.autoGas(0));
  updateGasTouch();
  sample();
};
function route(mask){
  lastMask=mask;clearInput();
  const n=seats(mask).length;
  input.configureSeats(Math.max(n,2),n===1?[2]:[]);
  setTouch();
}
function sample(){
  if(!loaded || panel.open || document.hidden || blurred)return;
  if(!local && session.phase!=='playing')return;
  const indexes=seats(lastMask);
  const toggle=i=>{
    if(indexes[i]===undefined)return;
    input.toggleGas(i,indexes[i]+1);
    if(i===0)updateGasTouch();
  };
  let connected;
  // The title accepts four controllers on a computer. On a phone the
  // currently used pad should control it even if a lower index is idle.
  if(indexes.length===1 || (local && primaryCoarse.matches)){
    const pad=input.pollGuest();
    if(pad.autoToggle)toggle(0);
    connected=pad.connected;
  }else connected=!!input.poll(toggle);
  if(controller!==connected){controller=connected;autoTouch=null;setTouch();}
  const masks=[0,0,0,0];
  indexes.forEach((seat,i)=>masks[seat]=input.driver(i,music.input(seat,input.player(i)|(i===0?touch.bits:0))));
  if(masks.some((v,i)=>v!==previous[i])){
    diagnostics.input(masks.map(m=>m&~input.AUTO_GAS));previous=masks;
    post('input',{masks,time:performance.now()});
  }
}
// Lobby Start belongs to the creator. A phone with only touch controls
// can remain completely idle here until it gets a tap or a gamepad event.
let lobbyPad=false;
function refreshLobbyPad(){
  lobbyPad=!$('lobby').hidden && session.leader && input.lobbyStart()!==null;
  if(!lobbyPad)lastPad=false;
  queueDraw();
}
for(const name of ['gamepadconnected','gamepaddisconnected'])addEventListener(name,refreshLobbyPad);
const queueDraw=frameLoop(draw,()=>pending || (!panel.open && !blurred &&
  (local || session.phase==='playing' || lobbyPad)));
// The presenter may still need the last race pixels if WebGL is lost.
// Retire them only when every screen has been repainted or hidden.
// Menu canvases and GPU maps are copied synchronously during paint().
let displayed;
function acknowledge(frame,painted=false){
  const recycle=[];
  if(frame.pixels)recycle.push(frame.pixels);
  for(const v of frame.views||[])if(v.tiles)recycle.push(v.tiles.buffer);
  if(painted){
    if(displayed)recycle.push(...displayed);
    displayed=frame.cameras;
  }else if(frame.cameras)recycle.push(...frame.cameras);
  worker?.postMessage({type:'ack',recycle},recycle);
}
function draw(){
  if(pending){paint(pending);acknowledge(pending,true);pending=null;}
  if(!panel.open && !blurred && lobbyPad){
    const start=input.lobbyStart(),edge=start && !lastPad;
    lobbyPad=start!==null;lastPad=!!start;
    if(edge && !$('start').disabled)$('start').click();
  }
  sample();
}
function key(e){
  if(panel.open || blurred || document.hidden || /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName)){
    if(e.type==='keyup' && input.key(e))sample();
    return;
  }
  if(e.type==='keydown' && e.code==='Escape' && !e.repeat && net.room){
    if(session.phase==='playing' || session.recovery)session.pause();
    else if(!$('start').disabled)$('start').click();
    return;
  }
  if(!$('lobby').hidden && e.code==='KeyG' && e.type==='keydown'){if(!$('start').disabled)$('start').click();return;}
  if((local||session.phase==='playing') && input.key(e)){e.preventDefault();sample();}
}
addEventListener('keydown',key);addEventListener('keyup',key);
let blurred=false;
addEventListener('blur',()=>{blurred=true;clearInput();queueDraw();});
function focusInput(){blurred=false;refreshLobbyPad();}
addEventListener('focus',focusInput);
addEventListener('pointerdown',focusInput,true);
addEventListener('pagehide',clearInput);
addEventListener('pageshow',focusInput);
let sleeping=false;
function localVisibility(){
  // Rooms use the existing all-player pause handshake. Solo can freeze in
  // place, including while a host edits a preset or selects a career.
  const sleep=document.hidden || panel.open;
  if(local && sleep!==sleeping){
    sleeping=sleep;
    if(sleep)diagnostics.stop();
    else diagnostics.start();
    measureStart=shown=0;
    previous=[];
    routeSound(!sleep);
    post('localVisibility',{sleep});
  }
  queueDraw();
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){
    clearInput();
    // A phone may briefly hide the page for a notification or app switch.
    // Keep the same recovery ID. Readiness stays silent until this tab returns.
    if(net.room?.started && session.others.length && (session.phase==='playing' || session.recovery)){
      diagnostics.event('hidden');
      session.interrupt('Waiting for all drivers…');
      session.poll();
    }else if(net.room?.started && session.phase!=='paused')session.pause('Game paused while a player is away.');
    else session.poll();
  }
  else {
    blurred=false;session.poll();
    // canStart includes tab visibility. With every seat on this device no
    // incoming readiness packet will refresh the Resume button on return.
    if(net.room)roomView();
  }
  localVisibility();
});
function releaseTouch(){touch.clear();sample();}
coarse.addEventListener('change',()=>{setTouch();sample();});
matchMedia('(orientation: portrait)').addEventListener('change',releaseTouch);
$('touchToggle').onclick=()=>{autoTouch=$('touch').hidden;setTouch();sample();};
$('sound').onclick=()=>{
  muted=!muted;if(gain)gain.gain.value=muted?0:1;
  routeSound(soundWanted);
  $('sound').textContent=muted?'Sound off':'Sound on';
};
$('full').onclick=async()=>{
  releaseTouch();
  if(stage.requestFullscreen){
    try{await stage.requestFullscreen();}catch{stage.classList.add('expanded');}
  }else stage.classList.add('expanded');
  show('unfull',true);
};
function exitFullscreen(){
  releaseTouch();
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
  stage.classList.remove('expanded');
  show('unfull',false);
}
$('unfull').onclick=exitFullscreen;
document.addEventListener('fullscreenchange',()=>{releaseTouch();show('unfull',!!document.fullscreenElement);});

const canEdit=()=>net.device?.approved && !net.room && !net.preview && !!gameBytes && loaded && local;
function controls(){
  refreshLobbyPad();
  const active=local||session.phase==='playing',owner=net.device?.approved;
  const recovering=!!(loaded && net.room && session.recovery);
  show('recovery',recovering);
  show('rules',canEdit());
  show('music',net.device?.admin && !net.room && !net.preview);
  if(editor && !canEdit() && panel.open)panel.close();
  // Ending a career with different rules can restart the host worker.
  // Keep Continue unavailable until it can actually accept a save.
  show('careers',owner && !net.room && !net.preview && !loading);
  show('devices',net.device?.admin);
  $('network').textContent=net.room?'Network':'Performance';
  show('network',!!net.room||local);
  for(const key of ['sound','full','touchToggle'])show(key,loaded && active);
  show('pause',session.phase==='playing');
  document.body.classList.toggle('playing',active||recovering);
  setTouch();
}
function welcome(title,message,action){
  show('welcome',true);show('lobby',false);
  $('title').textContent=title;$('message').textContent=message||'';
  for(const key of ['join','select','downloadGame','retry','progress'])show(key,key===action);
  show('leaveSetup',action==='retry' && !!net.room);
  show('preview',!!net.preview);
  if(net.preview)summary($('preview'),net.preview.rules.rules,net.preview.names,net.preview.abilities);
  status(title);controls();
}
let fetchingGame=false;
const readFamily=()=>net.request('familyRead');
const canPrepare=()=>net.device?.approved && !net.room && !net.preview;
async function prepareHost(){
  if(!canPrepare())return false;
  const choice=hostChoice??=readChoice(gameBytes);
  if(choice.revision){
    try{
      const latest=await refreshChoice(gameBytes,choice,readFamily);
      if(!canPrepare() || choice!==hostChoice)return false;
      if(latest!==choice){
        hostChoice=latest;
        setApplied(latest.rules,latest.revision);
      }
    }catch{
      if(!canPrepare())return false;
      error('Could not refresh Family settings. Using the last available version.');
    }
  }else if(choice.rules.drivers?.length){
    // Older browser choices may predate the expanded Family team. Newly
    // applied presets and explicit edits keep their chosen roster.
    try{
      const updated=await refreshFamilyDrivers(choice.rules,()=>net.request('team'),
        {extendRoster:choice.extendRoster});
      if(!canPrepare() || choice!==hostChoice)return false;
      if(updated!==choice.rules)hostChoice={rules:updated};
    }catch{
      if(!canPrepare() || choice!==hostChoice)return false;
      error('Could not refresh Family drivers. Using the available roster.');
    }
  }
  rules=hostChoice.rules;
  return true;
}
function showSource(failed){
  welcome(failed?'Couldn’t load the game assets':'Game assets cleared',
    failed?'Try again or choose a private .rnrlib library or USA SNES game file.':'Your careers are safe. Choose “Load game” to download the assets again or select a file on this device.',
    'downloadGame');
  $('downloadGame').textContent=failed?'Try again':'Load game';
  show('select',true);show('leaveSetup',!!net.room);
}
async function enter(){
  if(initial||loading||fetchingGame)return;
  controls();
  if(!net.device?.approved && !net.room && !net.preview){
    welcome('Invitation required','Open a private race invitation, or ask a family host to approve this device.');return;
  }
  // A custom roster arrives only on claim. Its preview has no photo or audio.
  if(net.preview)rules=net.preview.names?validatePreview(net.preview.rules.rules,net.preview.names):await verify(net.preview.rules);
  if(net.room)rules=await verify(net.room.rules);
  // A race invitation unlocks a preview only. Claim the seats before
  // requesting any private data, even if this browser has hosted before.
  if(net.preview && net.autoGame){
    welcome('Join '+net.preview.leader+'’s race',seatList(net.preview.mask)+' · '+net.preview.seats+' drivers. The game loads on this device after you join.','join');
    return;
  }
  const room=net.room?.id;
  let damaged=false;
  try{gameBytes??=await readGame();}
  catch{damaged=true;}
  if(room!==net.room?.id || fetchingGame || loading)return;
  if(!gameBytes && net.autoGame){
    if(localStorage.getItem('family-game-removed'))return showSource(false);
    welcome('Loading the family game','Downloading and checking game assets. This browser will keep them for next time.','progress');
    $('progress').removeAttribute('value');
    try{
      fetchingGame=true;
      gameBytes=await downloadGame();
    }catch{
      if(room===net.room?.id)return showSource(true);
    }finally{fetchingGame=false;}
    // A host joining someone else's room can lose that room mid-download.
    if(room && !net.room && !net.preview && net.device?.approved)return enter();
    if(room!==net.room?.id || loading)return;
  }
  if(!gameBytes){
    welcome(damaged?'Couldn’t read the saved game files':'Set up this device',
      'Choose a private .rnrlib library or USA SNES game file. This browser will remember it.','select');
    show('leaveSetup',!!net.room);
    return;
  }
  if(net.preview){
    welcome('Join '+net.preview.leader+'’s race',seatList(net.preview.mask)+' · '+net.preview.seats+' drivers. Check the rules before joining.','join');
    return;
  }
  if(!net.room && !await prepareHost())return;
  if(room!==net.room?.id || loading)return;
  if(!loaded)launch();
  else if(net.room)roomView();
}
function stopWorker(){
  routeSound(false);
  worker?.terminate();worker=null;
  pending=displayed=null;
  for(const filter of filters)filter.hide();
}
function launch(){
  stopWorker();
  measureStart=shown=limited=slow=fast=0;
  currentRules=structuredClone(rules);
  plugin.setPortraits((rules.drivers||[]).map(d=>{
    if(!d.hd)return {};
    const face=driverMedia(d.portrait,2080);
    return {hd:driverMedia(d.hd,8192),face,colors:palette(face.subarray(2048))};
  }));
  venueEffects(null);session.loaded=null;loading=true;local=loaded=false;
  for(const key of ['mode','turn','hero','racing','agreed'])delete stage.dataset[key];
  welcome('Preparing the game','Checking this browser and game version…','progress');
  $('progress').value=0;
  const w=worker=new Worker('/family/worker.js',{type:'module'});
  w.onmessage=e=>{if(w===worker)safe(onWorker)(e.data);};
  w.onerror=e=>{if(w===worker)failure(e.message||'Cannot start the game engine. Check your invitation and reload.');};
  w.postMessage({type:'load',rules,library:gameBytes,qualified:localStorage.getItem('family-tested'),hd:hd(),light:light(),powerSaver});
}
function failure(message){
  loading=loaded=local=false;
  session.loaded=null;session.pendingSave=null;session.id=null;
  stopWorker();
  if(net.room?.started)session.pause('A device needs attention.');
  welcome('Unable to start',message,'retry');
  $('progress').hidden=true;
}
function playStatus(){
  if(local && stage.dataset.racing==='true'){status('P1 · Solo race');return;}
  const names=rules.drivers?.filter((_,i)=>!rules.hiddenDrivers?.includes(builtInDrivers.length+i)).map(d=>d.name);
  const seats=local?'Choose New Game':seatList(session.me.mask)+' · '+net.room.seats+' drivers';
  const firstStock=builtInDrivers.findIndex((_,i)=>!rules.hiddenDrivers?.includes(i));
  if(names?.length && stage.dataset.mode==='24' && firstStock>=0 && Number(stage.dataset.hero)===firstStock){
    status((local?'':seatList(session.me.mask)+' · ')+'← for '+names.reverse().join(', '));
  }else if(names?.length && stage.dataset.mode==='24' && firstStock<0){
    status((local?'':seatList(session.me.mask)+' · ')+'Select Hero · '+names.join(', '));
  }else status(seats+(local && names?.length?' · '+names.join(', '):''));
}
function localPlay(){
  show('lobby',false);show('welcome',false);local=true;
  sleeping=document.hidden || panel.open;
  resetReport();
  if(!sleeping)diagnostics.start();
  route(15);post('local',{hd:hd(),light:light(),sleep:sleeping});
  playStatus();
  $('tip').textContent='G or Start to begin   ·   Arrows to move   ·   D or Xbox A to confirm   ·   F to go back';
  controls();
}
async function onWorker(d){
  switch(d.type){
    case 'frame':
      if(d.cameras||d.pixels){
        if(pending)acknowledge(pending);
        pending=d;
        queueDraw();
      }
      return;
    case 'music':music.frame(d);return;
    case 'sound':forwardSound(d);return;
    case 'rewind':
      if(pending && pending.tick>=d.tick){acknowledge(pending);pending=null;}return;
    case 'sample':diagnostics.sample(d.tick,d.time);return;
    case 'metrics':
      if(d.stats && (d.session!==session.id || session.phase!=='playing'))return;
      diagnostics.metrics(d,limited,powerSaver);
      $('fps').textContent=Math.round(d.fps)+' Hz · '+Math.round(diagnostics.data.displayFps)+' fps';
      const changed=stage.dataset.mode!==String(d.status.mode) || stage.dataset.hero!==String(d.status.hero) ||
        stage.dataset.racing!==String(d.status.driving);
      $('stage').dataset.mode=d.status.mode;$('stage').dataset.turn=d.status.turn;
      $('stage').dataset.hero=d.status.hero;
      $('stage').dataset.racing=String(d.status.driving);
      if(d.stats)$('stage').dataset.agreed=d.stats.agreed;
      if(d.status.champion!=null)status(currentRules?.tour?'Tour complete':'Career complete');
      else if(changed && (local || (rules.drivers && net.room && session.me && session.phase==='playing')))playStatus();
      return;
    case 'progress':
      if(loading){
        $('title').textContent=d.message;$('progress').value=d.percent;
        $('message').textContent='Running a local race check. Keep this tab visible. '+d.percent+'%';
      }else if(d.session===session.id){session.worker(d);status(d.message+' · '+d.percent+'%');}
      return;
    case 'tested':
      if(d.test.pass)localStorage.setItem('family-tested',d.build);
      else localStorage.removeItem('family-tested');
      return;
    case 'error':failure(d.message);return;
    case 'loaded':
      useRocketMasters(d.rockets);
      loading=false;loaded=true;
      // Preferences may have changed during first-run qualification.
      updateDisplay();session.worker(d);
      if(net.room && !session.compatible()){failure('Your game version differs. Reload all devices.');return;}
      show('welcome',false);
      if(net.room){roomView();session.poll();}
      else if(queuedSave){const s=queuedSave;queuedSave=null;await create(s.seats,s);}
      else if(queuedSeats){const n=queuedSeats;queuedSeats=null;await create(n);}
      else localPlay();
      return;
    case 'setup':
      routeSound(false);
      local=false;controls();
      if(!net.device?.approved)throw Error('Only approved devices can create a career.');
      // Resolve the preset once more at New Game. Never change the rules
      // of an existing room, invitation, or career being resumed.
      if(hostChoice?.revision){
        if(!await prepareHost())return;
        if(JSON.stringify(currentRules)!==JSON.stringify(rules)){
          queuedSeats=d.seats;
          launch();
          return;
        }
      }
      await create(d.seats);return;
    default:session.worker(d);
  }
}
$('select').onclick=()=>$('gameFile').click();
$('downloadGame').onclick=safe(async()=>{
  localStorage.removeItem('family-game-removed');
  await enter();
});
$('gameFile').onchange=safe(async()=>{
  const file=$('gameFile').files[0];if(!file)return;
  $('gameFile').value='';gameBytes=await importGame(file);
  localStorage.removeItem('family-game-removed');
  if(panel.open)panel.close();await enter();
});
$('join').onclick=safe(async()=>{
  $('join').disabled=true;
  try{
    const preview=net.preview,room=await net.claim();
    const full=await verify(room.rules);
    const {drivers,...basic}=full;
    if(preview.rules.rulesId!==room.rules.rulesId ||
        JSON.stringify(preview.names)!==JSON.stringify(drivers?.map(d=>d.name)) ||
        JSON.stringify(preview.abilities)!==JSON.stringify(drivers?.some(d=>d.ability)?drivers.map(d=>d.ability||0):undefined) ||
        JSON.stringify(rules)!==JSON.stringify(basic))
      throw Error('The invitation changed. Ask for a new link.');
    await enter();
  }finally{$('join').disabled=false;}
});
$('retry').onclick=safe(async()=>{
  if(net.socket?.readyState===1 && gameBytes && !net.preview)launch();
  else location.reload();
});

let activeRoom,previousPhase,storedAt=-1,saveQueue=Promise.resolve(),entryMessage='',saveError;
function rememberCreator(room){
  localStorage.setItem('family-owner',JSON.stringify({room,id:creator.id,name:creator.name}));
}
function persist(data){
  if(!creator||storedAt===data.ticks || data.hash==null)return;
  const saved={...creator,log:data.log,hash:data.hash,build:data.build,
    legacyTicks:data.legacyTicks,menuTicks:data.menuTicks,shopTicks:data.shopTicks,resultsTicks:data.resultsTicks,reviewTicks:data.reviewTicks,calloutTicks:data.calloutTicks,
    legacyOpening:data.legacyOpening,legacyFlow:data.legacyFlow,...(data.hookTicks && {hookTicks:data.hookTicks})};
  storedAt=data.ticks;
  saveQueue=saveQueue.then(()=>saveCareer(saved)).then(()=>{
    saveError=null;
    if(creator?.id===saved.id)$('tip').textContent='Saved here · '+saved.name+'   /   '+new Date().toLocaleTimeString();
  }).catch(e=>{storedAt=-1;saveError=e;error(Error('Could not save this career. '+e.message));});
  return saveQueue;
}
async function create(n,save){
  // Shared rules may have changed while the host was on the player screen.
  if(n>selectableCount(rules)){
    localPlay();
    error('Choose fewer players or enable more drivers in Rules → Drivers.');
    return;
  }
  post('hold');local=false;clearInput();
  if(save && !canResume(save,session.loaded.build))throw Error('This career needs the original engine version.');
  creator={id:save?.id||crypto.randomUUID(),name:save?.name||'Family race',seats:n,rules};
  storedAt=save?.ticks??-1;saveError=null;
  $('careerName').value=creator.name;
  session.reset(); resetReport();
  if(save)session.save=save;
  try{
    const room=await net.create({seats:n,mask:(1<<n)-1,rules:manifest(session.loaded.build,rules,session.loaded.rulesId)});
    rememberCreator(room.id);
  }catch(e){localPlay();throw e;}
}
async function onEvent(e){
  if(e.type==='error'){error(e.message);return;}
  if(initial)return;
  if(e.type==='network-event'){diagnostics.event(e.reason);return;}
  if(e.type==='familyChanged'){
    if(editor)editor.familyChanged(e.revision);
    else if(local && !net.room && hostChoice?.revision && e.revision!==hostChoice.revision)
      $('tip').textContent='Family settings updated. Your next new game will use them.';
    return;
  }
  if(e.type==='disconnected'){
    if(session.id)session.interrupt('Reconnecting to the room…',false);
    status('Reconnecting…');return;
  }
  if(e.type==='identity'){
    controls();
    if(panel.open && $('heading').textContent==='Host devices' && e.device.admin)drawDevices();
    if(!net.room && !loaded && !loading && e.device.approved)await enter();
    return;
  }
  if(e.type==='routes'){roomView();void diagnostics.refreshLinks();return;}
  if(e.type==='peer'){
    session.peer(e.id,e.connected);roomView();void diagnostics.refreshLinks();return;
  }
  if(e.type!=='room')return;
  if(!e.room){
    if(activeRoom){
      if(session.phase==='playing')post('hold');
      if(creator)localStorage.removeItem('family-owner');
      venueEffects(null);activeRoom=null;session.reset();creator=null;local=false;
      resetReport();
      if(!net.device.approved){stopWorker();loaded=loading=false;}
      if(!leaving && !net.device.approved){welcome('Session ended','Ask the creator for another invitation.');return;}
      if(net.device.approved){
        // A guest invitation or an older career must never overwrite the
        // host's chosen settings for the next new career.
        if(!gameBytes)return enter();
        if(!await prepareHost())return;
        if(loaded && JSON.stringify(currentRules)===JSON.stringify(rules))localPlay();
        else if(gameBytes)launch();
        return;
      }
    }
    return;
  }
  if(activeRoom!==e.room.id){
    previousPhase=undefined;
    resetReport();
    if(!session.leader)creator=null;
  }
  activeRoom=e.room.id;
  if(loaded && !session.compatible()){failure('Different build or rules. Reopen your invitation.');return;}
  session.update();roomView();void diagnostics.refreshLinks();
}
function roomView(message){
  const r=net.room,me=session.me;
  if(!r || !me || !loaded || loading)return;
  const playing=session.phase==='playing',paused=session.phase==='paused',busy=session.phase==='restoring';
  if(message!=null)entryMessage=message;
  if(previousPhase!==session.phase){
    if(previousPhase==='playing'){diagnostics.stop();clearInput();}
    previousPhase=session.phase;
    if(playing){diagnostics.start();entryMessage='';measureStart=shown=0;}
  }
  if(playing){
    if(lastMask!==me.mask || !$('lobby').hidden)route(me.mask);
    show('lobby',false);show('welcome',false);
    playStatus();
    $('tip').textContent='D or Xbox A to confirm or control gas   ·   Click left stick to toggle auto gas   ·   Esc to pause';
    controls();return;
  }
  if(session.recovery){
    // Keep the last frame in place. A reconnect is not a lobby, including
    // the brief interval when all drivers are ready for automatic restart.
    show('lobby',false);show('welcome',false);show('start',false);
    $('start').disabled=true;
    const progress=busy && session.replay.size?Math.min(...session.replay.values()):null;
    const note=busy?(progress!=null && progress<100?'Restoring race · '+progress+'%':entryMessage):
      session.linked?'Waiting for all drivers…':'Reconnecting…';
    if($('recoveryStatus').textContent!==note)$('recoveryStatus').textContent=note;
    status(note);controls();return;
  }
  // A manual pause can cancel recovery without changing the phase.
  if((paused || !$('recovery').hidden) && (document.fullscreenElement || stage.classList.contains('expanded')))exitFullscreen();
  show('lobby',true);show('welcome',false);
  controls();$('players').replaceChildren();
  $('roomTitle').textContent=(paused?'Paused':busy?'Race check':'Player setup')+'   /   '+r.seats+' drivers';
  $('lobbyTitle').textContent=busy?'Syncing race':session.leader?'Assign the seats':'Your seats · '+seatList(me.mask);
  show('careerLabel',session.leader && !busy && !r.started);
  $('exit').textContent=session.leader?'End session':'Leave';
  $('exit').disabled=!!session.pendingSave || leaving;
  let open=0;
  for(let i=0;i<r.seats;i++){
    const bit=1<<i, mine=me.mask&bit;
    const p=r.peers.find(x=>x.mask&bit);
    const row=make('div',null,'seat');
    row.append(make('b','P'+(i+1)));
    const link=p && net.peers.get(p.id);
    const comparing=link?.mode==='auto' && !link.connected && link.paths.size===2;
    const progress=busy && p ? session.replay.get(p.id) : null;
    const state=!p?'Waiting for an invite':progress!=null?'Restoring '+progress+'%':mine?'This screen':!p.online?'Reconnecting':
      comparing?'Comparing routes…':session.ready.has(p.id)?'Ready':net.connected(p.id)?'Testing':'Connecting';
    row.append(make('span',p && !mine?p.name+' · '+state:state));
    if(!p || !p.online) open|=bit;
    if(session.leader && !busy && (!r.started||!p?.online)){
      if(!p || mine || !p.online){
        const here=button('Local',()=>net.assign(me.mask|bit)),
          there=button('Online',async()=>{if(mine)await net.assign(me.mask&~bit);await invite(bit);});
        here.setAttribute('aria-pressed',String(!!mine));there.setAttribute('aria-pressed',String(!mine));
        if(!mine)there.textContent='Invite';
        row.append(here,there);
      }
    }
    $('players').append(row);
  }
  show('group',session.leader && seats(open).length>1 && !busy);
  $('group').onclick=safe(()=>invite(open));
  show('start',session.leader);
  $('start').disabled=!session.canStart||busy||session.starting;
  $('start').textContent=r.started?'Resume':'Continue';
  $('lobbyNote').textContent=busy||paused?entryMessage:!session.leader?'The creator will start the race.':
    session.canStart?'Ready. Press G, Start or Continue.':!session.complete?'Send a link for each open seat.':'Checking connections and game versions…';
  if(!session.leader && !r.started && session.compatible())status('Game ready · Waiting for the creator');
  else status(busy?'Synchronizing…':paused?'Race paused':'Player setup');
}
async function share(link,title){
  dialog(title);
  const text=make('input');text.readOnly=true;text.value=link.url;text.setAttribute('aria-label','Private invitation');
  text.onfocus=()=>text.select();
  body.append(make('p','One use · Expires '+new Date(link.expires).toLocaleTimeString()),text,
    button('Copy link',async()=>{
      try{await navigator.clipboard.writeText(link.url);info('Copied. Send the link privately.');}
      catch{text.focus();text.select();info('Use Copy on the selected link.');}
    },'primary'));
  if(location.hostname==='127.0.0.1')body.append(make('p','Local test only. Open this link in another browser profile on this computer.'));
}
async function invite(mask){await share(await net.invite(mask),'Invite '+seatList(mask));}
$('start').onclick=safe(async()=>{
  if(session.recovery || !session.leader || $('lobby').hidden)return;
  const name=$('careerName').value.trim();
  if(!name)throw Error('Give this career a name.');
  creator.name=name;
  rememberCreator(net.room.id);
  $('start').disabled=true;
  try{await session.begin();}catch(e){roomView();throw e;}
});
$('pause').onclick=()=>session.pause();
$('pauseRecovery').onclick=()=>{if(session.recovery)session.pause();};
$('leaveSetup').onclick=()=>$('exit').click();
$('exit').onclick=safe(async()=>{
  if(session.pendingSave || leaving)return;
  leaving=true;
  $('exit').disabled=true;
  try{
    await saveQueue;
    if(saveError&&!confirm('The latest save failed. End this session and keep the previous save?'))return;
    await net.leave();venueEffects(null);panel.close();
    if(!net.device.approved)welcome('Session ended','You can join again with a new invitation.');
    else if(!loaded)await enter();
  }finally{leaving=false;$('exit').disabled=!!session.pendingSave;}
});
function resetReport(){
  // The open battery form references the report for the previous session.
  if(panel.open && stats.isConnected)panel.close();
  diagnostics.reset();
}
function saverControl(){
  const saver=make('input');saver.type='checkbox';saver.checked=powerSaver;
  saver.onchange=()=>{
    powerSaver=saver.checked;
    localStorage.setItem('family-power-saver',powerSaver?'1':'0');
    measureStart=shown=limited=slow=fast=0;
    updateDisplay();
  };
  return label('Battery saver',saver);
}
function batteryPanel(){
  const history=diagnostics.history;
  const section=make('details',null,'report-tool');
  section.append(make('summary','Battery check'));
  const duration=ms=>ms<60000?Math.round(ms/1000)+' s':Math.floor(ms/60000)+' min';
  const draw=()=>{
    section.replaceChildren(section.firstChild);
    const b=history.battery,active=b && b.endPercent==null;
    if(b && !active){
      section.append(make('p',b.usedPoints+' percentage point'+(b.usedPoints===1?'':'s')+' used in '+duration(b.elapsedMs)+' · '+
        duration(b.drivingMs)+' driving. Included in your download.'));
      section.append(make('p',b.saverMs>0 && b.saverMs<b.drivingMs?'Battery saver changed during the race. Use one setting per check.':
        b.drivingMs<1800000 || b.elapsedMs<1800000?'For an hourly estimate, drive for at least 30 minutes.':
        b.drivingMs<.8*b.elapsedMs?'Spend at least 80% of the check driving for an hourly estimate.':
        b.pointsPerHour==null?'The battery level changed too little for an hourly estimate. Try a longer drive.':
        'Battery saver '+(b.saverMs?'on':'off')+' · About '+b.pointsPerHour+' percentage points per hour over this check.'));
    }
    section.append(make('p',active?'Started at '+b.startPercent+'% · '+duration(history.totals.drivingMs-history.startDriving)+' driving so far. Enter the current level after driving.':
      'Unplug your phone, keep brightness steady and enter the battery level. Drive for at least 30 minutes, then come back here. Readings stay on this device.'));
    if(!net.room)section.append(make('p','Starting a room clears this check. For multiplayer, start it from Network after joining.'));
    const field=make('input');
    field.type='number';field.inputMode='numeric';field.min=active?'0':'1';field.max=active?String(b.startPercent):'100';field.required=true;
    const form=make('form'),action=make('button',active?'Finish check':'Start check');
    field.enterKeyHint='done';
    form.onsubmit=e=>{
      e.preventDefault();
      if(active)history.batteryEnd(field.valueAsNumber,performance.now());
      else history.batteryStart(field.valueAsNumber,performance.now());
      info('');draw();
    };
    form.append(label(active?'Current battery %':'Starting battery %',field),action);
    section.append(form);
    if(b)section.append(button(active?'Cancel check':'Clear reading',()=>{history.battery=null;info('');draw();}));
  };
  draw();body.append(section);
}
function comparePanel(){
  const section=make('details',null,'report-tool');
  const output=make('div',null,'route-result');
  output.setAttribute('role','status');
  section.append(make('summary','Compare direct and relay'),
    make('p','Use two reports from this device with the same players. Drive for at least a minute in each room. Files stay on this device.'));
  const runs={};
  for(const route of ['direct','relay']){
    const title=route==='direct'?'Direct':'Relay';
    const field=make('input');
    field.type='file';field.accept='.json,application/json';field.hidden=true;
    const choose=button(title+' report',()=>field.click());
    field.onchange=async()=>{
      const file=field.files[0];
      if(!file)return;
      field.value='';choose.disabled=true;
      delete runs[route];
      choose.textContent=title+' report';
      output.replaceChildren();
      try{
        const {summarize,compareRuns}=await import('./compare-network.js');
        if(file.size>=1024*1024)throw Error('Choose a report smaller than 1 MiB.');
        let data;
        try{data=JSON.parse(await file.text());}catch{throw Error('Choose a downloaded JSON report.');}
        const run=summarize(data);
        if(run.route!==route)throw Error('Choose the '+route+' report here.');
        runs[route]=run;
        choose.textContent=title+' · '+run.worstDriverP95Ms+' ms';
        if(!runs.direct||!runs.relay)return;
        const {direct,relay,relayMinusDirectMs:delta}=compareRuns(runs.direct,runs.relay);
        const heading=delta?(delta<0?'Relay':'Direct')+' was '+Math.abs(delta)+' ms faster':'Both routes tied';
        output.append(make('strong',heading+' for the slowest driver at p95.'));
        if(direct.masks.length>2)output.append(make('small','Routes cover this screen’s links only. Check the other drivers’ reports for connections between them.'));
        const table=make('table');
        const row=(name,a,b,header=false)=>{
          const tr=table.insertRow(),th=make('th',name);
          th.scope=header?'col':'row';tr.append(th);
          for(const value of [a,b])tr.append(make(header?'th':'td',value));
        };
        row('Measure','Direct','Relay',true);
        row('Slowest p95',direct.worstDriverP95Ms+' ms',relay.worstDriverP95Ms+' ms');
        row('Your p95',direct.localP95Ms+' ms',relay.localP95Ms+' ms');
        row('Time driving',direct.drivingSeconds+' s',relay.drivingSeconds+' s');
        row('Audio gaps',direct.audioGaps,relay.audioGaps);
        row('Frame gaps',direct.frameGaps,relay.frameGaps);
        row('Waits',direct.stalls,relay.stalls);
        output.append(table,make('small','Gaps and waits cover the full session on this device. Repeat in reverse order for the same duration to check the result.'));
      }catch(e){
        output.textContent=e.message;
      }finally{choose.disabled=false;}
    };
    section.append(choose,field);
  }
  section.append(output);body.append(section);
}
$('network').onclick=()=>{
  dialog(net.room?'Race network':'Race performance');
  // The Settings header is hidden to make space for landscape racing.
  if(!$('options').getClientRects().length)body.append(button('Settings',()=>$('options').click()));
  body.append(stats,button('Download report',()=>diagnostics.export()),saverControl());
  batteryPanel();
  comparePanel();
  diagnostics.render();void diagnostics.refreshLinks();
};
$('devices').onclick=()=>{
  dialog('Host devices');
  body.append(make('p','Admins can approve hosts and manage music. Match the code shown in Settings on the other device before changing access.'),
    button('Create approval link',async()=>share(await net.approvalLink(),'Approve a device'),'primary'),make('div',null,'device-list'));
  drawDevices();
};
function drawDevices(){
  const list=body.querySelector('.device-list');
  if(!list)return;
  list.replaceChildren();
  for(const d of net.devices){
    const row=make('div',null,'row');
    const status=d.id===net.device.id?'This browser':d.online?'Online':'Offline';
    const label=make('span',[d.name,d.admin?'Administrator':d.approved?'Host':'Guest',d.id.slice(0,6)].join(' · '));
    label.append(make('small',[d.platform,status].filter(Boolean).join(' · ')));
    row.append(label);
    if(!d.admin)row.append(button(d.approved?'Revoke':'Approve',async()=>{
      if(d.approved){if(!confirm('Revoke hosting for this device?'))return;await net.revoke(d.id);}
      else await net.approve(d.id);
      $('devices').click();
    }));
    list.append(row);
  }
}
$('music').onclick=safe(async()=>{
  dialog('Soundtrack');
  await music.editor(body);
});
$('options').onclick=()=>{
  dialog('Settings');
  if(net.device?.id)body.append(make('p','Device code · '+net.device.id.slice(0,6)+' · '+
    (net.device.admin?'Administrator':net.device.approved?'Host':'Guest')));
  music.settings(body);
  const mine=net.room?seats(session.me?.mask||0):matchMedia('(pointer: coarse)').matches?[0]:[0,1,2,3];
  if(mine.length){
    const row=make('div',null,'gas-controls');
    mine.forEach((seat,i)=>row.append(input.gasButton(i,seat+1,updateGasTouch)));
    body.append(row,make('p','With auto gas on, hold A to coast and release to accelerate. With it off, hold A to accelerate. Click the left stick (L3) to switch. This device remembers each choice.'));
  }
  const effects=make('section'),hint=make('p');
  function effectOptions(){
    effects.hidden=!hd();
    const cap=prefs.performance==='speed'?'Speed':racePreferences(prefs).scale!==prefs.scale?'Automatic on phones':'';
    hint.textContent=cap?cap+' limits races to 2× and effects to Low. Choose Quality for full effects.':
      'Medium adds headlights and moving scenery. High adds more detail.';
  }
  function display(){
    measureStart=shown=limited=slow=fast=0;
    localStorage.setItem('family-graphics',JSON.stringify(prefs));
    effectOptions();
    updateDisplay();
  }
  effects.append(select('Effects',[['off','Off'],['low','Low'],['medium','Medium'],['high','High']],prefs.effects,
    v=>{prefs.effects=v;display();}));
  for(const [key,name] of [['reducedMotion','Reduced motion'],['reducedFlash','Reduced flashes']]){
    const field=make('input');field.type='checkbox';field.checked=prefs[key];
    field.onchange=()=>{prefs[key]=field.checked;display();};
    effects.append(label(name,field));
  }
  effects.append(hint);
  effectOptions();
  body.append(select('Graphics',[['original','Original'],['enhanced','Enhanced'],['remastered','Remastered']],prefs.mode,
    v=>{prefs.mode=v;display();}),
    select('Performance',[['auto','Automatic'],['speed','Speed · 2×'],['quality','Quality · up to 6×']],prefs.performance,
      v=>{prefs.performance=v;display();}),
    effects,saverControl(),
    make('p','Battery saver turns off extra effects and draws up to 30 race frames per second. Controls, simulation and audio stay at full speed.'),
    make('p','All racers see the same width of track. Plug in a controller and press A, or use the arrow keys and D. On phones, touch controls hide when a controller connects.'));
  if(!net.room){
    const name=make('input');name.value=net.name||'Driver';name.maxLength=40;
    name.onchange=()=>{localStorage.setItem('family-name',name.value.trim());info('Device name saved for the next connection.');};
    body.append(label('Device name',name));
    if(gameBytes)body.append(button('Clear downloaded game assets',async()=>{
      const restore=net.autoGame?'Choose “Load game” to download the assets again.':'Select a game file to play again.';
      if(!confirm('Clear game assets and temporary checkpoints from this browser? Your saved careers and device access will stay.\n\n'+restore))return;
      await removeGame();localStorage.removeItem('family-tested');
      localStorage.setItem('family-game-removed','1');location.reload();
    },'danger'));
    body.append(button('Check local storage',async()=>info(await persistentStorage()?'Persistent storage is enabled.':'This browser may clear local data. Back up your careers.')));
  }
};
$('rules').onclick=safe(async()=>{
  if(!canEdit())return;
  dialog('Gameplay editor');
  const loadingEditor=make('p','Loading editor…');
  body.append(loadingEditor);
  // Guests and regular races never need the track designer, driver
  // creator or vehicle editor. A closed dialog must stay closed.
  let openEditor;
  try{({openEditor}=await import('./editor.js'));}
  catch{
    if(panel.open && loadingEditor.isConnected)loadingEditor.textContent='Could not load the editor. Close and try again.';
    return;
  }
  if(!panel.open || !loadingEditor.isConnected || !canEdit())return;
  loadingEditor.remove();
  editor=openEditor({panel,body,gameBytes,rules,revision:hostChoice?.revision,readFamily,
    saveFamily:change=>net.request('familySave',change),async apply(next,revision){
    if(!canEdit())throw Error('Return to the game menu on an approved device to change rules.');
    let validated=validateRules(next);
    // Imported and saved local presets can be applied after prepareHost ran.
    if(!revision && validated.drivers?.length){
      const currentEditor=editor;
      try{validated=await refreshFamilyDrivers(validated,()=>net.request('team'));}
      catch{error('Could not refresh driver names. Using the current recordings.');}
      if(!canEdit() || !panel.open || currentEditor!==editor)return;
    }
    setApplied(validated,revision);
    rules=validated;
    hostChoice={rules,revision};
    panel.close();
    launch();
  }});
});

let queuedSave,queuedSeats;
async function loadSave(s){
  if(!s || !loaded || !canResume(s,session.loaded.build))throw Error('Open this career with its original game version.');
  rules=careerRules(s);
  panel.close();queuedSave=s;
  if(JSON.stringify(rules)!==JSON.stringify(currentRules))launch();
  else {queuedSave=null;await create(s.seats,s);}
}
function fileDialog(s){
  dialog(s?'Export career':'Import career');
  const form=make('form',null,'career-backup');
  const pass=make('input');pass.type='password';pass.autocomplete='off';pass.minLength=8;pass.required=true;
  pass.enterKeyHint='go';
  const action=make('button',s?'Download backup':'Select backup','primary');
  action.type='submit';
  // The Android landscape keyboard can cover the entire action row. Let
  // the keyboard submit the form and open the picker in the same gesture.
  form.onsubmit=e=>{
    e.preventDefault();
    if(pass.value.length<8){info('Use at least eight characters.');return;}
    pass.blur();info('');
    if(!s){
      const f=$('careerFile');f.value='';
      f.onchange=safe(async()=>{
        if(!f.files[0])return;
        const backup=await importCareer(f.files[0],pass.value);
        if(!loaded || !canResume(backup,session.loaded.build))throw Error('This backup needs its original engine version.');
        await saveCareer(backup);await library();
      });f.click();
    }else{
      download();
    }
  };
  const download=safe(async()=>{
    const url=URL.createObjectURL(await exportCareer(s.id,pass.value));
    const a=make('a');a.href=url;a.download='family-race.rnrcareer';a.click();
    setTimeout(()=>URL.revokeObjectURL(url),60000);panel.close();
  });
  form.append(label('Passphrase',pass),action);
  body.append(make('p',s?'Keep your passphrase with your backup. The game file and device approval are separate.':'Choose a protected .rnrcareer file. Your existing careers will stay in place.'),form);
  if(!matchMedia('(pointer: coarse)').matches)pass.focus();
}
async function library(){
  dialog('My careers');
  const entries=await careers();
  if(session.loaded?.build===nativeBuild)body.append(make('p',
    'Back up your career before switching devices. Only this browser saves your progress.'));
  body.append(make('p',entries.length?'Resume with the same drivers. You can change who controls each seat.':'Your online careers will appear here. Start a multiplayer game to create one.'));
  for(const c of entries){
    const section=make('section'),actions=make('div',null,'bar');
    section.append(make('strong',c.name),make('small',c.seats+' players · '+new Date(c.updated).toLocaleString()));
    let revision=0;
    if(c.count>1)section.append(select('Revision',Array.from({length:c.count},(_,i)=>[i,i?'Earlier · '+i:'Latest']),0,v=>revision=+v));
    actions.append(button('Continue',async()=>loadSave(await readCareer(c.id,revision)),'primary'),
      button('Export latest',()=>fileDialog(c)),
      button('Delete',async()=>{
        if(confirm('Delete all saved revisions of '+c.name+'?')){await deleteCareer(c.id);await library();}
      },'danger'));
    section.append(actions);body.append(section);
  }
  body.append(button('Import backup',()=>fileDialog(null)));
}
$('careers').onclick=safe(library);

let currentRules;
async function main(){
  if(location.hash.startsWith('#preset=')){
    const raw=location.hash.slice(8);history.replaceState(null,'',location.pathname+location.search);
    if(raw.length>384*1024)throw Error('Invalid editor preset.');
    // Desktop tuning links carry no race options. Keep any per-seat
    // profiles selected on this device when opening one of those links.
    const {opponents}=readChoice().rules;
    rules=parsePreset(decodeURIComponent(raw),opponents?{...original(),opponents}:undefined);
    hostChoice={rules,extendRoster:true};
  }
  const current=await net.connect(localStorage.getItem('family-name')||'Driver');
  initial=false;
  if(current.room){
    activeRoom=current.room.id;
    if(session.leader){
      const saved=JSON.parse(localStorage.getItem('family-owner')||'null');
      if(saved?.room!==activeRoom){
        welcome('Career unavailable','The career could not be found here. End the room to select a saved career.');
        show('leaveSetup',true);return;
      }
      creator={id:saved.id,name:saved.name,seats:current.room.seats,rules:await verify(current.room.rules)};
      $('careerName').value=creator.name;
      const last=await readCareer(creator.id);
      if(last){
        if(!canResume(last,current.room.rules.build)||last.seats!==creator.seats||
           JSON.stringify(careerRules(last))!==JSON.stringify(creator.rules))throw Error('This save requires another build or ruleset.');
        session.save=last;storedAt=last.ticks;
      }
    }
    session.update();
    if(session.leader&&current.room.started)
      session.pause(session.save.ticks?'Resume from the last save on this device.':'No verified save yet. Resume starts at player setup.',false);
  }
  await enter();
}
main().catch(e=>{initial=false;welcome('Unable to connect',e.message,'retry');});
