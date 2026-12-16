// Local worker and native quicksave coverage. Uses only the disposable title
// from scripts/web.py build. No network, IndexedDB or personal save access.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {newCareer,beginRound,navigate,menuSize} from './career-reference.mjs';
import {sessionView} from '../web/new-game.js';
import createRacer from '../web/build/rnr.js';

const read=path=>new Uint8Array(readFileSync(new URL('../'+path,import.meta.url)));
const wasm=read('.local/build/rnr.wasm'), title=read('.cache/title.scsnap');
const messages=[];
globalThis.self=globalThis;
globalThis.postMessage=msg=>messages.push(structuredClone(msg));
await import('../web/engine.js');
async function send(type,payload={},expectError=false) {
  messages.length=0;
  await self.onmessage({data:{...payload,type}});
  const error=messages.find(m=>m.type==='error'||m.type==='restoreFailed');
  if(expectError) assert.equal(error?.type,'restoreFailed','expected a recoverable error');
  else assert.equal(error,undefined,error?.message);
  return name=>messages.find(m=>m.type===name);
}
const loaded=await send('load',{wasm,title,engine:'recovery'});
assert.equal(loaded('frame').frame,1045);
assert.ok(loaded('ready'));

// Recreate the old file + JS sidecar shape. P3 already owns a car and
// upgrades, while P4 joined late and left a purchase awaiting confirmation.
const c=newCareer();
Object.assign(c,{nativeCount:3,turn:0,phase:0});
Object.assign(c.drivers[0],{hero:5,model:2,paint:6,cash:37000,wins:1,races:2,
  points:4,total:17,levels:[1,2,0,1,3,4,5],last:{rank:0,prize:10000,points:4,bonus:5000}});
const ram=new Uint8Array(0x20000);
beginRound(c,4,ram);
assert.ok(navigate(c,1,0x8000));
assert.ok(navigate(c,1,0x8000));
assert.equal(c.menus[1].message,'Confirm $18,000?');
const bank=new Uint8Array(menuSize);
bank[0]=3;
bank[3]=73;
const legacy={seats:4,career:c,bytes:title,choice:0,bank,speed:75,circuit:2};
const migrated=await send('restore',legacy);
assert.equal(migrated('restoredSeats').seats,4);
const expected=migrated('career').career;
assert.deepEqual(expected.drivers,c.drivers);
assert.deepEqual(expected.menus,c.menus);
assert.equal(migrated('restored').speed,75);
assert.equal(migrated('restored').circuit,2);
const display=migrated('frame').pixels;
const saved=(await send('save'))('saved');
assert.deepEqual(Object.keys(saved).sort(),['bytes','pixels','seats','series','type','version']);
assert.equal(saved.version,2);
assert.equal(saved.seats,4);
await send('reset');
await send('mods',{circuit:0,speed:110,jetSkips:6});
const jets=(await send('save'))('saved');
const refused=(await send('mods',{circuit:1,speed:75,jetSkips:7}))('modsFailed');
assert.equal(refused.jetSkips,6);
assert.equal(refused.speed,110);
await send('mods',{circuit:0,speed:100});
assert.equal((await send('restore',jets))('restored').jetSkips,6);
const restored=await send('restore',saved);
assert.equal(restored('restored').jetSkips,0);
assert.deepEqual(restored('frame').pixels,display);
assert.deepEqual(restored('career').career,expected);
assert.equal(restored('restored').speed,75);
assert.equal(restored('restored').circuit,2);
const bad=structuredClone(saved);
bad.bytes[bad.bytes.length-4]^=1;
await send('restore',bad,true);
await send('restore',{...saved,seats:3},true);
await send('restore',{...saved,version:99},true);
await send('restore',{...legacy,seats:2,speed:999},true);
await send('restore',{...legacy,bank:bank.slice(1)},true);
await send('restore',{...legacy,bank:new Uint8Array(menuSize+1)},true);
await send('restore',{...legacy,seats:2,bytes:title.slice(0,128)},true);
const invalid=structuredClone(legacy);
invalid.career.menus[1].choice=99;
await send('restore',invalid,true);
const after=(await send('save'))('saved');
assert.deepEqual(after.bytes,saved.bytes,'failed load changed the valid save');

// A second module can use that same slot. Held confirmation is ignored
// until a neutral sample, then exactly one purchase consumes the money.
const m=await createRacer({wasmBinary:wasm});
assert.ok(m._rnr_boot());
assert.ok(m._rnr_independent(1));
const view=sessionView(m);
const size=m._rnr_state_size(), p=m._malloc(size);
assert.equal(saved.bytes.length,size);
m.HEAPU8.set(saved.bytes,p);
assert.equal(m._rnr_play_resume(p,size,4),1);
assert.equal(m.HEAPU8[m._rnr_menu()+3],73);
assert.deepEqual(view.career(),expected);
const input=buttons=>{
  m._rnr_play_input(0,0,0,buttons);
  return m._rnr_play_local();
};
assert.equal(input(0x8000),0);
assert.equal(input(0),0);
assert.equal(input(0x8000),2);
assert.equal(view.career().drivers[1].cash,2000);
assert.equal(input(0x8000),0);
assert.equal(view.career().drivers[1].cash,2000);
assert.equal(view.career().menus[1].page,'garage');
m._free(p);
console.log('PASS legacy 4P shop, v2 worker round trip, second module, input gating and invalid saves');
