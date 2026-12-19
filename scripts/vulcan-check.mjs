// Drive the actual menus, then compare live and replayed Pocket Rocket races.
// Include an edited car with both new weapons. Add --frames for raw RGBA
// captures in the ignored local build directory.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {familyEngine} from '../web/engine.js';
import {atCount,prepare} from '../web/family/game.js';
import {createEditorModel,familyRules} from '../web/family/editor-model.js';
import {original,rulePack} from '../web/family/rules.js';
import {defaultWeaponDamage,dynamite as dynamiteId,minigun,gearNames,stockVehicles} from '../web/motorsport.js';
import {createRaceViews} from '../web/race-views.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=read('build/game.rnrlib'),editor=createEditorModel(library);
const idle=[0,0,0,0],gas=0x8000,fire=0x4000,left=0x200,right=0x100,down=0x400,up=0x800;
const family=familyRules(editor,original(),0);
async function boot(target,rules){
  const local=target==='local';
  const {default:create}=await import(local?'../web/build/native/rnr.js':'../.local/'+target+'/rnr.js');
  const m=await create({wasmBinary:read((local?'build/native':target)+'/rnr.wasm')});
  if(!local)return prepare(m,library,rules);
  const base=m._rnr_boot(),pack=rulePack(rules);
  assert.ok(base);
  if(pack){
    const p=m._malloc(pack.length);
    assert.ok(p);
    m.HEAPU8.set(pack,p);
    assert.ok(m._rnr_assets(p,pack.length));
    m._free(p);
  }
  const game=familyEngine(m,base,rules,pack);
  game.bootTitle();
  return game;
}

function capture(name,data){
  if(process.argv.includes('--frames'))writeFileSync(new URL('../.local/build/vulcan-'+name+'.rgba',import.meta.url),Buffer.from(data));
}
// Keep the car still inside its own blast radius. Hold the button across
// the entire fuse, save halfway through and replay the impact sample for sample.
function checkDynamite(game,owner,race,view,damage){
  const pads=idle.slice(),pcm=[];
  pads[owner]=fire;
  game.setSound(({audio})=>pcm.push(Buffer.from(audio)));
  const hold=()=>game.advance(pads,idle,true,0);
  const item=tile=>view().sprites.find(sprite=>sprite.tile===tile);
  const hp=()=>race()[0xedf+owner];
  const stock=()=>race()[0xe91+owner];
  game.advance(pads,pads,true,0);
  for(let i=0;i<2 && stock()===2;i++)hold();
  assert.equal(stock(),1);
  const drop=item(250);
  assert.ok(drop,'Missing burning fuse');
  for(let i=0;i<60;i++)hold();
  assert.equal(stock(),1,'Holding must not plant more sticks');
  assert.deepEqual(item(250),drop,'Stick moved before the blast');
  view('fuse');
  game.save(18);
  function blast(){
    pcm.length=0;
    for(let i=0;i<59;i++)hold();
    assert.equal(hp(),5);
    assert.ok(item(250));
    hold();
    assert.equal(hp(),5-damage,'Expected one '+damage+' HP blast on frame 120');
    assert.equal(stock(),1);
    assert.ok(race()[0xc7e+owner],'No lift from explosion');
    const hit=item(251);
    assert.equal(hit?.slot,drop.slot);
    assert.ok(!item(250));
    view('blast');
    for(let i=0;i<18;i++){
      if(i===9)view('shockwave');
      hold();
    }
    assert.ok(!item(251));
    assert.equal(hp(),5-damage,'Animation hit twice');
    assert.ok(pcm.length);
    return [game.hash(),createHash('sha256').update(Buffer.concat(pcm)).digest('hex')];
  }
  const expected=blast();
  game.restore(18);
  assert.deepEqual(blast(),expected,'Mid-fuse rollback changed the blast or sound');
}

// From a standing start, P3 drives through P1's line of fire. A half hit
// carries over to the second bullet, even across a checkpoint in between.
function checkBullets(game,step,race,damage){
  game.save(19);
  const targetHp=()=>race()[0xedf+2];
  assert.equal(targetHp(),6);
  const tap=()=>{
    step([0x80,0,0,0]); // B, because the test hatch has Dynamite on X.
    for(let i=0;i<14;i++)step();
  };
  for(let i=0;i<19;i++)step();
  tap();
  assert.equal(targetHp(),6-Math.floor(damage));
  game.save(18);
  tap();
  assert.equal(targetHp(),6-2*damage);
  const expected=game.hash();
  game.restore(18);
  tap();
  assert.equal(game.hash(),expected,'Lost half damage when restoring between bullets');
  game.restore(19);
}

