// Compare a pre-6B build to today's browser engine. Keep both builds private.
// Before rebuilding, save rnr.js and rnr.wasm in .cache/phase6b/base/family
// and .cache/phase6b/base/build. Use --reference DIR for a different root.
// node scripts/phase6-parity.mjs [--local] [--seats 3] [--frames 240]
// Node runs the actual game logic and camera preparation, without a GPU.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {advanceToTitle} from '../web/engine.js';
import {boot} from '../web/family/game.js';
import {raceInput} from '../web/family/benchmark.js';
import {createRaceViews} from '../web/race-views.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const {values}=parseArgs({options:{
  reference:{type:'string',default:resolve(root,'.cache/phase6b/base')},
  local:{type:'boolean'},seats:{type:'string'},frames:{type:'string',default:'240'}
}});
const local=values.local, seats=Number(values.seats??(local?1:4)), frames=Number(values.frames);
assert.ok(Number.isInteger(seats)&&seats>=(local?1:2)&&seats<=4,'Unsupported seat count');
const all=(1<<seats)-1;
assert.ok(Number.isInteger(frames)&&frames>=60&&frames<=1200,'--frames must be 60–1200');
const target=local?'build':'family';
const library=local?null:readFileSync(resolve(root,'.local/build/game.rnrlib'));
const graphics={wide:true,hd:true,light:5};
// The large HD maps share a buffer and are compared separately below.
const metadata=({tiles,owners,effects,visible,light,...view})=>view;

async function engine(reference) {
  const dir=reference?resolve(values.reference,target):resolve(root,'.local',target);
  const js=!reference&&local?resolve(root,'web/build/rnr.js'):resolve(dir,'rnr.js');
  const {default:factory}=await import(pathToFileURL(js).href);
  const m=await factory({wasmBinary:readFileSync(resolve(dir,'rnr.wasm'))});
  if(local)assert.ok(m._rnr_boot());
  else boot(m,library);
  if(!reference)m._rnr_native_race(1);
  advanceToTitle(m);
  const views=createRaceViews(m),size=m._rnr_state_size(),slots=m._malloc(2*size);
  assert.ok(size&&slots);
  const bytes=(p,n)=>Buffer.from(m.HEAPU8.buffer,p,n);
  const ram=bytes(m._rnr_career_ram(),0x20000),menu=bytes(m._rnr_menu(),4);
  return {
    m,ram,menu,
    hash:()=>m._rnr_state_hash()>>>0,
    pixels:()=>bytes(m._rnr_pixels(),256*224*4),
    save(slot) {
      const p=slots+size*slot;
      assert.ok(m._rnr_state_write(p,size));
      return bytes(p,size);
    },
    restore(slot) {
      assert.ok(m._rnr_state_read(slots+size*slot,size));
      views.reset();
    },
    resume(bytes,pixels) {
      // The solo local session retains two controller slots.
      m.HEAPU8.set(bytes,slots+size);
      assert.ok(m._rnr_play_resume(slots+size,size,2));
      m.HEAPU8.set(pixels,m._rnr_pixels());
      views.reset();
    },
    step(pad,replay=false) {
      let flags;
      if(local&&!replay){
        m._rnr_play_input(...pad);
        flags=m._rnr_play_local();
      }else flags=m._rnr_play_step(...pad,...pad,+replay);
      if(flags<0 || !(flags&1))throw Error(m.UTF8ToString(m._rnr_error())||'Session stalled');
      const n=m._rnr_read_audio();
      if(!n)throw Error('Missing audio');
      return bytes(m._rnr_pcm(),n*4);
    },
    draw(mask=1) {
      const extras=[],result=views.render(mask,graphics,extras);
      return {result,extras};
    }
  };
}
const old=await engine(true),next=await engine(false),pair=[old,next];
const fast=()=>next.m._rnr_native_frames();
// The old offline build synchronized sound on every bus access. Its four
// scheduling diagnostics change when using the family's clock batching.
// Compare everything else including SMP/DSP state, CPU port digest, timing
// and audio. Leave live slots untouched and verify raw checksums on restore.
function localState(e,slot){
  const state=Buffer.from(e.save(slot)),apu=state.indexOf('RNRAPU04');
  assert.ok(apu>0);
  const session=state.length-88*4;
  assert.equal(state.readUInt32LE(session+4),2);
  state.fill(0,0,4);                       // core checksum
  state.fill(0,apu+56,apu+72);             // sync_calls, rendezvous_hash
  state.fill(0,apu+108,apu+112);           // max_sync_master_delta
  state.fill(0,apu+116,apu+120);           // max_followup_sync_master_delta
  state.fill(0,session,session+4);         // session checksum
  return state;
}
function matchState(where,slot=1){
  if(local)assert.ok(localState(old,slot).equals(localState(next,slot)),where);
  else assert.equal(next.hash(),old.hash(),where);
}
let cameras=0,classic=0;
function compare(pad,{replay=false,read=false,mask=1}={}) {
  const at=' at frame '+old.m._rnr_frame();
  const audio=next.step(pad,replay);
  assert.ok(old.step(pad,replay).equals(audio),'PCM'+at);
  const count=old.m._rnr_render_count();
  assert.equal(next.m._rnr_render_count(),count,'Camera availability'+at);
  if(!replay&&count){
    assert.equal(count,seats);
    const a=old.draw(mask),b=next.draw(mask);
    assert.equal(a.result.cameras.length,mask===1?1:seats);
    assert.equal(b.result.cameras.length,a.result.cameras.length);
    for(const [i,buf] of a.result.cameras.entries()){
      assert.ok(Buffer.from(buf).equals(Buffer.from(b.result.cameras[i])),'Pixels '+i+at);
      assert.ok(Buffer.from(a.extras[i]).equals(Buffer.from(b.extras[i])),'Maps '+i+at);
      assert.deepEqual(metadata(b.result.views[i]),metadata(a.result.views[i]),'HUD '+i+at);
    }
    cameras+=a.result.cameras.length;
  }
  // Classic mode and the local screenshot/save path need the complete frame.
  if(!replay&&(!count||read)){
    assert.ok(old.pixels().equals(next.pixels()),'Classic fallback'+at);
    classic++;
  }
  matchState('Session'+at);
  return audio;
}

