import {validOpponents,validateHiddenDrivers} from './family/rules.js';
import {SERIES,installSeries,trackName} from './track-data.js';
import {installMotorsport,takeRocketMasters} from './coachwork.js';
import {validateWeaponDamage} from './motorsport.js';
import {createRaceViews} from './race-views.js';
import {readGameplay,money,setCharacters} from './career.js';
import {sessionView,menuView,prizeView,restoreLegacy} from './new-game.js';
import {decodeShowroom,createMenuScenes,createHomeGlobes,maskResultLabels} from './showroom.js';
import {LIBRARY_SIZE,libraryView} from './library.js';

const rate = 39375000 / 655171;
const period = 1000 / rate;
let series=null, tourView, fleet, vehicles;
function installDamage(damage){
  if(damage===undefined){
    if(m._rnr_weapon_damage && !m._rnr_weapon_damage(0,0))throw Error('Could not reset weapon damage.');
    return;
  }
  if(!m._rnr_weapon_damage)throw Error('Update the game to use custom weapon damage.');
  const bytes=Uint8Array.from(validateWeaponDamage(damage),hp=>hp*2);
  const p=m._malloc(bytes.length);
  if(!p)throw Error('Could not allocate weapon settings.');
  try{
    m.HEAPU8.set(bytes,p);
    if(!m._rnr_weapon_damage(p,bytes.length))throw Error('Could not set weapon damage.');
  }finally{m._free(p);}
}
function installExtras(rules,dealer,independent=true){
  if(independent)m._rnr_independent?.(1);
  m._rnr_native_flow?.(+independent);
  m._rnr_native_opening?.(+independent);
  m._rnr_native_menu?.(+independent);
  m._rnr_native_shop?.(+independent);
  m._rnr_native_results?.(+independent);
  m._rnr_native_review?.(+independent);
  const opponents=rules.opponents??[0,0,0,0];
  if(!validOpponents(opponents))
    throw Error('Invalid computer driver choices.');
  if(m._rnr_opponents ? !m._rnr_opponents(...opponents) : opponents.some(Boolean))
    throw Error('Update the game to use custom computer drivers.');
  // Use stable roster slots. Never remove media or remap an AI rival.
  const hidden=validateHiddenDrivers(rules.hiddenDrivers??[],rules.drivers?.length??0);
  const mask=hidden.reduce((flags,id)=>flags|(1<<id),0);
  if(m._rnr_hidden_drivers ? !m._rnr_hidden_drivers(mask) : mask)
    throw Error('Update the game to use this driver selection.');
  installMotorsport(m,rules,dealer);
  installDamage(rules.weaponDamage);
  if(m._rnr_wheel_skills)m._rnr_wheel_skills(+!!rules.wheelSkills);
  else if(rules.wheelSkills)throw Error('Update the game to use wheeled car upgrades.');
  fleet=rules.fleet;
  vehicles=rules.vehicles;
  tourView=rules.tour?new Uint32Array(m.HEAPU8.buffer,m._rnr_tour_view(),28):null;
}
let m, title, running = false, timer, next = 0, outstanding = 0;
// A chain of short browser timers is clamped to at least 4 ms. A race
// with several cameras often has less than that left in a 16.64 ms tick.
// Deliver the next update as a fresh task so controls and pause can still
// run between steps, even when the frame is already due.
const clock=new MessageChannel();
let generation=0;
clock.port1.onmessage=({data})=>{if(data===generation) step();};
clock.port1.unref?.();
function schedule(delay) {
  const id=generation;
  if(delay<1) clock.port2.postMessage(id);
  else timer=setTimeout(()=>clock.port2.postMessage(id),delay);
}
let views,graphics={wide:false,hd:false}, menuScene,drawGlobe;
function loadDrivers(pack){
  const drivers=setCharacters(pack);
  drawGlobe=createHomeGlobes(drivers);
  return drivers;
}
let gameplay, session, individual=false, localMask=15, stamp=0;
// Project the asset tables once at boot. The editor and menu decoders use
// logical resource offsets, while the engine retains the compact archive.
const assets=base=>libraryView(m.HEAPU8.subarray(base,base+LIBRARY_SIZE));
const frameBytes=256*224*4;
function check(value) {
  if (!value) throw Error(m.UTF8ToString(m._rnr_error()) || 'Game operation failed.');
}
// Run all logic and drain sound through frame 1045. Only the final frame
// will be displayed. This path also works without persistent storage.
export function advanceToTitle(core) {
  for(let i=0;i<1044;i++) {
    const step=i===1043?core._rnr_step:core._rnr_step_replay;
    if(!step(0,0))
      throw Error(core.UTF8ToString(core._rnr_error()) || 'Could not start the game.');
    core._rnr_read_audio();
  }
}
function restoreTitle(bytes,shared) {
  if(!bytes?.byteLength)return false;
  m.FS.writeFile('/race.scsnap',bytes);
  // Only a self-generated, pack-specific restart uses ordinary restore.
  return Boolean(shared?m._rnr_title():m._rnr_restore());
}
function bootToTitle() {
  if(!restoreTitle(title?.bytes,title?.shared)) {
    advanceToTitle(m);
    title=m._rnr_save()?{bytes:m.FS.readFile('/race.scsnap'),shared:false}:null;
  }
  paint(new ArrayBuffer(0),true);
}
function publishCareer() {
  postMessage({type:'career',career:session.career()});
}
function useCameras() {
  return !!(m._rnr_race_active?.() || graphics.wide || graphics.hd || session.seats>2 || individual || series || fleet);
}
function paint(audio, force=false) {
  // A second buffer lets us produce the next frame while Chrome displays
  // the first. If both are busy, slow compositing never
  // blocks sound generation, input sampling or the game's simulation.
  // In Family the AudioWorklet has its own route. With both frames
  // outstanding there is nothing left to send to the main thread.
  if(!audio && outstanding>=2 && !force)return;
  const {choice,locked}=session;
  let pixels, cameras, metadata, scene, prize, spin, finishLight=1;
  const extras=[];
  if (outstanding < 2 || force) {
    const enhanced=graphics.wide || graphics.hd;
    // A restored finish can have a stale grid behind the native cameras.
    // Read this tick's brightness, never the previous displayed frame.
    finishLight=tourView?.[3] ? 1 : (m._rnr_finish_light?.()??15)/15;
    // Custom planets need native terrain colors even with the classic display.
    const race=finishLight && useCameras() ? views.render(localMask,graphics,extras) : null;
    if(!finishLight){
      views.reset();
      pixels=new Uint32Array(views.take(frameBytes)).fill(0xff000000).buffer;
    } else if(race){
      cameras=race.cameras;
      metadata=race.views;
    } else if((spin=prizeView(m))){
      views.reset();
      pixels=new Uint32Array(views.take(frameBytes)).fill(0xff000000).buffer;
    } else {
      views.reset();
      const counting=choice && m._rnr_play_count_screen();
      const start=m._rnr_menu_pixels(counting?choice:0,locked);
      check(start);
      const fullGold=counting && m._rnr_count_gold();
      const rgba=new Uint32Array(m.HEAPU8.buffer,start,frameBytes/4);
      const menu=menuView(m);
      if(drawGlobe) drawGlobe(menu,rgba);
      if(menu.fourth && gameplay?.prizes[3])prize='P'+menu.fourth+'   4TH   +'+money(gameplay.prizes[3]);
      pixels=views.copy(start,frameBytes);
      if(enhanced) {
        scene=menuScene(menu,rgba);
        if(fullGold) scene.count={choice,locked};
        for(const art of scene.art){
          extras.push(art.mask.buffer);
          if(art.under)extras.push(art.under.buffer);
        }
      }
    }
    outstanding++;
  }
  const index=series && cameras?m._rnr_series_round():-1;
  const round=series?.rounds[index];
  const venue=round?{number:index+1,total:series.rounds.length,cup:series.name,
    title:trackName(series,round.track),world:round.world,lapCount:round.laps}:undefined;
  const busy=!!m._rnr_series_busy?.();
  const standings=pixels && finishLight && tourView?.[2] && (tourView[3] || tourView[25]===2)?tourView.slice():null;
  if(standings?.[3])scene=undefined;
  else if(scene && (standings || prize))maskResultLabels(scene.art,standings,prize,graphics.family);
  postMessage({type:'frame',pixels,cameras,venue,busy,standings,audio,frame:m._rnr_frame(),prize,spin,tick:stamp,
    wide:!!cameras && graphics.wide,views:metadata,scene,finishLight},
    [pixels,...(cameras||[]),...extras,audio].filter(Boolean));
}
function release() {
  m?._rnr_play_release();
}
function stop() {
  running=false;
  generation++;
  clearTimeout(timer);
  release();
}
function problem(e) {
  stop();
  postMessage({type:'error',message:e.message || String(e)});
}
// Status bits returned by rnr_play_local and rnr_play_step in rnr_session.c.
const ADVANCED=1, CHANGED=2, SETUP=4, COUNT=8, SOLO=16;
function localTick() {
  m._rnr_native_race?.(+useCameras());
  const flags=m._rnr_play_local();
  check(flags>=0);
  if(flags&SETUP) {
    stop();
    postMessage({type:'setup',seats:session.seats});
    return;
  }
  if(flags&COUNT) postMessage({type:'count',seats:session.seats});
  if(flags&SOLO) postMessage({type:'solo'});
  if(flags&CHANGED) publishCareer();
  if(flags&ADVANCED) return m._rnr_read_audio();
  if(session.champion===undefined) return 0;
}
function samples(count) {
  const offset=m._rnr_pcm()/2;
  return m.HEAP16.slice(offset,offset+count*2).buffer;
}
function step() {
  if (!running) return;
  try {
    const count=localTick();
    if(count===undefined) return;
    if(count) paint(samples(count),session.champion!==undefined);
    else next=performance.now();
    next+=period;
    const now=performance.now();
    if (now-next > period*2) next=now;
    schedule(next-now);
  } catch (e) { problem(e); }
}
function play() {
  if (running || session.setup) return;
  running=true;
  next=performance.now();
  step();
}
function raceOptions() {
  const bits=m._rnr_play_settings();
  return {circuit:bits&255,speed:(bits>>>8)&255,jetSkips:bits>>>16};
}
function setRace({circuit,speed,jetSkips=0}) {
  return m._rnr_mods(circuit,speed,jetSkips);
}
// The laptop gets its matching loader under the same loopback-only POST
// checks as the private module. Do not expose either build as static files.
async function privateLoader(recovery) {
  if(import.meta.url.startsWith('file:'))
    return recovery ? import('./build/rnr.js') : import('./build/native/rnr.js');
  const response=await fetch(recovery?'/local/recovery-loader':'/local/loader',{
    method:'POST',redirect:'error',cache:'no-store',headers:{'X-RNR-Command':'load'}});
  if(!response.ok || !response.headers.get('content-type')?.startsWith('text/javascript'))
    throw Error('Missing local loader. Rebuild the game and restart the local server.');
  const url=URL.createObjectURL(await response.blob());
  try { return await import(url); }
  finally { URL.revokeObjectURL(url); }
}
async function offlineMessage({data}) {
  try {
    switch(data.type) {
      case 'load': {
        stop();
        if(!data.wasm?.byteLength) throw Error('Missing private WebAssembly build.');
        const recovery=data.engine==='recovery';
        const {default:createRacer}=await privateLoader(recovery);
        series=null;
        m=await createRacer({wasmBinary:new Uint8Array(data.wasm),locateFile:()=>''});
        if(!!m._rnr_native_only?.()===recovery)throw Error('Mismatched local engine. Restart the game server.');
        const base=m._rnr_boot();
        check(base);
        // The editor always compares with the unmodified tuning tables,
        // even if the active pack overrides the data used for rendering.
        const editorBytes=assets(base);
        let packId;
        if(data.pack) {
          if(!m._rnr_assets) throw Error('Rebuild the private game to enable asset packs.');
          const bytes=new Uint8Array(data.pack);
          const p=m._malloc(bytes.length);
          if(!p) throw Error('Could not allocate memory for the asset pack.');
          try {
            m.HEAPU8.set(bytes,p);
            check(m._rnr_assets(p,bytes.length));
          } finally { m._free(p); }
          const id=m._rnr_asset_id();
          if(id) packId=m.UTF8ToString(id);
        }
        const rules=data.rules??{};
        const rom=packId?assets(base):editorBytes;
        const showroom=decodeShowroom(rom,(id,size)=>{
          const p=packId && m._rnr_resource(id);
          return p?m.HEAPU8.slice(p,p+size):null;
        },loadDrivers(data.pack?new Uint8Array(data.pack):null));
        installExtras(rules,showroom.dealer);
        series=installSeries(m,rules.series);
        if(data.rules)check(setRace(rules));
        gameplay=readGameplay(m,rom);
        menuScene=createMenuScenes(showroom,rom);
        views=createRaceViews(m,showroom.dealer,rules.fleet);
        outstanding=0;
        session=sessionView(m,gameplay,fleet,vehicles);
        publishCareer();
        title=data.title instanceof Uint8Array || data.title instanceof ArrayBuffer
          ? {bytes:new Uint8Array(data.title),shared:true} : null;
        bootToTitle();
        const rockets=takeRocketMasters();
        postMessage({type:'ready',showroom,packId,editorBytes,rockets,engine:recovery?'recovery':'native15'},
          rockets?[rockets.buffer]:[]);
        break;
      }
      case 'controls':
        m?._rnr_play_input(data.a,data.b,data.c,data.d);
        break;
      case 'setupDone':
        m._rnr_play_setup_done(data.proceed);
        break;
      case 'graphics':
        graphics={wide:!!data.wide,hd:!!data.hd,light:data.light};
        if(m && menuScene && !running) paint(new ArrayBuffer(0),true);
        break;
      case 'individual':
        individual=data.enabled;
        if(!running) paint(new ArrayBuffer(0),true);
        break;
      case 'lock':
        m?._rnr_play_lock(data.locked);
        break;
      case 'drivers':
        check(m._rnr_play_drivers(data.seats));
        publishCareer();
        views.reset();
        if(!running) paint(new ArrayBuffer(0),true);
        break;
      case 'release': release();break;
      case 'ack': outstanding=Math.max(0,outstanding-1); break;
      case 'pause': stop(); break;
      case 'play': play(); break;
      case 'mods': {
        const previous=raceOptions();
        try {
          if((data.circuit===SERIES)!==!!data.series)throw Error('Choose a championship.');
          const changed=JSON.stringify(series)!==JSON.stringify(data.series??null);
          if(changed && (m._rnr_series_busy?.() || m._rnr_render_count()))throw Error('Finish this race before changing championships.');
          const next=changed?installSeries(m,data.series):series;
          if(!setRace(data)) {
            if(changed)installSeries(m,series);
            setRace(previous);
            throw Error('Unable to apply these race settings.');
          }
          if(changed)m._rnr_series_restart?.();
          series=next;
        } catch(e) {
          postMessage({type:'modsFailed',...previous,series,message:e.message});
        }
        break;
      }
      case 'reset':
        stop(); views.reset(); check(m._rnr_reset()); outstanding=0;
        publishCareer();
        bootToTitle();
        postMessage({type:'reset'});
        break;
      case 'save': {
        // Local quicksaves use a complete checkpoint, including the race if active.
        // Only the compatibility engine uses a parked framebuffer.
        const size=m._rnr_state_size(), ptr=m._malloc(size);
        check(ptr);
        try {
          check(m._rnr_state_write(ptr,size));
          const bytes=m.HEAPU8.slice(ptr,ptr+size);
          const saved={type:'saved',version:2,bytes,seats:session.seats,series};
          if(m._rnr_native_only?.()) postMessage({...saved,engine:'native15'},[bytes.buffer]);
          else {
            const start=m._rnr_pixels(),pixels=m.HEAPU8.slice(start,start+frameBytes);
            postMessage({...saved,pixels},[bytes.buffer,pixels.buffer]);
          }
        } finally { m._free(ptr); }
        break;
      }
      case 'restore': {
        const native=!!m._rnr_native_only?.();
        if(native ? (data.version!==2 || data.engine!=='native15') : data.engine!==undefined)
          throw Error('This save uses a different game engine.');
        const previous=raceOptions();
        const next=installSeries(m,data.version===2?data.series:null);
        try {
          if(data.version===2) {
            const size=data.bytes?.length;
            if(!(data.bytes instanceof Uint8Array) ||
                (size!==m._rnr_state_size() && size!==m._rnr_classic_size?.()) ||
               (!native && (!(data.pixels instanceof Uint8Array) || data.pixels.length!==frameBytes)))
              throw Error('Invalid local save.');
            const ptr=m._malloc(size);
            check(ptr);
            try {
              m.HEAPU8.set(data.bytes,ptr);
              if(!m._rnr_play_resume(ptr,size,data.seats)) throw Error('Invalid local save or incompatible asset pack.');
            } finally { m._free(ptr); }
            if(!native)m.HEAPU8.set(data.pixels,m._rnr_pixels());
          } else if(data.version===undefined) {
            if(!restoreLegacy(m,data)) throw Error('Invalid legacy save or incompatible asset pack.');
          } else throw Error('Unsupported save version.');
        } catch(error) {
          installSeries(m,series);
          setRace(previous);
          throw error;
        }
        series=(m._rnr_play_settings()&255)===SERIES?next:null;
        if(next && !series)installSeries(m,null);
        postMessage({type:'restoredSeats',seats:session.seats});
        views.reset();
        publishCareer();
        const settings=raceOptions();
        paint(new ArrayBuffer(0),true);
        const multiplayer=!!m._rnr_play_multiplayer();
        postMessage({type:'restored',...settings,multiplayer,series});
        break;
      }
    }
  } catch (e) {
    if(data.type==='restore') postMessage({type:'restoreFailed',message:e.message||'Could not load save.'});
    else problem(e);
  }
};
if(typeof self!=='undefined') self.onmessage=offlineMessage;

