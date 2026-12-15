import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createRacer from '../.local/family/rnr.js';
import {prepare,atCount} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {menuView} from '../web/new-game.js';
import {fourthPrize} from './career-reference.mjs';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
function* permutations(values){
  if(!values.length) yield [];
  for(const first of values)
    for(const rest of permutations(values.filter(x=>x!==first))) yield [first,...rest];
}

test('native menu projection follows results and signed globe motion without changing a checkpoint',async t=>{
  const m=await createRacer({wasmBinary:read('family/rnr.wasm')});
  const game=prepare(m,read('build/game.rnrlib'),original());
  t.after(()=>game.dispose());
  atCount(game,4);
  const hash=game.hash(), before=structuredClone(menuView(m));
  assert.equal(game.hash(),hash);
  // Model transient presentation states in this disposable module only.
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const rules={prizes:[0,0,0,8000]};
  r[0xbff]=2;
  r[0x255]=r[0x31c]=r[0xf0e]=r[0x33b]=r[0xe1c]=r[0xe1d]=0;
  r.set([18,6],0x355);
  const check=()=>{
    const view=menuView(m);
    assert.deepEqual(view.ranks,r.subarray(0xc39,0xc3d));
    const prize=fourthPrize(r,4,rules);
    assert.equal(view.fourth,prize?Number(prize[1]):0);
  };
  for(const ranks of permutations([0,1,2,3])){
    r.set(ranks,0xc39);
    check();
  }
  for(const ranks of [[3,0,0,2],[3,0,1,7],[0,1,2,2]]) {
    r.set(ranks,0xc39);
    check();
  }
  r.set([3,1,0,2],0xc39);
  for(const flag of [0xe1c,0x31c,0x255,0xf0e,0x33b]){
    r[flag]=1;
    check();
    r[flag]=0;
  }
  r[0xbff]=r[0x33b]=1;
  assert.equal(menuView(m).fourth,2);
  r.set([0,3,1,2],0xc39);
  check();

  r[0x355]=24;
  r[0x13b8]=16;
  r[0x2d4]=r[0x2d5]=0;
  r.set([200,255],0x2c4);
  r[0x298]=1;
  r[0x35f]=0x8e;
  r.set(r.subarray(0x2004,0x2020),0x35c4);
  const view=menuView(m);
  assert.equal(view.globeLeft,77);
  assert.equal(view.hero,16);
  assert.equal(view.brightness,14);
  assert.equal(view.paletteReady,1);
  assert.equal(view.fourth,0);
  assert.deepEqual([...view.drivers],[-1,-1,-1,-1]);
  for(const [bytes,start] of [[view.sprites,0x13fa],[view.globe,0x35c0],[view.earth,0x3500]])
    assert.deepEqual(bytes,r.subarray(start,start+bytes.length));
  r[0x2d4]=1;
  assert.equal(menuView(m).hero,23);
  assert.equal(menuView(m).paletteReady,0);
  r[0x2d5]=1;
  assert.equal(menuView(m).selector,2);
  r.set([255,127],0x2c4);
  assert.equal(menuView(m).globeLeft,-100);
  game.restore(17);
  assert.deepEqual(menuView(m),before);
  assert.equal(game.hash(),hash);
});
