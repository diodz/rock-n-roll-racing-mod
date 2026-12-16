// Run with the private physics-native build. Exercise the real loader,
// the independent grid importer and the one-way camera projection.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/physics-native/rnr.js';
import {gridInput} from '../web/family/benchmark.js';
import {boot} from '../web/family/game.js';
import {libraryView} from '../web/library.js';
import {SERIES,FIRST_TRACK,exampleSeries,firstSeries,installSeries} from '../web/track-data.js';

const local=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=local('build/game.rnrlib'), data=libraryView(library);
const m=await create({wasmBinary:local('physics-native/rnr.wasm')});
boot(m,library);
m._rnr_native_race(1);
assert.ok(m._rnr_independent(1) && m._rnr_physics_native());
const size=m._rnr_state_size(), ptr=m._malloc(size);
assert.ok(size && ptr);
const bytes=(start,n)=>Buffer.from(m.HEAPU8.buffer,start,n);
const frozen=()=>bytes(m._rnr_career_ram(),0x20000);
const idle=[0,0,0,0], headings=new Set();
let grids=0, items=0;

function step([a,b,c,d],seats=2) {
  assert.ok(m._rnr_drivers(seats,c,d) && m._rnr_step_replay(a,b));
  assert.ok(m._rnr_read_audio());
}
function save() {
  assert.ok(m._rnr_state_write(ptr,size));
  return Buffer.from(bytes(ptr,size));
}
function restore(slot) {
  m.HEAPU8.set(slot,ptr);
  assert.ok(m._rnr_state_read(ptr,size));
}
function projected() {
  const p=m._rnr_race_ram();
  assert.ok(p && p!==m._rnr_career_ram(),'Expected a separate presentation machine');
  return bytes(p,0x20000);
}
function frame(car,wide) {
  m._rnr_camera_reset();
  assert.ok(m._rnr_camera_begin(+wide,wide?2:0,0));
  const p=m._rnr_camera_draw(car);
  assert.ok(p);
  const w=new Int32Array(m.HEAPU8.buffer,p,221);
  assert.equal(w[0],car);
  assert.equal(w[3],wide?342:256);
  return {hud:w.slice(16,29),pixels:Buffer.from(bytes(w[12],4*w[3]*w[4]))};
}

function decals(r) {
  let count=0;
  for(let y=0;y<114;y++) {
    let right=0;
    for(let k=0;k<96;k++) {
      const ref=r.readUInt16LE(0x10000+192*y+2*k);
      const strip=0x189c0+r.readUInt16LE(0x15dc0+ref);
      for(let i=0;i<4;i++) {
        const tile=r.readUInt16LE(strip+2*i)&0x23ff;
        if(right) {
          assert.equal(tile,right,'Split pickup pair');
          right=0;
        } else if(tile>=0x23f6) {
          assert.equal(tile%2,0);
          right=tile+1;
          count++;
        }
      }
    }
    assert.equal(right,0);
  }
  return count;
}

function grid(id,seats,label) {
  assert.ok(m._rnr_race_active(),'Missing grid on '+label);
  assert.equal(m._rnr_render_count(),seats);
  const r=frozen(), v=projected(), before=m._rnr_state_hash();
  assert.equal(r[0x13bf],id);
  assert.equal(v[0xbef],48);
  const n=decals(r);
  assert.equal(decals(v),n);
  items+=n;
  headings.add(r[0xc7a]);
  const depths=new Set(), dots=new Set();
  for(let i=0;i<4;i++) {
    assert.equal(v.readIntLE(0xdc+3*i,3),r.readInt16LE(0xdd+3*i)*256);
    assert.equal(v.readIntLE(0xee+3*i,3),r.readInt16LE(0xef+3*i)*256);
    assert.equal(v[0xc31+i],r[0x1f42]);
    assert.equal(v[0xc7a+i],r[0xc7a+i]);
    assert.equal(m._rnr_render_pose(i),45*r[0xdf2+i]+data[0x5b4c+r[0xc7a+i]]);
    assert.equal(v[0xb3b+i],data[0x5b6c+r[0xc7a+i]]);
    depths.add(v[0xb3f+i]);
    const p=0x13fa+4*i;
    assert.equal(v[p],8+8*(r[0x1f42]%8));
    assert.equal(v[p+1],8+8*(r[0x1f42]>>3));
    dots.add(v[p+3]);
    if(i>=seats)continue;
    const {hud}=frame(i,i%2);
    assert.equal(hud[0],r[0x1f40]);
    assert.equal(hud[2],r[0xedf+i]);
    assert.deepEqual([...hud.slice(7,10)],[r[0xe33+i],6+r[0xe3b+i],r[0xe37+i]]);
    assert.equal(hud[11],1);
  }
  assert.deepEqual(depths,new Set([0,6,12,18]));
  assert.deepEqual(dots,new Set([48,50,52,54]));
  assert.equal(m._rnr_state_hash(),before,'Camera changed race state');
  grids++;
}

