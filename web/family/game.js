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
  advanceToTitle(m);
  return captureTitle(m);
}
export function prepare(m,library,rules,title=null) {
  const base=boot(m,library), pack=rulePack(rules);
  if(pack) bytes(m,pack,m._rnr_assets);
  const game=familyEngine(m,base,rules,pack);
  game.bootTitle(title);
  return game;
}
const idle=[0,0,0,0];
// Reproduce the same New Game entry from the local title on every device.
// This also removes arbitrary waits and input timing from the lobby.
export function atCount(game,seats) {
  game.restore(16);
  for(let n=1045;n<1600 && !game.countScreen();n++) {
    const press=n===1200?4096:n===1350?32768:0;
    const buttons=press?[press,0,0,0]:idle;
    game.advance(buttons,buttons,true,-1,true);
  }
  game.select(seats);
  game.save(17);
}

// An input journal is portable between approved browsers. Never interpret a
// remote game's CPU registers, pointers, RAM, audio or native state blobs.
export async function catchUp(game,rows,start,onProgress=()=>{},current=()=>true) {
  let t=start, at=performance.now();
  for(const [count,...bits] of rows){
    // Bound each muted Wasm call so interrupted recoveries can yield.
    for(let i=0;i<count;i+=32) {
      const n=Math.min(32,count-i);
      game.replayRun(bits,n);
      t+=n;
      if(performance.now()-at>180){
        onProgress(t);
        await new Promise(resolve=>setTimeout(resolve,0));
        if(!current())throw Error('Recovery was interrupted.');
        at=performance.now();
      }
    }
  }
  return t;
}
