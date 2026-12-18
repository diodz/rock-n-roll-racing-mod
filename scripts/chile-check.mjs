// Run after scripts/web.py build and family. The compatibility modules used
// by series-check predate this world. Test both current releases instead.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';
import createLocal from '../web/build/native/rnr.js';
import {boot} from '../web/family/game.js';
import {original,validateRules} from '../web/family/rules.js';
import {createRaceViews} from '../web/race-views.js';
import {chileSeries,installSeries,seriesBytes,SERIES,FIRST_TRACK} from '../web/track-data.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const cup=chileSeries();
const rules={...original(),circuit:SERIES,series:cup};
assert.deepEqual(validateRules(JSON.parse(JSON.stringify(rules))),rules);
assert.equal(cup.tracks.length,4);
assert.equal(new Set(cup.tracks.map(t=>t.route.join(','))).size,4);
assert.deepEqual(cup.rounds.map(r=>[r.track,r.world]),
  Array.from({length:4},(_,i)=>[FIRST_TRACK+i,10]));
const invalid=structuredClone(cup);
invalid.rounds[0].world=11;
assert.throws(()=>seriesBytes(invalid),/planet/);

async function run(family){
  const m=family?await loadFamilyModule():await createLocal({wasmBinary:read('build/native/rnr.wasm')});
  assert.ok(family?boot(m,read('build/game.rnrlib')):m._rnr_boot());
  m._rnr_native_race(1);
  assert.ok(m._rnr_independent(1) && m._rnr_native_flow(1) && m._rnr_native_opening(1));
  assert.ok(m._rnr_native_menu(1) && m._rnr_native_shop(1) && m._rnr_native_results(1) && m._rnr_native_review(1));
  installSeries(m,cup);
  const bytes=seriesBytes(cup),p=m._malloc(bytes.length);
  assert.ok(p);
  bytes[8]=11; // First round world, after the RNS1 header, track and laps.
  m.HEAPU8.set(bytes,p);
  assert.equal(m._rnr_series(p,bytes.length),0,'Engine accepted an unknown world');
  m._free(p);
  assert.ok(m._rnr_mods(SERIES,100,0),'Invalid replacement damaged the installed cup');

  const ram=Buffer.from(m.HEAPU8.buffer,m._rnr_career_ram(),0x20000);
  const views=createRaceViews(m),seats=family?2:1,confirm=0x8000;
  function tick(a=0,b=0){
    assert.ok(m._rnr_drivers(2,0,0));
    if(!m._rnr_step_replay(a,b))throw Error(m.UTF8ToString(m._rnr_error())||'Game stopped');
    assert.ok(m._rnr_read_audio());
  }
  function advanceTo(test,label){
    for(let i=0;i<3000 && !test();i++){
      const pad=i%31===9?confirm:0;
      tick(pad,pad);
    }
    assert.ok(test(),'Missing '+label);
  }

  for(let i=0;i<1044;i++)tick();
  tick(0x1000);
  advanceTo(()=>m._rnr_opening_active()===3,'player selection');
  if(seats===2){tick(0x400);tick();}
  tick(confirm);
  for(const [round,{track,laps}] of cup.rounds.entries()){
    const {name,route}=cup.tracks[round];
    advanceTo(()=>m._rnr_race_active(),name+' grid');
    assert.equal(m._rnr_series_round(),round);
    assert.equal(ram[0x1f42],route[0]);
    for(const [i,cell] of route.entries())assert.equal(ram[0xa99+cell],route[(i+1)%route.length]);
    for(const wide of [false,true]){
      views.reset();
      const frame=views.render(3,{wide,hd:wide},[]);
      assert.equal(frame.cameras.length,seats);
      for(const [i,camera] of frame.cameras.entries()){
        // Every Chilean landmark has a cream highlight outside the stock palette.
        assert.ok(new Uint32Array(camera).includes(0xffdffbff),
          name+' landmark missing on P'+(i+1)+(wide?' wide':' standard')+' grid');
      }
      if(wide)for(const view of frame.views)
        assert.deepEqual([view.planet,view.track,view.hud.laps],[3,track,laps]);
    }

    // The race ends once all humans finish. Wait for the computer drivers
    // first, then drive the remaining cars using only ordinary pad inputs.
    const live=()=>Buffer.from(m.HEAPU8.buffer,m._rnr_race_ram(),0x20000);
    const target=raceRoute(live());
    let pads=[0,0],ticks=0;
    for(;ticks<30000 && m._rnr_race_active();ticks++){
      if(ticks%3===0){
        const r=live();
        if(!r.subarray(0xef1+seats,0xef5).some(Boolean))pads=racePads(r,target);
      }
      tick(...pads);
    }
    assert.ok(!m._rnr_race_active() && m._rnr_results_active(),name+' failed to reach the podium');
    assert.deepEqual([...ram.subarray(0xef1,0xef5)],[0,0,0,0],name+' unfinished laps');
    assert.deepEqual([...ram.subarray(0xc41,0xc45)],Array(4).fill(15*laps),name+' missed checkpoints');
    console.log('PASS',family?'Family':'Local',name,laps,'laps per car, all four finished');
  }
  advanceTo(()=>!m._rnr_series_busy(),'last race settlement');
  assert.equal(m._rnr_series_round(),0,'Cup did not wrap after four races');
}

await run(false);
await run(true);
