// Requires both native browser builds. Every sale and repair is reached
// through controller input, including the damage and repair course below.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createFamily from '../.local/family/rnr.js';
import createLocal from '../web/build/native/rnr.js';
import {prepare,atCount} from '../web/family/game.js';
import {raceInput} from '../web/family/benchmark.js';
import {original} from '../web/family/rules.js';
import {familyEngine} from '../web/engine.js';
import {SERIES,FIRST_TRACK} from '../web/track-data.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';
import {createEditorModel,toRules} from '../web/family/editor-model.js';
import {createRaceViews} from '../web/race-views.js';
import {familyVehicles,fleetBytes,validateFleet,minigun,dynamite,grapplingHook,gearNames} from '../web/motorsport.js';
import {minigunIcon} from '../web/minigun.js';
import {dynamiteIcon} from '../web/dynamite.js';
import {hookIcon} from '../web/hook.js';
import {installMotorsport,pose} from '../web/coachwork.js';
import {libraryView} from '../web/library.js';
import {dealerPalettes} from '../web/showroom.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const library=read('.local/build/game.rnrlib');
const paints=dealerPalettes(libraryView(library));
const gas=0x8000, left=0x200, right=0x100, down=0x400, up=0x800;
const fleet={seats:[1,2,3,4],cars:[
  {name:'Swift',body:0,color:1,stats:[48,173,189,5,35,5],gains:[5,15,11,2,8,7],equipment:[4,0,6]},
  {name:'Beacon',body:1,color:2,stats:[35,146,204,4,38,7],gains:[4,19,13,2,9,5],equipment:[3,5,7]},
  {name:'Nova',body:2,color:3,stats:[37,185,191,6,46,4],gains:[5,14,10,2,11,5],equipment:[4,2,6]},
  {name:'Comet',body:1,color:5,stats:[38,204,165,4,48,6],gains:[6,20,14,3,12,6],equipment:[3,0,7]}
]};
const bytes=fleetBytes(fleet);
const idle=[0,0,0,0];
const readRam=m=>m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);

function registry(m) {
  const p=m._malloc(201);
  assert.ok(p);
  function set(b) {
    m.HEAPU8.set(b,p);
    return m._rnr_fleet(p,b.length);
  }
  const stock=m._rnr_state_hash();
  assert.equal(set(bytes),1);
  const hash=m._rnr_state_hash();
  assert.notEqual(hash,stock);
  assert.equal(m._rnr_fleet(0xffffffff,bytes.length),0);
  assert.equal(set(bytes.slice(0,-1)),0);
  for(const [i,n] of [[0,1],[4,0],[4,9],[5,5],[8,5],[9,27],[10,209],[11,127],[12,9],[13,65],
    [14,7],[15,21],[16,15],[17,4],[18,13],[19,0],[20,6],[21,gearNames.length],[22,0],[23,8]]){
    const invalid=bytes.slice();
    invalid[i]=n;
    assert.equal(set(invalid),0,'Invalid RNF1 field '+i);
    assert.equal(m._rnr_state_hash(),hash,'Failed import changed installed cars');
  }
  const n=m._rnr_state_size(), state=m._malloc(n);
  assert.ok(state && m._rnr_state_write(state,n));
  assert.equal(m._rnr_fleet(0,0),1);
  assert.equal(m._rnr_state_hash(),stock);
  assert.equal(m._rnr_state_read(state,n),0);
  assert.equal(set(fleetBytes({...fleet,seats:[0,2,3,4]})),1);
  assert.equal(m._rnr_state_read(state,n),0);
  assert.equal(set(bytes),1);
  m.HEAPU8.fill(0,p,p+bytes.length);
  assert.equal(m._rnr_state_read(state,n),1);
  installMotorsport(m,{fleet});
  assert.equal(m._rnr_state_hash(),hash,'Appearance changed gameplay state');
  const models=familyVehicles();
  const dealer=fleetBytes(null,models.slice(0,5));
  assert.equal(dealer.length,69);
  assert.equal(set(dealer),1);
  const edited=m._rnr_state_hash();
  assert.notEqual(edited,stock);
  assert.notEqual(edited,hash);
  assert.equal(m._rnr_state_read(state,n),0);
  // Reject bad seat IDs, sockets, mixed armor inheritance, caps and colors
  // even in the last model. Failed registrations leave every row intact.
  for(const [i,value] of [[5,1],[9,5],[10,3],[11,gearNames.length],[14,2],[15,13],[16,0],[17,8],[19,255],[20,4],[66,8],[67,0]]){
    const bad=dealer.slice();
    bad[i]=value;
    assert.equal(set(bad),0,'Invalid RNF2 field '+i);
    assert.equal(m._rnr_state_hash(),edited);
  }
  const rally=fleetBytes(null,models);
  assert.equal(rally.length,81);
  assert.equal(set(rally),1);
  const withHatch=m._rnr_state_hash();
  assert.notEqual(withHatch,edited);
  // Bad header, duplicated or unknown gear, descending armor, illegal cap or palette.
  for(const [i,value] of [[3,50],[69,rally[70]],[69,gearNames.length],[73,1],[76,0],[79,255],[80,4]]){
    const bad=rally.slice();
    bad[i]=value;
    assert.equal(set(bad),0,'Invalid RNF3 field '+i);
    assert.equal(m._rnr_state_hash(),withHatch);
  }
  assert.equal(set(dealer),1);
  assert.equal(m._rnr_state_hash(),edited,'RNF2 did not clear the extra dealer offer');
  const full=fleetBytes({...fleet,cars:[...fleet.cars,...fleet.cars.map(c=>({...c,name:c.name+' II'}))]},models);
  assert.equal(full.length,201);
  assert.equal(set(full.slice(0,-1)),0);
  assert.equal(set(full),1);
  assert.notEqual(m._rnr_state_hash(),edited);
  assert.equal(m._rnr_fleet(0,0),1);
  assert.equal(m._rnr_state_hash(),stock);
  installMotorsport(m,{fleet});
  assert.equal(m._rnr_state_hash(),hash);
  m._free(p);
  m._free(state);
}

