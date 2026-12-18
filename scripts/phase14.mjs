// Compare two real Family modules. The engine wrapper owns one worker's
// globals, so run them sequentially. All fixtures stay in this process.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {atCount,boot,captureTitle,catchUp,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {InputLog} from '../web/family/storage.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {previewDir,compatDir,firstDir,previousDir,awardsDir,skidDir,verifiedFile,primaryPins,pins,firstPins,previousPins,awardsPins,skidPins} from '../server/family/compat.mjs';
import {checkLoader,loadFamilyEngine} from '../server/cloudflare/family-preflight.mjs';

const library=readFileSync(new URL('../.local/build/game.rnrlib',import.meta.url));
const digest=bytes=>createHash('sha256')
  .update(bytes instanceof ArrayBuffer?new Uint8Array(bytes):bytes).digest('hex');
const paired=process.argv.includes('--migration');
async function load(role){
  if(!paired && role==='current')return loadFamilyModule(false);
  const [dir,expected]={current:[previewDir,primaryPins],first:[firstDir,firstPins],
    previous:[previousDir,previousPins],awards:[awardsDir,awardsPins],skid:[skidDir,skidPins],compat:[compatDir,pins]}[role];
  const loader=new URL('rnr.js',dir);
  await verifiedFile('rnr.js',loader,expected);
  const wasmBinary=await verifiedFile('rnr.wasm',new URL('rnr.wasm',dir),expected);
  return (await import(loader)).default({wasmBinary});
}
function coldState(m){
  boot(m,library);
  assert.ok(m._rnr_independent(1) && m._rnr_native_flow(1));
  const size=m._rnr_state_size(), p=m._malloc(size);
  assert.ok(p);
  function bytes(){
    assert.equal(m._rnr_frame(),0);
    assert.ok(m._rnr_state_write(p,size));
    return digest(m.HEAPU8.subarray(p,p+size));
  }
  try{
    const first=bytes();
    assert.ok(m._rnr_reset());
    assert.equal(bytes(),first,'Reset and cold boot differ');
    return first;
  }finally{m._free(p);}
}
function checkpoint(game){
  game.save(18);
  return game.localCopy(18);
}

// The negative controls are valid on the release, with exactly the same
// rules and slot size. A broken checksum or wrong pack would be a false pass.
async function legacyFixtures(){
  const m=await load('compat'), game=prepare(m,library,original());
  try{
    game.legacyTitle();
    assert.ok(m._rnr_instructions()>0);
    const title=captureTitle(m);
    assert.ok(title?.length && m._rnr_reset() && m._rnr_title() && m._rnr_restore());
    atCount(game,4,false,true);
    const old=checkpoint(game);
    game.localRestore(old.core,old.state);
    assert.ok(m._rnr_instructions()>0);
    return {title,...old};
  }finally{game.dispose();}
}
function rejectLegacy(game,old){
  const m=game.module, before=digest(checkpoint(game).core);
  assert.equal(m._rnr_render_count(),4);
  // Test both the original length and a full-length incompatible payload.
  const resized=old.core.slice(0,game.localSize);
  assert.throws(()=>atCount(game,4,false,true),/standard Family/);
  assert.equal(digest(checkpoint(game).core),before,'Rejected older opening changed the race');
  assert.throws(()=>game.localRestore(old.core,old.state),/Invalid/);
  assert.throws(()=>game.localRestore(resized,old.state),/Invalid or incompatible/);
  assert.equal(digest(checkpoint(game).core),before,'Rejected checkpoint changed the race');
  m.FS.writeFile('/race.scsnap',old.title);
  for(const op of ['_rnr_title','_rnr_restore']){
    assert.equal(m[op](),0,op+' accepted a legacy snapshot');
    assert.equal(digest(checkpoint(game).core),before,op+' changed the race after rejection');
  }
}

