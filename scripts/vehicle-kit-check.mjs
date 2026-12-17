// node scripts/vehicle-kit-check.mjs [--local | --family | --native-only]
// Purchase and fire equipment using controller inputs. Inspect the actual
// race view, including CPU cars, separately from the editable rules.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {familyEngine} from '../web/engine.js';
import {atCount,prepare} from '../web/family/game.js';
import {createEditorModel,familyRules,toRules} from '../web/family/editor-model.js';
import {original,rulePack} from '../web/family/rules.js';
import {designs,stockVehicles} from '../web/motorsport.js';
import {createRaceViews} from '../web/race-views.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=read('build/game.rnrlib'),editor=createEditorModel(library);
const idle=[0,0,0,0],gas=0x8000,fire=0x4000,left=0x200,right=0x100,down=0x400,up=0x800;
const family=familyRules(editor,original(),0);
const vehicles=stockVehicles();
Object.assign(vehicles[2],{equipment:[3,5,6],armor:[3,7,9,11],capacity:[2,1,3]});
// A human in the second seat keeps their own Fleet design. A CPU in
// the same defined fourth seat must still use its regular dealer model.
const fleet={cars:[designs[0]],seats:[0,1,0,1]};
const edited=toRules(editor,{...editor.original,startingCash:250000,difficulty:3},
  {...original(),vehicles,fleet});
const remapped=structuredClone(edited);
remapped.vehicles[2].equipment=[7,6,3];
remapped.fleet.cars[0].equipment=[2,7,3];
const spares=structuredClone(edited);
spares.vehicles[2].equipment=[7,3,6]; // P3 buys two Jets and three Nitro charges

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

function grid(game,seats,step){
  // On the Dirt Devil visit each socket once, attempting to buy one
  // more charge than allowed for every slot. The wallet covers each try.
  const upgrades=[down,gas,right,gas,gas,right,gas,right,gas,gas,gas,up,gas,up,gas,left,gas,left,gas];
  atCount(game,seats);
  let key,age=0,shop=false;
  for(let t=0;t<8000 && !game.racing();t++){
    const {mode,turn,phase,choice}=game.status;
    const next=[mode,turn,phase,choice].join('/');
    if(next!==key){key=next;age=0;}
    const pads=idle.slice();
    if(mode===12 && age%100===70)pads[0]=gas;
    if(mode===24 && turn===2 && age===70)pads[turn]=right;
    if(mode===6 && turn===3 && age===70)pads[turn]=left;
    if(mode===10 && turn===2 && age===74)pads[turn]=shop?left:right;
    if(mode===4 && turn===2){
      shop=true;
      pads[turn]=upgrades[(age-80)/20]||0;
    }
    if([6,10,24].includes(mode) && age===140)pads[turn]=gas;
    step(pads);
    age++;
  }
  assert.equal(shop,seats===4);
  assert.ok(game.racing() && game.module._rnr_race_active(),'Native grid timeout');
}

function inspect(game,r,seats,rules){
  const cars=rules.vehicles??stockVehicles();
  const {views}=createRaceViews(game.module).render(15,{wide:true,hd:false},[]);
  assert.equal(views.length,seats);
  assert.deepEqual([...r.slice(0xdf2,0xdf6)],[3,2,...(seats===4?[2,3]:[3,2])]);
  for(let i=0;i<4;i++){
    const design=i<seats && rules.fleet?.seats[i]?rules.fleet.cars[0]:null;
    const car=cars[r[0xdf2+i]],level=r[0xdfe+i];
    const hp=design?.stats[5]??car.armor?.[level]??(6+2*level);
    const [x,b,y]=(design??car).equipment;
    assert.equal(r[0xedf+i],hp,'Armor for car '+i);
    assert.ok(r[0xe3b+i]<8);
    assert.deepEqual([r[0xe33+i],r[0xe37+i],(r[0xe3b+i]+6)&7],[x,b,y],'Kit for car '+i);
    if(i>=seats){
      // With the difficulty override CPU cars on this grid receive four
      // uses per slot before the model limit. Rookie receives none.
      for(const [slot,id] of car.equipment.entries())
        assert.equal(r[0xe91+4*id+i],rules===edited||rules===remapped?Math.min(4,car.capacity[slot]):0,'CPU allowance');
      continue;
    }
    const hud=views.find(v=>v.car===i).hud;
    assert.deepEqual(hud.equipment,[x,y,b]);
    assert.deepEqual(hud.charges,i===2?[2,3,1]:[1,1,1]);
    assert.equal(hud.hp,hp);
    assert.equal(hud.maxHp,hp);
  }
  if(seats===4){
    const p3=game.career.drivers[0];
    assert.deepEqual(p3.levels,[1,1,1,1,1,0,2]);
    const [x,,y]=cars[2].equipment,price={3:20000,6:24000,7:6000};
    const equipmentBill=price[x]+2*price[y];
    assert.equal(p3.cash,250000-18000-40000-30000-24000-20000-equipmentBill);
  }
}

