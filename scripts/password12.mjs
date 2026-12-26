// Exercise the password keyboard using only controller input. Known answers
// were recorded independently in the device's pre-12B build.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {installMotorsport} from '../web/coachwork.js';
import {libraryView} from '../web/library.js';
import {dealerPalettes} from '../web/showroom.js';
import {familyVehicles,fleetBytes,stockVehicles} from '../web/motorsport.js';
import {menuView} from '../web/new-game.js';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const m=await loadFamilyModule();
const library=read('build/game.rnrlib');
const game=prepare(m,library,original());
const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const a=0x80,start=0x1000,left=0x200,right=0x100,up=0x800,down=0x400;
const keys='BCDFGHJKLMNPQRSTVWXYZ0123456789!';
const code=slot=>Buffer.from(r.subarray(0x13dc+12*slot,0x13e8+12*slot)).toString();
const parked=m._rnr_instructions();
function tick(p1=0,p2=0,hold=false){
  const flags=hold?m._rnr_play_step(p1,p2,0,0,0,0,0,0,1):m._rnr_play_step(0,0,0,0,p1,p2,0,0,1);
  assert.ok(flags>0 && flags&1,m.UTF8ToString(m._rnr_error())||'Password stalled');
  const n=m._rnr_read_audio();
  assert.ok(n,'No audio');
  assert.equal(m._rnr_instructions(),parked,'Compatibility CPU advanced');
  return Buffer.from(m.HEAPU8.slice(m._rnr_pcm(),m._rnr_pcm()+4*n));
}
function tap(p1,p2=0){
  tick(p1,p2);
  tick();
}
function wait(test,n=200){
  while(!test() && n-->0)tick();
  assert.ok(test(),'Timed out, mode '+r[0x355]);
}
function picture(){
  const p=m._rnr_menu_pixels(0,0);
  assert.ok(p,'No password picture');
  return Buffer.from(m.HEAPU8.slice(p,p+4*256*224));
}
function enter(count){
  game.restore(16);
  tap(start);
  wait(()=>m._rnr_opening_active()===2);
  tap(down);
  tap(a);
  if(count===2)tap(down);
  tap(a);
  wait(()=>r[0x355]===8 && r[0x35f]===15);
  assert.equal(r[0xbff],count);
  assert.equal(code(0),'XGL0RS2VWS6M');
  if(count===2)assert.equal(code(1),'DL30RSYY0S6M');
}
function type(slot,text){
  const press=key=>tap(slot?0:key,slot?key:0);
  for(const ch of text){
    const target=keys.indexOf(ch);
    assert.ok(target>=0);
    const cell=r[0x2ce+2*slot];
    for(let i=0;i<((target-cell)&7);i++)press(right);
    for(let i=cell>>3;i<(target>>3);i++)press(down);
    for(let i=cell>>3;i>(target>>3);i--)press(up);
    assert.equal(r[0x2ce+2*slot],target);
    press(a);
  }
  assert.equal(code(slot),text);
}
function toEnd(slot){
  const press=key=>tap(slot?0:key,slot?key:0);
  const cell=r[0x2ce+2*slot];
  for(let i=cell%8;i<7;i++)press(right);
  for(let i=cell>>3;i<4;i++)press(down);
  assert.equal(r[0x2ce+2*slot],39);
}
function garage(){
  wait(()=>r[0x355]===10 && r[0x35f]===15,420);
  assert.ok(m._rnr_shop_active(),'Password missed the native garage');
}

function dealerKits(){
  // This Dirt Devil password has 4/5/3 units and $342,000. The code
  // stores levels by button. Changing the kit must leave it identical.
  enter(1);
  type(0,'X8W82S8W0C9Q');
  toEnd(0);
  game.save(18);
  function options(){
    tap(left);tap(a);
    wait(()=>m._rnr_options_active());
    return picture();
  }
  tap(a);garage();
  const reference=options(),models=stockVehicles();
  const prices=[20,14,20,20,20,24,24,6,14,20,20,20],labels=[5,3,4,2,1,0,7,6,8,9,10,11];
  const icons=[68,12,64,8,4,0,76,72,255,254,253,252],capacity=[5,6,4];
  const borrowed={8:[1,3,4],9:[0,5,6],10:[7,2,1]};
  const cash=()=>Number(Buffer.from(r.subarray(0xe06,0xe0a)).reverse().toString('hex'));
  function tiles(first){
    const {sprites}=menuView(m);
    return [0,1,2].map(n=>sprites[4*(first+n)+2]);
  }
  const p=m._malloc(fleetBytes(null,models).length);
  assert.ok(p);
  let tested=0;
  try{
    for(let i=0;i<prices.length;i++)for(let j=0;j<prices.length;j++)for(let k=0;k<prices.length;k++){
      const equipment=[i,j,k];
      if(new Set(equipment).size!==3)continue;
      assert.ok(m._rnr_fleet(0,0));
      game.restore(18);
      models[2]={...models[2],equipment,capacity};
      const bytes=fleetBytes(null,models);
      m.HEAPU8.set(bytes,p);
      assert.ok(m._rnr_fleet(p,bytes.length));
      tap(a);garage();
      assert.deepEqual(tiles(4),equipment.map(id=>id>=8?icons[id]:32+2*labels[id]));
      game.save(19);
      assert.ok(options().equals(reference),'Password changed for kit '+equipment);
      game.restore(19);
      tap(right);tap(a);
      wait(()=>r[0x355]===4 && m._rnr_shop_active());
      assert.deepEqual(tiles(18),equipment.map(id=>icons[id]));
      let wallet=342000;
      // Attempt to exceed each cap by one. The third button is in
      // the middle of the Dirt Devil's socket diagram.
      for(const [slot,...keys] of [[0,down,right],[2,right,right],[1,up]]){
        for(const key of keys)tap(key);
        const id=equipment[slot];
        const key=n=>borrowed[n]?.find(k=>!equipment.includes(k))??n;
        const counter=id===11?[0,1,2,3,4,5,6,7].find(k=>!equipment.map(key).includes(k)):key(id);
        assert.equal(r[0xe6f+4*counter],capacity[slot]-1);
        tap(a);tap(a);
        wallet-=1000*prices[id];
        assert.equal(cash(),wallet);
        assert.equal(r[0xe6f+4*counter],capacity[slot]);
      }
      tested++;
    }
    assert.equal(tested,1320);
    console.log('PASS all 1320 Dirt Devil kits, password levels, options, garage and parts icons, prices and limits');
  }finally{
    m._rnr_fleet(0,0);
    m._free(p);
  }
}

