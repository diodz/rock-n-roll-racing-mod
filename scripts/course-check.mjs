// Run after building both browser targets. Uses only the private library
// locally. No cartridge required, and no state or library bytes are written.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createFamily from '../.local/family/rnr.js';
import createLocal from '../web/build/rnr.js';
import {boot} from '../web/family/game.js';
import {original,rulePack} from '../web/family/rules.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';
import {libraryView} from '../web/library.js';
import {createRaceViews} from '../web/race-views.js';
import {extraCourses} from '../web/course-catalog.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const library=read('.local/build/game.rnrlib'), rom=libraryView(library);
const course=JSON.parse(read('game/content/switchback-37.json'));
const {id,route,checkpoints,pickups}=course;
assert.equal(id,37);
assert.deepEqual(extraCourses.find(c=>c.id===id).route,route);
const types=['slip','damage','cash','charge','repair'];
const collected=new Set();

// Fresh solo career on the first planet. Each run is a number of frames
// holding acceleration, either straight (B), left (L) or right (R). No RAM
// writes, checkpoint injection, steering assistance or saved states.
function solo(step,ram) {
  for(let i=1;i<3900 && ram[0x328]!==1;i++){
    const t=i&~1;
    step([t===1200?0x1000:[1350,1500,1650,2040,2310,3090].includes(t)?0x8000:0,0]);
  }
  assert.equal(ram[0x328],1);
  assert.equal(ram[0x13bf],id);
  assert.equal(ram[0xef1],1);
  const tape=`
    R156 B19 R32 B31 L2 B28 R56 B7 R2 B16 L2 B97 R83 B1 R5 B22 L2 B28 L2 R6 L6 B4 L2 B1
    L29 B37 L2 R4 B6 L2 B4 L2 B1 L5 B4 L2 B4 L2 B3 L15 R6 L1 B48 R2 B4 R2 B4 R2 L1 B9
    R2 B1 R8 B70 R2 B1 R5 B1 R47 B25 L2 B13 L2 B247 R2 B7 R2 B1 R5 B4 R32 B91 R2 B4
    R123 B6 L2 R4 L2 B1 L20 B16 R2 B52 L14 B2 R5 B9 L20 B4 L2 B10 L2 B55 R2 B7 R2 B7
    R2 L1 B6 R2 B4 R2 B1 R5 B4 R6 B36 R8 B4 R2 B7 R2 L4 B3 R14 B4 R2 L6 R6 B196 R14 B7 R2 B6`;
  const gates=[];
  for(const run of tape.trim().split(/\s+/)){
    const buttons={B:0x8000,L:0x8200,R:0x8100}[run[0]];
    for(let i=0;i<Number(run.slice(1));i++){
      step([buttons,0]);
      if(gates.at(-1)!==ram[0xc41])gates.push(ram[0xc41]);
    }
  }
  assert.deepEqual(gates,Array.from({length:16},(_,i)=>i));
  assert.equal(ram[0xef1],0);
  for(let i=0;i<750 && ram[0x328]===1;i++)step([0,0]);
  assert.equal(ram[0x328],3);
  console.log('PASS solo controller replay through the finish line');
}

