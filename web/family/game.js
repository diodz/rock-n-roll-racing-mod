import {familyEngine,advanceToTitle} from '../engine.js';
import {LIBRARY_SIZE} from '../library.js';
import {rulePack} from './rules.js';

function bytes(m,src,op) {
  const p=m._malloc(src.length);
  if(!p) throw Error('Not enough game memory.');
  try{
    m.HEAPU8.set(src,p);
    const result=op(p,src.length);
    if(!result) throw Error(m.UTF8ToString(m._rnr_error()));
    return result;
  } finally {m._free(p);}
}
export function boot(m,data) {
  // Conversion belongs to the verified importer. Never accept an unchecked
  // raw source here, even if only its omitted instruction bytes were changed.
  const expected=m._rnr_rom_audit?0x100000:LIBRARY_SIZE;
  if(!(data instanceof Uint8Array) || data.length!==expected) throw Error('Expected a verified game library.');
  return bytes(m,data,m._rnr_boot_from_bytes);
}
// Created here from verified device data, before any rules or controls.
// Never accept a title through a room, invitation, or portable career.
export function captureTitle(m) {
  return m._rnr_save()?m.FS.readFile('/race.scsnap'):null;
}
export function createTitle(m,library) {
  boot(m,library);
  m._rnr_independent?.(1);
  m._rnr_native_flow?.(1);
  advanceToTitle(m);
  return captureTitle(m);
}
export function prepare(m,library,rules,title=null,independent=true) {
  const base=boot(m,library), pack=rulePack(rules);
  if(pack) bytes(m,pack,m._rnr_assets);
  const game=familyEngine(m,base,rules,pack,independent);
  game.bootTitle(title);
  return game;
}
const idle=[0,0,0,0];
// Reproduce the same New Game entry from the local title on every device.
// This also removes arbitrary waits and input timing from the lobby.
export function atCount(game,seats,legacyOpening=false,legacyFlow=legacyOpening) {
  if(typeof legacyOpening!=='boolean')throw Error('Invalid career opening.');
  if(typeof legacyFlow!=='boolean' || (legacyOpening && !legacyFlow))throw Error('Invalid career loader.');
  if(legacyFlow && game.module._rnr_native_only?.())throw Error('Open this older career in the standard Family game.');
  game.restore(16);
  // Both pre-12A and 12A journals used the compatibility intro. Slot
  // 16 keeps the neutral native title available for the next new game.
  if(legacyFlow)game.legacyTitle();
  // Only the first tick after the neutral title can start the new
  // opening. Slot 17 already records which path owns player setup.
  if(legacyOpening)game.module._rnr_native_opening(0);
  try {
    for(let n=1045;n<1600 && !game.countScreen();n++) {
      const press=n===1200?4096:n===1350?32768:0;
      const buttons=press?[press,0,0,0]:idle;
      game.advance(buttons,buttons,true,-1,true);
    }
    game.select(seats);
    game.save(17);
  } finally {
    if(legacyOpening)game.module._rnr_native_opening(1);
  }
}

// An input journal is portable between approved browsers. Never interpret a
// remote game's CPU registers, pointers, RAM, audio or native state blobs.
export async function catchUp(game,rows,start,onProgress=()=>{},current=()=>true,
                              legacyTicks=0,menuTicks=legacyTicks,shopTicks=menuTicks,resultsTicks=shopTicks,
                              reviewTicks=resultsTicks,calloutTicks=reviewTicks,hookTicks=0) {
  let t=start, at=performance.now();
  const m=game.module;
  if(calloutTicks && m._rnr_native_only?.())throw Error('Open this older career in the standard Family game.');
  let legacy=false, oldMenus=false, oldShop=false, oldResults=false, oldReview=false, oldCalls=false, oldHooks=false;
  function release(){
    if(legacy){m._rnr_independent(1);legacy=false;}
    if(oldMenus){m._rnr_native_menu(1);oldMenus=false;}
    if(oldShop){m._rnr_native_shop(1);oldShop=false;}
    if(oldResults){m._rnr_native_results(1);oldResults=false;}
    if(oldReview){m._rnr_native_review(1);oldReview=false;}
    if(oldCalls){m._rnr_legacy_callouts(0);oldCalls=false;}
    if(oldHooks){m._rnr_legacy_grapple(0);oldHooks=false;}
  }
  try {
    for(const [count,...bits] of rows){
      // A saved boundary can fall inside a single merged input run.
      // Split the muted Wasm calls there as well as at each 32-tick limit.
      for(let left=count;left>0;) {
        if(legacy!==(t<legacyTicks)){
          legacy=t<legacyTicks;
          m._rnr_independent(legacy?0:1);
        }
        if(oldMenus!==(t<menuTicks)){
          oldMenus=t<menuTicks;
          m._rnr_native_menu(oldMenus?0:1);
        }
        if(oldShop!==(t<shopTicks)){
          oldShop=t<shopTicks;
          m._rnr_native_shop(oldShop?0:1);
        }
        if(oldResults!==(t<resultsTicks)){
          oldResults=t<resultsTicks;
          m._rnr_native_results(oldResults?0:1);
        }
        if(oldReview!==(t<reviewTicks)){
          oldReview=t<reviewTicks;
          m._rnr_native_review(oldReview?0:1);
        }
        // Voice commands and their playback positions are part of the vote.
        if(oldCalls!==(t<calloutTicks)){
          oldCalls=t<calloutTicks;
          m._rnr_legacy_callouts(+oldCalls);
        }
        if(oldHooks!==(t<hookTicks)){
          oldHooks=t<hookTicks;
          m._rnr_legacy_grapple(+oldHooks);
        }
        const n=Math.min(32,left,legacy?legacyTicks-t:Infinity,
                         oldMenus?menuTicks-t:Infinity,oldShop?shopTicks-t:Infinity,
                         oldResults?resultsTicks-t:Infinity,oldReview?reviewTicks-t:Infinity,
                         oldCalls?calloutTicks-t:Infinity,oldHooks?hookTicks-t:Infinity);
        game.replayRun(bits,n);
        t+=n;
        left-=n;
        if(performance.now()-at>180){
          // Release all overrides before a different alignment can start.
          release();
          onProgress(t);
          await new Promise(resolve=>setTimeout(resolve,0));
          if(!current())throw Error('Recovery was interrupted.');
          at=performance.now();
        }
      }
    }
    return t;
  } finally {
    release();
  }
}
