// Build Family and the read-only physics target. --native also needs physics-native.
// Only the boundary checks modify in-memory fixtures. No saves are written.
// node scripts/physics-parity.mjs [--native] [--tracks] [--long] [--races]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {gridInput} from '../web/family/benchmark.js';
import {racePads} from './fixtures/race-pads.mjs';
import {contactCases} from './physics-contact-cases.mjs';
import {boot} from '../web/family/game.js';
import {libraryView} from '../web/library.js';
import {FIRST_TRACK,SERIES,firstSeries,installSeries} from '../web/track-data.js';

const {values:{tracks,long,native,races}}=parseArgs({options:{
  tracks:{type:'boolean'},long:{type:'boolean'},native:{type:'boolean'},races:{type:'boolean'}
}});
const file=name=>new URL('../.local/'+name,import.meta.url);
const library=readFileSync(file('build/game.rnrlib'));
async function engine(folder){
  const {default:create}=await import(file(folder+'/rnr.js'));
  const m=await create({wasmBinary:readFileSync(file(folder+'/rnr.wasm'))});
  boot(m,library);
  m._rnr_native_race(1);
  const size=m._rnr_state_size(), ptr=m._malloc(size);
  assert.ok(size && ptr);
  const bytes=(start,n)=>Buffer.from(m.HEAPU8.buffer,start,n);
  return {
    m,ram:bytes(m._rnr_career_ram(),0x20000),
    step(seats,[a,b,c,d],replay){
      assert.ok(m._rnr_drivers(seats,c,d));
      if(!(replay?m._rnr_step_replay(a,b):m._rnr_step(a,b)))
        throw Error(folder+' '+m.UTF8ToString(m._rnr_error()));
      const samples=m._rnr_read_audio();
      assert.ok(samples>0);
      return bytes(m._rnr_pcm(),samples*4);
    },
    save(){
      assert.ok(m._rnr_state_write(ptr,size));
      return bytes(ptr,size);
    },
    restore(snapshot){
      assert.equal(snapshot.length,size);
      m.HEAPU8.set(snapshot,ptr);
      assert.ok(m._rnr_state_read(ptr,size));
    }
  };
}

// Always compare against the original instruction-driven simulation. In
// release mode it also supplies the read-only diagnostic counters.
const stock=await engine('physics'), probe=await engine(native?'physics-native':'family');
const diagnostic=native?probe:stock;
assert.equal(typeof stock.m._rnr_physics_native,'undefined','Expected an independent, read-only reference');
if(!native)assert.equal(typeof probe.m._rnr_physics_stats,'undefined','Rebuild the production Family engine');
assert.equal(typeof diagnostic.m._rnr_physics_stats,'function','Build the physics diagnostic');
const addr=diagnostic.m._rnr_physics_stats();
assert.ok(addr);
if(native)assert.equal(probe.m._rnr_physics_native(),1,'Expected native vehicle control');
const stats=new Uint32Array(diagnostic.m.HEAPU8.buffer,addr,native?29:24);
assert.ok(stats.every(n=>n===0),'Physics counters were not cleared on boot');
const events=['throttle','brake','coast','boost','air','sharp','bot turns','recovery'];
const fields=['','speed','vx','vy','heading','turn','power','grip','slope','slip','limit',
  'x','y','recovery','recovery timer','car','pair gate','cooldown','priority','exchange x',
  'exchange y','severity','slide','wall gate','sector','arc','reflection','direction',
  'attenuation','rebound','rebound x','rebound y','fall','landing','bounce','land x','land y',
  'road x','road y','magnitude','pair hp','pair heading','pair vx','pair vy'];
const contacts=new Uint32Array(diagnostic.m.HEAPU8.buffer,diagnostic.m._rnr_physics_contacts(),10);
assert.ok(contacts.every(n=>n===0),'Contact counters were not cleared on boot');
let ticks=0,rewound=0;
function step(seats,pads,replay){
  ticks++;
  const pcm=probe.step(seats,pads,replay);
  const reference=stock.step(seats,pads,replay);
  if(stats[8] || stats[9]){
    const [frame,car,field,expected,actual,pc]=stats.subarray(10,16);
    assert.fail(`Physics tick ${ticks}, track ${probe.ram[0x13bf]}, frame ${frame}, car ${car}, `+
      `field ${field} (${fields[field]}), expected ${expected|0}, actual ${actual|0}, PC 0x${pc.toString(16)}, `+
      `${stats[8]} mismatches and ${stats[9]} incomplete pairs`);
  }
  assert.ok(pcm.equals(reference),'Stereo PCM at tick '+ticks);
  const state=stock.save();
  const actual=probe.save();
  if(!state.equals(actual)){
    const at=state.findIndex((b,i)=>b!==actual[i]);
    assert.fail(`Rollback bytes at tick ${ticks}, first difference at ${at}, ${state[at]} vs ${actual[at]}`);
  }
  return {state,pcm};
}

