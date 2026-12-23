// Drive Skyline with two pads. Buy the Pocket Rocket for P1 and give P2
// a green Fleet hatch on a different chassis. No writes to the race state.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {familyEngine} from '../web/engine.js';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {designs,familyVehicles} from '../web/motorsport.js';
import {firstSeries,SERIES} from '../web/track-data.js';
import {createRaceViews} from '../web/race-views.js';
import {createLightCommands} from '../web/race-light.js';
import {hatchbackPose} from '../web/coachwork.js';
import {libraryView} from '../web/library.js';
import {dealerPalettes} from '../web/showroom.js';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=file=>readFileSync(new URL('../.local/build/'+file,import.meta.url));
const library=read('game.rnrlib'),paints=dealerPalettes(libraryView(library));
const idle=[0,0,0,0],gas=0x8000,jet=0x40,right=0x100;
const rules={...original(),vehicles:familyVehicles(),circuit:SERIES,series:firstSeries(),
  fleet:{cars:[{...designs[3],color:3}],seats:[0,1,0,0]}};

function grid(game){
  atCount(game,2);
  let previous,age;
  for(let t=0;t<8000 && !game.racing();t++){
    const {mode,turn,phase,choice}=game.status,key=[mode,turn,phase,choice].join('/');
    if(previous!==key){previous=key;age=0;}
    const pad=idle.slice();
    if(mode===12 && age%100===70)pad[0]=gas;
    if(mode===6 && turn===0 && [70,75,80].includes(age))pad[0]=right;
    if([6,10,24].includes(mode) && age===140)pad[turn]=gas;
    game.advance(pad,pad,true,-1,true);
    age++;
  }
  assert.ok(game.racing());
}

async function boot(local){
  if(!local)return prepare(await loadFamilyModule(),library,rules);
  const {default:create}=await import('../web/build/native/rnr.js');
  const m=await create({wasmBinary:read('native/rnr.wasm')});
  const game=familyEngine(m,m._rnr_boot(),rules);
  game.bootTitle();
  return game;
}

const lighting=createLightCommands();
function inspect(draw,local,id,pitch,name,grounded){
  const {views:[view],cameras:[pixels]}=draw.render(1<<id,{wide:true,hd:true,effectMap:local,light:3},[]);
  const hd=new Uint32Array(pixels);
  const basic=new Uint32Array(draw.render(1<<id,{wide:true,hd:false},[]).cameras[0]);
  const car=view.cars.find(c=>c.car===id);
  const commands=lighting(view,{effects:'low'});
  const visibleShadows=view.cars.filter(c=>c.clearance>=0 &&
    (view.packed?view.tiles.includes(65534-c.car):view.owners.includes(c.car+1)));
  assert.equal(commands.length,4+visibleShadows.length*6,name+' one shadow per visible car');
  if(grounded)assert.equal(car.clearance,0,name+' elevated road contact');
  if(name==='restored')assert.ok(car.clearance>0,name+' airborne car');
  if(car.clearance>=0){
    const at=4+6*visibleShadows.indexOf(car);
    assert.equal(commands[at],14,name+' soft shadow');
    assert.ok(Math.abs(commands[at+2]-car.y-33-1.12*car.clearance)<.001,name+' projection');
  }
  assert.equal(car.model,id?3:5);
  assert.equal(car.frame,-1,'Stock art would cover the hatch');
  const paint=id?5:4;
  assert.deepEqual(car.hatch,{heading:car.heading,pitch,paint,colors:paints[paint]},name+' HD pose');
  const sprite=hatchbackPose(paints,paint,car.heading,1,pitch);
  const flat=hatchbackPose(paints,paint,car.heading);
  let visible=0,changed=0;
  for(let i=0;i<sprite.length;i++){
    const k=(car.y+Math.floor(i/48))*view.width+car.x+i%48;
    // Only compare pixels that survived overlaps with higher-priority objects.
    if(view.packed?view.tiles[k]!==65534-id:view.owners[k]!==id+1)continue;
    assert.equal(hd[k],sprite[i],name+' HD pixel '+i);
    assert.equal(basic[k],sprite[i],name+' standard pixel '+i);
    visible++;
    if(hd[k]!==flat[i])changed++;
  }
  assert.ok(visible>400,name+' missing car');
  if(pitch)assert.ok(changed>100,name+' looks flat');
  if(process.argv.includes('--frames')&&!local){
    const dir=new URL('../.cache/rocket-test/',import.meta.url);
    mkdirSync(dir,{recursive:true});
    writeFileSync(new URL(name+'.rgba',dir),Buffer.from(pixels));
    console.log(name,view.width,view.height,car.x,car.y,car.heading,pitch);
  }
}

async function test(local){
  const game=await boot(local),m=game.module;
  try{
    grid(game);
    const draw=createRaceViews(m,paints);
    const race=()=>m.HEAPU8.subarray(m._rnr_race_ram());
    for(let t=0;t<240 && !race()[0xbeb];t++)game.advance(idle,idle,true,-1,true);
    assert.ok(race()[0xbeb]);
    const route=raceRoute(race());
    // On these two opposing diagonals, the stock race pose indices span
    // 24..21 (rising), 9 (level) and 20..17 (descending).
    for(const jets of [true,false]){
      const seen=[[],[]],expected=jets?[4,3,2,1,0,-1,-2,-3,-4,0]:[2,1,0,-1,-2,-3,-4,0];
      for(let t=0;t<(jets?90:360);t++){
        const pads=jets?(t?idle:[jet,jet,0,0]):racePads(race(),route);
        game.advance(pads,jets?pads:idle,true,-1,true);
        const r=race();
        for(const [id,poses] of seen.entries()){
          const frame=r[0xb37+id];
          if(poses.length===expected.length || (!poses.length && frame<13))continue;
          const pitch=frame<13?0:frame>20?frame-20:frame-21;
          if(poses.at(-1)===pitch)continue;
          assert.equal(pitch,expected[poses.length]);
          assert.ok(jets?r[0xc7a+id]===12:[3,4].includes(r[0xc7a+id]));
          const landing=poses.length===expected.length-1;
          const airborne=!landing && (jets || poses.length>0);
          assert.equal(!!r[0xc7e+id],airborne);
          if(!jets && !poses.length)assert.ok(r[0xa4b+id]>0,'Expected grounded ramp');
          const name=(jets?'jets':'ramp')+'-p'+(id+1)+'-'+poses.length;
          inspect(draw,local,id,pitch,name,!airborne);
          poses.push(pitch);
        }
        if(jets && t===15)game.save(18);
        if(jets && t===30){
          const hash=game.hash();
          game.restore(18);
          inspect(draw,local,0,4,'restored');
          for(let n=0;n<15;n++)game.advance(idle,idle,true,-1,true);
          assert.equal(game.hash(),hash,'Mid-jump replay diverged');
        }
      }
      for(const poses of seen)assert.deepEqual(poses,expected);
    }
    console.log('PASS',local?'local':'Family','Pocket Rocket and Fleet hatch, jets, ramp, landings and replay');
  }finally{game.dispose();}
}
await test(false);
if(!process.argv.includes('--family'))await test(true);