async function run(family) {
  const wasmBinary=read(family?'.local/family/rnr.wasm':'.local/build/rnr.wasm');
  const m=await (family?createFamily:createLocal)({wasmBinary});
  function check(n) {
    if(!n)throw Error(m.UTF8ToString(m._rnr_error())||'Engine call failed');
    return n;
  }
  check(family?boot(m,library):m._rnr_boot());
  const laps=family?1:course.laps;
  if(family) {
    const pack=rulePack({...original(),circuit:id,laps:[[id,laps]]});
    const p=check(m._malloc(pack.length));
    m.HEAPU8.set(pack,p);
    check(m._rnr_assets(p,pack.length));
    m._free(p);
  }
  const base=check(m._rnr_career_ram()),ram=m.HEAPU8.subarray(base,base+0x20000);
  const word=p=>ram[p]|ram[p+1]<<8;
  function tile(x,y) {
    const ref=word(0x10000+2*(96*y+(x>>2)));
    return word(0x189c0+word(0x15dc0+ref)+2*(x&3));
  }
  function checkPickups(grid) {
    for(const [i,{x,y,kind}] of pickups.entries()){
      const expected=0x23f6+2*types.indexOf(kind);
      const left=tile(x,y)===expected,right=tile(x+1,y)===expected+1;
      assert.equal(left,right,'Partial pickup at '+x+','+y);
      if(grid)assert.ok(left,'Missing '+kind+' at '+x+','+y);
      else if(!left)collected.add(i);
    }
  }
  const step=([a,b])=>{
    check(family?m._rnr_step_replay(a,b):m._rnr_step(a,b));
    m._rnr_read_audio();
  };
  for(const invalid of [5,36,256,256+id])assert.equal(m._rnr_mods(invalid,100),0);
  if(family) {
    check(m._rnr_mods(id,100));
    solo(step,ram);
    check(m._rnr_reset());
  }
  const views=createRaceViews(m), stats=()=>Array.from({length:11},(_,i)=>m._rnr_track_stats(i));
  for(let i=1;i<=4669;i++)step(gridInput(i));
  assert.equal(ram[0xbff],2);
  const n=m._rnr_state_size(),slot=check(m._malloc(n)),tail=check(m._malloc(n));
  check(m._rnr_state_write(slot,n));
  function start(planet,difficulty,circuit) {
    check(m._rnr_state_read(slot,n));
    check(m._rnr_mods(circuit,100));
    ram.set([planet,1,0],0x299);
    ram[0x336]=difficulty;
    ram[0x2ab]=rom[0xaf12+planet];
    const before=stats();
    let grid=0;
    for(let i=0;i<500&&grid<32;i++){
      step(gridInput(4670+i));
      if(ram[0x328]===1)grid++;
    }
    assert.equal(grid,32,'Missing starting grid');
    assert.equal(ram[0x299],planet);
    const delta=stats().map((x,i)=>x-before[i]);
    assert.deepEqual(delta.slice(0,7),[1,0,0,Number(circuit===0),0,0,0]);
    assert.equal(delta[10],Number(circuit===id));
  }
  const surfaces=new Set();
  for(let planet=0;planet<(family?6:1);planet++){
    for(const difficulty of family?[0,1,2]:[2]){
      start(planet,difficulty,id);
      surfaces.add(ram[0x1f44]);
      assert.equal(ram[0x13bf],id);
      assert.equal(ram[0x1f40],laps);
      assert.equal(ram[0x1f42],route[0]);
      assert.deepEqual([...ram.slice(0xdb5,0xdc5)],[...checkpoints,255]);
      for(const [i,cell] of route.entries())
        assert.equal(ram[0xa99+cell],route[(i+1)%route.length]);
      for(const {cell,heights} of course.hills)
        assert.deepEqual([...ram.slice(0x1b03+16*cell,0x1b0a+16*cell)],heights);
      for(const {cell,slot} of course.hazards){
        assert.equal(ram[0x1b0e+16*cell],slot);
        assert.ok(ram[0x1b0f+16*cell]);
      }
      checkPickups(true);
      views.reset();
      const frame=views.render(3,{wide:true,hd:true},[]);
      assert.equal(frame.views.length,2);
      for(const view of frame.views){
        assert.equal(view.track,id);
        assert.equal(view.hud.laps,laps);
      }
      assert.ok(frame.cameras.every(p=>new Set(new Uint32Array(p)).size>16));
      if(difficulty!==2)continue;
      check(m._rnr_state_write(tail,n));
      for(let i=0;i<64;i++)step(raceInput(i));
      const hash=m._rnr_state_hash();
      check(m._rnr_state_read(tail,n));
      for(let i=0;i<64;i++)step(raceInput(i));
      assert.equal(m._rnr_state_hash(),hash,'Race diverged after restore');
      if(!family)continue;
      for(let i=64;i<4800 && (ram[0xef3]||ram[0xef4]);i++)step(raceInput(i));
      assert.deepEqual([...ram.slice(0xef3,0xef5)],[0,0],'CPU drivers did not finish');
      assert.deepEqual([...ram.slice(0xc43,0xc45)],[15,15],'Missing checkpoints');
      checkPickups(false);
      console.log('Both opponents finished on surface',ram[0x1f44]);
    }
  }
  assert.equal(surfaces.size,family?6:1);
  start(0,2,0);
  assert.equal(ram[0x13bf],rom[0x2aa+rom[0x2a4]],'Original order did not resume');
  m._free(tail);
  m._free(slot);
  console.log('PASS',family?'Family':'Local',course.name,'and original order');
}
await run(false);
await run(true);
assert.equal(collected.size,pickups.length,'An item was unreachable in the driving fixture');
console.log('PASS all nine pickup positions collected');
