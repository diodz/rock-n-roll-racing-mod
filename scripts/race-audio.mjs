// Run after a Family build. The private samples stay on device. Compare
// simultaneous music, effects and callouts without opening a sound device.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {boot} from '../web/family/game.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';
import {gridInput} from '../web/family/benchmark.js';
import {original,rulePack} from '../web/family/rules.js';
import create from '../.local/family/rnr.js';

const file=path=>new URL('../.local/'+path,import.meta.url);
const digest=data=>createHash('sha256').update(data).digest('hex');
const library=readFileSync(file('build/game.rnrlib'));
const m=await create({wasmBinary:readFileSync(file('family/rnr.wasm'))});
function check(ok){
  if(!ok)throw Error(m.UTF8ToString(m._rnr_error())||'Audio test failed.');
}
boot(m,library);
const packFile=file('family/presets/family-team-v1.json');
const drivers=existsSync(packFile)?JSON.parse(readFileSync(packFile,'utf8')).drivers:[];
if(drivers.length){
  const pack=rulePack({...original(),drivers}), p=m._malloc(pack.length);
  check(p);
  m.HEAPU8.set(pack,p);
  check(m._rnr_assets(p,pack.length));
  m._free(p);
}
check(m._rnr_independent(1));
check(m._rnr_native_flow(1));
check(m._rnr_native_menu(1));
check(m._rnr_native_shop(1));
check(m._rnr_native_results(1) && m._rnr_native_review(1) && m._rnr_native_opening(1));
m._rnr_native_race(1);
check(m._rnr_play_drivers(4)); // Match the four pads in full session checkpoints.
const size=m._rnr_state_size(),ptr=m._malloc(size);
check(ptr);
const bytes=(p,n)=>Buffer.from(m.HEAPU8.buffer,p,n);
function save(){
  check(m._rnr_state_write(ptr,size));
  return Buffer.from(bytes(ptr,size));
}
function restore(snapshot){
  m.HEAPU8.set(snapshot,ptr);
  check(m._rnr_state_read(ptr,size));
}
function frame([a,b,c,d],replay=false,seats=4){
  check(m._rnr_drivers(seats,c,d));
  check(replay?m._rnr_step_replay(a,b):m._rnr_step(a,b));
  const n=m._rnr_read_audio();
  check(n);
  return Buffer.from(bytes(m._rnr_pcm(),n*4));
}

function beforeGrid(){
  for(let t=1;t<=5100;t++){
    const snapshot=t>4500?save():null;
    frame(gridInput(t),true);
    if(m._rnr_race_active()){
      assert.ok(snapshot,'Independent grid entered before fixture');
      return snapshot;
    }
  }
  throw Error('Independent grid did not start');
}
const base=beforeGrid();
const request=192, burst=request+29, duration=402, depth=6;
const nameIds=[17,15,14,16,22,27,13,24,23,21,18,19,20,25,26];
const offset=m._rnr_classic_size();
const ring=m._malloc(16*m._rnr_ring_stride());
check(ring);
let rewound=0;
function render(id,{mute=false,shots=3,boost=false,rewind=false}={}){
  restore(base);
  const r=bytes(m._rnr_career_ram(),0x20000);
  r[0x335]=Number(mute);
  // Pick a driver and load three forward charges before grid construction.
  r[0x29c]=id>=40 ? 15+id-40 : nameIds.indexOf(id);
  r[0xe73]=3;
  frame([0,0,0,0]);
  assert.ok(m._rnr_race_active());
  assert.equal(r[0x20c],id);
  const pcm=[];
  for(let t=0;t<duration;t+=depth){
    if(rewind)check(m._rnr_ring_save(ring,0));
    const pads=Array.from({length:depth},(_,j)=>{
      const k=t+j-request;
      const shot=k>=0 && k<shots*12 && k%12===0;
      return [shot?0x4000:boost&&k===0?0x40:0,0,0,0];
    });
    const frames=pads.map(p=>frame(p));
    if(rewind){
      const expected=m._rnr_state_hash();
      check(m._rnr_ring_load(ring,0));
      pads.forEach((p,i)=>{
        assert.ok(frame(p,true).equals(frames[i]),'Audio diverged at tick '+(t+i));
        rewound++;
      });
      assert.equal(m._rnr_state_hash(),expected);
    }
    pcm.push(...frames);
  }
  return pcm;
}
const range=(pcm,first,end)=>Buffer.concat(pcm.slice(first,end));
function level(pcm){
  let power=0;
  for(let i=0;i<pcm.length;i+=2){
    const v=pcm.readInt16LE(i);
    assert.ok(v!==32767 && v!==-32768,'Clipped stereo mix');
    power+=v*v;
  }
  return Math.sqrt(2*power/pcm.length);
}

