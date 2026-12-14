import {createRaceViews} from './race-views.js';
import {newCareer,beginRound,resizeRound,completeRound,navigate,pack,readGameplay,fourthPrize} from './career.js';
import {chooseCount,countScreen,menuMemory,creditMenus,finishTurn} from './new-game.js';
import {drawPlayerCount} from './count-menu.js';
import {decodeShowroom,createMenuScenes} from './showroom.js';

const rate = 39375000 / 655171;
const period = 1000 / rate;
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
const held = new Uint16Array(4), tapped = new Uint16Array(4);
const disarmed = new Uint8Array(4);
let speed = 100, circuit = 0, seats=2;
const views=createRaceViews();
let graphics={wide:false,hd:false}, menuScene, armor;
let gameplay, career=newCareer(), events=[], individual=false;
let choice=0, locked=false;
// A family worker shares the native menu and career implementation with
// offline play. Network ticks are driven entirely by its input timeline.
let familyMode=false, localMask=15, stamp=0, quiet=false;
let setup=false, confirmFrames=0, awaitingNeutral=0;
const confirmButtons=0xd0c0; // B, Y, Start, A or X, as in the native count menu.
const counters=()=>[0,1,2,3,4,5].map(i=>m._rnr_event(i)>>>0);
const ram=()=>m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const rgba = new Uint32Array(256*224);
function check(value) {
  if (!value) throw Error(m.UTF8ToString(m._rnr_error()) || 'Game operation failed.');
}
function bootToTitle() {
  // The host can supply a private snapshot produced by this build. Keep a
  // separate in-memory copy for Restart, independent of the user's save.
  if(title?.byteLength) {
    m.FS.writeFile('/race.scsnap',title);
    if(m._rnr_restore() && m._rnr_frame()===1045 && ram()[0x355]===12 && !ram()[0x330]) {
      paint(new ArrayBuffer(0),true);
      return;
    }
    check(m._rnr_reset());
  }
  // In the verified USA game the logo settles and Start becomes active on
  // frame 1045, after 1044 video steps. Let the sound chip run in sync, but
  // discard the intro audio and show only the first interactive frame.
  for(let i=0;i<1044;i++) {
    check(m._rnr_step(0,0));
    m._rnr_read_audio();
  }
  title=m._rnr_save()?m.FS.readFile('/race.scsnap'):null;
  paint(new ArrayBuffer(0),true);
}
function sync() {
  for(const [i,d] of career.drivers.entries()) check(m._rnr_profile(i+2,d.hero,d.model,pack(d)));
  check(m._rnr_points(...career.drivers.map(d=>d.points)));
  if(!familyMode) postMessage({type:'career',career});
}
function track(turn) {
  const now=counters(), r=ram(), u=menuMemory(m);
  let changed=false;
  if(now[0]!==events[0]) {
    career=newCareer(gameplay);
    u.fill(0);
    if(seats>2) {
      u[0]=career.nativeCount=seats;
      u[2]=1;
    }
    changed=true;
  }
  if(career.nativeCount) {
    if(turn && turn!==u[1]) {
      finishTurn(career,u,turn);
      changed=true;
    }
    if(career.turn!==u[1] || career.phase!==u[2]) {
      career.turn=u[1];
      career.phase=u[2];
      changed=true;
    }
  }
  if(now[4]!==events[4]) {
    for(const d of career.drivers) d.points=0;
    if(career.nativeCount) creditMenus(career,u);
    changed=true;
  }
  if(now[1]!==events[1]) {
    beginRound(career,seats,r);
    disarmed.fill(0);
    changed=true;
  }
  if(now[5]!==events[5]) {
    career.champion=r[0x26f];
    changed=true;
  }
  for(let i=2;i<4;i++) {
    const bonus=(now[i]-events[i])>>>0;
    if(bonus) {
      const d=career.drivers[i-2];
      d.bonus+=bonus;
      d.cash+=bonus;
      changed=true;
    }
  }
  events=now;
  if(completeRound(career,r)) {
    if(career.nativeCount) creditMenus(career,u);
    career.results=true;
    changed=true;
  } else if(career.results && r[0x355]!==0x12) {
    career.results=false;
    changed=true;
  }
  if(changed) sync();
}
function paint(audio, force=false) {
  // A second buffer lets us produce the next frame while Chrome displays
  // the first. If both are busy, slow compositing never
  // blocks sound generation, input sampling or the game's simulation.
  let pixels, cameras, metadata, scene;
  const extras=[];
  if (outstanding < 2 || force) {
    const enhanced=graphics.wide || graphics.hd;
    const nativeViews=seats>2 || individual;
    // The original multiplayer gate intentionally rejects solo careers.
    // Use the separate, read-only export for enhanced cameras, never to
    // select drivers, accept input or settle results.
    const count=enhanced && m._rnr_render_count ? m._rnr_render_count() :
      nativeViews && m._rnr_race_ram() && ram()[0x355]!==0x20 ? seats : 0;
    if(count) {
      const memory=ram(), v=m._rnr_vram();
      const video=m.HEAPU8.subarray(v,v+0x10000);
      const colors=new Uint16Array(m.HEAPU8.buffer,m._rnr_colors(),256);
      const poses=enhanced && m._rnr_render_pose ? [0,1,2,3].map(i=>m._rnr_render_pose(i)) : null;
      if(enhanced) metadata=[];
      cameras=Array.from({length:count},(_,i)=>i).filter(i=>localMask & (1<<i)).map(i=>{
        const look=m._rnr_look_ahead(i);
        // Events 6–9 report the active pickup tile for each driver's camera.
        const pickup=m._rnr_event(6+i);
        if(!enhanced) return views.driver(memory,video,colors,look,i,{count,pickup});
        const view={};
        const maxHp=armor[memory[0xdfe+i]];
        const pixels=views.driver(memory,video,colors,look,i,{...graphics,count,view,maxHp,poses,pickup});
        metadata.push(view);
        if(view.tiles) extras.push(view.tiles.buffer,view.owners.buffer,view.effects.buffer);
        return pixels;
      });
    } else {
      views.reset();
      const bgra=new Uint32Array(m.HEAPU8.buffer,m._rnr_pixels(),rgba.length);
      for(let i=0;i<rgba.length;i++) {
        const c=bgra[i];
        rgba[i]=(c & 0xff00ff00) | ((c>>16)&255) | ((c&255)<<16);
      }
      const counting=choice && countScreen(ram());
      // Never draw full-bright lettering over a native fade. Test the
      // same unshaded gold sample from PLAYER as drawPlayerCount.
      const fullGold=counting && rgba[121*256+101]===0xff00e7ef;
      if(counting) drawPlayerCount(rgba,choice,locked);
      pixels=rgba.buffer.slice(0);
      if(enhanced) {
        scene=menuScene(ram(),rgba,menuMemory(m)[1]);
        if(fullGold) scene.count={choice,locked};
        for(const art of scene.art) extras.push(art.mask.buffer);
      }
    }
    outstanding++;
  }
  const prize=pixels && gameplay?.prizes[3] ? fourthPrize(ram(),seats,gameplay) : undefined;
  postMessage({type:'frame',pixels,cameras,audio,frame:m._rnr_frame(),prize,tick:stamp,
    wide:!!cameras && graphics.wide,views:metadata,scene},
    [pixels,...(cameras||[]),...extras,audio].filter(Boolean));
}
function release() {
  if(career.menus) for(let i=2;i<seats;i++) if(held[i]) disarmed[i]=1;
  held.fill(0);
  tapped.fill(0);
  if(seats>2) m?._rnr_release();
}
function stop() {
  running=false;
  generation++;
  clearTimeout(timer);
  release();
}
function resetSelection() {
  choice=0;
  setup=false;
  confirmFrames=0;
  awaitingNeutral=0;
  disarmed.fill(0);
}
function multiplayerDifficulty(r) {
  return r[0x355]===12 && r[0x31b]===1 && !r[0x31c] && r[0xbff]===2;
}
function problem(e) {
  stop();
  postMessage({type:'error',message:e.message || String(e)});
}
function simulate(replay=false) {
    if(career.champion!==undefined) return;
    // Keep pre-grid shops for legacy saves and drivers added after setup.
    if(career.menus) {
      let changed=false;
      for(let i=2;i<seats;i++) if(navigate(career,i-2,tapped[i])) changed=true;
      tapped.fill(0);
      if(changed) sync();
      return 0;
    }
    career.preGrid=false;
    const r=ram(), turn=menuMemory(m)[1];
    let a=held[0]|tapped[0], b=held[1]|tapped[1];
    if(countScreen(r)) {
      if(!choice || locked) choice=(seats>2 || locked)?seats:1;
      choice=chooseCount(r,choice,confirmFrames?0:tapped[0],locked);
      b=0;
      if(confirmFrames) {
        // Let the cartridge see a fresh confirmation after a neutral poll.
        a=confirmFrames===2?0x8000:0;
        confirmFrames--;
      } else if(choice>1) {
        a=0;
        if(tapped[0]&confirmButtons) {
          // Stay on the native count screen so Back needs no rewind.
          check(m._rnr_drivers(choice,0,0));
          seats=choice;
          setup=true;
          stop();
          if(!quiet) postMessage({type:'setup',seats});
          return;
        }
      } else a&=~0xf00;
    } else if(multiplayerDifficulty(r)) {
      // Keep a host waiting for an invited driver out of attract mode.
      r[0x2c0]=0x84;
      r[0x2c1]=3;
    } else if(turn) {
      a=0;
      b=held[turn]|tapped[turn];
    }
    if(seats>2) check(m._rnr_drivers(seats,held[2]|tapped[2],held[3]|tapped[3]));
    check(replay?m._rnr_step_replay(a,b):m._rnr_step(a,b));
    if(!choice && countScreen(r)) choice=(seats>2 || locked)?seats:1;
    if(choice && !countScreen(r)) {
      if(r[0xbff] && !locked && seats!==Math.max(choice,2)) {
        seats=Math.max(choice,2);
        check(m._rnr_drivers(seats,0,0));
        if(!quiet) postMessage({type:'count',seats});
      }
      if(r[0xbff]===1 && !quiet) postMessage({type:'solo'});
      choice=0;
      confirmFrames=0;
    }
    track(turn);
    tapped.fill(0);
    return m._rnr_read_audio();
}
function samples(count) {
  const offset=m._rnr_pcm()/2;
  return m.HEAP16.slice(offset,offset+count*2).buffer;
}
function step() {
  if (!running) return;
  try {
    const count=simulate();
    if(count===undefined) return;
    if(count) paint(samples(count),career.champion!==undefined);
    else next=performance.now();
    next+=period;
    const now=performance.now();
    if (now-next > period*2) next=now;
    schedule(next-now);
  } catch (e) { problem(e); }
}
function play() {
  if (running || setup) return;
  running=true;
  next=performance.now();
  step();
}
async function offlineMessage({data}) {
  try {
    switch(data.type) {
      case 'load': {
        stop();
        resetSelection();
        if(!data.wasm?.byteLength) throw Error('Missing private WebAssembly build.');
        const {default:createRacer}=await import('./build/rnr.js');
        m=await createRacer({wasmBinary:new Uint8Array(data.wasm)});
        const base=m._rnr_boot();
        check(base);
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
        const rom=m.HEAPU8.subarray(base,base+0x100000);
        gameplay=readGameplay(m,rom);
        const showroom=decodeShowroom(rom,(id,size)=>{
          const p=packId && m._rnr_resource(id);
          return p?m.HEAPU8.slice(p,p+size):null;
        });
        menuScene=createMenuScenes(showroom,rom);
        const settings=m._rnr_gameplay?.();
        armor=settings?m.HEAPU8.slice(settings+148,settings+152):rom.slice(0x213a,0x213e);
        outstanding=0;
        events=counters();
        career=newCareer(gameplay);
        sync();
        // A stock title snapshot can contain previously loaded artwork.
        title=!packId && (data.title instanceof Uint8Array || data.title instanceof ArrayBuffer)
          ? new Uint8Array(data.title) : null;
        bootToTitle();
        postMessage({type:'ready',showroom,packId});
        break;
      }
      case 'controls': {
        if(setup) break;
        const masks=[data.a,data.b,data.c,data.d];
        for(let i=0;i<seats;i++) {
          if(awaitingNeutral & (1<<i)) {
            if(!masks[i]) awaitingNeutral&=~(1<<i);
            continue;
          }
          if(disarmed[i] && career.menus) {
            if(!masks[i]) disarmed[i]=0;
            continue;
          }
          tapped[i]|=masks[i] & ~held[i];
          held[i]=masks[i];
        }
        break;
      }
      case 'setupDone':
        if(!setup) break;
        setup=false;
        release();
        // Re-poll each controller on the host. A button held while closing
        // the roster must not select a difficulty or immediately reopen it.
        awaitingNeutral=(1<<seats)-1;
        confirmFrames=data.proceed?3:0;
        break;
      case 'graphics':
        graphics={wide:!!data.wide,hd:!!data.hd};
        if(m && menuScene && !running) paint(new ArrayBuffer(0),true);
        break;
      case 'individual':
        individual=data.enabled;
        if(!running) paint(new ArrayBuffer(0),true);
        break;
      case 'lock':
        locked=data.locked;
        if(locked && choice) choice=seats;
        break;
      case 'drivers':
        check(m._rnr_drivers(data.seats,0,0));
        seats=data.seats;
        if(choice) choice=seats;
        if(career.nativeCount && !career.phase) menuMemory(m)[0]=Math.min(career.nativeCount,seats);
        resizeRound(career,seats,ram());
        if(m._rnr_race_ram() && !ram()[0xbfe]) career.entrants=seats;
        sync();
        release(); views.reset();
        if(!running) paint(new ArrayBuffer(0),true);
        break;
      case 'release': release();break;
      case 'ack': outstanding=Math.max(0,outstanding-1); break;
      case 'pause': stop(); break;
      case 'play': play(); break;
      case 'mods':
        check(m._rnr_mods(data.circuit,data.speed));
        speed=data.speed; circuit=data.circuit;
        break;
      case 'reset':
        stop(); views.reset(); check(m._rnr_reset()); outstanding=0;
        menuMemory(m).fill(0); resetSelection();
        career=newCareer(gameplay); events=counters(); sync();
        bootToTitle();
        postMessage({type:'reset'});
        break;
      case 'save': {
        check(m._rnr_save());
        const bytes=m.FS.readFile('/race.scsnap');
        postMessage({type:'saved',bytes,circuit,speed,career,seats,choice,bank:menuMemory(m).slice()},[bytes.buffer]);
        break;
      }
      case 'restore': {
        release(); views.reset();
        m.FS.writeFile('/race.scsnap',data.bytes);
        check(m._rnr_restore());
        check(m._rnr_drivers(seats,0,0));
        career=data.career || newCareer(gameplay);
        // Settings belong to this engine's pack. The save owns balances
        // and purchased items, which must not be credited again.
        if(gameplay) career.gameplay=gameplay;
        else delete career.gameplay;
        menuMemory(m).fill(0);
        if(data.bank) menuMemory(m).set(data.bank);
        resetSelection();
        const r=ram();
        if(countScreen(r)) choice=data.choice || 0;
        resizeRound(career,seats,r);
        if(m._rnr_race_ram() && !ram()[0xbfe]) career.entrants=seats;
        if(career.menus) disarmed.fill(1,2);
        events=counters();
        sync();
        speed=data.speed; circuit=data.circuit;
        check(m._rnr_mods(circuit,speed));
        paint(new ArrayBuffer(0),true);
        const multiplayer=r[0xbff]===2 && (!r[0xf0e] || multiplayerDifficulty(r));
        postMessage({type:'restored',speed,circuit,multiplayer});
        break;
      }
    }
  } catch (e) { problem(e); }
};
if(typeof self!=='undefined') self.onmessage=offlineMessage;

