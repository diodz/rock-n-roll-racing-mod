// Exercise the real private game and worker without a server, browser, or user saves.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createRacer from '../web/build/rnr.js';

const wasm=readFileSync(new URL('../.local/build/rnr.wasm',import.meta.url));
const m=await createRacer({wasmBinary:wasm});
const ok=v=>assert(v,m.UTF8ToString(m._rnr_error()));
ok(m._rnr_boot());
const memory=()=>m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
function save() {
  ok(m._rnr_save());
  return m.FS.readFile('/race.scsnap');
}
function play(from,to,two=false,branch=null) {
  for(let f=from;f<=to;f++) {
    const t=f&~1;
    const next=two?[1350,1500,1650,2040,2900,4280]:[1350,1500,1650,2040,2310,3090];
    const a=branch ? (branch[t]||0) :
      t===1200 ? 0x1000 : two && t===1450 ? 0x400 : next.includes(t) ? 0x8000 : 0;
    ok(m._rnr_step(a,two && [2600,3500,4670].includes(t) ? 0x8000 : 0));
    m._rnr_read_audio();
  }
}
const messages={};
globalThis.self=globalThis;
globalThis.postMessage=(event,transfer=[])=>{
  messages[event.type]=structuredClone(event,{transfer});
};
await import('../web/engine.js');
async function send(type,data={}) {
  delete messages.frame;
  await self.onmessage({data:{type,...data}});
  assert(!messages.error,messages.error?.message);
  return messages.frame;
}
const graphics=(wide,hd)=>send('graphics',{wide,hd,effects:'high'});
const restore=(bytes=save())=>send('restore',{bytes,circuit:0,speed:100});
function menu(frame,background,...ids) {
  assert.equal(frame.pixels.byteLength,256*224*4);
  assert(!frame.cameras && !frame.wide);
  assert.equal(frame.scene.background,background);
  assert.deepEqual(frame.scene.art.map(a=>a.id),ids);
  for(const art of frame.scene.art) {
    assert.equal(art.mask.length,art.width*art.height);
    assert(art.mask.includes(1) && art.mask.every(v=>v===0 || v===1));
    if(!art.id.startsWith('part-')) assert(art.mask.includes(0));
  }
}
async function race(count) {
  const standard=await graphics(false,true);
  const wide=await graphics(true,true);
  assert(!standard.wide && wide.wide);
  assert.equal(wide.cameras.length,count);
  for(let i=0;i<count;i++) {
    const view=wide.views[i], narrow=standard.views[i];
    assert.equal(view.car,i);
    assert.equal(view.hud.player,i);
    assert.equal(view.hud.seats,count);
    assert.equal(view.hud.equipment.length,3);
    assert(view.hud.maxHp>=view.hud.hp);
    assert.equal(view.left,narrow.left-43);
    assert.equal(view.top,narrow.top);
    assert.deepEqual([view.width,view.height],[342,224]);
    const {owners,tiles,effects}=view;
    assert(owners instanceof Uint8Array && tiles instanceof Uint16Array && effects instanceof Uint16Array);
    assert.equal(tiles.length,342*224);
    assert.equal(owners.length,tiles.length);
    assert.equal(effects.length,tiles.length);
    assert(owners.includes(i+1) && tiles.some(v=>v!==65535));
    for(let n=0;n<owners.length;n++) {
      if(!owners[n]) continue;
      assert.equal(tiles[n],65535,'Terrain would cover a car.');
      assert.equal(effects[n],65535,'An effect would cover a car.');
      const car=view.cars.find(c=>c.car===owners[n]-1);
      assert(car && car.frame>=0 && car.frame<230);
      const x=n%342-car.x, y=Math.floor(n/342)-car.y;
      assert(x>=0 && y>=0 && x<48 && y<48);
    }
    const a=new Uint32Array(standard.cameras[i]), b=new Uint32Array(wide.cameras[i]);
    // Above row 84 the map and health indicators are anchored at the edges.
    for(let y=84;y<224;y++) assert.deepEqual(a.subarray(y*256,y*256+256),
      b.subarray(y*342+43,y*342+299),'Wide center changed.');
  }
  const basic=await graphics(true,false);
  assert.equal(basic.views[0].tiles,undefined);
  assert.deepEqual(basic.cameras,wide.cameras);
  const original=await graphics(false,false);
  assert(!original.wide && !original.views);
  if(count<=2) assert(original.pixels && !original.cameras);
  else assert.deepEqual(original.cameras,standard.cameras);
  console.log(count+'P camera count, center, HUD, coverage, transfers and fallback OK');
}