// Obtain durations independently from the validated third library section.
// One BRR block is 16 samples, followed by four interpolation tail samples.
const audio=12+8*library.readUInt32LE(8)+library.readUInt32LE(16)+library.readUInt32LE(24);
assert.equal(library.readUInt32LE(28),0x10000);
const start=i=>library.readUIntLE(audio+0x10b49+3*i,3);
const words=Array.from({length:15},(_,i)=>({id:i+13,length:start(i+14)-start(i+13)}));
for(const [i,d] of drivers.entries()){
  const length=Buffer.from(d.voice,'base64').length;
  if(length)words.push({id:40+i,length});
}
const music=render(17,{mute:true,shots:0});
const turbo=render(17,{mute:true,shots:0,boost:true});
const effects=render(17,{mute:true});
assert.ok(level(range(music,0,duration))>200,'Silent race music');
assert.ok(!range(music,request,250).equals(range(turbo,request,250)),'Silent boost');
for(const opts of [{shots:0,boost:true},{shots:1},{shots:2}]){
  const on=render(17,opts),off=render(17,{...opts,mute:true});
  assert.ok(range(on,request,duration).equals(range(off,request,duration)),'Unexpected item or single-shot call');
}
const names=new Set(), phrases=new Set(), intros=new Set();
for(const {id,length} of words){
  const pcm=render(id,{rewind:id===17||id===words[15]?.id});
  const intro=range(pcm,0,125);
  assert.ok(!intro.equals(range(effects,0,125)) && level(intro)>1000,'Missing countdown');
  intros.add(digest(intro));
  assert.ok(range(pcm,184,request).equals(range(effects,184,request)),'Countdown leaked');
  const first=pcm.findIndex((block,t)=>t>=request && !block.equals(effects[t]));
  assert.equal(first,burst,'Wrong burst timing for word '+id);
  assert.ok(range(pcm,384,duration).equals(range(effects,384,duration)),'Speech leaked');
  const source=range(effects,first,384), mix=range(pcm,first,384);
  assert.ok(level(mix)>1000);
  // Remove the music/effects after the 256-sample ducking ramp. The two
  // residual channels must be identical and every name must lead into the
  // exact same phrase, regardless of the first word's length.
  const end=Math.ceil((length/9*16+4)*4096/1149)*4;
  for(let k=1024;k<end+44000;k+=4){
    const speech=i=>mix.readInt16LE(i)-Math.trunc(source.readInt16LE(i)*.75);
    const left=speech(k), right=speech(k+2);
    assert.equal(left,right,'Uncentered voice or lost music for word '+id);
    mix.writeInt16LE(left,k);
    mix.writeInt16LE(right,k+2);
  }
  const name=mix.subarray(1024,end), phrase=mix.subarray(end+4000,end+44000);
  assert.ok(level(name)>200 && level(phrase)>1000,'Missing word '+id+' or follow-up');
  names.add(digest(name));
  phrases.add(digest(phrase));
}
assert.equal(names.size,words.length);
assert.equal(phrases.size,1);
assert.equal(intros.size,1);

// Exercise the actual sound chip at the original lateral speed boundary.
// Change only the parked car's pose in a valid compact race checkpoint.
function slide(model,side,{muted=false}={}){
  restore(base);
  const r=bytes(m._rnr_career_ram(),0x20000), idle=[0,0,0,0];
  r[0x2a0]=model;
  r[0x333]=Number(muted);
  r[0x335]=1;
  for(let i=0;i<=request;i++)frame(idle,true);
  assert.equal(bytes(m._rnr_race_ram(),0x20000)[0xdf2],model);
  const state=save();
  state[offset+8]=0; // vx
  state[offset+9]=side;
  state[offset+11]=0; // heading
  state[offset+14]=255; // grip update due
  let hash=state.readUInt32LE(0);
  for(let p=offset-344;p<offset+2048;p+=4)
    hash=Math.imul(hash^state.readUInt32LE(p),16777619)>>>0;
  state.writeUInt32LE(hash,offset-352);
  restore(state);
  const listen=()=>Buffer.concat(Array.from({length:15},()=>frame(idle,true)));
  check(m._rnr_ring_save(ring,0));
  const pcm=listen();
  check(m._rnr_ring_load(ring,0));
  assert.ok(listen().equals(pcm),'Skid sound changed after rollback');
  return pcm;
}
for(let model=0;model<5;model++){
  const quiet=slide(model,0);
  assert.ok(slide(model,24).equals(quiet));
  for(const speed of [-25,25])assert.equal(slide(model,speed).equals(quiet),model<2);
  assert.ok(slide(model,25,{muted:true}).equals(quiet));
}
console.log('PASS tire squeal threshold, vehicle selection, effects mute and rollback');