async function run(role,reference,old){
  const m=await load(role), cold=coldState(m);
  assert.equal(!!m._rnr_native_only?.(),role!=='compat');
  if(reference){
    assert.equal(cold,reference.cold,'Cold checkpoint bytes differ');
    assert.equal(m._rnr_native_flow(0),0);
    assert.equal(m._rnr_step_replay(0,0),0,'Advanced with the native flow disabled');
    assert.equal(m._rnr_frame(),0);
    assert.equal(m._rnr_instructions(),0);
    assert.equal(m._rnr_native_flow(1),1);
  }
  const game=prepare(m,library,original());
  const log=new InputLog(), samples=[], pictures=[], inputs=[], stream=[];
  let frame;
  globalThis.postMessage=message=>{frame=message;game.ack();};
  function picture(){
    game.show();
    const images=frame.cameras??[frame.pixels];
    assert.equal(images.length,game.status.driving?4:1);
    assert.ok(images.every(image=>image?.byteLength));
    return [m._rnr_frame(),game.hash(),...images.map(digest)];
  }
  function step(pads,replay=false){
    const flags=m._rnr_play_step(...pads,...pads,+replay);
    assert.ok(flags>0 && flags&1,m.UTF8ToString(m._rnr_error())||'Simulation stalled');
    const n=m._rnr_read_audio(), p=m._rnr_pcm();
    assert.ok(n>500 && n<560,'Discontinuous stereo output');
    assert.equal(m._rnr_instructions(),0);
    if(!replay && !reference && role!=='compat')stream.push(Buffer.from(m.HEAPU8.subarray(p,p+n*4)));
    return [m._rnr_frame(),flags,n,digest(m.HEAPU8.subarray(p,p+n*4))];
  }
  try{
    const title=captureTitle(m);
    assert.ok(title?.length);
    // A historical file can carry build-specific pointers rebound on load.
    // Compare portable session bytes before and after loading the file.
    const titleState=digest(checkpoint(game).core);
    if(reference)assert.equal(titleState,reference.titleState,'Title checkpoint bytes differ');
    pictures.push(picture());
    m.FS.writeFile('/race.scsnap',reference?.title??title);
    assert.ok(m._rnr_title(),'Native title rejected');
    assert.equal(digest(checkpoint(game).core),titleState,'Cached title changed the full slot');
    assert.deepEqual(picture(),pictures[0],'Title cache changed the first frame');
    atCount(game,4);
    pictures.push(picture());
    let last,age=0,route,race=0,mid,offset,firstSale;
    for(let t=0;t<16000;t++){
      const {mode,turn,phase,choice,driving,results}=game.status;
      const key=[mode,turn,phase,choice].join('/');
      if(key!==last){last=key;age=0;}
      ++age;
      if(results && age===320)break;
      let pads=[0,0,0,0];
      if(driving){
        const p=m._rnr_race_ram(), ram=m.HEAPU8.subarray(p,p+0x20000);
        route??=raceRoute(ram);
        pads=racePads(ram,route);
        race++;
        if(race===240){
          if(old)rejectLegacy(game,old);
          offset=t;
          mid=checkpoint(game);
          if(reference)assert.equal(digest(mid.core),digest(reference.mid.core),'Race checkpoint bytes differ');
          assert.ok(m._rnr_ring_stride()<game.localSize/2 && m._rnr_ring_save(game.pool,0));
        }
      }else if(mode===12 && age%100===70)pads[0]=0x8000;
      else if([6,10,24].includes(mode) && age===60)pads[turn]=0x8000;
      if(mode===6 && pads[turn])firstSale??=t;
      if(reference)assert.deepEqual(pads,reference.inputs[t],'Different controls at '+t);
      inputs.push(pads);
      log.append(pads,pads);
      samples.push(step(pads));
      if(reference)assert.deepEqual(samples[t],reference.samples[t],'Frame or PCM mismatch at '+t);
      if(!(t%60))pictures.push(picture());
      const span=mid?t-offset+1:0;
      if(span===12 || span===120){
        // Camera smoothing is local presentation state. Compare rendered
        // restores with the same empty history on both branches.
        game.resetViews();
        const expected=picture();
        if(span===12)assert.ok(m._rnr_ring_load(game.pool,0));
        else{
          const saved=reference?.mid??mid;
          game.localRestore(saved.core,saved.state);
        }
        for(let j=offset;j<=t;j++)
          assert.deepEqual(step(inputs[j],true),samples[j],'Replay drift at '+j);
        game.resetViews();
        assert.deepEqual(picture(),expected,'Restored cameras or race state changed at '+t);
      }
    }
    assert.ok(race>=360 && game.status.results && age===320,'Missing race or podium');
    const final=picture();
    pictures.push(final);
    if(reference){
      assert.equal(samples.length,reference.samples.length);
      assert.equal(pictures.length,reference.pictures.length);
      pictures.forEach((row,i)=>assert.deepEqual(row,reference.pictures[i],'State or pixels diverged at frame '+row[0]));
    }
    game.restore(17);
    assert.equal(await catchUp(game,log.rows,0),log.ticks);
    assert.deepEqual(picture(),final,'Cold input journal changed the podium');
    assert.equal(m._rnr_instructions(),0);
    const pcm=Buffer.concat(stream);
    stream.length=0;
    if(pcm.length){
      // Isolate the music and effects without changing the driver inputs.
      game.restore(17);
      for(const pads of inputs){
        m.HEAPU8[m._rnr_career_ram()+0x335]=1;
        step(pads);
      }
    }
    const bed=Buffer.concat(stream);
    stream.length=0;
    if(bed.length && ['awards','skid','current'].includes(role)){
      game.restore(17);
      for(const pads of inputs){
        const r=m._rnr_career_ram();
        m.HEAPU8[r+0x335]=m.HEAPU8[r+0x333]=1;
        step(pads);
      }
    }
    return {cold,title,titleState,mid,pictures,samples,inputs,firstSale,pcm,bed,music:Buffer.concat(stream),
      stride:m._rnr_ring_stride()};
  }finally{delete globalThis.postMessage;game.dispose();}
}