function inspectArt(draw,seats,activeFleet) {
  const normal=draw.render(15,{wide:true,hd:false},[]);
  const {views,cameras}=draw.render(15,{wide:true,hd:true},[]);
  assert.equal(views.length,seats);
  for(const view of views){
    const id=view.car;
    const car=view.cars.find(c=>c.car===id);
    assert.equal(car.frame,-1,'Stock art would cover custom body');
    const sprite=pose(activeFleet.cars[id],car.heading,1,paints);
    const hd=new Uint32Array(cameras[id]),basic=new Uint32Array(normal.cameras[id]);
    let painted=0;
    for(let i=0;i<sprite.length;i++)if(sprite[i]){
      const k=(car.y+Math.floor(i/48))*view.width+car.x+i%48;
      if(view.owners[k]===id+1 && hd[k]===sprite[i] && basic[k]===sprite[i])painted++;
    }
    // Some of the body can be obscured by the grid labels and other cars.
    assert.ok(painted>300,'Missing pixels for car '+id);
    for(const [item,icon] of [[minigun,minigunIcon],[dynamite,dynamiteIcon],[grapplingHook,hookIcon]]){
      const slot=view.hud.equipment.indexOf(item);
      if(slot<0)continue;
      const x=88+(view.width-256)/2+32*slot;
      icon.pixels.forEach((color,i)=>{
        if(!color)return;
        const k=(8+(i>>4))*view.width+x+(i&15);
        assert.equal(hd[k],color,'HD '+gearNames[item]+' icon');
        assert.equal(basic[k],color,'Standard '+gearNames[item]+' icon');
      });
    }
    for(const opponent of view.cars.filter(c=>c.car>=seats))
      assert.ok(opponent.frame>=0,'Unexpected custom body on a computer opponent');
  }
  return views;
}