function presentation(seats) {
  const original=Buffer.from(frozen()), start=save(), first=frame(0,true);
  const palette=()=>Array.from(new Uint16Array(m.HEAPU8.buffer,m._rnr_colors(),128));
  const initial=palette();
  for(let f=0;f<4;f++)step(idle,seats);
  const animated=palette();
  assert.notDeepEqual(animated,initial,'Frozen track palette');
  assert.deepEqual(animated.slice(82,89),[...initial.slice(83,89),initial[82]]);
  assert.deepEqual(animated.slice(102,105),[initial[104],...initial.slice(102,104)]);
  for(let f=4;f<144;f++)step(idle,seats);
  assert.equal(projected()[0xbef],0);
  assert.equal(frame(0,true).hud[11],0);
  const green=save();
  step([0x1000,0,0,0],seats);
  const resume=frame(0,true);
  step([0x400,0,0,0],seats);
  assert.ok(!resume.pixels.equals(frame(0,true).pixels),'Pause choice did not change');
  restore(green);
  for(let f=0;f<3;f++)step([0xc080,0,0,0],seats);
  const r=projected();
  assert.ok(r[0xf11],'Missing effect');
  assert.ok(decals(r)>decals(original),'Missing drop');
  assert.ok(frozen().equals(original),'Projection modified the loader');
  restore(start);
  assert.deepEqual(palette(),initial,'Stale palette after rollback');
  assert.ok(first.pixels.equals(frame(0,true).pixels),'Stale pixels after rollback');
  assert.ok(save().equals(start),'Rendering affected the restored slot');
}

function courses() {
  const stock=new Map();
  for(let planet=0;planet<6;planet++) {
    for(let race=0;race<data[0x29e+planet];race++) {
      const id=data[0x2aa+data[0x2a4+planet]+race];
      if(!stock.has(id))stock.set(id,{id,planet,race});
    }
  }
  assert.equal(stock.size,36);
  const route=[58,57,56,48,40,32,24,16,8,0];
  for(let col=1;col<8;col++)for(let row=0;row<7;row++)
    route.push(col+8*(col%2?row:6-row));
  route.push(63,62,61,60,59);
  const tracks=[...exampleSeries().tracks,{name:'Seven Rows',route,hills:[],hazards:[],pickups:[]}];
  const custom=tracks.map(track=>{
    const series=firstSeries();
    series.tracks=[track];
    series.rounds[0].laps=2;
    return {id:FIRST_TRACK,series,label:track.name};
  });
  return [...stock.values(),{id:37},...custom];
}

const start=save();
for(let f=1;f<=4200 && !m._rnr_race_active();f++) {
  const t=f&~1;
  step([t===1200?4096:[1350,1500,1650,2040,2310,3090].includes(t)?32768:0,0,0,0]);
}
grid(1,1,'solo');
restore(start);
for(let f=1;f<=4669;f++)step(gridInput(f),4);
const beforeGrid=save();
for(const {id,planet,race,series,label=id} of courses()) {
  installSeries(m,null);
  restore(beforeGrid);
  if(series)installSeries(m,series);
  assert.ok(m._rnr_mods(series?SERIES:id===37?37:0,100,0));
  if(planet!==undefined) {
    const r=frozen();
    r.set([planet,1,race],0x299);
    r[0x336]=2;
    r[0x2ab]=data[0xaf12+planet];
  }
  const seats=series?3:id===1?4:2;
  for(let f=4670;f<=5100 && !m._rnr_race_active();f++)step(gridInput(f),seats);
  grid(id,seats,label);
  if(id===1)presentation(seats);
}
m._free(ptr);
assert.deepEqual(headings,new Set([4,12,20,28]));
assert.ok(items>0);
console.log('PASS',grids,'grids,',grids*4,'cars,',items,'item pairs, all start headings, HUD, palettes, effects and rollback');