function controls(game){
  const step=pads=>game.advance(pads,pads,true,-1,true);
  function wait(done){
    for(let i=0;i<1200 && !done();i++)step(idle);
    assert.ok(done(),'Timed out at '+JSON.stringify(game.status));
  }
  function tap(key,i=0){
    const p=idle.slice();
    p[i]=key;
    step(p);
    step(idle);
  }
  return {step,wait,tap};
}

async function versus(target){
  const game=await boot(target,edited),m=game.module;
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const {wait,tap}=controls(game);
  function visit(mode){wait(()=>r[0x355]===mode && r[0x35f]===15);}
  try{
    tap(0x1000);
    wait(()=>m._rnr_opening_active()===2);
    tap(up);tap(gas);tap(gas);
    wait(()=>m._rnr_opening_active()===4);
    tap(up);tap(gas);
    visit(24);tap(gas);
    visit(6);tap(right);tap(gas);
    visit(10);tap(right);tap(gas);
    visit(4);
    assert.equal(r[0xdf5],2);
    game.save(18);
    game.restore(18);
    tap(gas);
    visit(10);tap(gas);
    wait(()=>m._rnr_race_active());
    const {hud}=createRaceViews(m).render(1,{wide:true,hd:false},[]).views[0];
    assert.deepEqual(hud.equipment,[3,6,5]);
    assert.deepEqual(hud.charges,[2,3,1]);
    assert.equal(hud.hp,11);
    assert.equal(hud.maxHp,11);
    console.log('PASS',target,'Versus equipment, charge limits and full armor');
  }finally{game.dispose();}
}

async function promotion(target,overrides,custom){
  // Retire P1 then P2. Only P2 earns the point to advance and the
  // purchased Dirt Devil must follow them into the first solo race.
  const rules=toRules(editor,{...editor.original,startingCash:250000,'points.multi.0':100},
    {...original(),...overrides});
  const game=await boot(target,rules),m=game.module;
  const {step,wait,tap}=controls(game);
  const p2=(...keys)=>keys.forEach(key=>tap(key,1));
  function garage(){
    wait(()=>m._rnr_shop_active() && game.status.mode===10);
    step(idle);
  }
  try{
    grid(game,2,step);
    for(let t=0;t<160;t++)step(idle);
    for(const i of [0,1]){
      tap(0x1000,i);tap(down,i);tap(0x1000,i);
    }
    wait(()=>game.status.results);
    for(let t=0;t<450;t++)step(idle);
    tap(gas);garage();
    tap(gas);garage();
    p2(right,gas);
    wait(()=>m._rnr_shop_active() && game.status.mode===4);
    p2(down,right,gas,left,up,gas);
    garage();
    p2(right,gas);
    wait(()=>m._rnr_review_active());
    p2(right,gas,left,gas);
    garage();
    game.save(18);
    game.restore(18);
    p2(gas);
    wait(()=>game.racing());
    const {hud,cars}=createRaceViews(m).render(1,{wide:true,hd:false},[]).views[0];
    assert.equal(hud.seats,1);
    assert.equal(hud.player,1);
    assert.equal(cars.find(c=>c.car===0).frame===-1,custom,'Incorrect solo body');
    const [x,b,y]=custom?overrides.fleet.cars[0].equipment:overrides.vehicles[2].equipment;
    assert.deepEqual(hud.equipment,[x,y,b]);
    assert.deepEqual(hud.charges,[2,1,1]);
    assert.equal(hud.hp,custom?4:3);
    assert.equal(hud.maxHp,hud.hp);
  }finally{game.dispose();}
}