async function test(target,seats,dynamite=false,weaponDamage){
  const rules=structuredClone(family);
  if(weaponDamage)rules.weaponDamage=weaponDamage;
  if(dynamite)rules.vehicles[5].equipment=[9,8,7];
  const game=await boot(target,rules),m=game.module;
  const ram=addr=>m.HEAPU8.subarray(addr,addr+0x20000);
  const r=ram(m._rnr_career_ram());
  function step(buttons=idle,presses=buttons){game.advance(buttons,presses,true,-1,true);}
  function picture(name){
    const p=m._rnr_menu_pixels(0,0);
    assert.ok(p,'No '+name+' picture');
    capture(name,m.HEAPU8.slice(p,p+256*224*4));
  }
  try{
    atCount(game,seats);
    const owner=seats===4?3:0;
    let key,age=0,visited=false;
    for(let t=0;t<8500 && !game.racing();t++){
      const {mode,turn,phase,choice}=game.status;
      const next=[mode,turn,phase,choice].join('/');
      if(next!==key){key=next;age=0;}
      const pads=idle.slice();
      if(mode===12 && age%100===70)pads[0]=gas;
      if(mode===24 && turn===2 && age===70)pads[turn]=right;
      if(mode===6 && turn===owner){
        if(age===65)picture('lineup');
        if([70,75,100,105,110].includes(age))pads[turn]=right;
        if([80,85,90].includes(age))pads[turn]=left;
        if(age===95)assert.deepEqual([...r.slice(0xdf2,0xdf5)],[4,3,2]);
        if(age===130){
          assert.equal(r[0xdf2+r[0x2c8]],5,'Missing extra dealer car');
          picture('dealer');
          game.save(18);
          game.restore(18);
        }
      }
      if(mode===10 && turn===owner && age===72){
        picture('garage');
        if(!visited)pads[turn]=right;
        else pads[turn]=left;
      }
      if(mode===4 && turn===owner){
        visited=true;
        assert.equal(r[0xdf5],5);
        // Follow the socket diagram to the first weapon, buy one upgrade, exit.
        pads[turn]=[down,down,right,gas,left,up,up,gas][(age-80)/12]||0;
        if(age===112)picture('parts');
        if(age===121){
          const wallet=0xe06+4*Math.min(1,owner);
          assert.deepEqual([...r.slice(wallet,wallet+4)],[0,dynamite?0x20:0x80,1,0],'Car and equipment cost');
        }
      }
      if([6,10,24].includes(mode) && age===140)pads[turn]=gas;
      step(pads);
      age++;
    }
    assert.ok(visited && game.racing(),'Race setup failed '+JSON.stringify(game.status));
    const race=()=>ram(m._rnr_race_ram());
    const cameras=createRaceViews(m);
    function view(name){
      const {views,cameras:images}=cameras.render(1<<owner,{wide:true,hd:true},[]);
      if(name)capture(name,images[0]);
      if(name==='tracer'){
        const pixels=new Uint32Array(images[0]);
        assert.ok(pixels.includes(0xff29d5ff) && pixels.includes(0xff1956fe),'Missing gold and orange tracer pixels');
      }
      return views[0];
    }
    const {hud,cars}=view('grid');
    assert.equal(race()[0xdf2+owner],5);
    assert.equal(cars.find(c=>c.car===owner)?.frame,-1);
    assert.deepEqual(hud.equipment,dynamite?[9,7,8]:[8,7,9]);
    assert.deepEqual(hud.charges,dynamite?[2,1,6]:[12,1,1]);
    assert.equal(hud.maxHp,5);
    for(let i=0;i<240 && !race()[0xbeb];i++)step();
    assert.ok(race()[0xbeb]);
    if(dynamite){
      if(seats===2){
        const perBullet=weaponDamage?.[minigun]??0.5;
        checkBullets(game,step,race,perBullet);
        console.log('PASS',target,perBullet+' HP per bullet, half damage and replay');
      }
      const damage=weaponDamage?.[dynamiteId]??4;
      checkDynamite(game,owner,race,view,damage);
      console.log('PASS',target,seats+'P, player '+(owner+1),damage+' HP Dynamite, stationary fuse, frame 120 hit, lift, sound and replay');
      return;
    }
    const route=raceRoute(race());
    const rounds=()=>race()[0xe95+owner];
    function drive(button=0,press=0){
      const pads=racePads(race(),route),taps=idle.slice();
      pads[owner]|=button;
      taps[owner]=press;
      step(pads,taps);
    }
    drive(fire,fire);
    for(let i=0;i<20;i++)drive();
    assert.equal(rounds(),11,'A tap must use only one bullet');
    for(let i=0;i<25;i++)drive(fire,i?0:fire);
    const midway=rounds();
    assert.ok(midway>6 && midway<11,'Holding must keep firing');
    const fired=view('tracer');
    assert.ok(fired.sprites.some(s=>s.tile===252 || s.tile===253),'Missing tracer');
    game.save(18);
    function finish(){
      for(let i=0;i<100;i++)drive(fire);
      assert.equal(rounds(),0);
      const laps=race()[0xef1+owner];
      for(let t=0;t<3200 && race()[0xef1+owner]===laps;t++)drive();
      assert.equal(race()[0xef1+owner],laps-1,'Lap timeout');
      assert.equal(view().hud.charges[0],12,'Lost belt after lap refill');
      return game.hash();
    }
    const expected=finish();
    game.restore(18);
    assert.equal(rounds(),midway);
    assert.equal(finish(),expected,'Replaying mid-burst diverged');
    console.log('PASS',target,seats+'P, player '+(owner+1),'fourth bay, purchase, belt upgrade, HD, tap, burst, lap and rollback');
  }finally{game.dispose();}
}
// Start with the Original Marauder. Plasma needs no vehicle override.
// Put the other items on X to check that damage follows the weapon.
async function weapon(target,id,damage){
  const rules=original();
  if(id!==1){
    rules.vehicles=stockVehicles();
    rules.vehicles[3].equipment=[id,6,7];
  }
  if(damage!==defaultWeaponDamage[id]){
    rules.weaponDamage=[...defaultWeaponDamage];
    rules.weaponDamage[id]=damage;
  }
  const game=await boot(target,rules),m=game.module;
  const race=()=>m.HEAPU8.subarray(m._rnr_race_ram());
  const step=(pads=idle)=>game.advance(pads,pads,true,-1,true);
  try{
    atCount(game,2);
    for(let i=0;i<8000 && !game.racing();i++){
      const pads=idle.slice();
      if(i%20===0)pads[game.status.turn]=gas;
      step(pads);
    }
    assert.ok(game.racing());
    for(let i=0;i<240 && !race()[0xbeb];i++)step();
    assert.ok(race()[0xbeb]);
    assert.equal(race()[0xe33],id);
    // P1 runs over its own mine after the grace period, the rear weapons
    // catch P2 and P3 drives across P1's forward shots.
    const victim=id===0?0:(id===2||id===5?1:2);
    assert.equal(race()[0xedf+victim],6);
    if(id===2){
      // Delay P2's start so it reaches the slick at speed.
      const route=raceRoute(race());
      for(let i=0;i<90;i++){
        const pads=racePads(race(),route);
        if(i<18)pads[1]=0;
        if(i>=66 && i<69)pads[0]|=fire;
        step(pads);
      }
    }else{
      for(let i=0;i<(id===0?81:24);i++)step(i===19?[fire,0,0,0]:idle);
      assert.ok(race()[0xc7e+victim],gearNames[id]+' should lift the target');
    }
    assert.equal(race()[0xedf+victim],6-damage,gearNames[id]+' damage');
    console.log('PASS',target,gearNames[id],damage+' HP');
  }finally{game.dispose();}
}
async function versus(target){
  const game=await boot(target,family),m=game.module;
  const r=m.HEAPU8.subarray(m._rnr_career_ram());
  function step(key=0){
    const taps=[key,0,0,0];
    game.advance(taps,taps,true,-1,true);
  }
  function tap(key){step(key);step();}
  function wait(test){
    for(let t=0;t<1200 && !test();t++)step();
    assert.ok(test(),'Versus timeout, mode '+r[0x355]);
  }
  const visit=mode=>wait(()=>r[0x355]===mode && r[0x35f]===15);
  try{
    tap(0x1000);
    wait(()=>m._rnr_opening_active()===2);
    tap(up);tap(gas);tap(gas);
    wait(()=>m._rnr_opening_active()===4);
    tap(up);tap(gas);
    visit(24);tap(gas);
    visit(6);tap(right);tap(right);tap(gas);
    visit(10);tap(right);tap(gas);
    visit(4);
    assert.equal(r[0xdf5],5);
    game.save(18);
    game.restore(18);
    tap(gas);
    visit(10);tap(gas);
    wait(()=>m._rnr_race_active());
    const {hud}=createRaceViews(m).render(1,{wide:true,hd:false},[]).views[0];
    assert.deepEqual(hud.equipment,[8,7,9]);
    assert.deepEqual(hud.charges,[42,7,7]);
    assert.equal(hud.hp,10);
    console.log('PASS',target,'Versus Pocket Rocket, full armor and 42 rounds');
  }finally{game.dispose();}
}

for(const target of ['family','local']){
  if(process.argv.includes('--family') && target!=='family')continue;
  await weapon(target,1,2); // Unmodified Original preset.
  // Each custom value differs from its stock counterpart. Include a
  // zero-damage Missile that should still knock its target into the air.
  for(const [id,damage] of [5,4,1,0,2,3].entries())await weapon(target,id,damage);
  for(const damage of [0,3]){
    const custom=[...defaultWeaponDamage];
    custom[dynamiteId]=damage;
    custom[minigun]=1.5;
    await test(target,2,true,custom);
  }
  for(const seats of [2,4]){
    await test(target,seats);
    await test(target,seats,true);
  }
  await versus(target);
}
