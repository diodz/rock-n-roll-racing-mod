import * as input from './input.js';
import {frameLoop,idleAudio} from './lifecycle.js';
import {createPlayers} from './players.js';
import {createShowroom} from './showroom.js';
import {useRocketMasters} from './coachwork.js';
import {drawPit} from './pit.js';
import {heroes,models,money,setCharacters} from './career.js';
import {extraCourses} from './course-catalog.js';
import {coursePreview} from './courses.js';
import {displaySettings,presenter,pipeline,racePreferences} from './display.js';
import {createGraphicsPack} from './graphics-pack.js';
import {remaster} from './remaster.js';
import {lightFlags} from './race-light.js';
import {drawTitleNumber} from './hd-labels.js';

import {SERIES,exampleSeries,chileSeries} from './track-data.js';
import {openTrackEditor,cupLabel,createCupMenu} from './track-editor.js';
import {drawStandings} from './standings.js';
import {drawPrizeWheel} from './prize-wheel.js';
import {openEditor} from './family/editor.js';
import {decodeChoice,encodeChoice,refreshChoice} from './family/editor-presets.js';
import {original,rulePack,fingerprint,shortcutOptions,opponentSummary} from './family/rules.js';
import {tourTitle} from './motorsport.js';
import {worldEffects} from './world-fx.js';
const el = id => document.getElementById(id);
const canvas=el('game'), stage=el('stage');
const screens=[canvas,el('p2'),el('p3'),el('p4')];
const displays=screens.map(c=>c.getContext('2d',{alpha:false}));
let comparing=false,cameraCount=0,graphicsKey,packStatus='',graphicsError='';
const framesBySeat=[],pack=createGraphicsPack(localFile,()=>{if(paused)paintDisplays();},()=>{
  graphicsError='Some private artwork could not load. Using the game graphics for those pieces.';
  displayStatus();
});
const plugin=remaster(pack,{
  load:id=>localFile('/local/portraits/'+id),
  onReady:()=>{if(paused)paintDisplays();}
});
const filters=screens.map(s=>presenter(s,{plugin,onFailure:displayStatus,onRestore:()=>graphics.update()}));
function paintDisplays(){
  const quality=racing?racePreferences(graphics.prefs):graphics.prefs;
  filters.forEach((f,i)=>f.paint(quality,framesBySeat[i],graphics.comparing||comparing));
}
function displayStatus(){
  if(graphics.prefs.mode!=='original'&&filters.some((f,i)=>f.failed&&!screens[i].hidden)){
    graphics.readout.textContent='GPU filter unavailable. Showing the original picture.';
    return;
  }
  const hd=graphics.prefs.mode==='remastered';
  graphics.readout.textContent=(hd?(graphicsError||packStatus)+' ':'')+
    'Widescreen applies to every racer. Hold Left Shift to compare the picture locally.';
}
const graphics=displaySettings(el('displaySettings'),{hd:true,change(prefs){
  const hd=prefs.mode==='remastered',wide=prefs.wide;
  const light=hd?lightFlags(racePreferences(prefs)):0,key=[hd,wide,light].join('-');
  if(loaded && graphicsKey!==key){
    graphicsKey=key;
    send('graphics',{hd,wide,light});
  }
  for(const s of screens)s.dataset.hd=hd?'1':'0';
  if(hd)pack.start().then(n=>{
    packStatus=n?n+' private images loaded.':'Using built-in graphics.';
    displayStatus();
  });
  displayStatus();paintDisplays();
}});
if(new URLSearchParams(location.search).get('graphics')==='remastered')
  graphics.fields.mode.value=graphics.prefs.mode='remastered';
if(new URLSearchParams(location.search).get('wide')==='1')
  graphics.fields.wide.checked=graphics.prefs.wide=true;
