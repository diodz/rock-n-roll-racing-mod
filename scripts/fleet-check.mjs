// Requires both browser builds. Every sale is made with controller input.
// The repair case temporarily substitutes one tile in a rollback snapshot.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createFamily from '../.local/family/rnr.js';
import createLocal from '../web/build/rnr.js';
import {prepare,atCount} from '../web/family/game.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';
import {createEditorModel,toRules} from '../web/family/editor-model.js';
import {createRaceViews} from '../web/race-views.js';
import {fleetBytes,validateFleet} from '../web/motorsport.js';
import {installMotorsport,pose} from '../web/coachwork.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const library=read('.local/build/game.rnrlib');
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
  const p=m._malloc(130);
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
    [14,7],[15,21],[16,15],[17,4],[18,13],[19,2],[20,1],[21,5],[22,0],[23,8]]){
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
  m._free(p);
  m._free(state);
}

function inspectArt(draw,seats) {
  const normal=draw.render(15,{wide:true,hd:false},[]);
  const {views,cameras}=draw.render(15,{wide:true,hd:true},[]);
  assert.equal(views.length,seats);
  for(const view of views){
    const id=view.car;
    const car=view.cars.find(c=>c.car===id);
    assert.equal(car.frame,-1,'Stock art would cover custom body');
    const sprite=pose(fleet.cars[id],car.heading);
    const hd=new Uint32Array(cameras[id]),basic=new Uint32Array(normal.cameras[id]);
    let painted=0;
    for(let i=0;i<sprite.length;i++)if(sprite[i]){
      const k=(car.y+Math.floor(i/48))*view.width+car.x+i%48;
      if(view.owners[k]===id+1 && hd[k]===sprite[i] && basic[k]===sprite[i])painted++;
    }
    // Some of the body can be obscured by the grid labels and other cars.
    assert.ok(painted>300,'Missing pixels for car '+id);
    for(const opponent of view.cars.filter(c=>c.car>=seats))
      assert.ok(opponent.frame>=0,'Unexpected custom body on a computer opponent');
  }
  return views;
}

function inspect(m,seats,upgraded=false) {
  const r=readRam(m);
  assert.equal(m._rnr_render_count(),seats);
  const players=at=>Array.from(r.subarray(at,at+seats));
  assert.deepEqual(players(0x29c),[0,1,3,2].slice(0,seats));
  const expected=[[48,35,37,39],[189,162,185,204],[189,204,191,165],[5,4,7,4],[35,46,54,56],[5,7,4,6]];
  if(upgraded)[2,5,3,1,4,2].forEach((gain,i)=>expected[i][2]+=gain);
  for(const [i,at] of [0xee5,0xee9,0xed7,0xedb,0xeed,0xedf].entries())
    assert.deepEqual(players(at),expected[i].slice(0,seats),'Grid stat '+at.toString(16));
  const views=inspectArt(createRaceViews(m),seats);
  for(const {car,hud} of views) {
    const [front,rear,boost]=fleet.cars[car].equipment;
    assert.deepEqual(hud.equipment,[front,boost,rear]);
    assert.deepEqual(hud.charges,Array(3).fill(upgraded && car===2 ? 2:1));
    assert.equal(hud.hp,expected[5][car]);
    assert.equal(hud.maxHp,hud.hp);
  }
  assert.deepEqual(players(0xdf2),[3,2,2,3].slice(0,seats));
}

function repair(m,step) {
  const ram=readRam(m),word=at=>ram[at]+(ram[at+1]<<8);
  const x=((word(0xdd)*2+480)&0xffff)>>3;
  const y=((word(0xef)+word(0xad9)-ram[0xa4b]+(word(0x32e)?0:56)+256)&0xffff)>>3;
  const block=word(0x10000+192*y+2*(x>>2));
  const tile=0x189c0+word(0x15dc0+block)+2*(x%4);
  assert.ok(tile>=0x189c0 && tile+1<ram.length);
  ram.set([0xfe,0x23],tile);
  ram[0xedf]=2;
  for(let i=0;i<90 && ram[0xedf]===2;i++)step(idle);
  assert.equal(ram[0xedf],5,'Fleet repair capacity');
}

async function local(seats) {
  const m=await createLocal({wasmBinary:read('.local/build/rnr.wasm')});
  assert.ok(m._rnr_boot());
  registry(m);
  function step([a,b]){
    assert.ok(m._rnr_step(a,b));
    m._rnr_read_audio();
  }
  for(let f=1;f<=(seats===1?3650:5190);f++) {
    const t=f&~1;
    step(seats===2?gridInput(f):[t===1200?0x1000:[1350,1500,1650,2040,2310,3090].includes(t)?gas:0,0]);
  }
  inspect(m,seats);
  if(seats===2){
    const n=m._rnr_state_size(),p=m._malloc(n);
    assert.ok(p && m._rnr_state_write(p,n));
    repair(m,step);
    assert.ok(m._rnr_play_resume(p,n,2));
    inspect(m,seats);
    m._free(p);
  }
  console.log('PASS local fleet, stock drivers,',seats,'seat(s)');
}

async function family(seats) {
  const m=await createFamily({wasmBinary:read('.local/family/rnr.wasm')});
  const model=createEditorModel(library);
  const rules=toRules(model,{...model.original,startingCash:220000});
  const game=prepare(m,library,{...rules,fleet:validateFleet(fleet)});
  atCount(game,seats);
  let previous,started,shop=false;
  const step=pads=>game.advance(pads,pads,true,-1,true);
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
  assert.ok(shop && game.racing());
  for(let i=0;i<25;i++)step(idle);
  assert.deepEqual(game.career.drivers[0].levels,Array(7).fill(1));
  assert.equal(game.career.drivers[0].cash,220000-18000-40000-30000-24000-20000-20000-20000-24000);
  inspect(m,seats,true);
  game.save(18);
  const drive=()=>{
    for(let f=0;f<300;f++)step(raceInput(f));
    return game.hash();
  };
  const hash=drive();
  game.restore(18);
  inspect(m,seats,true);
  assert.equal(drive(),hash,'Fleet rollback diverged');
  game.dispose();
  console.log('PASS family fleet,',seats,'seats, P3 purchases, real charges and rollback');
}

await local(1);
await local(2);
await family(3);
await family(4);
