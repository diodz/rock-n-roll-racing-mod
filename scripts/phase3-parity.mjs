// Run after python scripts/family-release.py. The private ROM never leaves this process.
// Compare the previous browser worker and WebAssembly against the same live race.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {boot} from '../web/family/game.js';
import {packLibrary} from '../web/library.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';
import {createRaceViews,finishLine} from '../web/race-views.js';
import {createRaceViews as reference} from './race-views-reference.mjs';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const rom=read("rom/Rock n' Roll Racing (USA).sfc");
const m=await loadCompatibilityModule();
boot(m,packLibrary(rom));
m._rnr_native_race(1);
const native=createRaceViews(m),old=reference();
const settings=m._rnr_gameplay();
const armor=settings?m.HEAPU8.slice(settings+148,settings+152):rom.slice(0x213a,0x213e);
const hdWide={wide:true,hd:true,light:5};
function step([a,b,c,d],replay=false){
  assert.ok(m._rnr_drivers(4,c,d));
  assert.ok(replay?m._rnr_step_replay(a,b):m._rnr_step(a,b));
  assert.ok(m._rnr_read_audio());
}
assert.equal(native.render(15,hdWide,[]),undefined);
// Optional course coverage. Snapshot the final car confirmation, before
// the game reads the schedule, just as in assetlib/track-snapshots.mjs.
const size=m._rnr_state_size();
const checkpoint=process.argv.includes('--tracks')?m._malloc(size):0;
if(process.argv.includes('--tracks'))assert.ok(checkpoint);
for(let f=1;f<=5100;f++){
  step(gridInput(f),true);
  if(checkpoint && f===4669)assert.ok(m._rnr_state_write(checkpoint,size));
}
assert.equal(m._rnr_render_count(),4);

function baseline(mask,{wide,hd,light=1},extras){
  const mem=m._rnr_career_ram(),v=m._rnr_vram();
  const ram=m.HEAPU8.subarray(mem,mem+0x20000),video=m.HEAPU8.subarray(v,v+0x10000);
  const colors=new Uint16Array(m.HEAPU8.buffer,m._rnr_colors(),256);
  const cameras=[],views=wide||hd?[]:undefined;
  const poses=views?[0,1,2,3].map(i=>m._rnr_render_pose(i)):null;
  for(let i=0;i<4;i++){
    if(!(mask & (1<<i)))continue;
    const view=views?{}:undefined;
    cameras.push(old.driver(ram,video,colors,m._rnr_look_ahead(i),i,{
      count:4,pickup:m._rnr_event(6+i),poses,view,wide,hd,maxHp:armor[ram[0xdfe+i]]
    }));
    if(hd){
      if(light)for(const c of view.cars){
        const i=c.car;
        c.clearance=ram[0xc82+i] || ram[0xc35+i]===23 ? -1 : Math.max(0,ram[0xa45+i]-ram[0xa4b+i]);
      }
      const cell=ram[0x1f42],at=0x1b00+16*cell;
      view.finishLine=finishLine(cell,ram[at]&31,ram[at+3]);
      if(m._rnr_race_active?.() && ram[0xbeb])view.hud.rank=ram[0xc4d+i];
      const pickup=m._rnr_event(6+i);
      if(pickup)view.hud.pickup=pickup;
    }
    if(view)views.push(view);
    if(hd)extras.push(view.tiles.buffer,view.owners.buffer,view.effects.buffer);
  }
  return {cameras,views};
}

