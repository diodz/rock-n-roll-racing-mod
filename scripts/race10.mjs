// Local release check. Keep the library and all rollback slots in memory.
// Run 'node scripts/race10.mjs --all' to cover every layout and seat count.
// Optional --shard=i/n splits that sweep into disjoint, one-based groups.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {gridInput} from '../web/family/benchmark.js';
import {boot} from '../web/family/game.js';
import {libraryView} from '../web/library.js';
import {SERIES,FIRST_TRACK,exampleSeries,firstSeries,installSeries} from '../web/track-data.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const {values:{all,shard}}=parseArgs({options:{all:{type:'boolean'},shard:{type:'string'}}});
const [part,parts]=(shard??'1/1').split('/').map(Number);
assert.ok(!shard || (all && /^\d+\/\d+$/.test(shard) && part>=1 && part<=parts && parts<=40),
  'Expected --all --shard=i/n with 1 <= i <= n <= 40');
const local=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=local('build/game.rnrlib'), data=libraryView(library);
// This historical fixture verifies the handoff back to the old podium.
const m=await loadCompatibilityModule();
boot(m,library);
m._rnr_native_race(1);
assert.ok(m._rnr_independent(1));
assert.ok(m._rnr_native_menu(1));
assert.ok(m._rnr_native_shop(1));
assert.ok(m._rnr_native_results(1) && m._rnr_native_review(1) && m._rnr_native_opening(1));
const size=m._rnr_state_size(), ptr=m._malloc(size);
assert.ok(size && ptr);
const bytes=(start,n)=>Buffer.from(m.HEAPU8.buffer,start,n);
const career=()=>bytes(m._rnr_career_ram(),0x20000);
const idle=[0,0,0,0];
let races=0,frames=0,completed=0;

function step([a,b,c,d],seats) {
  // Solo still uses the two physical ports. Extra seats use virtual pads.
  assert.ok(m._rnr_drivers(Math.max(2,seats),c,d));
  if(!m._rnr_step_replay(a,b))throw Error(m.UTF8ToString(m._rnr_error()) || 'Step failed');
  assert.ok(m._rnr_read_audio());
}
function save() {
  assert.ok(m._rnr_state_write(ptr,size));
  return Buffer.from(bytes(ptr,size));
}
function restore(slot) {
  installSeries(m,null);
  m.HEAPU8.set(slot,ptr);
  assert.ok(m._rnr_state_read(ptr,size));
}

function courses() {
  const stock=new Map();
  for(let planet=0;planet<6;planet++){
    for(let race=0;race<data[0x29e+planet];race++){
      const id=data[0x2aa+data[0x2a4+planet]+race];
      if(!stock.has(id))stock.set(id,{id,planet,race});
    }
  }
  assert.equal(stock.size,36);
  const route=[58,57,56,48,40,32,24,16,8,0];
  for(let col=1;col<8;col++)for(let row=0;row<7;row++)
    route.push(col+8*(col%2?row:6-row));
  route.push(63,62,61,60,59);
  const tracks=[...exampleSeries().tracks,{name:'Seven Rows',route,hills:[],hazards:[],pickups:[]}];
  const custom=tracks.map(track=>{
    const series=firstSeries();
    series.tracks=[track];
    series.rounds[0].laps=2;
    return {id:FIRST_TRACK,series,label:track.name};
  });
  return [...stock.values()].sort((a,b)=>a.id-b.id).concat({id:37},custom);
}

function soloInput(f) {
  const t=f&~1;
  return [t===1200?4096:[1350,1500,1650,2040,2310,3090].includes(t)?32768:0,0,0,0];
}

// Enter two real careers once. Branch just before the garage confirms
// the last vehicle, while the ordinary course loader is still ahead.
const start=save();
for(let f=1;f<3090;f++)step(soloInput(f),1);
const solo=save();
restore(start);
for(let f=1;f<4670;f++)step(gridInput(f),4);
const multi=save();