// Each online device runs one worker. Only trusted slots allocated by this
// worker may restore native state. Remote messages supply controller bits.
export function familyEngine(module,base,config) {
  m=module;
  familyMode=quiet=true;
  graphics={wide:true,hd:true};
  const rom=m.HEAPU8.subarray(base,base+0x100000);
  gameplay=readGameplay(m,rom);
  menuScene=createMenuScenes(decodeShowroom(rom,()=>null),rom);
  const settings=m._rnr_gameplay();
  armor=settings?m.HEAPU8.slice(settings+148,settings+152):rom.slice(0x213a,0x213e);
  speed=config.speed; circuit=config.circuit;
  check(m._rnr_mods(circuit,speed));
  seats=2; locked=false; individual=true;
  outstanding=0; views.reset(); release(); resetSelection();
  career=newCareer(gameplay); events=counters(); sync();
  const size=m._rnr_state_size(), slots=20;
  const pool=m._malloc(size*slots);
  if(!pool) throw Error('Insufficient memory for multiplayer. Close other tabs and retry.');
  const checkpoints=new Array(slots);
  function state() {
    return {career,events,choice,seats,setup,locked,confirmFrames,awaitingNeutral,disarmed};
  }
  function save(i) {
    check(m._rnr_state_write(pool+size*i,size));
    checkpoints[i]=structuredClone(state());
  }
  function restore(i) {
    const c=structuredClone(checkpoints[i]);
    check(m._rnr_state_read(pool+size*i,size));
    ({career,events,choice,seats,setup,locked,confirmFrames,awaitingNeutral}=c);
    disarmed.set(c.disarmed);
    held.fill(0); tapped.fill(0); views.reset();
  }
  function hash() {
    let h=m._rnr_state_hash();
    const s=JSON.stringify(state());
    for(let i=0;i<s.length;i++) h=Math.imul(h^s.charCodeAt(i),16777619);
    return h>>>0;
  }
  function advance(buttons,presses,replay,tick,mute=false) {
    held.set(buttons); tapped.set(presses); stamp=tick;
    const n=simulate(replay);
    if(mute || !n) return;
    const pcm=samples(n);
    if(replay) postMessage({type:'replace',tick,audio:pcm},[pcm]);
    else paint(pcm,career.champion!==undefined);
  }
  return {
    save,restore,hash,advance,
    // Local-only, authenticated resume data for the worker. Slot zero may
    // be reused during alignment while the correction ring is idle.
    localSize:size,
    localCopy(i){
      if(i!==18 && i!==19)throw Error('Only agreed boundaries can be cached.');
      const c=checkpoints[i];
      return {core:m.HEAPU8.slice(pool+size*i,pool+size*(i+1)),
        state:{...c,disarmed:Array.from(c.disarmed)}};
    },
    localRestore(core,c){
      if(!(core instanceof Uint8Array) || core.length!==size ||
         !Array.isArray(c.disarmed) || c.disarmed.length!==4 ||
         !Array.isArray(c.events) || c.events.length!==6 ||
         !Array.isArray(c.career?.drivers) || c.career.drivers.length!==2)
        throw Error('Invalid device checkpoint.');
      // Alignment runs with the timeline stopped. Slot 0 is overwritten by
      // the first speculative tick that uses it after this new epoch starts.
      m.HEAPU8.set(core,pool);
      checkpoints[0]=c;
      restore(0);
    },
    show:()=>paint(new ArrayBuffer(0),true),
    ack:()=>{outstanding=Math.max(0,outstanding-1);},
    display:(mask,hd)=>{localMask=mask||1; graphics.hd=hd;},
    racing:()=>!!m._rnr_render_count(),
    // Commit only after a subsequent all-peer hash. No display or audio
    // fields are needed to detect a post-shop or post-race boundary.
    milestone(){
      const r=ram();
      return [events[0],events[1],events[4],events[5],menuMemory(m)[3],
        +!!career.results, ...r.subarray(0xe06,0xe0e)].join('/');
    },
    get status(){
      const r=ram(), u=menuMemory(m);
      return {choice,setup,seats,turn:u[1]||r[0x33c],mode:r[0x355],phase:u[2],results:!!career.results,
        champion:career.champion,round:career.round,driving:!!m._rnr_render_count()};
    },
    // All peers start at the same count screen, regardless of how long the
    // creator spent in the title menus. The original confirm sequence follows.
    select(n){
      if(!countScreen(ram()) || !(n>=2&&n<=4)) throw Error('Cannot enter player setup.');
      check(m._rnr_drivers(n,0,0));
      seats=choice=n; setup=false; locked=true;
      release(); confirmFrames=3;
    },
    bootTitle(){
      for(let i=0;i<1044;i++) {
        check((i===1043?m._rnr_step:m._rnr_step_replay)(0,0));
        m._rnr_read_audio();
      }
      save(16);
    },
    countScreen:()=>countScreen(ram()),
    dispose:()=>m._free(pool)
  };
}
