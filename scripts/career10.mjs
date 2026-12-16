// A historical grid, a normal race finish and a new grid in the same
// controller journal. Keep both sides of the transition reproducible.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {atCount,catchUp,prepare} from '../web/family/game.js';
import {InputLog} from '../web/family/storage.js';
import {original} from '../web/family/rules.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const m=await loadCompatibilityModule();
const game=prepare(m,read('build/game.rnrlib'),{...original(),laps:[[1,2],[2,2]],tour:{mode:1,target:3}});
const history=new InputLog();
atCount(game,4,true);
m._rnr_independent(0);
m._rnr_native_menu(0);
m._rnr_native_shop(0);
m._rnr_native_results(0);
m._rnr_native_review(0);
let route,age=0,key,round=0,cutoff=0,frames=0,results=0,wasPodium=false;
const gas=0x8000;
for(let t=0;t<20000;t++){
  const {mode,phase,turn,choice,driving}=game.status;
  const next=[mode,phase,turn,choice].join('/');
  if(key!==next){key=next;age=0;}
  ++age;
  let pads=[0,0,0,0];
  if(driving){
    const ram=m.HEAPU8.subarray(m._rnr_race_ram(),m._rnr_race_ram()+0x20000);
    if(!route){
      round++;
      assert.ok(round<=2,'Unexpected extra round');
      route=raceRoute(ram);
      frames=0;
      if(round===2)game.save(18);
      assert.equal(round,results+1);
      console.log('Grid',round,'at tick',t);
    }
    assert.equal(!!m._rnr_race_active(),round>1);
    if(round===1 && ++frames===230){
      // Turn the engine on in the middle of an older race. This grid
      // has to finish with the old rules before the transition.
      cutoff=t;
      m._rnr_independent(1);
      m._rnr_native_menu(1);
      m._rnr_native_shop(1);
      m._rnr_native_results(1);
      m._rnr_native_review(1);
    }
    pads=racePads(ram,route);
  }else{
    route=null;
    if(mode===12 && age%100===70)pads[0]=gas;
    if(mode===24 && turn===2 && age===70)pads[2]=0x100;
    if(mode===6 && turn===3 && age===70)pads[3]=0x200;
    if([6,10,24].includes(mode) && age===140)pads[turn]=gas;
    if([14,18].includes(mode) && age%40===35)pads.fill(gas);
    if(mode===18 && !wasPodium)results++;
    wasPodium=mode===18;
    if(results===2 && mode===18 && game.status.results)break;
  }
  history.append(pads,pads);
  game.advance(pads,pads,true,t,true);
}
assert.ok(cutoff && round===2 && results===2,'Missing cross-engine podium');
const expected=game.hash(),drivers=game.career.drivers;
assert.deepEqual(drivers.map(d=>d.races),[2,2]);
game.restore(17);
assert.equal(await catchUp(game,history.rows,0,undefined,undefined,cutoff),history.ticks);
assert.equal(game.hash(),expected);
assert.deepEqual(game.career.drivers,drivers);
console.log('PASS migrated career through two races and cold replay',history.ticks,'ticks, legacy prefix',cutoff);

// Retire P4 and then P3 before the two original seats. P3 is placed
// third, so an accidental placement prize or podium streak is observable.
game.restore(18);
const standings=new Uint32Array(m.HEAPU8.buffer,m._rnr_tour_view(),28);
const idle=[0,0,0,0];
function press(seat,button){
  const input=idle.slice();
  if(button)input[seat]=button;
  game.advance(input,input,true,0,true);
}
for(let f=0;f<150;f++)press();
for(const i of [3,2,1,0]){
  press(i,0x1000);
  press(i,0x400);
  press(i,0x1000);
  press();
}
for(let f=0;f<90 && m._rnr_race_active();f++)press();
assert.ok(!m._rnr_race_active() && !game.status.results);
game.save(19);
function settle(){
  for(let f=0;f<400 && !game.status.results;f++)press();
  assert.ok(game.status.results);
  const [p3,p4]=game.career.drivers;
  assert.deepEqual([p3.last.rank,p3.last.points,p3.last.prize],[2,1,0]);
  assert.deepEqual([p4.last.rank,p4.last.points,p4.last.prize],[3,0,0]);
  assert.equal(standings[2],2);
  assert.equal(standings[17],0,'P3 podium streak survived retirement');
  assert.equal(standings[22],0,'P4 podium streak survived retirement');
  return game.hash();
}
const retired=settle();
game.restore(19);
assert.equal(settle(),retired,'Restored retirement changed the result');
game.dispose();
console.log('PASS four retirements, placement points, withheld prizes and restored podium');