// Enter the two-player career with extra human seats, through the same
// controller sequence as the Family device benchmark. Fork before the grid.
for(let f=1;f<=4669;f++)step(4,gridInput(f),true);
const beforeGrid=Buffer.from(stock.save());
const gas=0x8000, brake=0x400, left=0x200, right=0x100, L=0x20, R=0x10;
function inputs(t){
  return [0,1,2,3].map(i=>{
    if(t<90)return gas | (t>=60 && t<66 ? 0x40 : 0); // jets or nitro
    const phase=(t-90+37*i)%180;
    if(phase<18)return gas|right;
    if(phase<42)return gas|right|R;
    if(phase<60)return 0;
    if(phase<78)return brake;
    if(phase<120)return gas;
    if(phase<144)return gas|left;
    if(phase<168)return gas|left|L;
    return gas;
  });
}

function startGrid(seats,speed,course,tuned=false){
  for(const {m,ram,restore} of [stock,probe]){
    restore(beforeGrid);
    if(course?.series)installSeries(m,course.series);
    assert.ok(m._rnr_mods(course?.circuit??0,speed,0));
    if(tuned){
      assert.ok(m._rnr_profile(2,2,4,0x4000));
      assert.ok(m._rnr_profile(3,3,1,0));
    }
    // Only the optional course sweep changes the calendar. From here
    // through replay every vehicle moves exclusively through normal inputs.
    if(course?.planet!==undefined){
      ram.set([course.planet,1,course.race],0x299);
      ram[0x336]=2;
      ram[0x2ab]=course.target;
    }
  }
  for(let f=4670;f<=5100;f++)step(seats,gridInput(f),true);
  const id=stock.ram[0x13bf], label=`track ${id}, ${seats}P at ${speed}%`;
  assert.equal(stock.m._rnr_render_count(),seats,label);
  if(course)assert.equal(id,course.id,'Wrong grid for '+label);
  if(course?.planet!==undefined)assert.equal(stock.ram[0x299],course.planet,label);
  return label;
}

function run(seats,speed,course,tuned=false){
  const label=startGrid(seats,speed,course,tuned);
  const start=stats.slice(), frames=course?240:long && seats===2?5400:420;
  for(let t=0;t<frames;t++)step(seats,inputs(t),false);
  const delta=stats.map((n,i)=>n-start[i]);
  for(let car=0;car<4;car++){
    assert.ok(delta[car]>=12,`${label} car ${car} missing drive checks`);
    assert.ok(delta[car+4]>=12,`${label} car ${car} missing position checks`);
  }
  for(const i of [16,17,18,21])assert.ok(delta[i],label+' missing '+events[i-16]);
  if(tuned)assert.ok(delta[19] && delta[20],label+' missing nitro or jump');
  if(seats===2)assert.ok(delta[22],label+' missing bot turns');

  // Restore the same production checkpoint in both engines and replay
  // one full prediction window. Samples and slots are borrowed Wasm views.
  const anchor=Buffer.from(stock.save()), history=[];
  for(let j=0;j<12;j++){
    const {state,pcm}=step(seats,inputs(frames+j),false);
    history.push({state:Buffer.from(state),pcm:Buffer.from(pcm)});
  }
  stock.restore(anchor);
  probe.restore(anchor);
  for(const [j,expected] of history.entries()){
    const {state,pcm}=step(seats,inputs(frames+j),true);
    assert.ok(state.equals(expected.state) && pcm.equals(expected.pcm),label+' replay tick '+j);
    rewound++;
  }
  console.log(label,'drive',delta.slice(0,4).join('/'),'position',delta.slice(4,8).join('/'));
}