// Leave both human cars parked. Watch real rival controls and standings
// generate a named lead change without injecting any commentary events.
restore(base);
check(m._rnr_play_drivers(2));
const parked=[0,0,0,0];
frame(parked,true,2);
const grid=bytes(m._rnr_career_ram(),0x20000);
assert.deepEqual([...grid.subarray(0xe25,0xe29)],[0,0,1,1]);
let leader;
for(let i=1;i<=1500 && !leader;i++){
  frame(parked,true,2);
  if(i%3)continue;
  const state=save().subarray(offset);
  if(state[2040]!==33)continue;
  const car=grid.subarray(0x20c,0x210).indexOf(state[2039]);
  assert.ok(car>=2 && state[92*car+59]===0,'Wrong name for AI leader');
  leader=state[2039];
}
assert.ok(leader,'No named AI lead change');
console.log('PASS: AI driver took the lead and Larry called the correct name');

// Keep one real finish, including the coast, in the test. Replay the
// podium once with the announcer off to distinguish speech from music.
restore(base);
const idle=[0,0,0,0];
frame(idle,true);
const live=bytes(m._rnr_race_ram(),0x20000), route=raceRoute(live);
let line=0, black=0;
for(let tick=1;tick<10000 && m._rnr_race_active();tick++){
  frame(racePads(live,route),true);
  if(!m._rnr_race_active())break;
  m._rnr_race_ram();
  const laps=live.subarray(0xef1,0xef5);
  if(laps.includes(0)){
    // Both commands count. A driver name can conceal an early placement
    // phrase for dozens of frames before the second word begins.
    const state=save();
    for(const id of state.subarray(offset+2039,offset+2041))
      assert.ok(![29,10,11,12].includes(id),'Placement during the race at '+tick);
    if(!line && laps.every(n=>!n))line=tick;
  }
  if(!m._rnr_finish_light()){black=tick;break;}
}
assert.ok(line && black===line+105,'Finish did not hold through the coast and fade');
let fourth=0;
const handoff=save();
function review(mute){
  restore(handoff);
  const r=bytes(m._rnr_career_ram(),0x20000);
  // Mute before the results mixer captures the announcer setting.
  r[0x335]=+mute;
  for(let t=0;t<400 && !m._rnr_results_active();t++)frame(idle,true);
  assert.ok(m._rnr_results_active());
  const pcm=[];
  for(let t=0;t<500;t++){
    const state=save();
    const id=state[offset+27], follow=state[offset+28];
    if(!mute && [1,161,252].includes(t)){
      const rank=[1,161,252].indexOf(t),car=r.subarray(0xc39,0xc3d).indexOf(rank);
      assert.deepEqual([id,follow],[r[0x20c+car],[29,10,11][rank]]);
    }
    if(!mute && follow===12 && !fourth){
      assert.equal(id,r[0x20c+r.subarray(0xc39,0xc3d).indexOf(3)]);
      fourth=t;
    }
    if(t===176){
      const middle=save();
      const chunk=Array.from({length:20},()=>frame(idle));
      const hash=m._rnr_state_hash();
      restore(middle);
      for(const block of chunk)assert.ok(frame(idle,true).equals(block),'Restored second-place announcement');
      assert.equal(m._rnr_state_hash(),hash);
      pcm.push(...chunk);
      t+=19;
      continue;
    }
    pcm.push(frame(idle,true));
  }
  return pcm;
}
const quiet=review(true),announced=review(false);
const ram=bytes(m._rnr_career_ram(),0x20000);
const samples=id=>Math.ceil(((start(id+1)-start(id))/9*16+4)*4096/1149);
assert.ok(fourth>=320 && fourth<400,'Missing fourth-place call');
for(const [rank,first] of [0,160,251,fourth-1].entries()){
  const car=ram.subarray(0xc39,0xc3d).indexOf(rank),id=ram[0x20c+car];
  const next=[160,251,fourth-1,500][rank];
  const music=range(quiet,first,next),speech=range(announced,first,next);
  assert.ok(level(speech)>1000 && !speech.equals(music),'Missing podium call at '+first);
  const end=(samples(id)+samples([29,10,11,12][rank]))*4;
  assert.ok(end<=music.length,'Podium call did not fit its slot');
  assert.ok(!music.subarray(end-4096,end).equals(speech.subarray(end-4096,end)));
  assert.ok(music.subarray(end+4096).equals(speech.subarray(end+4096)),'Speech leaked between awards');
}
console.log('PASS: no finish-line placements, four awards in order, mute and mid-sentence restore');
m._free(ring);
m._free(ptr);
console.log('PASS: music, boost, single shots, rapid burst, 15 stock and '+(words.length-15)+
  ' custom names with matching follow-up, '+rewound+' replay frames matched');