let compared=0;
function check(mask,options){
  const hash=m._rnr_state_hash(),extras=[];
  const prev=baseline(mask,options,[]),result=native.render(mask,options,extras);
  const next=structuredClone(result,{transfer:[...result.cameras,...extras]});
  assert.equal(next.cameras.length,prev.cameras.length);
  assert.equal(next.views?.length,prev.views?.length);
  assert.equal(m._rnr_camera_draw(4),0);
  assert.equal(m._rnr_state_hash(),hash,'Drawing must leave the simulation untouched');
  for(let i=0;i<next.cameras.length;i++){
    const where='frame '+m._rnr_frame()+' camera '+i+' mask '+mask;
    assert.ok(Buffer.from(next.cameras[i]).equals(Buffer.from(prev.cameras[i])),where+' pixels');
    compared++;
    if(!next.views)continue;
    const {visible,light,...view}=next.views[i];
    if(options.hd){
      assert.equal(visible.length,1024);
      assert.equal(visible.buffer,view.tiles.buffer);
      for(const t of view.tiles)if(t!==65535 && !visible[t&1023])assert.fail(where+' missing terrain '+t);
      if(options.light){
        assert.equal(light.buffer,visible.buffer);
        assert.equal(light[3],options.light);
        assert.equal((light.length-4)%6,0);
        assert.ok(light.every(Number.isFinite));
      }else assert.equal(light,undefined);
      for(const key of ['tiles','owners','effects']){
        const a=view[key],b=prev.views[i][key];
        assert.equal(a.constructor,b.constructor);
        assert.ok(Buffer.from(a.buffer,a.byteOffset,a.byteLength).equals(Buffer.from(b.buffer)),where+' '+key);
        delete view[key];
        delete prev.views[i][key];
      }
    }
    assert.deepEqual(view,prev.views[i],where);
  }
}
const cases=[[15,hdWide],[7,{wide:true,hd:false}],[10,{wide:false,hd:true,light:27}],
  [4,{wide:false,hd:false}],[15,{wide:true,hd:true,light:0}]];
for(let f=0;f<240;f++){
  step(raceInput(f));
  if(f===120){native.reset();old.reset();}
  if(f%6===0)check(...cases[f/6%cases.length]);
}
check(15,hdWide);
check(15,hdWide);
if(checkpoint){
  const seen=new Set();
  for(let planet=0;planet<6;planet++){
    const begin=rom[0x2a4+planet],count=rom[0x29e+planet];
    for(let race=0;race<count;race++){
      const track=rom[0x2aa+begin+race];
      if(seen.has(track))continue;
      assert.ok(m._rnr_state_read(checkpoint,size));
      const start=m._rnr_career_ram(),ram=m.HEAPU8.subarray(start,start+0x20000);
      ram.set([planet,1,race],0x299);
      ram[0x336]=2;
      ram[0x2ab]=rom[0xaf12+planet];
      let grid=0;
      for(let i=0;i<500 && grid<32;i++){
        step(gridInput(4670+i),true);
        if(ram[0x328]===1)grid++;
      }
      assert.equal(grid,32);
      assert.equal(ram[0x13bf],track);
      assert.equal(ram[0x299],planet);
      assert.equal(m._rnr_render_count(),4);
      native.reset();old.reset();
      check(15,hdWide);
      const before=m._rnr_native_frames();
      step(raceInput(0));
      assert.equal(m._rnr_native_frames(),before+1,'Classic fallback on track '+track);
      check(15,hdWide);
      seen.add(track);
    }
  }
  m._free(checkpoint);
  assert.equal(seen.size,36);
  console.log('Checked all 36 starting grids across six planets.');
}
console.log('Matched pixels, scene data and HD maps for '+compared+' views. Simulation hashes unchanged.');

if(process.argv.includes('--timing')){
  // Measure camera preparation and transferable buffer creation. Exclude GPU,
  // message delivery, audio and simulation. Alternate order to limit run bias.
  for(const mask of [7,15]){
    native.reset();old.reset();
    const samples={js:[],wasm:[]};
    for(let f=0;f<180;f++){
      step(raceInput(f));
      for(const name of f%2?['js','wasm']:['wasm','js']){
        const draw=name==='js'?baseline:native.render;
        const start=performance.now();
        const result=draw(mask,hdWide,[]);
        const ms=performance.now()-start;
        assert.equal(result.cameras.length,mask===7?3:4);
        if(f>=30)samples[name].push(ms);
      }
    }
    for(const [name,times] of Object.entries(samples)){
      times.sort((a,b)=>a-b);
      const pct=p=>times[Math.ceil(p*times.length)-1].toFixed(2);
      console.log((mask===7?3:4)+' views '+name+' median '+pct(.5)+' ms, p95 '+pct(.95)+' ms');
    }
  }
}