function drive({id,planet,race,series,label=id},seats) {
  const name=label+' '+seats+'P';
  restore(seats===1?solo:multi);
  if(series)installSeries(m,series);
  assert.ok(m._rnr_mods(series?SERIES:id===37?37:0,100,0));
  if(planet!==undefined){
    const r=career();
    r.set([planet,1,race],0x299);
    r[0x336]=2;
    r[0x2ab]=data[0xaf12+planet];
  }
  const input=seats===1?soloInput:gridInput;
  for(let f=seats===1?3090:4670;f<=5100 && !m._rnr_race_active();f++)step(input(f),seats);
  assert.ok(m._rnr_race_active(),name+' grid');
  assert.equal(m._rnr_render_count(),seats,name+' players');
  const ram=career(), view=m._rnr_race_ram();
  assert.ok(view && view!==m._rnr_career_ram(),name+' presentation');
  const live=bytes(view,0x20000), target=raceRoute(live);
  assert.equal(live[0x13bf],id,name+' wrong course');
  const laps=live[0x1f40], gates=live.subarray(0xdb5,0xdc5).indexOf(255);
  assert.equal(laps,series?2:id===37?3:4,name+' lap count');
  assert.ok(gates>0);
  const remaining=Array(4).fill(laps), instructions=m._rnr_instructions();
  assert.ok(instructions>0);
  let tick=0,pads=idle;
  while(m._rnr_race_active() && tick<24000){
    assert.equal(m._rnr_instructions(),instructions,name+' CPU advanced in race');
    if(tick%3===0){
      // Refresh the projection for the test driver only on movement ticks.
      assert.equal(m._rnr_race_ram(),view);
      pads=racePads(live,target);
      for(let i=0;i<4;i++){
        const now=live[0xef1+i];
        if(now===remaining[i])continue;
        assert.equal(now,remaining[i]-1,name+' lap transition P'+(i+1));
        assert.equal(live[0xc41+i],gates*(laps-now),name+' checkpoint count P'+(i+1));
        remaining[i]=now;
        completed++;
      }
    }
    step(pads,seats);
    tick++;
  }
  assert.ok(!m._rnr_race_active(),name+' did not finish, laps remaining '+remaining+
    ', cells '+[...live.subarray(0xc31,0xc35)]+', credits '+[...live.subarray(0xc41,0xc45)]);
  assert.ok(m._rnr_instructions()>instructions,name+' missing CPU handoff');
  assert.deepEqual(remaining.slice(0,seats),Array(seats).fill(0),name+' unfinished humans');
  assert.ok(remaining.every(n=>n<laps),name+' missing bot progress');
  const places=[...live.subarray(0xefd,0xf01)];
  assert.deepEqual(places.toSorted(),[0,1,2,3],name+' invalid finish');
  assert.deepEqual([...ram.subarray(0xefd,0xf01)],places,name+' handoff places');
  assert.deepEqual([...ram.subarray(0xc41,0xc45)],[...live.subarray(0xc41,0xc45)],name+' handoff gates');
  assert.deepEqual([...ram.subarray(0xef1,0xef5)],remaining,name+' handoff laps');
  const podium=()=>ram[0x355]===18 && ram[0x356]===6;
  for(let f=0;f<400 && !podium();f++)step(idle,seats);
  assert.ok(podium(),name+' podium');
  assert.deepEqual([...ram.subarray(0xc39,0xc3d)],places,name+' podium ranks');
  for(let i=0;i<4;i++)assert.equal(ram[0xefd+places[i]],i,name+' podium order');
  frames+=tick-1;
  races++;
}

const layouts=courses();
assert.equal(layouts.length,40);
const failures=[];
for(const [i,course] of layouts.entries()){
  if(i%parts!==part-1)continue;
  const before=failures.length;
  for(let seats=1;seats<=4;seats++){
    if(!all && [0,23,36,39][seats-1]!==i)continue;
    try {drive(course,seats);}
    catch(error){
      console.error('FAIL',course.label??course.id,seats+'P',error.message);
      failures.push(error);
    }
  }
  if(all && failures.length===before)console.log('PASS',course.label??course.id,'1–4 players');
}
m._free(ptr);
if(failures.length)throw new AggregateError(failures,'Incomplete races');
assert.equal(races,all?4*(Math.floor((layouts.length-part)/parts)+1):4);
console.log('PASS',races,'independent races,',completed,'complete laps,',frames,
  'race frames without CPU instructions, all handoffs and podiums');