function completeRace(seats,course,expectedRanks){
  const label=startGrid(seats,100,course),r=stock.ram;
  const laps=r[0x1f40],leftToRun=[laps,laps,laps,laps];
  assert.equal(laps,course.id===1?4:3);
  const start=stats.slice(), window=12;
  // Keep full rollback slots and exact audio for the most recent window.
  const ring=Array.from({length:window+1},()=>({state:Buffer.alloc(stock.save().length)}));
  stock.save().copy(ring[0].state);
  let windows=0;
  for(let f=1;f<=12000;f++){
    const entry=ring[f%ring.length];
    entry.pads=racePads(r);
    const {state,pcm}=step(seats,entry.pads,false);
    state.copy(entry.state);
    entry.pcm=Buffer.from(pcm);
    const podium=r[0x355]===18 && r[0x356]===6;
    let checkpoint=podium;
    if(r[0x328]===1){
      for(let i=0;i<4;i++){
        const now=r[0xef1+i];
        if(now===leftToRun[i])continue;
        assert.equal(now,leftToRun[i]-1,label+' lap transition for car '+i);
        assert.equal(r[0xc41+i],15*(laps-now),label+' gates for car '+i);
        leftToRun[i]=now;
        checkpoint=true;
      }
    }
    if(checkpoint){
      assert.ok(f>=window);
      const anchor=ring[(f-window)%ring.length].state;
      // Discard a genuinely different input history before replaying the
      // corrected pads. Carry this through the first lap of every race.
      if(!windows){
        probe.restore(anchor);
        for(let j=f-window+1;j<=f;j++){
          const wrong=ring[j%ring.length].pads.slice();
          wrong[0]=brake|right|R;
          probe.step(seats,wrong,true);
        }
        assert.ok(!probe.save().equals(entry.state),label+' prediction did not diverge');
        assert.ok(!stats[8] && !stats[9],label+' prediction physics mismatch');
      }
      stock.restore(anchor);
      probe.restore(anchor);
      for(let j=f-window+1;j<=f;j++){
        const saved=ring[j%ring.length];
        const replay=step(seats,saved.pads,true);
        assert.ok(replay.state.equals(saved.state) && replay.pcm.equals(saved.pcm),
          label+' rewind at race tick '+j);
        rewound++;
      }
      windows++;
    }
    if(!podium)continue;
    assert.deepEqual(leftToRun,[0,0,0,0],label+' unfinished car');
    const ranks=Array.from(r.subarray(0xc39,0xc3d));
    assert.deepEqual(ranks,expectedRanks,label+' podium');
    for(let i=0;i<8;i++)assert.ok(stats[i]-start[i]>1000,label+' missing movement checks');
    // Both modules must also accept a completed slot written by the native build.
    const complete=Buffer.from(probe.save());
    for(const e of [stock,probe]){
      e.restore(complete);
      assert.ok(e.save().equals(complete),label+' podium reload');
    }
    console.log('PASS full race',label,laps,'laps,',f,'ticks, winner P'+(1+ranks.indexOf(0)),windows,'rewinds');
    return;
  }
  assert.fail(label+' did not finish');
}

