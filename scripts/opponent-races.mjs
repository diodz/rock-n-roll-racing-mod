// Offline only. Run after physics-native. Optional --all or --shard=i/n.
// Park the two humans so a faster human cannot end the race early. Both
// computer cars must cross every finish line, even on the longest course.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import create from '../.local/physics-native/rnr.js';
import {gridInput} from '../web/family/benchmark.js';
import {boot} from '../web/family/game.js';
import {libraryView} from '../web/library.js';
import {SERIES,FIRST_TRACK,exampleSeries,firstSeries,installSeries} from '../web/track-data.js';

const {values:{all,shard}}=parseArgs({options:{all:{type:'boolean'},shard:{type:'string'}}});
const [part,parts]=(shard??'1/1').split('/').map(Number);
assert.ok(/^\d+\/\d+$/.test(shard??'1/1') && part>=1 && part<=parts && parts<=40,'Expected --shard=i/n');
const local=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=local('build/game.rnrlib'),data=libraryView(library);
const m=await create({wasmBinary:local('physics-native/rnr.wasm')});
boot(m,library);
m._rnr_native_race(1);
const size=m._rnr_state_size(),ptr=m._malloc(size);
assert.ok(ptr && size);
const bytes=(start,n)=>Buffer.from(m.HEAPU8.buffer,start,n);
const ram=bytes(m._rnr_career_ram(),0x20000);
const decisions=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_opponents(),20);
const stats=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_stats(),29);
const idle=[0,0,0,0];

function step([a,b,c,d]=idle,seats=2){
  assert.ok(m._rnr_drivers(seats,c,d) && m._rnr_step_replay(a,b));
  const n=m._rnr_read_audio();
  assert.ok(n);
  assert.ok(!stats[8] && !stats[9],'Physics mismatch '+stats.slice(8,16).join('/'));
  return bytes(m._rnr_pcm(),n*4);
}
function save(){
  assert.ok(m._rnr_state_write(ptr,size));
  return Buffer.from(bytes(ptr,size));
}
function restore(slot,valid=true){
  m.HEAPU8.set(slot,ptr);
  assert.equal(!!m._rnr_state_read(ptr,size),valid);
}
function verifyRollback(){
  const before=save();
  const audio=Array.from({length:12},()=>Buffer.from(step()));
  const after=save();
  restore(before);
  for(let i=0;i<12;i++)step([0x8200,0x8100,0,0]);
  assert.ok(!after.equals(save()),'Prediction did not diverge');
  restore(before);
  for(const expected of audio)assert.ok(expected.equals(step()),'Corrected audio');
  assert.ok(after.equals(save()),'Corrected slot');
}

// Observe two moving computer cars on the same straight. Count an
// overtake only when a pursuing car requests a pass while behind, then
// clears the other car without either one leaving the straight or stopping.
function passMonitor(){
  let pursuit=null,last3=decisions[11],last4=decisions[16];
  const moving=i=>ram[0xedf+i] && ram[0xef1+i] && !ram[0xa1a+i] && !ram[0xc82+i] && !ram[0xc7e+i];
  const speed=(i,horizontal)=>{
    const x=ram.readInt8(0x80+i),y=ram.readInt8(0x84+i);
    return horizontal?x+y:y-x;
  };
  return ()=>{
    const pass3=decisions[11]>last3,pass4=decisions[16]>last4;
    last3=decisions[11];last4=decisions[16];
    const cell=ram[0xc33],shape=ram[0x1b00+16*cell],horizontal=shape===4;
    const v3=speed(2,horizontal),v4=speed(3,horizontal);
    if(cell>=64 || cell!==ram[0xc34] || (!horizontal && shape!==5) ||
       !moving(2) || !moving(3) || v3*v4<=0 || ram[0xc43]!==ram[0xc44]){
      pursuit=null;
      return false;
    }
    const axis=horizontal?0xcdd:0xce1;
    const sign=Math.sign(v3),gap=(ram[axis+2]-ram[axis+3])*sign;
    if(pursuit && (pursuit.cell!==cell || pursuit.sign!==sign))pursuit=null;
    if(pursuit && gap*pursuit.direction>=16){
      pursuit=null;
      return true;
    }
    if(gap<0 && pass3 || gap>0 && pass4)pursuit={cell,sign,direction:-Math.sign(gap)};
    return false;
  };
}

function courses(){
  const list=new Map();
  for(let planet=0;planet<6;planet++){
    const first=data[0x2a4+planet];
    for(let race=0;race<data[0x29e+planet];race++){
      const id=data[0x2aa+first+race];
      if(!list.has(id))list.set(id,{id,planet,race,target:data[0xaf12+planet]});
    }
  }
  assert.equal(list.size,36);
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
  return [...list.values()].sort((a,b)=>a.id-b.id).concat({id:37},custom);
}