function inspect(m,seats,upgraded=false,activeFleet=fleet) {
  const r=readRam(m);
  assert.equal(m._rnr_render_count(),seats);
  const players=at=>Array.from(r.subarray(at,at+seats));
  assert.deepEqual(players(0x29c),[0,1,3,2].slice(0,seats));
  const expected=[[48,35,37,39],[189,162,185,204],[189,204,191,165],[5,4,7,4],[35,46,54,56],[5,7,4,6]];
  if(upgraded)[2,5,3,1,4,2].forEach((gain,i)=>expected[i][2]+=gain);
  for(const [i,at] of [0xee5,0xee9,0xed7,0xedb,0xeed,0xedf].entries())
    assert.deepEqual(players(at),expected[i].slice(0,seats),'Grid stat '+at.toString(16));
  const views=inspectArt(createRaceViews(m),seats,activeFleet);
  for(const {car,hud} of views) {
    const [front,rear,boost]=activeFleet.cars[car].equipment;
    assert.deepEqual(hud.equipment,[front,boost,rear]);
    const charges=upgraded && car===2 ? 2:1;
    assert.deepEqual(hud.charges,hud.equipment.map(id=>id===minigun?6*charges:charges));
    assert.equal(hud.hp,expected[5][car]);
    assert.equal(hud.maxHp,hud.hp);
  }
  assert.deepEqual(players(0xdf2),[3,2,2,3].slice(0,seats));
}

const series={v:1,name:'Fleet test',rounds:[{track:FIRST_TRACK,laps:3,world:1}],
  tracks:[{name:'Pit lane',route:[1,2,3,4,5,6,7,15,23,31,39,47,55,63,62,61,60,59,58,57,56,48,40,32,24,16,8,0],
    hills:[],hazards:[],pickups:[{cell:23,kind:'damage'},{cell:31,kind:'repair'}]}]};

function repair(m,step) {
  const view=()=>m.HEAPU8.subarray(m._rnr_race_ram(),m._rnr_race_ram()+0x20000);
  const route=raceRoute(view()),history=[view()[0xedf]];
  for(let t=0;t<900 && history.length<3;t++){
    step([racePads(view(),route)[0],0,0,0]);
    const hp=view()[0xedf];
    if(hp!==history.at(-1))history.push(hp);
  }
  assert.deepEqual(history,[5,3,5],'Damaged car did not repair to Fleet armor');
}

function grid(game,seats,step) {
  if(seats===1){
    step([0x1000,0,0,0]);
    step(idle);
  }else atCount(game,seats);
  let previous,started,shop=false;
  for(let tick=0;tick<8000 && !game.racing();tick++){
    const {mode,turn,phase,choice}=game.status;
    const key=[mode,turn,phase,choice].join('/');
    if(key!==previous){previous=key;started=tick;}
    const age=tick-started, pad=[0,0,0,0];
    if(mode===12 && age%100===70)pad[0]=gas;
    if(mode===24 && turn===2 && age===70)pad[2]=right;
    if(mode===6 && turn===3 && age===70)pad[3]=left;
    if(mode===10 && age===74 && turn===2)pad[turn]=shop?left:right;
    if(mode===4 && turn===2){
      // Buy one of each tier with P3's wallet, including the new loadout.
      shop=true;
      pad[turn]=[down,gas,right,gas,right,gas,right,gas,up,gas,up,gas,left,gas,left,gas][(age-80)/20]||0;
    }
    if([6,10,24].includes(mode) && age===140)pad[turn]=gas;
    step(pad);
  }
  assert.equal(shop,seats>2);
  assert.ok(game.racing() && game.module._rnr_race_active(),'Missing native grid');
}

async function local(seats) {
  const m=await createLocal({wasmBinary:read('.local/build/native/rnr.wasm')});
  const base=m._rnr_boot();
  assert.ok(base);
  registry(m);
  const game=familyEngine(m,base,{...original(),fleet,...(seats===2?{circuit:SERIES,series}:{})});
  game.bootTitle();
  function step(pads){
    m._rnr_play_input(...pads);
    const flags=m._rnr_play_local();
    assert.ok(flags>0 && flags&1);
    assert.ok(m._rnr_read_audio());
  }
  grid(game,seats,step);
  inspect(m,seats);
  if(seats===2){
    const n=m._rnr_state_size(),p=m._malloc(n);
    assert.ok(p && m._rnr_state_write(p,n));
    repair(m,step);
    assert.ok(m._rnr_play_resume(p,n,2));
    inspect(m,seats);
    m._free(p);
  }
  game.dispose();
  console.log('PASS local fleet, stock drivers,',seats,'seat(s)');
}