// Each online device runs one worker. Only trusted slots allocated by this
// worker may restore native state. Remote messages supply controller bits.
export function familyEngine(module,base,config,assetPack,independent=true) {
  m=module;
  // Family packs visible effect addresses into the terrain transfer.
  graphics={wide:true,hd:true,effectMap:false,family:true};
  const rom=assets(base);
  gameplay=readGameplay(m,rom);
  const showroom=decodeShowroom(rom,()=>null,loadDrivers(assetPack));
  menuScene=createMenuScenes(showroom,rom);
  views=createRaceViews(m,showroom.dealer,config.fleet);
  installExtras(config,showroom.dealer,independent);
  series=installSeries(m,config.series);
  check(setRace(config));
  individual=true;
  m._rnr_native_race?.(1);
  outstanding=0;
  session=sessionView(m,gameplay,fleet,vehicles);
  const size=m._rnr_state_size(), slots=20;
  const ringBytes=16*(m._rnr_ring_stride?.()??size);
  const pool=m._malloc(ringBytes+4*size);
  if(!pool) throw Error('Insufficient memory for multiplayer. Close other tabs and retry.');
  function address(i) {
    if(!Number.isInteger(i) || i<16 || i>=slots) throw Error('Invalid checkpoint slot.');
    return pool+ringBytes+size*(i-16);
  }
  function save(i) {
    check(m._rnr_state_write(address(i),size));
  }
  function restore(i) {
    check(m._rnr_state_read(address(i),size));
    views.reset();
  }
  // Presentation is shared by the local title sequence and live Wasm ticks.
  function advance(buttons,presses,replay,tick,mute=false) {
    const flags=m._rnr_play_step(buttons[0],buttons[1],buttons[2],buttons[3],
      presses[0],presses[1],presses[2],presses[3],replay);
    check(flags>=0);
    const n=(flags&ADVANCED)?m._rnr_read_audio():0;
    if(!mute && n)frame(tick,replay,n);
  }
  let sound,listening,savePower=false;
  function corrections(ptr,bytes) {
    // One transferable copy of changed stereo records. The native buffer
    // belongs to this worker and is reused on the next correction.
    if(listening && !listening())return;
    const corrections=m.HEAPU8.slice(ptr,ptr+bytes).buffer;
    if(sound)sound({corrections});
    else postMessage({type:'replace',corrections},[corrections]);
  }
  function frame(tick,replay,n) {
    stamp=tick;
    if(n){
      // Always run the mixer and drain it in Wasm. Only copy PCM into
      // a message when a receiver is listening.
      let pcm;
      if(sound){
        if(!listening || listening())sound({audio:samples(n),tick,replace:replay});
      }else{
        pcm=samples(n);
        if(replay)postMessage({type:'replace',tick,audio:pcm},[pcm]);
      }
      // Family audio has a separate route. Drop only alternate race
      // pictures before preparing a camera. Preserve menus and final frames.
      if(!replay && !(savePower && sound && (tick&1) && session.champion===undefined && m._rnr_render_count()))
        paint(sound?undefined:pcm,session.champion!==undefined);
    }
    // A rewind can reach the final standings with no changed audio.
    if(replay && tourView?.[3])paint(new ArrayBuffer(0),true);
  }
  return {
    save,restore,advance,module:m,pool,frame,corrections,resetViews:()=>views.reset(),
    setSound(output,enabled){sound=output;listening=enabled;},
    replayRun(bits,count){
      const pads=new Uint32Array(m.HEAPU8.buffer,m._rnr_timeline_controls(),8);
      pads.set(bits);
      check(m._rnr_timeline_replay(count));
    },
    hash:()=>m._rnr_state_hash()>>>0,
    legacyHash:session.legacyHash,
    get career(){return session.career();},
    // Local authenticated resume data for the worker.
    localSize:size,
    localCopy(i){
      if(i!==18 && i!==19)throw Error('Only agreed boundaries can be cached.');
      return {core:m.HEAPU8.slice(address(i),address(i)+size),state:{version:2}};
    },
    localRestore(core,c){
      if(!(core instanceof Uint8Array) || core.length!==size || c?.version!==2)
        throw Error('Invalid device checkpoint.');
      // A native race ring can be smaller than a single full save. Never
      // spill into the title, start-of-career or confirmed checkpoints.
      const ptr=m._malloc(size);
      if(!ptr)throw Error('Insufficient memory to restore this career.');
      try{
        m.HEAPU8.set(core,ptr);
        check(m._rnr_state_read(ptr,size));
      }finally{m._free(ptr);}
      views.reset();
    },
    show:()=>paint(new ArrayBuffer(0),true),
    ack(buffers){
      outstanding=Math.max(0,outstanding-1);
      if(buffers)views.recycle(buffers);
    },
    display:(mask,hd,light=graphics.light,saver=savePower)=>{
      localMask=mask||1; graphics.hd=!!hd; graphics.light=light; savePower=!!saver;
    },
    racing:()=>!!m._rnr_render_count(),
    // Commit only after a subsequent all-peer hash. No display or audio
    // fields are needed to detect a post-shop or post-race boundary.
    milestone(){
      return new Uint32Array(m.HEAPU8.buffer,m._rnr_play_milestone(),14).join('/');
    },
    get status(){
      const status=m._rnr_play_status();
      const {choice,setup,seats,results,champion}=session;
      return {choice,setup,seats,turn:status&255,mode:status>>>8&255,hero:status>>>16&255,phase:status>>>24,results,
        champion,round:session.round(),driving:!!m._rnr_render_count()};
    },
    // All peers start at the same count screen, regardless of how long the
    // creator spent in the title menus. The original confirm sequence follows.
    select(n){
      if(!Number.isInteger(n) || !m._rnr_play_select(n)) throw Error('Cannot enter player setup.');
    },
    bootTitle(bytes){
      if(!restoreTitle(bytes,true))advanceToTitle(m);
      save(16);
    },
    // Pre-flow journals begin after the compatibility intro. Rebuild that
    // title with the current rules and leave the fresh title in slot 16.
    legacyTitle(){
      m._rnr_native_flow?.(0);
      try{
        check(m._rnr_reset());
        advanceToTitle(m);
        views.reset();
      }finally{
        m._rnr_native_flow?.(+independent);
      }
    },
    countScreen:()=>!!m._rnr_play_count_screen(),
    dispose:()=>m._free(pool)
  };
}
