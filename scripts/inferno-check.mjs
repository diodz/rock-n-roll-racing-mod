// Four human seats on Chem VI in the actual browser engine.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {familyEngine} from '../web/engine.js';
import {stockVehicles,inferno,fullWeaponDamage} from '../web/motorsport.js';
import {createRaceViews} from '../web/race-views.js';
import {loadFamilyModule} from './fixtures/family-module.mjs';

const library=readFileSync(new URL('../.local/build/game.rnrlib',import.meta.url));
const local=process.argv.includes('--local');
const m=local?await (await import('../web/build/native/rnr.js')).default({
  wasmBinary:readFileSync(new URL('../.local/build/native/rnr.wasm',import.meta.url))
}):await loadFamilyModule(false);
const rules={...original(),vehicles:stockVehicles(),weaponDamage:fullWeaponDamage().with(inferno,1)};
for(const car of rules.vehicles)car.equipment=[inferno,2,9];
const game=local?familyEngine(m,m._rnr_boot(),rules,null):prepare(m,library,rules);
if(local)game.bootTitle();
const idle=[0,0,0,0],gas=0x8000,fire=0x4000;
const race=()=>m.HEAPU8.subarray(m._rnr_race_ram());
const step=(pads=idle)=>game.advance(pads,pads,true,-1,true);
try{
  atCount(game,4);
  for(let i=0;i<8000 && !game.racing();i++){
    const pads=idle.slice();
    if(i%20===0)pads[game.status.turn]=gas;
    step(pads);
  }
  assert.ok(game.racing());
  const cameras=createRaceViews(m);
  const draw=(hd=false)=>cameras.render(15,{wide:true,hd,effectMap:hd},[]);
  for(let i=0;i<240 && !race()[0xbeb];i++)step();
  assert.ok(race()[0xbeb]);
  game.save(19);
  const pcm=[];
  game.setSound(({audio})=>pcm.push(Buffer.from(audio)));
  const sample=(trigger,frames)=>{
    pcm.length=0;
    for(let i=0;i<frames;i++)game.advance([trigger,0,0,0],idle,true,0);
    assert.ok(pcm.length);
    return Buffer.concat(pcm);
  };
  const quiet=sample(0,12),tail=sample(0,12);
  game.restore(19);
  assert.ok(!quiet.equals(sample(fire,12)),'Missing nozzle sound');
  game.save(18);
  const loop=sample(fire,12);
  game.restore(18);
  assert.ok(loop.equals(sample(fire,12)),'Nozzle audio changed after rewind');
  game.restore(19);
  sample(fire,12);
  const release=sample(0,12);
  assert.ok(release.subarray(-1024).equals(tail.subarray(-1024)),'Nozzle still playing after release');
  game.restore(19);
  const fuel=()=>[...race().slice(0xe95,0xe99)];
  assert.deepEqual(fuel(),[20,20,20,20]);
  for(let i=0;i<9;i++)step([fire,0,0,0]);
  assert.deepEqual(fuel(),[17,20,20,20]);
  game.save(18);
  const replay=()=>{
    for(let i=0;i<6;i++)step([fire,0,0,0]);
    const before=game.hash(),plain=draw(),hd=draw(true);
    assert.equal(game.hash(),before);
    assert.deepEqual(plain.cameras,hd.cameras);
    const colors=new Set([0xff2335fa,0xff126cff,0xff27caff,0xffc1ffff]);
    const pixels=new Uint32Array(plain.cameras[0]).subarray(342*40);
    if(process.argv.includes('--frames'))
      writeFileSync(new URL('../.local/build/inferno.rgba',import.meta.url),Buffer.from(plain.cameras[0]));
    assert.ok(pixels.filter(p=>colors.has(p)).length>200,'Missing spray');
    for(let i=0;i<9;i++)step();
    assert.deepEqual(fuel(),[15,20,20,20]);
    for(let i=0;i<54;i++)step([fire,0,0,0]);
    assert.deepEqual(fuel(),[0,20,20,20]);
    return game.hash();
  };
  const result=replay();
  game.restore(18);
  assert.equal(replay(),result);
  game.restore(19);
  // P1 drops oil just inside P2's firing arc. P2 taps once, then we
  // restore after both triggers have been released and the spray has gone.
  for(let i=0;i<72;i++)step([gas|(i===44?0x80:0),0,0,0]);
  assert.equal(race()[0xe99],1);
  const flames=image=>new Uint32Array(image).subarray(342*40).filter(p=>p===0xff126cff).length;
  assert.equal(flames(draw().cameras[1]),0);
  for(let i=0;i<3;i++)step([0,fire,0,0]);
  for(let i=0;i<60;i++)step();
  game.save(18);
  const checkPool=()=>{
    for(let i=0;i<3600;i++)step();
    const image=draw(true).cameras[1];
    assert.ok(flames(image)>15,'Slick went out');
    if(process.argv.includes('--frames'))
      writeFileSync(new URL('../.local/build/oil.rgba',import.meta.url),Buffer.from(image));
    return game.hash();
  };
  const lit=checkPool();
  game.restore(18);
  assert.equal(checkPool(),lit);
  game.restore(19);
  assert.equal(flames(draw().cameras[1]),0,'Future fire leaked into an earlier save');
  console.log('Inferno passed four-seat fuel, sound, rendering, persistent oil and rollback checks.');
}finally{game.dispose();}
