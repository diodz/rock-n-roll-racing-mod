// Defaults to Family. Use --physics-native after scripts/web.py physics-native.
// Place the car at the approach and after landing. Use only controller
// input from takeoff through touchdown.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {boot} from '../web/family/game.js';
import {gridInput} from '../web/family/benchmark.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const native=process.argv.includes('--physics-native');
const folder=native?'physics-native':'family';
const {default:create}=await import('../.local/'+folder+'/rnr.js');
const m=await create({wasmBinary:read(folder+'/rnr.wasm')});
if(native)assert.equal(m._rnr_physics_native?.(),1,'Build the native physics target');
boot(m,read('build/game.rnrlib'));
const stats=native && new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_stats(),29);
const contacts=native && new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_contacts(),10);
const base=m._rnr_career_ram(), ram=m.HEAPU8.subarray(base,base+0x20000);
const size=m._rnr_state_size(), grid=m._malloc(size), flight=m._malloc(size);
assert.ok(base && grid && flight);
function frame(p1,p2){
  assert.ok(m._rnr_step_replay(p1,p2));
  if(native)assert.equal(stats[8]+stats[9],0,'Vehicle mismatch '+stats.slice(8,16).join('/'));
  m._rnr_read_audio();
}
for(let i=1;i<=4669;i++)frame(...gridInput(i));
ram.set([0,1,2],0x299); // Chem VI, third layout, before grid setup
for(let i=4670;i<=5150;i++)frame(...gridInput(i));
assert.equal(ram[0x13bf],3);
assert.deepEqual([...ram.slice(0xdf2,0xdf4)],[3,2]); // Marauder, Dirt Devil
assert.ok(m._rnr_state_write(grid,size));

for(const car of [0,1]){
  function tick(buttons=0){
    const before=ram[0xc56];
    for(let i=0;i<10;i++){
      frame(car?0:buttons,car?buttons:0);
      if(ram[0xc56]!==before)return;
    }
    assert.fail('No car update');
  }
  function place(cell,offset=96){
    const u=cell%8*192+offset, v=(cell>>3)*192+offset;
    function coordinate(address,value){
      const p=address+3*car, n=Math.round(value*256);
      ram.set([n,n>>8,n>>16],p);
    }
    coordinate(0xdc,(u-v+1043)/2);
    coordinate(0xee,(u+v-1231)/4);
  }
  const marker=n=>ram[0xdb5+n-1];
  function visit(cell){
    place(cell);
    for(let i=0;i<5;i++)tick();
  }
  function land(expected){
    const before=native && contacts[7];
    for(let i=13;i<=32;i++)tick(0x8000);
    if(native)assert.ok(contacts[7]>before,'Expected a native landing check');
    assert.equal(ram[0xc31+car],marker(10));
    assert.equal(ram[0xc7e+car],0);
    assert.equal(ram[0xc39+car],expected);
    assert.equal(ram[0xc41+car],expected);
    assert.equal(ram[0xef1+car],4);
  }
  for(const limit of [0,5,6]){
    assert.ok(m._rnr_state_read(grid,size));
    assert.ok(m._rnr_mods(0,100,limit));
    for(let n=1;n<=3;n++)visit(marker(n));
    place(marker(3),110);
    ram[0xc7a+car]=24;
    for(let i=0;i<=12;i++)tick(i>=11?0x8040:0x8000);
    assert.equal(ram[0xead+car],0);
    assert.equal(ram[0xc7e+car],1);
    assert.equal(ram[0xc39+car],3);
    if(limit===6){
      assert.ok(m._rnr_state_write(flight,size));
      assert.ok(m._rnr_save()); // native snapshot in memory
      land(10);
      const hash=m._rnr_state_hash();
      assert.ok(m._rnr_restore());
      land(10);
      assert.ok(m._rnr_mods(0,100,0));
      assert.ok(m._rnr_state_read(flight,size));
      land(10);
      assert.equal(m._rnr_state_hash(),hash);
    }else land(3);
    for(let n=11;n<=14;n++)visit(marker(n));
    visit(ram[0x1f42]);
    assert.equal(ram[0xef1+car],limit===6?3:4);
    assert.equal(ram[0xc41+car],limit===6?14:3);
  }
}
m._free(grid);
m._free(flight);
console.log('PASS Marauder and Dirt Devil, Chem VI 3 → 10, limits, laps, position, mid-jump snapshot and rollback');