// Isolate intentional mismatches in another module. The test flag changes
// only the C model's input. A read-only observer cannot pass these checks.
async function proveControl(drive,position,{headOn,wall,landing}){
  const fork=await engine('physics-native'),m=fork.m,idle=[0,0,0,0];
  const counters=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_stats(),29);
  for(const [operation,anchor] of [[1,drive],[2,position],[3,headOn],[4,headOn],
                                 [5,wall],[6,landing],[7,headOn],[8,wall]]){
    fork.restore(anchor);
    const pcm=Buffer.from(fork.step(4,idle,true)),state=Buffer.from(fork.save());
    const x=fork.ram.readIntLE(0xdc,3),vx=fork.ram[0x80];
    fork.restore(anchor);
    const mismatches=counters[8];
    assert.ok(m._rnr_physics_test_input(operation));
    assert.ok(fork.save().equals(anchor),'Arming the test changed machine state');
    fork.step(4,idle,true);
    assert.ok(counters[8]>mismatches,'Missing deliberate mismatch');
    if(operation===1)assert.notEqual(fork.ram[0x80],vx,'Native drive did not change car velocity');
    if(operation===2)assert.equal(fork.ram.readIntLE(0xdc,3)-x,24*64,'Native displacement did not move the car');
    if(operation===3)assert.equal(fork.ram[0xc8f],0,'Expected native height veto');
    if(operation===4)assert.equal(fork.ram[0x81],14,'Expected native velocity exchange');
    if(operation===5)assert.equal(fork.ram[0x80],0,'Expected native wall coefficient');
    if(operation===6)assert.equal(fork.ram[0x80],0,'Expected native landing velocity');
    if(operation===7)assert.deepEqual([fork.ram[0xedf],fork.ram[0xc7a]],[6,1],'Expected spin instead of damage');
    if(operation===8)assert.equal(fork.ram[0x80],18,'Expected native clearance to prevent bounce');
    assert.ok(!fork.save().equals(state),'Expected a divergent checkpoint');
    // Also verify that a pending test input is cleared by restore.
    assert.ok(m._rnr_physics_test_input(operation));
    fork.restore(anchor);
    assert.ok(pcm.equals(fork.step(4,idle,true)) && state.equals(fork.save()),'Failed to undo test input');
  }
  console.log('PASS eight independent native input changes altered outcomes and rewound cleanly');
}

// Restore the same start grid for each rare state to isolate collisions.
async function boundaries(){
  const pair=[stock,probe], idle=[0,0,0,0];
  for(const e of pair)e.restore(beforeGrid);
  for(let f=4670;f<=5101;f++)step(4,gridInput(f),true);
  assert.equal(stock.ram[0x355],30,'Expected the integration phase');
  const position=Buffer.from(stock.save()), before=stats[4];
  for(let i=0;i<256;i++){
    for(const e of pair){
      e.restore(position);
      e.ram[0x80]=i;
      e.ram[0x84]=255-i;
      e.ram[0xdc]=e.ram[0xee]=255;
    }
    step(4,idle,true);
  }
  assert.equal(stats[4]-before,256,'Skipped a signed velocity');
  const recovery=stats[23], offsets=[-300,-17,-16,-15,-9,-8,-7,-1,0,1,7,8,9,15,16,17,300];
  for(const delta of offsets){
    for(const e of pair){
      e.restore(position);
      const r=e.ram;
      r[0xa1a]=1;
      r.writeUInt16LE((r.readUInt16LE(0xdd)+delta)&65535,0xc5b);
      r.writeUInt16LE((r.readUInt16LE(0xef)+delta)&65535,0xc67);
    }
    step(4,idle,true);
  }
  assert.equal(stats[23]-recovery,offsets.length,'Recovery branches');
  for(const e of pair)e.restore(position);
  for(let t=0;t<32;t++)step(4,idle,true);
  assert.equal(stock.ram[0x355],28,'Expected the drive phase');
  assert.equal(stock.ram[0xbef],0,'Start signal still active');
  assert.ok(stock.ram[0xedf] && stock.ram[0xed7],'Slope test needs a functioning car with grip');
  for(const flag of [0xc7e,0xc93,0xcbd,0xe5b])
    assert.equal(stock.ram[flag],0,'Expected ordinary, grounded handling');
  const drive=Buffer.from(stock.save()), base=stats[0], coast=stats[18];
  for(let t=0;t<256;t++){
    for(const e of pair){
      e.restore(drive);
      const r=e.ram;
      r[0xc7a]=t&31;
      r[0x80]=r[0x48]=(t&32)?-28:35;
      r[0x84]=1;
      r[0xc35]=(t&64)?4:5;
      r[0xc25]=(t&128)?-1:1;
      r[0xc72]=r[0xc9b]=r[0xc97]=255;
      r[0x1f41]=[1,4,8,9][t%4];
    }
    step(4,idle,true);
    assert.equal(stock.ram[0xc72],t%4===0?63:127,'Slope phase did not advance');
  }
  assert.equal(stats[0]-base,256,'Skipped a drive phase');
  assert.ok(stats[18]-coast>=256,'Expected coasting on the slope');
  // Fork the same fast car with a 75% career setting. Demo and Versus
  // bypass that setting, even when the controller and car are unchanged.
  const speeds=[];
  for(const flag of [0,0x255,0x31c]){
    for(const e of pair){
      e.restore(drive);
      assert.ok(e.m._rnr_mods(0,75,0));
      const r=e.ram;
      if(flag)r[flag]=1;
      r[0x80]=r[0x48]=40;
      r[0x84]=r[0xc7a]=0;
      r[0xc9b]=r[0xc97]=255;
    }
    step(4,[gas,gas,gas,gas],true);
    speeds.push(stock.ram[0x48]);
  }
  assert.equal(speeds[0],Math.round(speeds[1]*0.75),'Career speed limit');
  assert.equal(speeds[1],speeds[2],'Demo and Versus speed limits');
  assert.ok(speeds[1]>speeds[0],'Expected a higher unmodified limit');
  console.log('Matched both signed velocity ranges, recovery thresholds and slope inputs across 32 headings.');
  const beforeCases=contacts.slice();
  const anchors=contactCases(stock,probe,step,drive,tracks);
  for(let i=0;i<9;i++)assert.ok(contacts[i]>beforeCases[i],'Missing contact case '+i);
  // Restore immediately before an impact. Discard a different future in
  // the probe, then re-run from the native slot with corrected inputs.
  for(const [name,anchor] of Object.entries(anchors)){
    for(const e of pair)e.restore(anchor);
    const slot=Buffer.from(probe.save()), history=[];
    for(let j=0;j<12;j++){
      const {state,pcm}=step(4,idle,false);
      history.push({state:Buffer.from(state),pcm:Buffer.from(pcm)});
    }
    probe.restore(slot);
    for(let j=0;j<12;j++)probe.step(4,[gas|right,gas|left,brake,gas],true);
    assert.ok(!probe.save().equals(history.at(-1).state),name+' prediction did not diverge');
    for(const e of pair)e.restore(slot);
    for(const expected of history){
      const {state,pcm}=step(4,idle,true);
      assert.ok(state.equals(expected.state) && pcm.equals(expected.pcm),name+' replay mismatch');
      rewound++;
    }
  }
  console.log('PASS impact rewinds',Object.keys(anchors).join(', '));
  if(native)await proveControl(drive,position,anchors);
}