// Drive the actual menus. Replay most waiting frames, then present every
// frame during the transition to the starting grid and back to the podium.
let last,age=0,selected=false;
for(let f=1045;!old.m._rnr_render_count();f++){
  assert.ok(f<6500,'Grid timeout');
  if(seats>1&&!selected&&old.m._rnr_play_count_screen()){
    for(const e of pair)assert.ok(e.m._rnr_play_select(seats));
    selected=true;
  }
  const mode=old.ram[0x355],turn=old.menu[1]||old.ram[0x33c];
  const key=[mode,turn,old.menu[2],old.ram[0xbff]].join('/');
  if(key!==last){last=key;age=0;}
  ++age;
  const pad=[0,0,0,0];
  if(f===1200)pad[0]=0x1000;
  if(f===1350||(f>=1400&&mode===12&&age%100===70))pad[0]=0x8000;
  if([6,10,24].includes(mode)&&age===140)pad[turn]=0x8000;
  compare(pad,{replay:f%40!==0&&mode!==2&&!old.m._rnr_event(1),read:true});
}
assert.equal(old.m._rnr_render_count(),seats);
const start=fast();
for(let i=0;i<240;i++){
  if(i===36||i===48)next.m._rnr_native_race(+(i===48));
  const before=fast();
  compare(raceInput(i),{read:i%13===0||(i>=35&&i<=49),mask:i%30===0?all:1});
  if(i>=36&&i<48)assert.equal(fast(),before,'Opt-out ignored');
  if(i===87){
    // Demand a Classic image through the snapshot API before reading pixels.
    // Restore it over a different deferred frame at the following tick.
    assert.equal(fast(),before+1);
    assert.ok(next.m._rnr_save());
    const pixels=Buffer.from(old.pixels()),hash=next.hash();
    next.save(0);
    next.step(raceInput(i+1));
    assert.ok(next.m._rnr_restore());
    assert.ok(next.pixels().equals(pixels),'Restored machine picture');
    next.restore(0);
    old.save(0);
    old.restore(0);
    assert.equal(next.hash(),hash,'Restored machine modified the live slot');
  }
}
assert.ok(fast()>start,'No deferred race frames');
if(local)matchState('Local save bytes differ',0);
else assert.ok(old.save(0).equals(next.save(0)),'Ring bytes differ');
// Quicksave stores a separate classic image beside the machine state.
// Load the previous build's slot after rendering a different frame.
if(local&&seats===1){
  const bytes=Buffer.from(old.save(0)),pixels=Buffer.from(old.pixels()),hash=old.hash();
  assert.ok(next.pixels().equals(pixels),'Quicksave image');
  compare(raceInput(240));
  for(const e of pair){
    e.resume(bytes,pixels);
    assert.ok(e.pixels().equals(pixels),'Paused restore image');
    assert.equal(e.hash(),hash,'Quicksave state');
    assert.ok(e.save(0).equals(bytes),'Restored original slot differs');
  }
}
const checkpoint=new Map(pair.map(e=>[e,e.hash()])),branch=Array.from({length:8},(_,i)=>raceInput(i+240));
const forward=branch.map(pad=>({audio:Buffer.from(compare(pad)),hash:next.hash()}));
for(const e of pair){
  e.restore(0);
  assert.equal(e.hash(),checkpoint.get(e),'Rollback restore');
}
const beforeReplay=fast();
for(const [i,pad] of branch.entries()){
  assert.ok(compare(pad,{replay:true}).equals(forward[i].audio),'Replayed audio');
  assert.equal(next.hash(),forward[i].hash,'Replayed session');
}
assert.equal(fast(),beforeReplay,'Replay should not prepare display frames');
compare(raceInput(248),{read:true});
// Start opens and closes the game's own pause screen. It must replace the
// race picture on the first eligible frame, then return to the native camera.
let paused=0;
for(let t=0;t<270;t++){
  compare([t===100||t===230?0x1000:0,0,0,0]);
  if(old.ram[0x355]===32){
    assert.equal(next.m._rnr_render_count(),0);
    paused++;
  }
}
assert.ok(paused>=100,'Pause screen never held');
assert.equal(next.m._rnr_render_count(),seats,'Race failed to resume');
// Fix only finishing order and remaining laps. Let the game handle the exit.
for(const e of pair){
  e.ram.set([0,1,2,3],0xefd);
  e.ram.fill(0,0xef1,0xef5);
}
let podium=0;
for(let i=0;i<800&&podium<45;i++){
  compare([0,0,0,0]);
  if(old.ram[0x355]===18)podium++;
}
assert.equal(podium,45,'Podium timeout');
console.log(target+' '+seats+'P matched '+cameras+' camera views, '+classic+
  ' classic frames, PCM, '+(local?'simulation state':'session hashes')+', eight rollback ticks, pause and podium.');

