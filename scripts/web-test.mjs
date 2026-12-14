// Compare the real WASM module with the Windows natural-route test and port 2 probe.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import createRacer from '../web/build/rnr.js';
import {LIBRARY_SIZE} from '../web/library.js';
import { createRaceViews } from './race-views-reference.mjs';
import { newCareer,beginRound,navigate,completeRound,pack } from './career-reference.mjs';
import {menuMemory,countScreen,chooseCount,finishTurn,creditMenus} from './career-reference.mjs';
import {checkRosterVoices} from './roster-voices.mjs';
const wasmBinary = readFileSync(new URL('../.local/build/rnr.wasm', import.meta.url));
const m = await createRacer({wasmBinary});
const error = () => m.UTF8ToString(m._rnr_error());
const ok = v => { if (!v) throw Error(error()); };
const mods = process.argv.includes('--mods');
// Check validation on an isolated in-memory copy. Leave the build untouched.
const ptr=m._rnr_boot();
ok(ptr);
m.HEAPU8[ptr+LIBRARY_SIZE-1]^=1;
assert.equal(m._rnr_boot(),0);
assert.match(error(), /SHA-256/);
m.HEAPU8[ptr+LIBRARY_SIZE-1]^=1;
ok(m._rnr_boot());

function digest() {
  let h = 2166136261;
  const p = m._rnr_pixels();
  for (let i = p; i < p + 256 * 224 * 4; i++) h = Math.imul(h ^ m.HEAPU8[i], 16777619);
  return (h >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
const checks = {1140:'BC863448',1260:'54CF2DB7',1290:'54CF2DB7',1410:'9AD35490',
  1440:'9AD35490',1560:'D8FF71F3',1590:'D8FF71F3',1710:'A0379DC5',1980:'517E30E3',
  2100:'A0379DC5',2250:'896CD33A',2370:'2863A3DF',3030:'6E4CC80A',3150:'A0379DC5',
  3450:'463C9CE6',3740:'72F1A795',3960:'45411295',4040:'6BF11B87',4260:'01CB7647',
  4440:'B768649C',4560:'B0CE6C1E'};
const tap = (f, ...times) => times.some(n => f === n || f === n + 1);
function single(f) {
  return (tap(f,1200) ? 0x1000 : 0) | (tap(f,1350,1500,1650,2040,2310,3090) || f >= 3500 ? 0x8000 : 0)
    | (f>=3800 && f<3900 ? 0x100 : 0) | (f>=4100 && f<4200 ? 0x200 : 0) | (tap(f,4500) ? 0x4000 : 0);
}
function two(f) {
  if (f >= 5100) return [0x8000,0x8100];
  return [(tap(f,1200) ? 0x1000 : 0) | (tap(f,1450) ? 0x400 : 0)
          | (tap(f,1350,1500,1650,2040,2900,4280) ? 0x8000 : 0),
          tap(f,2600,3500,4670) ? 0x8000 : 0];
}
function run(start,end,dual=false) {
  let total=0, hash=1469598103934665603n;
  const t=performance.now();
  for (let f=start; f<=end; f++) {
    const [a,b]=dual ? two(f) : [single(f),0];
    ok(m._rnr_step(a,b));
    const n=m._rnr_read_audio();
    assert(n > 0);
    total+=n;
    if (f>3450 && !dual) {
      const p=m._rnr_pcm();
      for(let i=p;i<p+4*n;i++) hash=BigInt.asUintN(64,(hash^BigInt(m.HEAPU8[i]))*1099511628211n);
    }
    if (!dual && checks[f]) assert.equal(digest(),checks[f],'Picture mismatch at '+f);
    if (dual && f===5000) assert.equal(digest(),mods ? 'B975D1BF' : '465FE2C4','Grid mismatch');
    if (f===3450 && !dual) ok(m._rnr_save());
    if (!(f%1000)) console.log('frame',f,digest());
  }
  console.log({start,end,dual,framesPerSecond:Math.round(1000*(end-start+1)/(performance.now()-t)),total,digest:digest()});
  if (!dual) {
    assert.equal(hash,0x89E21A8918D22721n);
    assert.equal(m._rnr_instructions(),56824643);
    assert.equal(total,start===1?2431494:591766);
  }
}
function checkDrivers() {
  const cameras = createRaceViews();
  function race() {
    const p = m._rnr_race_ram();
    assert(p, 'Expected two-player race');
    return m.HEAPU8.subarray(p, p+0x20000);
  }
  function picture() {
    const v = m._rnr_vram();
    const frame = new Uint32Array(cameras.render(race(), m.HEAPU8.subarray(v, v+0x10000),
      new Uint16Array(m.HEAPU8.buffer, m._rnr_colors(), 256),
      m._rnr_look_ahead(2), m._rnr_look_ahead(3), 4));
    const half = 256*112;
    assert.equal(frame.length, half*2);
    for (const start of [0,half]) assert(new Set(frame.subarray(start,start+half)).size > 24);
    assert(frame.subarray(0,half).some((x,i) => x !== frame[half+i]));
    return frame;
  }
  function drive(seats, a, b, c, d) {
    ok(m._rnr_drivers(seats,c,d));
    ok(m._rnr_step(a,b));
    assert(m._rnr_read_audio() > 0);
  }
  let setup;
  for (let f=1; f<=5000; f++) {
    drive(4,...two(f),0,0);
    if(!setup && m._rnr_event(1)) {
      assert.equal(m._rnr_event(0),1);
      assert.equal(f,4694);
      ok(m._rnr_save());
      setup=m.FS.readFile('/race.scsnap');
    }
  }
  assert.equal(digest(),'465FE2C4');
  const grid = picture();
  ok(m._rnr_save());
  for (let f=5001; f<=5150; f++) drive(4,0,0,f>=5100?0x8100:0,f>=5100?0x8200:0);
  assert.deepEqual([...race().slice(0x48,0x4c)], [0,0,12,12]);
  assert.deepEqual([...race().slice(0xc7a,0xc7e)], [12,12,7,18]);
  assert.equal(m._rnr_instructions(),64699969);
  assert(picture().some((x,i) => x !== grid[i]));
  // Simulate the finish order without depending on a scripted driver.
  // $0BFE is the game's end-of-race flag. P4 is still on track.
  race().fill(0,0xef1,0xef4);
  for (let i=0; i<45; i++) drive(4,0,0,0,0);
  assert.equal(race()[0xbfe],0);
  race()[0xef4]=0;
  for (let i=0; i<15; i++) drive(4,0,0,0,0);
  assert.equal(race()[0xbfe],1);
  // Re-enter the same grid. Vacated cars should accelerate under CPU control.
  for (const seats of [3,2]) {
    ok(m._rnr_restore());
    for (let f=5001; f<=5150; f++) drive(seats,0,0,0,0);
    assert.deepEqual([...race().slice(0x48,0x4c)], [0,0,seats===3?0:14,14]);
  }
  // Replay race setup from the point at which the browser opens its two shops.
  const career=newCareer();
  const memory=()=>m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const shop=(i,...keys)=>keys.forEach(key=>navigate(career,i,key));
  const buy=0x8000, right=0x100, left=0x200, back=0x80;
  function start() {
    m.FS.writeFile('/race.scsnap',setup);
    ok(m._rnr_restore());
    assert.equal(m._rnr_profile(2,20,1,0),0);
    assert.equal(m._rnr_profile(1,0,1,0),0);
    for(const [i,d] of career.drivers.entries()) ok(m._rnr_profile(i+2,d.hero,d.model,pack(d)));
    ok(m._rnr_points(...career.drivers.map(d=>d.points)));
    for(let f=4695; f<=5000; f++) drive(4,0,0,0,0);
    assert.deepEqual([...race().slice(0x29e,0x2a0)],[4,3]);
    assert.deepEqual([...race().slice(0xdf4,0xdf6)],[2,3]);
    const v=m._rnr_vram();
    const pictures=Array.from({length:4},(_,i)=>cameras.driver(race(),m.HEAPU8.subarray(v,v+0x10000),
      new Uint16Array(m.HEAPU8.buffer,m._rnr_colors(),256),m._rnr_look_ahead(i),i));
    for(const [i,pic] of pictures.entries()) {
      assert.equal(pic.byteLength,256*224*4);
      const pixels=new Uint32Array(pic);
      assert(new Set(pixels).size>32);
      for(const other of pictures.slice(0,i)) assert(!Buffer.from(pic).equals(Buffer.from(other)));
    }
  }
  beginRound(career,4,memory());
  shop(0,right,right,buy,buy,buy,buy);
  shop(1,buy,buy,buy,buy);
  assert.equal(career.menus,null);
  start();
  for(let f=5001; f<5190; f++) drive(4,0,0,0,0);
  race().set([2,3,0,1],0xefd);
  race().fill(0,0xef1,0xef5);
  for(let f=5190;f<=5500;f++) {
    drive(4,0,0,0,0);
    completeRound(career,memory());
  }
  assert.deepEqual(career.drivers.map(d=>[d.cash,d.points,d.races]),[[12000,4,1],[9000,2,1]]);
  beginRound(career,4,memory());
  shop(0,right,buy,left,left,buy,buy,back,buy);
  shop(1,buy);
  assert.equal(career.menus,null);
  start();
  assert.deepEqual([...race().slice(0xeaf,0xeb1)],[2,1]); // Jump jets
  console.log('WASM PASS: individual cameras, chosen heroes and cars, settlement and upgraded equipment');
  console.log('WASM PASS: extra drivers, cameras, finish logic, snapshot and CPU handoff');
}
function menuReplay(seats) {
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const u=menuMemory(m), c=newCareer();
  const gas=0x8000, left=0x200, right=0x100, down=0x400, up=0x800;
  let count=1, previous='', age=0, driving=0, rounds=0, won=false, upgraded=false;
  const turns=[];
  for(let f=1;f<11000;f++) {
    const extra=u[1], car=extra || ram[0x33c], mode=ram[0x355];
    const state=[mode,car,u[2]].join('/');
    if(state!==previous) {previous=state;age=0;}
    age++;
    const pads=[0,0,0,0];
    if(tap(f,1200)) pads[0]=0x1000;
    if(tap(f,1350,1500,1650)) pads[0]=gas;
    if(countScreen(ram)) {
      const move=[1400,1420,1440].slice(0,seats-1).includes(f);
      count=chooseCount(ram,count,move?down:0,false);
    }
    if(f>1700 && [6,10,24].includes(mode)) {
      if(age===65) turns.push([mode,car]);
      if(mode===24 && car===2 && age===70) {
        ok(m._rnr_save());
        const saved=u.slice();
        u.fill(0);
        ok(m._rnr_restore());
        u.set(saved);
        pads[car]=right;
      }
      if(mode===6 && car===3 && age===70) pads[car]=left;
      if(mode===10 && won && car===2 && age===74) pads[car]=upgraded?left:right;
      if(age===140) pads[car]=gas;
    }
    if(won && mode===4 && car===2) {
      // Buy one charge of Jump Jets in the original Dirt Devil shop.
      const route=[down,right,right,right,gas,left,left,left,up,gas];
      const i=(age-80)/20;
      if(route[i]) pads[car]=route[i];
      if(i===5) {
        assert.equal(ram[0x13b8],4);
        assert.equal(ram[0xe8c],2);
        upgraded=true;
      }
    }
    if(mode===18 && age>150 && age%55===0) pads[0]=pads[1]=gas;
    if(m._rnr_race_ram()) {
      if(++driving===205) {
        if(seats===4 && process.argv.includes('--voices')) checkRosterVoices(m);
        ram.set([2,3,0,1],0xefd);
        ram.fill(0,0xef1,0xef5);
      }
    }
    ok(m._rnr_drivers(seats,pads[2],pads[3]));
    ok(m._rnr_step(extra?0:pads[0],pads[extra||1]));
    m._rnr_read_audio();
    if(!c.nativeCount && m._rnr_event(0)) {
      assert.equal(count,seats);
      assert.equal(ram[0xbff],2);
      u[0]=c.nativeCount=count;
      u[2]=1;
    }
    if(extra && u[1]!==extra) {
      finishTurn(c,u,extra);
      const d=c.drivers[extra-2];
      ok(m._rnr_profile(extra,d.hero,d.model,pack(d)));
    }
    if(m._rnr_event(1)>rounds) {
      rounds++;
      beginRound(c,seats,ram);
      assert.equal(c.menus,null);
      if(rounds===1) {
        assert.deepEqual(turns,[24,6,10].flatMap(mode=>Array.from({length:seats},(_,i)=>[mode,i])));
        assert.deepEqual([...ram.slice(0x29c,0x29e)],[0,1]);
        assert.deepEqual([...ram.slice(0x2a0,0x2a4)],[3,2,4,0]);
        assert.deepEqual([...ram.slice(0xe0a,0xe0e)],[0,0x20,0,0]);
        console.log(seats,'players finished the original hero, dealership and pit turns.');
      }
    }
    if(completeRound(c,ram)) {
      creditMenus(c,u);
      ok(m._rnr_points(...c.drivers.map(d=>d.points)));
      won=true;
      assert.equal(c.drivers[0].cash,12000);
    }
    if(m._rnr_race_ram() && rounds) {
      assert.deepEqual([...ram.slice(0x29c,0x29c+seats)],[0,1,3,2].slice(0,seats));
      assert.deepEqual([...ram.slice(0xdf2,0xdf2+seats)],[3,2,2,3].slice(0,seats));
      assert.deepEqual([...ram.slice(0x2a2,0x2a2+seats)],[4,0,5,3].slice(0,seats));
      if(rounds===2) {
        assert(upgraded);
        assert.equal(c.drivers[0].cash,6000);
        assert.equal(c.drivers[0].points,4);
        if(seats===4) assert.equal(c.drivers[1].cash,9000);
        assert.equal(ram[0xeaf],2);
        console.log('WASM PASS: P3 spent the first prize on an upgrade and raced with it, P2 restored.');
        return;
      }
    }
  }
  assert.fail('Menu timeout at '+previous+' cursor '+ram[0x13b8]+' turn '+u[1]+' race '+rounds);
}
if(process.argv.includes('--menus')) {
  menuReplay(process.argv.includes('--three')?3:4);
  process.exit(0);
}
if (process.argv.includes('--four')) {
  checkDrivers();
  process.exit(0);
}
if (mods) {
  ok(m._rnr_mods(2,75));
  assert.equal(m._rnr_mods(5,75),0);
  assert.equal(m._rnr_mods(1,101),0);
} else {
  run(1,4560);
  ok(m._rnr_restore());
  assert.equal(digest(),checks[3450]);
  run(3451,4560);
  ok(m._rnr_reset());
}
run(1,5500,true);
assert.equal(digest(),mods ? '40755117' : '329CDA77');
assert.equal(m._rnr_instructions(),mods ? 68938095 : 68937073);
console.log(mods ? 'WASM PASS: circuit 2, 75% speed, invalid tuning rejected, two players' :
  'WASM PASS: library checks, 21 Windows frames, race PCM, snapshot replay and two players');