// Solo seats differ from the two-controller interface. Verify the real
// single-player entry, including P2 as a computer, once per sweep.
if(part===1){
  const bootState=save();
  assert.ok(m._rnr_opponents(1,2,3,4));
  restore(bootState,false);
  const configured=save();
  for(const invalid of [-1,10,256]){
    assert.ok(!m._rnr_opponents(9,8,7,invalid));
    assert.ok(configured.equals(save()),'Partial profile update');
  }
  for(let f=1;f<=4200;f++){
    const t=f&~1;
    step([t===1200?4096:[1350,1500,1650,2040,2310,3090].includes(t)?32768:0,0,0,0]);
  }
  assert.equal(ram[0xbff],1);
  assert.deepEqual([0,5,10,15].map(i=>decisions[i]>0),[false,true,true,true]);
  assert.ok(m._rnr_opponents(0,0,0,0));
  restore(bootState);
  console.log('PASS solo ownership and incompatible profile checks');
}

for(let f=1;f<=4669;f++)step(gridInput(f),4);
const beforeGrid=save();
let tested=0,passes=0;
for(const [index,course] of courses().entries()){
  if(shard ? index%parts!==part-1 : !all && ![1,4,25,27,36,37,240].includes(course.id))continue;
  const {id,planet,race,target,series,label=id}=course;
  assert.ok(m._rnr_opponents(0,0,0,0));
  installSeries(m,null);
  restore(beforeGrid);
  if(series)installSeries(m,series);
  assert.ok(m._rnr_mods(series?SERIES:id===37?37:0,100,0));
  if(planet!==undefined){
    ram.set([planet,1,race],0x299);
    ram[0x336]=2;
    ram[0x2ab]=target;
  }
  const choices=[9,9,index%9+1,(index+5)%9+1];
  assert.ok(m._rnr_opponents(...choices));
  const start=decisions.slice();
  for(let f=4670;f<=5100;f++)step(gridInput(f));
  assert.equal(ram[0x13bf],id);
  const laps=ram[0x1f40],gates=ram.subarray(0xdb5,0xdc5).indexOf(255);
  assert.equal(laps,series?2:id===37?3:4);
  assert.ok(gates>0);
  const remaining=[laps,laps];
  if(index===0){
    // Branch off at the grid. Seat changes latch on the next input pass.
    // Let the previous sample clear, then verify which seats the AI drives.
    const grid=save();
    for(const seats of [4,3,2,4]){
      for(let t=0;t<12;t++)step(idle,seats);
      const before=decisions.slice();
      for(let t=0;t<30;t++)step(idle,seats);
      for(let i=0;i<4;i++)assert.equal(decisions[i*5]>before[i*5],i>=seats,'Seat change to '+seats+'P');
    }
    restore(grid);
    start.set(decisions);
  }
  let passed=passMonitor();
  let tick=0,overtakes=0;
  for(;tick<20000 && remaining.some(Boolean);tick++){
    if(tick===210){verifyRollback();tick+=11;passed=passMonitor();}
    else {step();if(passed())overtakes++;}
    for(let i=0;i<2;i++){
      const now=ram[0xef3+i];
      if(remaining[i]===now)continue;
      assert.equal(now,remaining[i]-1,'Lap sequence '+label);
      assert.equal(ram[0xc43+i],gates*(laps-now),'Missed gates '+label);
      remaining[i]=now;
    }
  }
  assert.deepEqual(remaining,[0,0],'Unfinished CPU on '+label+' profiles '+choices.slice(2)+' gates '+ram.slice(0xc43,0xc45).join('/'));
  const count=decisions.map((n,i)=>n-start[i]);
  assert.ok(count.slice(0,10).every(n=>n===0),'Human controls overwritten');
  for(const i of [10,15])assert.ok(count[i]>100 && count[i+4]>0,'No cornering '+label);
  const passing=count[11]+count[16];
  // On these grids the Cautious Beginner and Aggressive Expert meet
  // on a straight. A steering decision alone does not prove a pass.
  if(id===4 || id===13)assert.ok(overtakes>0,'No completed overtake on '+id);
  passes+=passing;
  tested++;
  console.log('PASS',label,choices.slice(2).join('/'),tick,'ticks',laps,'laps per CPU',passing,'passing decisions',overtakes,'overtakes');
}
assert.ok(tested && passes);
m._free(ptr);