run(4,100);
run(4,75);
run(4,110,null,true);
run(2,100);
await boundaries();
if(races){
  completeRace(4,{id:1},[0,1,3,2]);
  completeRace(2,{id:37,circuit:37},[0,3,1,2]);
  completeRace(3,{id:FIRST_TRACK,circuit:SERIES,series:firstSeries()},[0,1,3,2]);
  completeRace(4,{id:37,circuit:37},[2,3,0,1]);
}
if(tracks){
  const data=libraryView(library),seen=new Set();
  for(let planet=0;planet<6;planet++){
    const first=data[0x2a4+planet];
    for(let race=0;race<data[0x29e+planet];race++){
      const id=data[0x2aa+first+race];
      if(seen.has(id))continue;
      assert.ok(id>=1 && id<=36);
      run(4,100,{planet,race,id,target:data[0xaf12+planet]});
      seen.add(id);
    }
  }
  assert.equal(seen.size,36);
  run(3,100,{circuit:37,id:37});
  run(4,100,{circuit:SERIES,id:FIRST_TRACK,series:firstSeries()});
}
if(native){
  const sum=(a,b)=>stats.slice(a,b).reduce((s,v)=>s+v,0);
  assert.equal(stats[24],sum(0,4),'Missing native drive commits');
  assert.equal(stats[25],sum(4,8),'Missing native integration commits');
  assert.equal(stats[27],stats[24],'Missing native steering commits');
  assert.equal(stats[28],stats[24],'Missing native speed limit commits');
  assert.ok(stats[26]>0,'No displacement instructions batched');
  console.log('Native handling',stats[24],'positions',stats[25],'batched instructions',stats[26]);
}
const [pairs,hits,horizontal,vertical,walls,rebounds,falls,landings,hard,writes]=contacts;
assert.equal(hits,horizontal,'Missing horizontal exchanges');
assert.equal(hits,vertical,'Missing vertical exchanges');
assert.equal(writes>0,!!native,'Contact writes in wrong build');
console.log('Contacts',{pairs,hits,walls,rebounds,falls,landings,hard,writes});
console.log('PASS',ticks,'matching PCM blocks and rollback slots,',rewound,'replayed ticks',
  Object.fromEntries(events.map((name,i)=>[name,stats[i+16]])));