const target=paired?previewDir:new URL('../.local/family/',import.meta.url);
const loader=new URL('rnr.js',target);
if(paired)await verifiedFile('rnr.js',loader,primaryPins);
assert.throws(()=>checkLoader(readFileSync(loader,'utf8')),/Wrong game engine/);
const candidate=readFileSync(new URL('rnr.wasm',target));
await assert.rejects(loadFamilyEngine((await import(loader)).default,candidate),/native-only test build/);
const old=await legacyFixtures();
const release=await run('compat');
await run('first',release,old);
console.log('PASS native-only 4P parity,',release.samples.length,'ticks of stereo PCM,',
  release.pictures.length,'visual checkpoints, journal, ring, full resume and legacy rejection');

// The last Phase 14 build introduced its own race rules. Compare that
// revision to today's gameplay, independently of the new audio slot ABI.
const previous=await run('previous');
const current=await run('awards');
await run('awards',current,old);
assert.ok(current.stride<previous.stride/10);
assert.deepEqual(current.inputs,previous.inputs);
const pictures=game=>game.pictures.map(([frame,hash,...pixels])=>[frame,...pixels]);
assert.deepEqual(pictures(current),pictures(previous));
assert.equal(current.pcm.length,previous.pcm.length);
assert.ok(current.bed.equals(previous.bed),'Music or effects changed');
assert.ok(!current.pcm.equals(current.bed),'Missing commentary');
// The old processor could finish an instruction across a video boundary,
// delivering one extra stereo pair before the next announcer cue. Align
// that pair. The commentary ducks the same bed by at most one quarter.
for(let i=0;i<current.pcm.length;i+=4){
  const matches=offset=>{
    if(i+offset<0 || i+offset>=previous.pcm.length)return false;
    for(const k of [i,i+2]){
      const a=current.pcm.readInt16LE(k), b=previous.pcm.readInt16LE(k+offset);
      if(!offset){if(a!==b)return false;continue;}
      const delta=current.bed.readInt16LE(k)-previous.bed.readInt16LE(k+offset);
      const low=Math.max(-32768,Math.min(32767,b+Math.min(delta,.75*delta)));
      const high=Math.max(-32768,Math.min(32767,b+Math.max(delta,.75*delta)));
      // Each channel's product truncates toward zero independently.
      if(a<low-2 || a>high+2)return false;
    }
    return true;
  };
  if(!matches(0) && !matches(4))assert.fail('Unexpected commentary difference at stereo pair '+i/4);
}
console.log('PASS music and effects matched across',current.pcm.length/4,
  'stereo pairs, commentary within one sample');
console.log('PASS full native audio replay, unchanged race and podium, rewind bytes',
  previous.stride,'to',current.stride);

// The skid build added tire squeals on this route. The current dealer
// stops its motor after every purchase, even without horizontal input.
const skid=await run('skid');
await run('skid',skid,old);
assert.deepEqual(skid.inputs,current.inputs);
assert.deepEqual(pictures(skid),pictures(current));
assert.equal(skid.pcm.length,current.pcm.length);
assert.ok(skid.music.length && skid.music.equals(current.music),'Race music changed with effects off');
assert.ok(!skid.bed.equals(current.bed),'Missing skid effects');
assert.ok(!skid.pcm.equals(skid.bed),'Missing skid build commentary');
const live=await run('current');
await run('current',live,old);
// Delivery time now depends on how far the selected car must travel.
// Until the first sale, frames and audio must match the previous engine.
assert.ok(live.firstSale>0 && live.firstSale===skid.firstSale);
const prefix=game=>game.samples.slice(0,game.firstSale);
const initial=game=>pictures(game).filter(([frame])=>frame<=game.samples[game.firstSale-1][0]);
assert.deepEqual(prefix(live),prefix(skid));
assert.deepEqual(initial(live),initial(skid));
const delivery=game=>game.samples.slice(game.firstSale,game.firstSale+200).map(row=>row[3]);
assert.notDeepEqual(delivery(live),delivery(skid),'Dealer still plays the old pickup audio');
assert.ok(live.music.length && !live.music.equals(live.bed),'Missing live effects');
assert.ok(!live.pcm.equals(live.bed),'Missing live commentary');
console.log('PASS current race, podium, music, skid and dealer effects, full audio replay and restore');