try{
  enter(1);
  const entry=picture();
  tap(0,right|a);
  assert.ok(picture().equals(entry),'P2 changed solo entry');
  for(let i=0;i<12;i++)tick(a,0,true);
  tick();
  assert.equal(r[0x2cd],1,'Held confirm repeated');
  assert.equal(code(0),'BGL0RS2VWS6M');
  tap(0x20);
  assert.equal(r[0x2cd],0);
  tap(0x10);
  assert.equal(r[0x2cd],1);
  tap(up);
  tap(left);
  const before=picture();
  game.save(18);
  const invalid=tick(a), after=picture(), hash=game.hash();
  assert.equal(r[0x2d8],0);
  assert.ok(!after.equals(before),'No invalid password warning');
  game.restore(18);
  assert.ok(picture().equals(before));
  assert.ok(tick(a).equals(invalid));
  assert.ok(picture().equals(after));
  assert.equal(game.hash(),hash);
  tick();
  tap(left);
  tap(a); // CLR restores the original code
  assert.equal(code(0),'XGL0RS2VWS6M');
  assert.equal(r[0x2cd],0);
  tap(right);
  tap(a);
  garage();
  assert.equal(r[0x2a0],3);
  assert.equal(r[0xe07],0x20);
  tap(a);
  wait(()=>m._rnr_race_active(),300);
  assert.equal(m._rnr_render_count(),1);
  assert.deepEqual([...r.slice(0x20c,0x210)],[17,24,25,26]);

  enter(2);
  type(1,'FLTYHGZ9YZ65');
  toEnd(1);
  tap(0,a);
  assert.equal(r[0x2dc],1);
  tap(0,left|a);
  assert.equal(code(1),'FLTYHGZ9YZ65');
  type(0,'X8W82S8W0C9Q');
  toEnd(0);
  game.save(19);
  tap(a);
  garage();
  const state=game.hash();
  assert.deepEqual([...r.slice(0x29c,0x29e)],[2,0]);
  assert.deepEqual([...r.slice(0x2a0,0x2a4)],[2,3,5,3]);
  assert.deepEqual([r[0x336],r[0x299],r[0x29a]],[1,0,0]);
  assert.deepEqual([...r.slice(0xe06,0xe0e)],[0,0x20,0x34,0,0,0x80,0x90,0]);
  assert.deepEqual([r[0xdf6],r[0xdfa],r[0xe02],r[0xdfe]],[2,3,1,0]);
  game.restore(19);
  tap(a);
  garage();
  assert.equal(game.hash(),state);
  tap(a);
  wait(()=>m._rnr_shop_active() && r[0x33c]===1 && r[0x35f]===15);
  tap(0,a);
  wait(()=>m._rnr_race_active(),300);
  assert.equal(m._rnr_render_count(),2);
  assert.deepEqual([...r.slice(0x20c,0x210)],[14,17,24,25]);
  assert.deepEqual([r[0xe95],r[0xe99],r[0xead]],[4,10,3]);
  assert.deepEqual([r[0xe96],r[0xe9a],r[0xeae]],[2,6,1]);

  enter(1);
  type(0,'B0B!F1TCH!!!');
  toEnd(0);
  tap(a);
  wait(()=>m._rnr_champion_active() && r[0x35f]===15);
  assert.equal(r[0x26f],6);
  assert.ok(picture().some(Boolean));
  console.log('PASS native password 1P/2P, keyboard, invalid, clear, equipment, cash, garage, grid, Hall of Heroes, replay and audio');
  dealerKits();

  // The same 4/5/3 upgrade fixture, with model 5 in the existing three
  // chassis bits. Original must reject it. A six-row dealer can restore it.
  enter(1);
  type(0,'X9C82S8WMC9Q');
  toEnd(0);
  tap(a);
  assert.equal(r[0x2d8],0);
  enter(1);
  installMotorsport(m,{vehicles:familyVehicles()},dealerPalettes(libraryView(library)));
  type(0,'X9C82S8WMC9Q');
  toEnd(0);
  tap(a);
  garage();
  assert.equal(r[0x2a0],5);
  assert.deepEqual([r[0xe33],r[0xe37],r[0xe3b]],[8,9,1]);
  assert.deepEqual([r[0xe73],r[0xe6f],r[0xe8b]],[4,5,3]);
  tap(a);
  wait(()=>m._rnr_race_active(),300);
  const live=m.HEAPU8.subarray(m._rnr_race_ram());
  assert.deepEqual([live[0xe95],live[0xe91],live[0xead]],[24,5,3]);
  console.log('PASS Family Pocket Rocket password restores Vulcan, Dynamite and Jump Jets and is excluded from Original');
}finally{
  game.dispose();
}