// Separate timing pass. Alternate order, local cameras only, no classic pixel
// requests, parity hashing, network traffic, compositor or browser timers.
const times=new Map(pair.map(e=>[e,[]]));
for(const e of pair)e.restore(0);
const timedStart=fast();
for(let i=0;i<60+frames;i++){
  const pad=raceInput(i+240);
  for(const e of i%2?pair:[next,old]){
    const t=performance.now();
    if(!local)e.save(1);
    e.step(pad);
    const {result}=e.draw(local?all:1);
    const elapsed=performance.now()-t;
    assert.equal(result?.cameras.length,local?seats:1);
    if(i>=60)times.get(e).push(elapsed);
  }
}
assert.equal(fast()-timedStart,frames+60,'Timing pass missed native rendering');
console.log('Deferred '+(fast()-timedStart)+' of '+(frames+60)+' race frames including warmup.');
matchState('Timed run diverged');
for(const [e,samples] of times){
  samples.sort((a,b)=>a-b);
  const pct=p=>samples[Math.ceil(samples.length*p)-1].toFixed(3);
  console.log((e===old?'Reference':'Candidate')+' '+(local?seats:1)+'-view tick, '+frames+
    ' samples: median '+pct(.5)+' ms, p95 '+pct(.95)+' ms');
}
