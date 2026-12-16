// Run with node scripts/browser-gameplay-test.mjs after the private build.
// Synthetic settings, scripted menus and snapshots all stay in memory.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createRacer from '../web/build/rnr.js';
import {LIBRARY_SIZE,libraryView} from '../web/library.js';
import {readGameplay,newCareer,beginRound,navigate,completeRound,partList,pack,fourthPrize} from './career-reference.mjs';
import {countScreen,chooseCount,menuMemory,creditMenus,finishTurn} from './career-reference.mjs';
import {drawPit} from '../web/pit.js';

const gas=0x8000, left=0x200, right=0x100, down=0x400, up=0x800;
const bytes=new Uint8Array(152);
bytes.set([80,32,24,16,8,110,130,22,25,70]);
bytes.set([33,44,55,9,11,13,14,16,18,22,25,28],10);
bytes.set([13,16,17,18,19,20,21,11],22);
for(let i=0;i<5;i++) bytes.set([32+i,130+i,168+i,3,30+i],30+i*5);
bytes[30+5*2]=47; // P2 reaches the speed cap, P3's larger bonus must respect it.
for(let i=0;i<15;i++) bytes.set([i%5,4+i,2+i,i%4],55+i*4);
bytes.set([2,4,6,8,10,12,3,5,7,9,11,13,2],115);
bytes.set([0,2,3,4,0,3,5,10,0,2,3,6,0,1,2,3,0,3,6,9,7,9,11,12],128);
const header=Buffer.alloc(24);
header.write('RNRPACK1');
[1,5,1,bytes.length].forEach((n,i)=>header.writeUInt32LE(n,8+4*i));
const settingsPack=Buffer.concat([header,bytes]);

function fallback(gameplay) {
  const c=newCareer(gameplay), r=new Uint8Array(0x20000);
  r[0xbff]=2;
  r.set([0,1],0x29c);
  beginRound(c,4,r);
  const tap=(i,...buttons)=>buttons.forEach(key=>navigate(c,i,key));
  const labels=[];
  const draw=()=>{
    labels.length=0;
    drawPit({fillRect(){},fillText(text){ labels.push(text); }},{hero(){},car(){}},c,0,true);
  };
  draw();
  assert.equal(c.round.target,3);
  for(const line of ['Speed +2','Accel +0.375','Jump +0.5','Turn +2']) assert(labels.includes(line),line);
  assert.deepEqual(gameplay.bonuses[2],['Speed +2','Accel +6','Jump +4','Turn +2']);
  tap(0,gas);
  draw();
  assert(labels.includes('$22,000'));
  tap(0,gas,gas,right,gas);
  draw();
  assert(labels.includes('$33,000'));
  assert.deepEqual(partList(c.drivers[0],gameplay).map(p=>p.price),[33000,9000,14000,22000,16000,17000,11000]);
  tap(0,gas,gas,0x80,gas);
  tap(1,gas,gas,gas,gas);
  assert.equal(c.menus,null);
  assert.deepEqual(c.drivers.map(d=>d.cash),[25000,55000]);
  r.set([0x12,6],0x355);
  r.set([0,1,2,3],0xc39);
  assert.equal(fourthPrize(r,4,gameplay),'P4   4TH   +$8,000');
  assert(!fourthPrize(r,3,gameplay));
  assert(completeRound(c,r));
  assert(!completeRound(structuredClone(c),r));
  assert.deepEqual(c.drivers.map(d=>d.cash),[41000,63000]);
  r.set([3,1,2,0],0xc39);
  r[0xe1c]=1;
  assert(!fourthPrize(r,4,gameplay));
  r[0xe1c]=0;
  r[0xbff]=1;
  r[0x33b]=1;
  assert.equal(fourthPrize(r,2,gameplay),'P2   4TH   +$8,000');
  r[0x31c]=1;
  assert(!fourthPrize(r,2,gameplay));
  assert.equal(newCareer().drivers[0].cash,20000);
  console.log('Fallback garage passed prices, bonuses, purchases and fourth-place settlement.');
}

