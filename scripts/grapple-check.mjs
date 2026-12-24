// Drive the real Family engine from player count to a four-way race. Optional
// --frames exports 342x224 RGBA cameras into the ignored local build directory.
// --reference DIR compares a mid-pull journal with the first hook release.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {atCount,catchUp,prepare} from '../web/family/game.js';
import {digest,original} from '../web/family/rules.js';
import {cornerBuild} from '../web/family/engine-pins.js';
import {InputLog,replayPrefixes} from '../web/family/storage.js';
import {stockVehicles,grapplingHook} from '../web/motorsport.js';
import {createRaceViews} from '../web/race-views.js';
import {loadFamilyModule} from './fixtures/family-module.mjs';

const {values:{reference,frames}}=parseArgs({options:{reference:{type:'string'},frames:{type:'boolean'}}});
const library=readFileSync(new URL('../.local/build/game.rnrlib',import.meta.url));
const m=await loadFamilyModule(false);
const rules={...original(),vehicles:stockVehicles()};
rules.vehicles[3].equipment=[grapplingHook,2,7];
const game=prepare(m,library,rules);
const idle=[0,0,0,0],gas=0x8000,fire=0x4000;
const race=()=>m.HEAPU8.subarray(m._rnr_race_ram());
const log=new InputLog();
const step=(pads=idle)=>{log.append(pads,pads);game.advance(pads,pads,true,-1,true);};
async function replay(g,end,hookTicks=0){
  g.restore(17);
  await catchUp(g,log.slice(0,end),0,undefined,undefined,0,0,0,0,0,0,hookTicks);
  return g.hash();
}
let cutoff,midPull,originalEnd;
try{
  atCount(game,4);
  for(let i=0;i<8000 && !game.racing();i++){
    const pads=idle.slice();
    if(i%20===0)pads[game.status.turn]=gas;
    step(pads);
  }
  assert.ok(game.racing());
  const cameras=createRaceViews(m);
  const draw=(hd=true,effectMap=false,mask=1)=>cameras.render(mask,{wide:true,hd,effectMap},[]);
  for(let i=0;i<240 && !race()[0xbeb];i++)step();
  assert.ok(race()[0xbeb]);
  // Drive the third seat into P1's lane on the Chem VI straight, then coast.
  function lineUp(duration){
    for(let i=0;i<180;i++){
      const heading=race()[0xc7a+2],aim=i<38?8:12;
      step([0,0,(i<duration?gas:0)|(heading===aim?0:heading>aim?0x100:0x200),0]);
    }
  }

  const hook=v=>v.sprites.find(s=>s.tile===249);
  const car=(v,id)=>v.cars.find(c=>c.car===id);
  const steel=0xfffff0b2,gold=0xff72f2ff;
  const count=(image,color)=>{
    // The HUD has its own copy of the icon, skip it.
    let n=0;
    for(const pixel of new Uint32Array(image).subarray(342*84))if(pixel===color)n++;
    return n;
  };
  function check(stage){
    const before=game.hash(),plain=draw(false,false,15),packed=draw(true,false,15),full=draw(true,true,15);
    const narrow=cameras.render(15,{wide:false,hd:false},[]);
    for(let i=0;i<4;i++){
      const image=plain.cameras[i],p=packed.views[i],f=full.views[i];
      assert.deepEqual(image,packed.cameras[i]);
      assert.deepEqual(image,full.cameras[i]);
      assert.ok(p.packed);
      // Clipping a cable at the 4:3 edge must not shift its braid.
      const pixels=new Uint32Array(image),classic=new Uint32Array(narrow.cameras[i]);
      for(let y=84;y<224;y++){
        const offset=y*p.width+(p.width-256)/2;
        assert.deepEqual(pixels.subarray(offset,offset+256),classic.subarray(256*y,256*y+256));
      }
      // Both Remastered map layouts must leave actual cable pixels alone.
      for(let k=p.width*84;k<pixels.length;k++){
        if(pixels[k]!==steel && pixels[k]!==gold)continue;
        assert.equal(p.tiles[k],65535);
        assert.equal(f.tiles[k],65535);
        assert.equal(f.owners[k],0);
        assert.equal(f.effects[k],65535);
      }
      if(stage==='impact'){
        assert.ok(!hook(p));
        assert.equal(count(image,steel)+count(image,gold),0);
      }else if(stage==='pull'){
        assert.ok(count(image,gold)>3,'No reeling cable on camera '+i);
      }
    }
    assert.equal(game.hash(),before,'Rendering changed the simulation');
    if(frames)
      writeFileSync(new URL('../.local/build/grapple-'+stage+'.rgba',import.meta.url),Buffer.from(plain.cameras[0]));
    return packed.views[0];
  }
  game.save(19);
  lineUp(69);
  const start=draw().views[0];
  assert.equal(start.hud.equipment[0],grapplingHook);
  assert.ok(start.hud.charges[0]);
  assert.ok(car(start,0).x-car(start,2).x>140);
  assert.ok(!car(draw(true,false,4).views[0],0),'Expected the shooter to start off camera');
  step([fire,0,0,0]);
  let flight,pull;
  for(let i=0;i<90;i++){
    const {views:[v],cameras:[image]}=draw();
    if(hook(v) && count(image,gold)>3){
      pull=check('pull');
      break;
    }
    if(!flight && hook(v) && count(image,steel)>30){
      flight=check('flight');
      assert.equal(v.hud.charges[0],start.hud.charges[0]-1);
    }
    step();
  }
  assert.ok(flight && pull,'Expected a visible flight and a latched hook');
  const target=car(pull,2);
  assert.equal(hook(pull).x,target.x+16);
  assert.equal(hook(pull).y,target.y+11);
  const hit=()=>{
    for(let i=0;i<120;i++){
      step();
      if(hook(draw().views[0]))continue;
      const impact=check('impact');
      assert.ok(impact.sprites.some(s=>s.slot===hook(pull).slot && s.tile===253),'Missing impact sparks');
      assert.ok(impact.left<pull.left,'Shooter did not surge forward');
      assert.ok(impact.left+car(impact,2).x>pull.left+target.x,'Target was not pulled backward');
      return [i,game.hash()];
    }
    assert.fail('The hook never released');
  };
  game.save(18);
  const latch=log.ticks;
  const result=hit();
  game.restore(18);
  assert.deepEqual(hit(),result,'A rollback during the pull changed the crash');

  // A shot from beyond both screens must stay visible on the firing side
  // while the head travels out of view, then reel in from both edges.
  game.restore(19);
  lineUp(120);
  const pair=()=>draw(true,false,5);
  const [shooter,victim]=pair().views;
  assert.ok(!car(shooter,2) && !car(victim,0));
  step([fire,0,0,0]);
  let crossed=false,latched=false,crashed=false;
  for(let i=0;i<150;i++){
    const {views:[a,b],cameras:[left,right]}=pair();
    if(!hook(a) && !hook(b) && count(left,steel)>100)crossed=true;
    if(!hook(a) && hook(b) && count(left,gold)>3 && count(right,gold)>3)latched=true;
    if(b.sprites.some(s=>s.tile===253)){
      assert.ok(a.left<shooter.left && b.left>victim.left);
      assert.ok(!hook(a) && !hook(b));
      crashed=true;
      break;
    }
    step();
  }
  assert.ok(crossed && latched && crashed,'Long-range shot failed to connect across cameras');

  // Branch from the same latch. Clear the other car in midair, without
  // a collision, then keep moving away even after the cable goes slack.
  game.restore(18);
  log.truncate(latch);
  step([0x40,0,0,0]);
  let passed=false;
  for(let i=0;i<72;i++){
    step();
    const v=draw().views[0],owner=car(v,0),other=car(v,2);
    if(owner.jump && hook(v))cutoff=log.ticks;
    if(!other || other.x<=owner.x)continue;
    assert.ok(!hook(v) && !v.sprites.some(s=>s.tile===253),'Hook stayed attached or crashed after a flyover');
    if(owner.jump && other.x-owner.x>60)passed=true;
  }
  assert.ok(cutoff && passed,'Jump Jets failed to carry the owner clear of the target');
  const airborne=game.hash();
  assert.equal(await replay(game,log.ticks),airborne,'Jump Jets replay diverged');
  console.log('PASS Family grapple flight, pull, crash, jet pass and replay across 4 cameras and both HD map layouts');

  if(reference){
    // The first hook release started in division B. Rebuild the old career
    // from player count before comparing its saved pull against the new one.
    m._rnr_legacy_divisions(1);
    m._rnr_legacy_prizes(1);
    atCount(game,4);
    const {hookTicks}=replayPrefixes(cornerBuild,cutoff,0,0,0,0,0,0,false,false,undefined,rules);
    originalEnd=await replay(game,log.ticks,log.ticks);
    midPull=await replay(game,cutoff,hookTicks);
    await catchUp(game,log.slice(cutoff),cutoff);
    const continued=game.hash();
    assert.notEqual(continued,originalEnd,'Historical physics remained active after recovery');
    assert.equal(await replay(game,log.ticks,hookTicks),continued,'Cold replay changed the resumed race');
  }
}finally{game.dispose();}

// The two modules share JS engine globals. Finish the new game first.
if(reference){
  const loader=pathToFileURL(resolve(reference,'rnr.js'));
  assert.equal(await digest(readFileSync(new URL('rnr.wasm',loader))),cornerBuild,'Expected the original hook engine');
  const old=prepare(await loadFamilyModule(false,loader),library,rules);
  try{
    atCount(old,4);
    assert.equal(await replay(old,cutoff),midPull,'Original mid-pull save failed to migrate');
    assert.equal(await replay(old,log.ticks),originalEnd,'Original hook replay diverged');
    console.log('PASS original pull physics through the saved boundary and current physics afterward');
  }finally{old.dispose();}
}