async function family(seats,hooks=false) {
  const m=await createFamily({wasmBinary:read('.local/family/rnr.wasm')});
  const model=createEditorModel(library);
  const rules=toRules(model,{...model.original,startingCash:220000});
  const active=validateFleet(fleet),hatch=seats===4;
  if(hatch){
    Object.assign(active.cars[2],{body:3,color:2,equipment:[8,6,7]});
    rules.vehicles=familyVehicles();
  }else active.cars[2].equipment=[dynamite,0,6]; // Same price, independent counters.
  if(hooks){
    // X, B and Y on different seats. P3 borrows the oil counter and
    // must receive exactly one hook per upgrade, without doubling it.
    active.cars[0].equipment=[grapplingHook,2,7];
    active.cars[1].equipment=[minigun,dynamite,grapplingHook];
    active.cars[2].equipment=[minigun,grapplingHook,7];
    active.cars[3].equipment=[7,2,grapplingHook];
  }
  const game=prepare(m,library,{...rules,fleet:active});
  const step=pads=>game.advance(pads,pads,true,-1,true);
  grid(game,seats,step);
  for(let i=0;i<25;i++)step(idle);
  assert.deepEqual(game.career.drivers[0].levels,Array(7).fill(1));
  const kit=hatch?14000+(hooks?20000:24000)+6000:20000+20000+24000;
  assert.equal(game.career.drivers[0].cash,220000-18000-40000-30000-24000-20000-kit);
  inspect(m,seats,true,active);
  game.save(18);
  if(hatch){
    // P3 taps for one frame between physics updates. A second press
    // stays down for half a second, then releases without firing again.
    const gun=[0,0,0x4000,0],draw=createRaceViews(m);
    const ammo=()=>draw.render(4,{wide:true,hd:true},[]).views[0].hud.charges[0];
    for(let t=0;t<150;t++)step(idle);
    if(hooks){
      // A simultaneous one-frame tap from each player must debit only
      // the hook, including P3's hook on the oil counter.
      game.save(19);
      step([0x4000,0x40,0x80,0x40]);
      for(let t=0;t<4;t++)step(idle);
      for(const {car,hud} of draw.render(15,{wide:true,hd:true},[]).views){
        const stock=car===2?2:1;
        assert.deepEqual(hud.charges,hud.equipment.map(id=>
          id===grapplingHook?stock-1:id===minigun?6*stock:stock),'Hook charge for P'+(car+1));
      }
      game.restore(19);
    }
    game.advance(gun,gun,true,-1,true);
    for(let t=0;t<32;t++)step(idle);
    assert.equal(ammo(),11,'A short tap should spend just one round');
    for(let t=0;t<30;t++)game.advance(gun,t?idle:gun,true,-1,true);
    assert.equal(ammo(),8,'Held fire must repeat without new button presses');
    for(let t=0;t<30;t++)step(idle);
    assert.equal(ammo(),8,'Shots continued after release');
    game.restore(18);
  }
  const drive=()=>{
    for(let f=0;f<300;f++){
      const pads=raceInput(f);
      if(hatch)pads[2]|=0x4000;
      step(pads);
    }
    if(hatch){
      const {views}=createRaceViews(m).render(4,{wide:true,hd:true},[]);
      assert.equal(views[0].hud.charges[0],0,'Full-auto fire did not drain the upgraded magazine');
    }
    return game.hash();
  };
  const hash=drive();
  game.restore(18);
  inspect(m,seats,true,active);
  assert.equal(drive(),hash,'Fleet rollback diverged');
  game.dispose();
  console.log('PASS family fleet,',seats,'seats, P3 purchases, real charges and rollback',hooks?'with hooks':'');
}

await local(1);
await local(2);
await family(3);
await family(4);
await family(4,true);