const m=await createRacer({wasmBinary:readFileSync(new URL('../.local/build/rnr.wasm',import.meta.url))});
const ok=n=>assert(n,m.UTF8ToString(m._rnr_error()));
const base=m._rnr_boot();
ok(base);
const rom=libraryView(m.HEAPU8.subarray(base,base+LIBRARY_SIZE));
assert.equal(readGameplay(m,rom),undefined);
const p=m._malloc(settingsPack.length);
ok(p);
m.HEAPU8.set(settingsPack,p);
ok(m._rnr_assets(p,settingsPack.length));
m._free(p);
const gameplay=readGameplay(m,rom);
assert(gameplay);
fallback(gameplay);
const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const u=menuMemory(m);
const read=at=>[...r.subarray(at,at+4)];
const cash=at=>read(at).reverse().reduce((amount,n)=>amount*100+10*(n>>4)+(n&15),0);
const c=newCareer(gameplay);
let age=0, last='', choice=1, rounds=0, driving=0, settled=false, upgraded=false, finished=false;
for(let f=1;f<11500;f++) {
  const extra=u[1], car=extra||r[0x33c], mode=r[0x355], key=[mode,car,u[2]].join('/');
  age=key===last?age+1:1;
  last=key;
  const pads=[0,0,0,0];
  if((f&~1)===1200) pads[0]=0x1000;
  if([1350,1500,1650].includes(f&~1)) pads[0]=gas;
  if(countScreen(r)) choice=chooseCount(r,choice,[1400,1420,1440].includes(f)?down:0,false);
  if(f>1700 && [6,10,24].includes(mode)) {
    if(mode===24 && car===2 && age===70) pads[car]=right;
    if(mode===6 && car===3 && age===70) pads[car]=left;
    if(mode===10 && settled && car===2 && age===74) pads[car]=upgraded?left:right;
    if(age===140) pads[car]=gas;
  }
  if(mode===4 && settled && car===2) {
    const i=(age-80)/20;
    pads[car]=[down,right,right,right,gas,left,left,left,up,gas][i]||0;
    if(i===5) {
      assert.equal(r[0xe8c],2);
      upgraded=true;
    }
  }
  if(mode===18 && age>150 && age%55===0) pads[0]=pads[1]=gas;
  if(m._rnr_race_ram() && ++driving===205) {
    // Force a complete podium while keeping the game's real settlement path.
    r.set([2,3,0,1],0xefd);
    r.fill(0,0xef1,0xef5);
  }
  ok(m._rnr_drivers(4,pads[2],pads[3]));
  ok(m._rnr_step(extra?0:pads[0],pads[extra||1]));
  m._rnr_read_audio();
  if(!c.nativeCount && m._rnr_event(0)) {
    assert.equal(choice,4);
    assert.deepEqual([cash(0xe06),cash(0xe0a)],[80000,80000]);
    u[0]=c.nativeCount=choice;
    u[2]=1;
  }
  if(extra && extra!==u[1]) {
    finishTurn(c,u,extra);
    const d=c.drivers[extra-2];
    ok(m._rnr_profile(extra,d.hero,d.model,pack(d)));
  }
  if(m._rnr_event(1)>rounds) {
    rounds++;
    beginRound(c,4,r);
    assert.equal(c.menus,null);
    const balances=[cash(0xe06),cash(0xe0a),...c.drivers.map(d=>d.cash)];
    console.log('Race',rounds,'wallets',balances);
    assert.deepEqual(balances,rounds===1?[55000,58000,58000,55000]:[71000,66000,79000,79000]);
  }
  if(completeRound(c,r)) {
    assert(!settled);
    assert.equal(fourthPrize(r,4,gameplay),'P2   4TH   +$8,000');
    creditMenus(c,u);
    ok(m._rnr_points(...c.drivers.map(d=>d.points)));
    assert.deepEqual(c.drivers.map(d=>[d.cash,d.points]),[[90000,4],[79000,2]]);
    settled=true;
  }
  if(m._rnr_race_ram() && (driving===0 || rounds===2)) {
    assert.deepEqual(read(0x29c),[0,1,3,2]);
    assert.deepEqual(read(0xdf2),[3,2,2,3]);
    assert.equal(r[0x2ab],3);
    assert.deepEqual(read(0xedf),[7,7,7,7]);
    assert.deepEqual(read(0xee5),[35,48,48,37]);
    assert.deepEqual(read(0xee9),[137,137,139,139]);
    if(rounds===2) {
      assert(upgraded);
      assert.equal(r[0xeaf],2);
      ok(m._rnr_save());
      ok(m._rnr_restore());
      assert.deepEqual(readGameplay(m,rom),gameplay);
      ok(m._rnr_reset());
      assert.deepEqual(readGameplay(m,rom),gameplay);
      finished=true;
      break;
    }
  }
}
assert(rounds===2 && upgraded && settled && finished);
console.log('Four-player gameplay passed both grids, native menu turns, rewards, upgrade, save and reset.');

// Exercise the real worker's pack propagation independently of the menu
// harness. A stale settings object in an old save cannot override the pack.
globalThis.self=globalThis;
let states;
globalThis.postMessage=e=>{states[e.type]=structuredClone(e);};
await import('../web/engine.js');
async function send(type,data={},expectRestoreFailure=false) {
  states={};
  await self.onmessage({data:{...data,type}});
  assert(!states.error,states.error?.message);
  if(expectRestoreFailure)assert(states.restoreFailed && !states.restored);
  else assert(!states.restoreFailed,states.restoreFailed?.message);
}
const wasm=readFileSync(new URL('../.local/build/rnr.wasm',import.meta.url));
await send('load',{wasm,pack:settingsPack,engine:'recovery'});
assert(states.ready.packId);
assert.equal(states.career.career.drivers[1].cash,80000);
await send('drivers',{seats:4});
// Pair the in-memory snapshot captured above with an older JS career.
// Only this legacy format stored balances outside the native session.
const career=states.career.career;
career.drivers[1].cash=55700;
career.gameplay.startingCash=1;
await send('restore',{bytes:m.FS.readFile('/race.scsnap'),seats:4,career});
assert(states.restored);
assert.equal(states.career.career.drivers[1].cash,55700);
assert.equal(states.career.career.gameplay.startingCash,80000);
await send('save');
const {saved}=states;
assert.equal(saved.version,2);
assert.equal(saved.seats,4);
// The current worker allocates a race trailer even for an imported legacy slot.
assert.ok(m._rnr_independent(1));
assert.equal(saved.bytes.length,m._rnr_state_size());
assert.equal(saved.pixels.length,256*224*4);
assert(!Object.hasOwn(saved,'career'));
await send('reset');
assert.equal(states.career.career.drivers[1].cash,80000);
assert.equal(states.career.career.gameplay.startingCash,80000);
await send('restore',{...saved,career:newCareer()});
assert(states.restored);
assert.equal(states.restoredSeats.seats,4);
assert.equal(states.career.career.drivers[1].cash,55700);
assert.deepEqual(states.career.career.gameplay,gameplay);
await send('load',{wasm,engine:'recovery'});
assert(!states.ready.packId);
await send('restore',saved,true);
assert.match(states.restoreFailed.message,/incompatible asset pack/);
console.log('Worker legacy import, native restore, reset, pack settings and incompatible pack rejection passed.');