play(1,1044);
const title=save();
await send('load',{wasm,title,engine:'recovery'});
assert(messages.ready);
menu(await graphics(true,true),'scene-7b');
play(1045,3450);
assert.equal(m._rnr_render_count(),1);
assert.equal(m._rnr_race_ram(),0,'Rendering must not enable multiplayer inputs.');
ok(m._rnr_vram()); ok(m._rnr_colors()); ok(m._rnr_look_ahead(0));
await restore();
await race(1);
m.FS.writeFile('/race.scsnap',title);
ok(m._rnr_restore());
await graphics(true,true);
play(1045,1260,true);
menu(await restore(),undefined,'label-7d-0','label-7d-1','label-7d-2');
const main=save();
play(1261,1900,false,{1300:0x400,1350:0x8000,1500:0x8000,1650:0x8000});
menu(await restore(),'scene-64');
m.FS.writeFile('/race.scsnap',main);
ok(m._rnr_restore());
play(1261,1410,true);
const countMenu=await send('restore',{bytes:save(),circuit:0,speed:100,choice:3});
assert.deepEqual(countMenu.scene.count,{choice:3,locked:false});
await send('lock',{locked:true});
assert.deepEqual((await graphics(false,true)).scene.count,{choice:2,locked:true});
await send('lock',{locked:false});
await graphics(true,true);
play(1411,1560,true);
menu(await restore(),undefined,'label-7e-0','label-7e-1','label-7e-2');
play(1561,1940,true);
menu(await restore(),'scene-32','hero-0');
play(1941,2820,true);
const dealer=await restore();
menu(dealer,'scene-1a','tiles-1c','frame-182','frame-145','frame-092');
assert.deepEqual(dealer.scene.art.slice(1).map(a=>a.flip),[true,true,true]);
play(2821,3970,true);
const garage=save();
menu(await restore(garage),'scene-3b','hero-0','hero-7');
play(3971,4300,true,{4000:0x100,4110:0x8000});
menu(await restore(),'scene-2e','car-3','part-23','part-2b','part-27','part-2f','part-37','part-38','part-3a');
m.FS.writeFile('/race.scsnap',garage);
ok(m._rnr_restore());
play(3971,4310,true,{4000:0x200,4110:0x8000});
menu(await restore(),'scene-63');
m.FS.writeFile('/race.scsnap',garage);
ok(m._rnr_restore());
memory()[0x31c]=1; // Select the VS garage branch in this private replay.
play(3971,4520,true,{4000:0x100,4060:0x100,4110:0x8000});
menu(await restore(),'scene-33','hero-7');
m.FS.writeFile('/race.scsnap',garage);
ok(m._rnr_restore());
play(3971,5000,true);
assert.equal(m._rnr_render_count(),2);
assert.deepEqual([0,1,2,3].map(i=>m._rnr_render_pose(i)),[144,99,144,99]);
const r=memory(), original=r[0x355];
r[0x355]=0x20;
assert.equal(m._rnr_render_count(),0);
assert(!((await restore()).cameras),'Paused game must retain the native menu.');
r[0x355]=original;
await restore();
for(let seats=2;seats<=4;seats++) {
  await send('drivers',{seats});
  await race(seats);
}
console.log('Native menu identifiers, art masks, paused refresh and race poses OK');