let streamRenderer;
const video=document.createElement('canvas');
video.addEventListener('webglcontextlost',event=>{event.preventDefault();streamRenderer=false;});
video.addEventListener('webglcontextrestored',()=>{streamRenderer=undefined;});
for(const [i,s] of screens.entries())s.rnrStreamSource=()=>{
  if(graphics.prefs.mode!=='remastered'||streamRenderer===false)return filters[i].raw();
  try{
    streamRenderer??=pipeline(video,plugin);
    if(streamRenderer(s,{...graphics.prefs,crt:0,smooth:1,sharp:1},2,framesBySeat[i]))return video;
  }catch{streamRenderer=false;}
  return filters[i].raw();
};
const venueEffects=worldEffects(stage);
let showroom,career,racing=false,cupLocked=false;
const useAssets=new URLSearchParams(location.search).get('mods')==='1';
let saveKey='v1',editorBytes,localRules,customKey,localEditor,localWarning,localRevision;
let activePack,recovery=false;
const localKey='rnr-local-rules-v1';
const dialogs=[el('settings'),el('help'),el('drivers')];
let machine, ctx, audio, speakers, stream, muted=false, loaded=false, paused=true;
let soundClock;
let pending, lastInput=[], continueAfterDialog=false;
let at=0, frames=0, fatal=false, multiplayer=false;
const queueDraw=frameLoop(draw,()=>pending || el('drivers').open || el('help').open || !paused);
const players=createPlayers({
  screens,
  hooks:{getAudioStream:()=>stream?.stream,isPaused:()=>paused,inGarage:()=>!!career?.menus},
  onChange(){
    send('lock',{locked:players.open});
    send('individual',{enabled:players.open});
    render();layout();sample();
  },
  onInput:sample,
  onLost(){
    if(loaded && !fatal && !dialogs.some(dialog=>dialog.open)) showPlayers(false);
  },
  onDone(starting,proceed){
    release();
    if(starting) {
      multiplayer=proceed;
      send('setupDone',{proceed});
    }
  }
});
function tell(message='') {
  el('notice').textContent=message;
  el('notice').hidden=!message;
}
function send(type,props={}){machine?.postMessage({type,...props});}
function render() {
  queueDraw();
  soundClock?.update();
  el('startup').hidden=loaded;
  if(!loaded) canvas.hidden=true;
  el('players').hidden=!loaded || !multiplayer || fatal;
  el('full').hidden=!loaded || !stage.requestFullscreen;
  el('garage').hidden=!loaded; el('pause').hidden=!loaded || fatal;
  el('resume').hidden=!loaded || !paused || fatal || el('drivers').open;
  el('pause').textContent=paused?'Resume':'Pause';
  el('mode').textContent=players.online?(players.count-players.online)+' local · '+players.online+' online':'Local play';
  if(saveKey!=='v1') el('mode').textContent+=' · Modded';
  if(recovery) el('mode').textContent+=' · Older save';
  el('extraKeys').hidden=loaded && players.count<=2;
  const available=heroes.length-(localRules?.hiddenDrivers?.length??0);
  const pick=available===1?'Your preset has one selectable driver.':'Use Left or Right to browse '+available+' available racers.';
  el('helptext').textContent='Choose New Game and the player count. Set each driver to Local or Online. Press G or Start when ready. P1 chooses difficulty. '+pick+' Press D or Xbox A to confirm. Then buy a car and select Start Race.';
  if(paused || !loaded) el('fps').textContent='';
  const quiet=muted || (ctx && ctx.state!=='running' && !soundClock.sleeping);
  el('volume').setAttribute('aria-label',quiet?'Enable audio':'Mute audio');
  el('volume').querySelector('use').setAttribute('href',quiet?'#quiet':'#speaker');
  if(speakers) speakers.gain.value=muted?0:1;
}
async function setupAudio() {
  if(ctx) return;
  ctx=new AudioContext({latencyHint:'interactive'});
  soundClock=idleAudio(ctx,()=>!paused);
  ctx.onstatechange=render;
  // Autoplay can be suspended until the first key or tap. Never make the
  // game wait for that gesture, or queue the muted intro for later playback.
  await ctx.audioWorklet.addModule('./audio.js');
  audio=new AudioWorkletNode(ctx,'race-audio',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2]});
  speakers=ctx.createGain();
  stream=ctx.createMediaStreamDestination();
  audio.connect(stream);
  audio.connect(speakers).connect(ctx.destination);
  speakers.gain.value=muted?0:1;
}
function resumeAudio(event) {
  if(event?.target?.closest?.('#volume')) return;
  soundClock?.unlock();
}
addEventListener('pointerup',resumeAudio,true);
addEventListener('keydown',resumeAudio,true);
function release() {
  input.clear();
  lastInput=[];
  send('release');
}
function driverInput(n) {
  const bits=players.read(n);
  return players.remote(n)||n>players.count ? bits : input.driver(n-1,bits);
}
function sample() {
  if(!loaded || paused) return;
  const a=driverInput(1), b=driverInput(2);
  const c=driverInput(3), d=driverInput(4);
  if (a===lastInput[0] && b===lastInput[1] && c===lastInput[2] && d===lastInput[3]) return;
  lastInput=[a,b,c,d];
  send('controls',{a,b,c,d});
}
function setPause(value) {
  if(!loaded || fatal) return;
  paused=value || document.hidden;
  release();
  if(paused) {
    send('pause');audio?.port.postMessage(null);
    if(racing)filters.forEach(f=>f.raw());
  }
  else {at=performance.now();frames=0;input.poll();sample();send('play');}
  render();
}
function layout() {
  if(!loaded) return;
  const pit=career?.menus;
  // The same per-driver canvases feed the streams, whether visible here or not.
  const visible=[];
  for(let i=0;i<(racing?cameraCount:players.count);i++) {
    if(!players.remote(i+1) && (pit?i>1:racing)) visible.push(i);
  }
  // Common menus and the spectator display when all drivers are online.
  if(!visible.length) visible.push(0);
  screens.forEach((s,i)=>{
    s.hidden=!visible.includes(i);
    if(pit && i<players.count){
      resize(s,false);
      framesBySeat[i]={pit:{art:showroom,career,index:i-2,local:visible.includes(i)}};
      drawPit(displays[i],showroom,career,i-2,visible.includes(i));
    }
  });
  stage.dataset.aspect=screens[visible[0]].dataset.aspect||'classic';
  stage.dataset.views=String(visible.length);
  filters.forEach(f=>f.position());
  paintDisplays();
  canvas.setAttribute('aria-label',racing?'Player 1':'Local game');
}
function updateCareer(c) {
  const wasPit=!!career?.menus;
  career=c;
  if(c.menus || wasPit) {
    venueEffects(null);
    racing=false;
    layout();
    if(c.menus) tell(c.menus.map((m,i)=>'P'+(i+3)+' · '+({hero:'Select driver',cars:'Buy car',parts:'Upgrades',garage:'Garage',ready:'Ready'})[m.page]).join('     /     '));
    else tell();
  }
  if(c.champion!==undefined) tell((localRules?.tour?tourTitle(localRules.tour):'Hall of Heroes')+' · '+(heroes[c.champion]||'Champion')+' won! Use Garage → Restart to play again.');
}
function resize(s,wide){
  const w=wide?342:256;
  if(s.width!==w)s.width=w;
  const aspect=wide?'wide':'classic';
  if(s.dataset.aspect!==aspect)s.dataset.aspect=aspect;
}
function paintFrame(data) {
  cupLocked=data.busy;
  venueEffects(career?.menus?null:data,racePreferences(graphics.prefs));
  const cameras=!!data.cameras;
  if(!career?.menus) {
    const n=data.cameras?.length||players.count;
    for(let i=0;i<n;i++){
      resize(screens[i],data.wide);
      framesBySeat[i]={view:data.views?.[i],pixels:data.cameras?.[i],scene:data.scene,spin:data.spin,frame:data.frame,finishLight:data.finishLight,
        menuPixels:data.scene&&data.pixels?new Uint32Array(data.pixels):undefined};
    }
    if(!cameras){
      if(data.spin)drawPrizeWheel(displays[0],data.spin,graphics.prefs);
      else {
        displays[0].putImageData(new ImageData(new Uint8ClampedArray(data.pixels),256,224),0,0);
        drawTitleNumber(displays[0],data);
        drawStandings(displays[0],data.standings);
      }
      if(data.prize && !data.standings?.[3]) {
        const ctx=displays[0];
        ctx.save();
        ctx.fillStyle='#080f2d';
        ctx.fillRect(64,211,128,13);
        ctx.fillStyle='#ffcf54';
        ctx.font='700 11px Barlow, Arial, sans-serif';
        ctx.textAlign='center';
        ctx.textBaseline='middle';
        ctx.fillText(data.prize,128,218,124);
        ctx.restore();
      }
      for(let i=1;i<players.count;i++) displays[i].drawImage(canvas,0,0);
    }
    if(cameras!==racing || n!==cameraCount || stage.dataset.aspect!==canvas.dataset.aspect){
      racing=cameras;cameraCount=n;layout();
    }else paintDisplays();
    if(cameras && paused)for(let i=0;i<n;i++)filters[i].raw();
  }
}
function draw(t) {
  if(pending) {
    paintFrame(pending);
    pending=null;send('ack');
    frames++;
    if(t-at>1000 && !paused) {
      el('fps').textContent=Math.round(frames*1000/(t-at))+' FPS';
      at=t;frames=0;
    }
  }
  if(!document.hidden && (document.hasFocus() || el('help').open)) {
    if(el('drivers').open) players.updatePads();
    else {
      const pads=input.poll(i=>{
        if(loaded && !paused && !dialogs.some(d=>d.open))input.toggleGas(i,i+1);
      });
      if(el('help').open) {
        const text=pads || 'No gamepads detected.';
        if(el('devices').textContent!==text) el('devices').textContent=text;
      } else if(!dialogs.some(d=>d.open)) sample();
    }
  }
}
function fail(message) {
  if(!loaded) {
    machine?.terminate();machine=null;
    el('startupText').textContent=message;
    el('retry').hidden=false;
    return;
  }
  fatal=true;paused=true;continueAfterDialog=false;
  audio?.port.postMessage(null);
  if (el('settings').open) el('saveInfo').textContent=message;
  tell(message);
  render();
}
async function dispatch({data:d}) {
  switch(d.type) {
    case 'setup':
      players.setCount(d.seats);
      showPlayers(true);
      break;
    case 'solo':
      multiplayer=false;
      if(players.open) players.leave();
      render();
      break;
    case 'count':
      players.setCount(d.seats);
      break;
    case 'ready':
      useRocketMasters(d.rockets);
      editorBytes=d.editorBytes;
      saveKey=customKey??(d.packId?'v1:'+d.packId:'v1');
      if(localRevision && !checkedFamily){
        checkedFamily=true;
        const choice={rules:localRules,revision:localRevision};
        try{
          const latest=await refreshChoice(editorBytes,choice,readFamily);
          if(latest!==choice){
            const changed=JSON.stringify(latest.rules)!==JSON.stringify(localRules);
            // A laptop quicksave is pinned to its pack. Don't switch its
            // owner to a different pack behind their back on page load.
            if(changed && (await slot() || await olderSlot())){
              localWarning='Family changed. Kept these rules for your quicksave. Open Presets for the latest version.';
            }else{
              localStorage.setItem(localKey,JSON.stringify(encodeChoice(latest.rules,latest.revision)));
              localRevision=latest.revision;
              if(changed){
                machine.terminate();machine=null;
                setCharacters(null);
                return load();
              }
            }
          }
        }catch{
          localWarning='Could not refresh Family settings. Using the last available version.';
        }
      }
      plugin.setPortraits(d.showroom.drivers.slice(15));
      showroom=createShowroom(d.showroom);
      if(localRules){
        if(localRules.series)registerSeries(localRules.series);
        el('speed').value=localRules.speed;
        el('shortcuts').value=localRules.jetSkips??0;
        el('track').value=localRules.circuit;
        showCircuit();
        const {tour,fleet,drivers,opponents}=localRules;
        el('rulesInfo').textContent=[tour?tourTitle(tour):'Career',
          ...[fleet?.cars.map(c=>c.name),drivers?.map(d=>d.name)].filter(Boolean).map(names=>names.join(', ')),
          ...opponentSummary(opponents).map(label=>'CPU '+label)].join(' · ');
      }
      if(localWarning)tell(localWarning);
      loaded=true;fatal=false;canvas.hidden=false;
      graphicsKey=undefined;graphics.update();
      // A local test link selects only a registered bonus circuit. Loading
      // a save afterwards still restores that save's own settings.
      if(params.get('cup')==='frontier') useSeries(exampleSeries());
      else if(params.get('cup')==='chile') useSeries(chileSeries());
      else if(linkedCourse) {
        el('track').value=String(linkedCourse.id);
        applyRaceOptions();
      }
      if(el('help').open) continueAfterDialog=true;
      setPause(document.hidden || el('help').open);
      if(params.get('editor')==='rules'){
        el('garage').click();
        el('editRules').click();
      }
      if(params.get('editor')==='tracks'){
        el('garage').click();
        el('editTracks').click();
      }
      break;
    case 'career':
      updateCareer(d.career);break;
    case 'frame':
      if (d.pixels || d.cameras) {
        if (pending) send('ack');
        pending=d;
        queueDraw();
      }
      if(!paused && ctx?.state==='running' && d.audio.byteLength) audio?.port.postMessage(d.audio,[d.audio]);
      break;
    case 'error':
      // The engine checks geometry and asset bounds independently. A bad
      // stored draft must not lock its owner out of the editor on reload.
      if(!loaded && localRules){
        machine.terminate();machine=null;
        setCharacters(null);
        load(true);
      }else fail(d.message);
      break;
    case 'modsFailed':
      if(d.series)registerSeries(d.series);
      el('track').value=d.circuit;el('speed').value=d.speed;
      el('shortcuts').value=d.jetSkips;
      showCircuit();
      el('saveInfo').textContent=d.message;
      break;
    case 'restoreFailed':
      el('saveInfo').textContent=d.message;
      break;
    case 'restoredSeats':
      players.setCount(d.seats);
      break;
    case 'saved':
      slot(d).then(()=>{el('saveInfo').textContent=recovery?'Saved separately from the original quicksave.':'Game saved in this browser.';el('restore').disabled=false;})
        .catch(()=>{el('saveInfo').textContent='Could not save. Check browser storage permissions.';});
      break;
    case 'restored':
      multiplayer=d.multiplayer;
      if(!multiplayer && players.open) players.leave();
      if(d.series)registerSeries(d.series);
      el('speed').value=d.speed;el('track').value=d.circuit;
      el('shortcuts').value=d.jetSkips;
      showCircuit();
      el('saveInfo').textContent=recovery?'Older save loaded. Restart to return to the current game.':'Save loaded.';
      fatal=false;
      if(career.champion===undefined && !career.menus) tell();
      render();
      showRecords();
      break;
    case 'reset':
      applyRaceOptions();
      fatal=false;tell();setPause(false);break;
  }
}
function localFile(path) {
  return fetch(path,{method:'POST',redirect:'error',cache:'no-store',headers:{'X-RNR-Command':'load'}});
}
let checkedFamily=false;
const familyPath='/local/family-settings';
async function readFamily(){
  const response=await localFile(familyPath);
  if(!response.ok)throw Error('Could not load Family settings. Restart the local game server and retry.');
  return response.json();
}
async function saveFamily(change){
  const response=await fetch(familyPath,{method:'POST',redirect:'error',cache:'no-store',
    headers:{'X-RNR-Command':'save','Content-Type':'application/json'},body:JSON.stringify(change)});
  const data=await response.json();
  if(!response.ok)throw Object.assign(Error(data.error||'Could not save Family settings.'),{status:response.status});
  return data;
}
async function load(skipRules=false) {
  el('startupText').textContent='Starting game…';
  el('retry').hidden=true;
  tell();
  try {
    const response=await localFile('/local/engine');
    if(response.status===404 || response.status===422)
      return fail('The private game build is missing or invalid. Run python scripts/web.py build and retry.');
    if(!response.ok) return fail('Cannot load the local game. Open Play in browser.cmd on the host laptop and retry.');
    const wasm=await response.arrayBuffer();
    setupAudio().catch(()=>tell('Audio unavailable. Check browser sound permissions.'));
    let pack, title;
    if(useAssets) {
      const mods=await localFile('/local/mods');
      if(!mods.ok) return fail('Cannot load the active asset pack. Rebuild the pack or open the original game.');
      pack=await mods.arrayBuffer();
      setCharacters(new Uint8Array(pack));
    } else {
      localRules=customKey=localWarning=localRevision=undefined;
      try{
        if(skipRules)localWarning='The engine rejected your saved rules. Open the gameplay editor to replace them.';
        const raw=!skipRules && localStorage.getItem(localKey);
        if(raw)({rules:localRules,revision:localRevision}=decodeChoice(raw));
      }catch{
        localWarning='Could not read your saved rules. Started with the original settings.';
      }
      if(localRules){
        const bytes=rulePack(localRules);
        if(bytes){setCharacters(bytes);pack=bytes.buffer;}
        // As with desktop packs, changing the active build never overwrites
        // a stock quicksave. Speed, shortcuts and circuit live inside that save.
        if(pack||localRules.wheelSkills||localRules.tour||localRules.fleet||localRules.vehicles||localRules.opponents||localRules.weaponDamage||localRules.hiddenDrivers)
          customKey='rules:'+await fingerprint({...original(),settings:localRules.settings,laps:localRules.laps,
            ...(localRules.drivers?{drivers:localRules.drivers}:{}),
            ...(localRules.hiddenDrivers?{hiddenDrivers:localRules.hiddenDrivers}:{}),
            ...(localRules.opponents?{opponents:localRules.opponents}:{}),
            ...(localRules.vehicles?{vehicles:localRules.vehicles}:{}),
            ...(localRules.wheelSkills?{wheelSkills:true}:{}),
            ...(localRules.weaponDamage?{weaponDamage:localRules.weaponDamage}:{}),
            ...(localRules.tour?{tour:localRules.tour}:{}),...(localRules.fleet?{fleet:localRules.fleet}:{})});
      }
      title=await localFile('/local/title').then(r=>r.status===200?r.arrayBuffer():null).catch(()=>null);
    }
    machine=new Worker('./engine.js',{type:'module'});
    machine.onmessage=dispatch;
    machine.onerror=e=>fail(e.message || 'Cannot start the game engine. Check the browser build.');
    activePack=pack;
    machine.postMessage({type:'load',wasm,title,pack,rules:localRules},[wasm,title].filter(Boolean));
  } catch(e) {fail(e.message);}
}
// A recovery game writes its own continuation and never touches either
// the old browser slot or the current engine's quicksave.
async function olderSlot() {
  return await slot(undefined,'recovery15:'+saveKey) ?? await slot(undefined,saveKey);
}
function slot(data,key=(recovery?'recovery15:':'native15:')+saveKey) {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('rnr-snes',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('slots');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('slots',data?'readwrite':'readonly'),store=tx.objectStore('slots');
      const req=data?store.put(data,key):store.get(key);
      tx.oncomplete=()=>{db.close();resolve(req.result);};
      tx.onabort=()=>{db.close();reject(tx.error);};
    };
  });
}
function modal(id) {
  continueAfterDialog=loaded && !paused;
  if(continueAfterDialog) setPause(true);
  release();
  el(id).showModal();
  queueDraw();
}
function showPlayers(newGame) {
  continueAfterDialog=loaded && !paused;
  if(continueAfterDialog) setPause(true);
  release();
  players.show(newGame);
  render();
}
for(const dialog of dialogs) dialog.onclose=()=>{
  if(dialogs.some(d=>d.open)) return;
  if(!players.ready && !fatal) {
    const resume=continueAfterDialog;
    showPlayers(false);
    continueAfterDialog=resume;
    return;
  }
  if(continueAfterDialog && !document.hidden) setPause(false);
  else render();
  continueAfterDialog=false;
};
el('retry').onclick=()=>load();
el('controls').onclick=()=>{
  const list=el('autoGas');
  list.replaceChildren();
  for(let i=0;i<players.count;i++)if(!players.remote(i+1))list.append(input.gasButton(i,i+1));
  modal('help');
};
el('players').onclick=()=>showPlayers(false);
function showRecords() {
  const records=el('records');
  records.hidden=players.count<=2;
  records.replaceChildren(...career.drivers.slice(0,players.count-2).map((d,i)=>{
    const p=document.createElement('p');
    const name=d.hero<0?'Waiting for driver selection':heroes[d.hero]+' · '+(d.design||models[d.model]||'Choose car');
    const record=d.wins+(d.wins===1?' win in ':' wins in ')+d.races+(d.races===1?' race':' races');
    p.textContent='P'+(i+3)+' · '+name+' · '+money(d.cash)+'\n'+record+' · '+d.points*100+' world pts · '+d.total*100+' career pts';
    return p;
  }));
}
el('garage').onclick=()=>{
  modal('settings');
  showRecords();
  el('saveInfo').textContent=recovery?'Older save. Restart to return to the current game.':
    saveKey==='v1'?'One quick save in this browser for all drivers.':
    'These rules have their own quicksave. Use the same rules to load it.';
  el('save').disabled=fatal;
  el('restore').disabled=true;
  el('recover').hidden=true;
  Promise.all([recovery?null:slot(),olderSlot()]).then(([current,older])=>{
    el('restore').disabled=!(recovery?older:current);
    el('recover').hidden=recovery || !older;
  }).catch(()=>{el('saveInfo').textContent='Browser storage is disabled.';});
};
const route=coursePreview();
const params=new URLSearchParams(location.search), requestedTrack=params.get('track');
const cupMenu=createCupMenu();
let cup,menuCups=[];
function registerSeries(series){
  cup=series;
  const track=el('track');
  for(const {id} of menuCups)track.querySelector('[value="'+id+'"]').remove();
  menuCups=cupMenu(series);
  for(const {id,label} of menuCups)track.add(new Option(label,id));
}
function useSeries(series){
  registerSeries(series);
  el('track').value=SERIES;
  applyRaceOptions();
}
function returnToGame(){
  const url=new URL(location.href);
  for(const key of ['editor','cup','track','mods'])url.searchParams.delete(key);
  location.replace(url);
}
el('editRules').onclick=()=>{
  if(useAssets){
    if(confirm('Open the browser editor without the desktop pack? Save first to keep progress. You can import your desktop preset in Presets.'))
      location.assign('/?editor=rules');
    return;
  }
  const panel=el('panel'),body=el('body'),circuit=+el('track').value;
  const {series,jetSkips:previousSkips,...base}=localRules??original();
  const jetSkips=+el('shortcuts').value;
  const rules={...base,speed:+el('speed').value,circuit,...(jetSkips?{jetSkips}:{}),
    ...(circuit===SERIES?{series:cup,laps:[]}: {})};
  try{
    localEditor=openEditor({panel,body,gameBytes:editorBytes,rules,revision:localRevision,
      readFamily,saveFamily,localServer:true,apply(next,revision){
      if(!confirm('Restart with these rules? Unsaved progress will be lost and connected players will disconnect.'))return;
      const encoded=JSON.stringify(encodeChoice(next,revision));
      if(encoded===JSON.stringify(original()))localStorage.removeItem(localKey);
      else localStorage.setItem(localKey,encoded);
      localEditor.dispose();localEditor=null;
      returnToGame();
    }});
    panel.showModal();
  }catch(e){el('saveInfo').textContent=e.message;}
};
el('panel').oncancel=e=>{if(!localEditor?.canClose())e.preventDefault();};
el('close').onclick=()=>{if(localEditor?.canClose())el('panel').close();};
el('panel').onclose=()=>{localEditor?.dispose();localEditor=null;};
el('editTracks').onclick=()=>openTrackEditor({series:cup,onUse:useSeries,locked:racing||cupLocked});
function showCircuit(){
  const circuit=+el('track').value;
  el('cupInfo').textContent=circuit===SERIES?cupLabel(cup):'Draw a track or load a saved cup';
  route.update(circuit,localRules?.laps);
}
showCircuit();
const linkedCourse=extraCourses.find(c=>String(c.id)===requestedTrack);
for(const [id,name] of shortcutOptions)el('shortcuts').add(new Option(name,id));
for(const {id,name} of extraCourses)el('track').add(new Option(name,id));
registerSeries();
el('track').closest('label').after(route.element);
function applyRaceOptions(){
  const choice=menuCups.find(item=>item.id===+el('track').value);
  if(choice && (!cup || choice.id!==SERIES)){
    registerSeries(choice.series);
    el('track').value=SERIES;
  }
  const circuit=+el('track').value;
  showCircuit();
  send('mods',{speed:+el('speed').value,jetSkips:+el('shortcuts').value,circuit,series:circuit===SERIES?cup:null});
}
el('track').onchange=el('speed').onchange=el('shortcuts').onchange=applyRaceOptions;
el('save').onclick=()=>send('save');
// Keep the paused native worker alive until a separate instance has
// actually accepted the old save, including the matching pack and rules.
async function recover(payload) {
  const dialog=el('settings');
  el('saveInfo').textContent='Opening older save…';
  const response=await localFile('/local/recovery');
  if(!response.ok)throw Error('Older build unavailable. Run python scripts/web.py recovery and retry.');
  const wasm=await response.arrayBuffer();
  const candidate=new Worker('./engine.js',{type:'module'});
  const messages=[];
  let timer;
  try {
    await new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(Error('Timed out loading the older save.')),30000);
      let ready=false;
      candidate.onerror=()=>reject(Error('Could not start the older build.'));
      candidate.onmessage=({data})=>{
        if(data.type==='restoreFailed' || data.type==='error')return reject(Error(data.message));
        if(!ready) {
          if(data.type==='frame')candidate.postMessage({type:'ack'});
          if(data.type==='ready') {
            ready=true;
            candidate.postMessage({type:'restore',...payload});
          }
          return;
        }
        messages.push(data);
        if(data.type==='restored')resolve();
      };
      candidate.postMessage({type:'load',engine:'recovery',wasm,pack:activePack,rules:localRules},[wasm]);
    });
    if(!dialog.open) return;
    machine.terminate();
    machine=candidate;
    machine.onmessage=dispatch;
    machine.onerror=e=>fail(e.message || 'The older game could not continue.');
    pending=null;
    recovery=true;
    el('recover').hidden=true;
    el('restore').disabled=false;
    for(const data of messages)dispatch({data});
    send('lock',{locked:players.open});
    send('individual',{enabled:players.open});
    graphicsKey=undefined;
    graphics.update();
  } finally {
    clearTimeout(timer);
    if(machine!==candidate)candidate.terminate();
  }
}
async function loadSlot(older) {
  const dialog=el('settings');
  dialog.inert=true;
  try {
    const data=await (older?olderSlot():slot());
    if(!data || data.engine!==(older?undefined:'native15'))throw Error('Incompatible browser save.');
    const seats=data.seats ?? 2;
    if(![2,3,4].includes(seats))throw Error('Invalid player count.');
    if(players.open && seats!==players.count) {
      el('saveInfo').textContent='This save uses '+seats+' players. Switch online players to Local before loading it.';
      return;
    }
    const payload={engine:data.engine,series:data.series,version:data.version,seats,bytes:data.bytes,
      pixels:data.pixels,circuit:data.circuit,speed:data.speed,career:data.career,choice:data.choice,bank:data.bank};
    if(older && !recovery)await recover(payload);
    else send('restore',payload);
  } catch(e) {el('saveInfo').textContent=e.message || 'No usable save in this browser.';}
  finally {dialog.inert=false;}
}
el('restore').onclick=()=>loadSlot(recovery);
el('recover').onclick=()=>loadSlot(true);
el('reset').onclick=()=>{
  if(!confirm('Restart the game? Unsaved progress will be lost and online players will disconnect.')) return;
  if(recovery)return location.reload();
  continueAfterDialog=false;
  multiplayer=false;
  players.leave();
  players.setCount(2);
  el('settings').close();
  send('drivers',{seats:2});
  send('reset');
};
el('volume').onclick=()=>{
  muted=ctx?.state==='running'||soundClock?.sleeping?!muted:false;
  if(!muted) resumeAudio();
  render();
};
el('resume').onclick=el('pause').onclick=()=>setPause(!paused);
el('full').onclick=()=>stage.requestFullscreen().catch(()=>tell('Full screen unavailable.'));
function handleKey(e) {
  if (dialogs.some(d=>d.open) || !loaded || e.defaultPrevented || e.repeat) return;
  if(e.code==='Escape' && e.type==='keydown') {
    setPause(!paused); return;
  }
  if(e.target.tagName==='INPUT') return;
  if (['Space','Enter'].includes(e.code) && e.target.tagName==='BUTTON' && e.target.matches(':focus-visible')) return;
  if (!paused && input.key(e)) {e.preventDefault();sample();}
}
addEventListener('keydown',handleKey);
addEventListener('keyup',handleKey);
function comparison(held){
  comparing=held;
  paintDisplays();
}
addEventListener('keydown',e=>{
  if(e.code==='ShiftLeft' && !e.repeat && !dialogs.some(d=>d.open)) comparison(true);
});
addEventListener('keyup',e=>{if(e.code==='ShiftLeft' && comparing)comparison(false);});
addEventListener('blur',()=>{release();if(comparing)comparison(false);});
document.addEventListener('visibilitychange',()=>{
  if(document.hidden) {release();if(loaded && !paused) setPause(true);}
  queueDraw();
});
graphics.update();
render();
load();
