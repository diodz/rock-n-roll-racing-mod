import createRacer from './build/rnr.js';
import {createRaceViews} from './race-views.js';
import {newCareer,beginRound,resizeRound,completeRound,navigate,pack,readGameplay,fourthPrize} from './career.js';
import {chooseCount,countScreen,menuMemory,creditMenus,finishTurn} from './new-game.js';
import {drawPlayerCount} from './count-menu.js';
import {decodeShowroom,createMenuScenes} from './showroom.js';

const rate = 39375000 / 655171;
const period = 1000 / rate;
let m, title, running = false, timer, next = 0, outstanding = 0;
const held = new Uint16Array(4), tapped = new Uint16Array(4);
const disarmed = new Uint8Array(4);
let speed = 100, circuit = 0, seats=2;
const views=createRaceViews();
let graphics={wide:false,hd:false}, menuScene, armor;
let gameplay, career=newCareer(), events=[], individual=false;
let choice=0, locked=false;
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
  postMessage({type:'career',career});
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
      cameras=Array.from({length:count},(_,i)=>{
        const look=m._rnr_look_ahead(i);
        if(!enhanced) return views.driver(memory,video,colors,look,i);
        const view={};
        const maxHp=armor[memory[0xdfe+i]];
        const pixels=views.driver(memory,video,colors,look,i,{...graphics,count,view,maxHp,poses});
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
  postMessage({type:'frame',pixels,cameras,audio,frame:m._rnr_frame(),prize,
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
function step() {
  if (!running) return;
  try {
    if(career.champion!==undefined) return;
    // Keep pre-grid shops for legacy saves and drivers added after setup.
    if(career.menus) {
      let changed=false;
      for(let i=2;i<seats;i++) if(navigate(career,i-2,tapped[i])) changed=true;
      tapped.fill(0);
      if(changed) sync();
      next=performance.now()+period;
      timer=setTimeout(step,period);
      return;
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
          postMessage({type:'setup',seats});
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
    check(m._rnr_step(a,b));
    if(!choice && countScreen(r)) choice=(seats>2 || locked)?seats:1;
    if(choice && !countScreen(r)) {
      if(r[0xbff] && !locked && seats!==Math.max(choice,2)) {
        seats=Math.max(choice,2);
        check(m._rnr_drivers(seats,0,0));
        postMessage({type:'count',seats});
      }
      if(r[0xbff]===1) postMessage({type:'solo'});
      choice=0;
      confirmFrames=0;
    }
    track(turn);
    tapped.fill(0);
    const count=m._rnr_read_audio();
    const offset=m._rnr_pcm()/2;
    paint(m.HEAP16.slice(offset,offset+count*2).buffer,career.champion!==undefined);
    next+=period;
    const now=performance.now();
    if (now-next > period*2) next=now;
    timer=setTimeout(step, Math.max(0,next-now));
  } catch (e) { problem(e); }
}
function play() {
  if (running || setup) return;
  running=true;
  next=performance.now();
  step();
}
self.onmessage = async ({data}) => {
  try {
    switch(data.type) {
      case 'load': {
        stop();
        resetSelection();
        if(!data.wasm?.byteLength) throw Error('Missing private WebAssembly build.');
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
