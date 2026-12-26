// After scripts/web.py family (or native-only with --native-only), run both
// starting cars on Chem VI 3. Add --family-shortcuts to use the Family limit.
// Only the pre-launch approach uses a staged pose.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boot} from '../web/family/game.js';
import {gridInput} from '../web/family/benchmark.js';
import {familyJetSkips} from '../web/family/editor-model.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const folder=process.argv.includes('--native-only')?'native-only':'family';
const {default:create}=await import('../.local/'+folder+'/rnr.js');
const m=await create({wasmBinary:read(folder+'/rnr.wasm')});
boot(m,read('build/game.rnrlib'));
for(const name of ['independent','native_flow','native_menu','native_shop','native_results',
                   'native_review','native_opening'])assert.ok(m['_rnr_'+name](1));
m._rnr_native_race(1);
const skips=process.argv.includes('--family-shortcuts')?familyJetSkips:0;
// Select the third course through the regular race options. Editing the
// career schedule in RAM leaves an invalid checkpoint in single-division play.
assert.ok(m._rnr_mods(3,100,skips));
assert.ok(m._rnr_play_drivers(2));
const size=m._rnr_state_size(), offset=m._rnr_classic_size(), ptr=m._malloc(size);
const bytes=p=>Buffer.from(m.HEAPU8.buffer,p,0x20000);

function frame(a=0,b=0){
  assert.ok(m._rnr_drivers(2,0,0));
  assert.ok(m._rnr_step_replay(a,b));
  m._rnr_read_audio();
}
for(let t=1;t<=5100 && !m._rnr_race_active();t++){
  frame(...gridInput(t));
}
assert.ok(m._rnr_race_active());
for(let i=0;i<150;i++)frame();
const r=bytes(m._rnr_race_ram());
assert.deepEqual([...r.subarray(0xdf2,0xdf4)],[3,2]); // Marauder and Dirt Devil
assert.equal(size-offset,2048);
assert.ok(m._rnr_state_write(ptr,size));
const grid=Buffer.from(m.HEAPU8.subarray(ptr,ptr+size));

function restore(state){
  m.HEAPU8.set(state,ptr);
  assert.ok(m._rnr_state_read(ptr,size));
  m._rnr_race_ram();
}
function approach(i,start,laps){
  // Only modify one RnrRaceCar in a copy of the local grid. Face sideways
  // at full speed in cell 53 with all the required checkpoints credited.
  const state=Buffer.from(grid), car=state.subarray(offset+92*i,offset+92*(i+1));
  const u=4*192+start, v=6*192+108;
  car.writeInt32LE((u-v+1043)*128,0);
  car.writeInt32LE((u+v-1231)*64,4);
  car.set([224,0,32,16],8); // velocity, speed, heading
  car.set([6,5,53,4,start-192,108,16],20);
  car.set([laps,15,14],55);
  car.set([54,52],61);
  const session=offset-88*4;
  let hash=state.readUInt32LE(0);
  for(let k=session+8;k<size;k+=4)hash=Math.imul(hash^state.readUInt32LE(k),16777619);
  state.writeUInt32LE(hash>>>0,session);
  restore(state);
}

const gas=0x8000, rear=0x80, jets=0x40;
for(const i of [0,1]){
  function step(buttons){
    for(let f=0;f<3;f++)frame(i?0:buttons,i?buttons:0);
    m._rnr_race_ram();
  }
  for(const held of [false,true]){
    restore(grid);
    assert.equal(r[0xe99+i],2);
    step(rear);
    assert.equal(r[0xe99+i],1);
    for(let n=0;n<35;n++)step(held?gas|rear:gas);
    assert.equal(r[0xe99+i],held?0:1);
  }
  // At speed on open road a single hold spends both halves two updates apart.
  approach(i,221,2);
  for(const remaining of [1,1,0]){
    step(gas|rear);
    assert.equal(r[0xe99+i],remaining);
  }

  // SNES trace, update zero fires jets. At U=132 the stripe and the
  // edge coincide. The explosion begins 11 updates after losing lift.
  for(const laps of [1,2]){
    approach(i,221,laps);
    for(let n=0;n<=46;n++){
      step(n?gas:gas|jets);
      if(n===9)assert.deepEqual([r[0xc31+i],r[0xcdd+i]],[52,140]);
      if(n===10)assert.deepEqual([r[0xc31+i],r[0xcdd+i],r[0xc7e+i]],[60,132,1]);
      assert.equal(r[0xef1+i],n<10?laps:laps-1);
      if(laps===1 && n>=10)assert.equal(r[0xefd+i],0);
      assert.equal(r[0xc82+i],n>25 && n<36?36-n:0);
      const wreck=n>=36 && n<46?46-n:0;
      assert.equal(r[0xcc1+i],wreck);
      if(wreck)assert.equal(r[0xb37+i],45+Math.floor((wreck-1)/2));
      assert.equal(r[0xc86+i],Number(n===46 && laps===2));
    }
  }
  // U=135 on leaving the road reaches the stripe one update too late.
  approach(i,224,1);
  for(let n=0;n<15;n++){
    step(n?gas:gas|jets);
    if(n===10)assert.deepEqual([r[0xc31+i],r[0xcdd+i]],[60,135]);
    assert.equal(r[0xef1+i],1);
  }
}
console.log('PASS '+folder+' (jet skips '+skips+') held and tapped oil, airborne laps, near misses, explosions and recovery for both cars');
