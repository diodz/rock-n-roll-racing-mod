// Exercise both WebAssembly builds. No frame data or snapshots leave memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createLocal from '../web/build/rnr.js';
import createFamily from '../.local/family/rnr.js';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {drawPlayerCount} from './count-menu-reference.mjs';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const raw=m=>new Uint32Array(m.HEAPU8.buffer,m._rnr_pixels(),256*224);
const bytes=words=>Buffer.from(words.buffer,words.byteOffset,words.byteLength);
function reference(bgra,choice,locked){
  const rgba=bgra.map(c=>(c&0xff00ff00)|((c>>16)&255)|((c&255)<<16));
  const gold=!!choice && rgba[121*256+101]===0xff00e7ef;
  if(choice)drawPlayerCount(rgba,choice,locked);
  return {rgba,gold};
}

test('native menu conversion preserves all color channels, count shades and cursor positions',async()=>{
  const m=await createLocal({wasmBinary:read('build/rnr.wasm')});
  assert.ok(m._rnr_boot());
  const input=raw(m);
  // Distinct synthetic words expose any source row, channel or mask error.
  for(let i=0;i<input.length;i++)input[i]=Math.imul(i,0x9e3779b1);
  const hash=m._rnr_state_hash();
  for(const cursor of [false,true])for(const full of [false,true]){
    input[119*256+48]=input[112*256]+Number(cursor);
    input[121*256+101]=full?0xffefe700:0xffefe600;
    const original=input.slice();
    for(const locked of [false,true])for(const choice of [0,1,2,3,4]){
      const {rgba,gold}=reference(original,choice,locked);
      const start=m._rnr_menu_pixels(choice,locked);
      assert.ok(start && start!==input.byteOffset);
      const view=new Uint32Array(m.HEAPU8.buffer,start,input.length);
      assert.ok(bytes(rgba).equals(bytes(view)),JSON.stringify({cursor,full,locked,choice}));
      assert.equal(!!m._rnr_count_gold(),gold);
      assert.ok(bytes(input).equals(bytes(original)),'raw Classic frame changed');
    }
  }
  assert.equal(m._rnr_state_hash(),hash);
});

test('Family worker transfers only the menu picture and draws HD labels at full brightness',async t=>{
  const m=await loadCompatibilityModule();
  const game=prepare(m,read('build/game.rnrlib'),original());
  // Keep testing the raw compatibility framebuffer used by older saves.
  game.legacyTitle();
  m._rnr_native_opening(0);
  let frame;
  globalThis.postMessage=(data,list)=>{frame=structuredClone(data,{transfer:list});game.ack();};
  t.after(()=>{delete globalThis.postMessage;game.dispose();});
  const idle=[0,0,0,0];
  for(let n=1045;n<1600 && !game.countScreen();n++){
    const pad=[n===1200?4096:n===1350?32768:0,0,0,0];
    game.advance(pad,pad,true,-1,true);
  }
  assert.ok(game.countScreen());
  assert.ok(m._rnr_play_drivers(4));
  m._rnr_play_lock(1);
  function compare(where,full){
    assert.ok(game.countScreen());
    const {rgba,gold}=reference(raw(m),4,true);
    assert.equal(gold,full);
    assert.ok(bytes(rgba).equals(Buffer.from(frame.pixels)),where);
    assert.deepEqual(frame.scene?.count,gold?{choice:4,locked:true}:undefined);
  }
  for(let i=0;i<90;i++){
    game.advance(idle,idle,false,i);
    compare('player selection frame '+i,true);
  }
  // The controller opens after fade-in. Darken the displayed copy in this
  // disposable module to exercise the same gate during a paused repaint.
  raw(m).fill(0xff000000);
  game.show();
  compare('blank frame',false);
});

test('native setup draws all four count choices from the library after a muted replay',async t=>{
  const m=await createFamily({wasmBinary:read('family/rnr.wasm')});
  const game=prepare(m,read('build/game.rnrlib'),original());
  t.after(()=>game.dispose());
  for(let f=1045;f<1400 && !game.countScreen();f++){
    const pad=[f===1200?4096:f===1350?32768:0,0,0,0];
    game.advance(pad,pad,true,-1,true);
  }
  assert.equal(m._rnr_opening_active(),3);
  const cpu=m._rnr_instructions(),idle=[0,0,0,0];
  const readMenu=(choice,locked)=>new Uint32Array(m.HEAPU8.buffer,
    m._rnr_menu_pixels(choice,locked),256*224).slice();
  for(let i=0;i<30;i++){
    game.advance(idle,idle,true,-1,true);
    const source=readMenu(0,0),hash=game.hash();
    for(const locked of [false,true])for(const choice of [1,2,3,4]){
      const expected=source.slice();
      drawPlayerCount(expected,choice,locked);
      assert.ok(bytes(expected).equals(bytes(readMenu(choice,locked))));
      assert.equal(m._rnr_count_gold(),1);
    }
    assert.equal(game.hash(),hash);
  }
  assert.equal(m._rnr_instructions(),cpu);
});