async function test(target,rules,seats,id){
  const game=await boot(target,rules),m=game.module;
  try{
    const step=pads=>game.advance(pads,pads,true,-1,true);
    grid(game,seats,step);
    const view=()=>m.HEAPU8.subarray(m._rnr_race_ram(),m._rnr_race_ram()+0x20000);
    inspect(game,view(),seats,rules);
    for(let i=0;i<240 && !view()[0xbeb];i++)step(idle);
    assert.ok(view()[0xbeb],'Countdown timeout');
    const shooter=seats===4?2:1;
    const charge=0xe91+4*id+shooter;
    const before=view()[charge];
    assert.ok(before);
    const dual=[family,remapped,spares].includes(rules);
    const button=type=>[fire,0x80,0x40][rules.vehicles[2].equipment.indexOf(type)];
    const ammo=()=>[3,6,7].map(type=>view()[0xe91+4*type+shooter]);
    const stock=ammo();
    const timer=()=>view()[0xe5b+shooter];
    const airborne=()=>view()[0xc7e+shooter];
    const speed=()=>view()[0x48+shooter];
    const route=raceRoute(view());
    function drive(mask=0){
      const next=racePads(view(),route);
      next[shooter]|=mask;
      step(next);
    }
    function press(mask){
      drive(mask);
      for(let i=0;i<3;i++)drive();
    }
    game.save(18);
    if(rules===family){
      // Drive off the first crest without spending Jets, then boost.
      for(let i=0;i<900 && !airborne();i++)drive();
      assert.ok(airborne(),'No natural takeoff on the opening course');
      const takeoffSpeed=speed();
      press(button(6));
      assert.ok(timer() && airborne(),'Nitro did not engage after a ramp');
      assert.deepEqual(ammo(),[stock[0],stock[1]-1,stock[2]]);
      for(let i=0;i<3;i++)drive();
      assert.ok(airborne() && speed()>takeoffSpeed,'No airborne thrust after a ramp');
    }
    function fireAndDrive(order){
      const pads=idle.slice();
      pads[shooter]=dual?button(id):fire;
      step(pads);
      for(let t=0;t<6 && view()[charge]===before;t++)step(idle);
      const r=view();
      assert.equal(r[charge],before-1,'Wrong charge consumed');
      const tiles=Array.from({length:24},(_,i)=>r[0xf11+2*i] && r[0x11b1+2*i]);
      const frames=id===3?[64,66,68,70,72]:id===4?[108]:[74,76,78,96,98];
      assert.ok(tiles.some(t=>frames.includes(t)),'Missing projectile for equipment '+id);
      const laps=r[0xef1+shooter];
      if(dual){
        const [missiles,nitro,jets]=stock;
        const boost=button(6),jump=button(7);
        assert.deepEqual(ammo(),[missiles-1,nitro,jets]);
        if(order==='jets-first'){
          press(jump);
          assert.ok(airborne(),'Jump Jets must lift the car before pressing Nitro');
          assert.equal(timer(),0);
          assert.deepEqual(ammo(),[missiles-1,nitro,jets-1]);
          press(boost);
          assert.ok(timer(),'Nitro did not engage in midair');
        }else if(order==='together'){
          press(boost|jump);
        }else{
          press(boost);
          const remaining=timer();
          assert.ok(remaining,'Nitro did not engage');
          assert.equal(airborne(),0);
          assert.deepEqual(ammo(),[missiles-1,nitro-1,jets]);
          press(jump);
          assert.ok(timer()<remaining,'Jump restarted Nitro');
        }
        assert.ok(timer() && airborne(),'Nitro and Jump Jets did not overlap');
        assert.equal(view()[0xe91+4*2+shooter],0,'Oil still equipped');
        assert.deepEqual(ammo(),stock.map(n=>n-1));
        // Replay the same stretch of flight with and without a fresh press.
        // Both movement slots have spare charges on the upgraded P3 kit.
        const flight=()=>[airborne(),view()[0xa45+shooter],speed(),timer(),...ammo()];
        const launchSpeed=speed();
        game.save(19);
        if(rules===spares && order==='jets-first'){
          // Keep both buttons down through touchdown and Nitro expiry.
          let landed=false;
          for(let i=0;i<72;i++){
            drive(boost|jump);
            if(!airborne())landed=true;
          }
          assert.ok(landed,'No touchdown while holding both buttons');
          assert.equal(timer(),0,'Holding Nitro restarted it');
          assert.deepEqual(ammo(),stock.map(n=>n-1),'Held movement consumed a spare charge');
          game.restore(19);
        }
        press(0);
        assert.ok(airborne() && speed()>launchSpeed && speed()<=48,'No forward Nitro thrust in flight');
        const uninterrupted=flight();
        game.restore(19);
        press(boost|jump);
        assert.deepEqual(flight(),uninterrupted,'Midair press retriggered movement or spent another charge');
        const {hud}=createRaceViews(m).render(15,{wide:true,hd:false},[]).views.find(v=>v.car===shooter);
        assert.deepEqual(hud.charges,hud.equipment.map(type=>view()[0xe91+4*type+shooter]));
      }
      for(let t=0;t<3000 && view()[0xef1+shooter]===laps;t++)drive();
      assert.equal(view()[0xef1+shooter],laps-1,'First lap timeout');
      assert.equal(view()[charge],before,'Lap refill lost the purchased tier');
      if(dual)assert.deepEqual(ammo(),stock,'Missile, Nitro and Jets must all refill');
      return game.hash();
    }
    for(const order of dual?['jets-first','nitro-first','together']:['weapon']){
      game.restore(18);
      const hash=fireAndDrive(order);
      game.restore(18);
      assert.equal(view()[charge],before);
      if(dual)assert.deepEqual(ammo(),stock,'Rollback lost equipment charges');
      assert.equal(fireAndDrive(order),hash,'Dealer rollback diverged for '+order);
    }
    assert.equal(m._rnr_instructions(),0);
    const label=dual?'Nitro + Jets, both orders and simultaneous ('+rules.vehicles[2].equipment+')':
      rules===edited?'edited':'Original';
    console.log('PASS',target,label,seats+'P grid, HUD, firing, lap refill and rollback');
  }finally{game.dispose();}
}

const targets=process.argv.slice(2).map(s=>s.replace(/^--/,''));
for(const target of targets.length?targets:['family','local']){
  assert.ok(['family','native-only','local'].includes(target));
  await test(target,original(),2,1); // Plasma
  await test(target,family,2,3);     // Rogue
  await test(target,edited,2,4);     // Fleet Sundog
  await test(target,edited,4,3);     // P3 upgraded Rogue
  await test(target,remapped,4,3);   // P3 Jets and Rogue swapped, P2 Fleet oil on X
  await test(target,spares,4,3);     // P3 Jets and Nitro can both be pressed again in flight
  await versus(target);
  const p1={...fleet,seats:[1,0,0,0]};
  await promotion(target,{vehicles},false);
  await promotion(target,{vehicles,fleet:p1},false);
  await promotion(target,{vehicles,fleet},true);
  await promotion(target,{fleet:remapped.fleet},true);
  // Older RNF1 input histories always read the first seat's design in
  // solo races. Retain their original simulation and replay hashes.
  await promotion(target,{fleet:p1},true);
  console.log('PASS',target,'P2 solo promotion with dealer, mixed Fleet and legacy assignments');
}
