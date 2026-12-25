// Local-only integration test. Each device runs the real browser simulation
// in its own JS realm and WASM heap. The synthetic network exchanges control
// packets only, with jitter, asymmetric delay, duplicate packets and outages.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {isMainThread,parentPort,Worker,workerData} from 'node:worker_threads';
import {once} from 'node:events';
import {RollbackTimeline} from '../web/family/timeline.js';
import {InputLog,careerRules,replayEngine,nativeBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild} from '../web/family/storage.js';
import {boot,prepare,atCount,catchUp} from '../web/family/game.js';
import {packLibrary} from '../web/library.js';
import {SERIES,exampleSeries} from '../web/track-data.js';
import {designs,familyVehicles,grapplingHook} from '../web/motorsport.js';
import {original,rulePack} from '../web/family/rules.js';
import {raceInput} from '../web/family/benchmark.js';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {racePads} from './fixtures/race-pads.mjs';

const path=s=>new URL('../.local/'+s,import.meta.url);
const gas=32768, left=512, right=256;
// --reference DIR puts the remote peer and the audio/state mirror on a
// previous Family build. The measured peer runs the local release candidate
// unless --physics-native selects the instrumented build.
const {values:{reference:baseline,candidate}}=parseArgs({options:{
  reference:{type:'string'},candidate:{type:'string'}
},strict:false});
const mesh=process.argv.includes('--mesh');
const grapple=process.argv.includes('--grapple');
const dynamite=process.argv.includes('--dynamite');
const vulcan=dynamite || process.argv.includes('--vulcan');
if(grapple || vulcan)assert.ok(process.argv.includes('--objects'),'Use --grapple, --vulcan or --dynamite with --objects');
if(grapple)assert.ok(!vulcan && !process.argv.includes('--tour'),'Use --grapple with the Marauder');
const pauseAge=215;
const physicsNative=process.argv.includes('--physics-native');
const nativeOnly=process.argv.includes('--native-only');
if(candidate)assert.ok(!nativeOnly && !physicsNative,'--candidate selects a Family release');
if(nativeOnly)assert.ok(!physicsNative && baseline===undefined,
  '--native-only cannot be combined with --physics-native or --reference');
const useOpponents=process.argv.includes('--opponents');
const fullRace=process.argv.includes('--full-race');
const useObjects=process.argv.includes('--objects');
if(useObjects)assert.ok(fullRace,'--objects requires --full-race');
const verifyAudio=physicsNative || !!baseline || process.argv.includes('--verify-audio');
const autoGas=process.argv.includes('--auto-gas');
const singleView=verifyAudio || process.argv.includes('--single-view');

function snapshotReader(game){
  // Keep the timeline ring, both anchors, title and count slots untouched.
  const {module:m,localSize:size}=game, ptr=m._malloc(size);
  assert.ok(ptr);
  return ()=>{
    assert.ok(m._rnr_state_write(ptr,size));
    return Buffer.from(m.HEAPU8.buffer,ptr,size);
  };
}

// The first two wallets settle when the podium closes. The extra drivers
// receive their prizes as soon as their places are known. Reconstruct the
// agreed podium from the portable input history before checking both paths.
async function verifySettlement(game,ram,history,agreed,expectedHash,finish,seats,tour,checkMusic){
  game.restore(17);
  assert.equal(await catchUp(game,history.slice(0,agreed),0),agreed);
  assert.equal(game.hash(),expectedHash,'Cold replay of agreed podium');
  // A delayed action can dismiss the podium before the next 60-tick
  // agreement. Start the prize check on the actual first podium frame,
  // otherwise the initial balance can already include the award.
  if(agreed!==finish.tick){
    game.restore(17);
    assert.equal(await catchUp(game,history.slice(0,finish.tick),0),finish.tick);
  }
  assert.equal(ram[0x355],18,'Missing podium at recorded finish');
  const {ranks}=finish;
  assert.deepEqual([...ram.slice(0xc39,0xc3d)],ranks,'Confirmed places after replay');
  const wallet=i=>ram.slice(0xe06+4*i,0xe0a+4*i).reverse()
    .reduce((sum,b)=>100*sum+10*(b>>4)+(b&15),0);
  const {drivers,gameplay}=game.career;
  const prize=ranks.map(rank=>(gameplay?.prizes??[10000,7000,4000,0])[rank]);
  const points=ranks.map(rank=>[4,2,1,0][rank]);
  const balances=[wallet(0),wallet(1)];
  for(let i=2;i<seats;i++){
    const d=drivers[i-2];
    assert.deepEqual([d.races,d.points,d.last.rank,d.last.prize],[1,points[i],ranks[i],prize[i]]);
  }
  const idle=[0,0,0,0],accept=[gas,gas,gas,gas];
  const engine=game.module;
  const music=()=>new Uint32Array(engine.HEAPU8.buffer,engine._rnr_music_view(),7);
  const start=checkMusic && music()[3];
  let ducked=false,recovered=false;
  for(let t=0;t<900 && ram[0x355]===18;t++){
    if(checkMusic){
      const [scene,grid,,tick,,duck]=music();
      assert.equal(scene,2);
      assert.ok(grid>0 && tick>0);
      assert.equal(tick,engine._rnr_frame()-grid);
      assert.equal(tick,start+t,'Song clock stalled during awards');
      if(duck)ducked=true;
      else if(ducked)recovered=true;
    }
    // Stay on the results long enough for the podium animation to stop.
    const pads=(!checkMusic || t>=400) && t%40===35?accept:idle;
    game.advance(pads,pads,true,0,true);
  }
  if(checkMusic)assert.ok(ducked && recovered,'Award commentary should lower and restore the music');
  assert.notEqual(ram[0x355],18,'Podium did not close');
  for(let i=0;i<2;i++){
    assert.equal(wallet(i),balances[i]+prize[i],'P'+(i+1)+' prize after replay');
    assert.equal(ram[0x2a8+i],points[i],'P'+(i+1)+' points after replay');
  }
  assert.deepEqual(game.career.drivers,drivers,'Duplicate award on podium exit');
  if(tour){
    const m=game.module, standings=new Uint32Array(m.HEAPU8.buffer,m._rnr_tour_view(),28);
    assert.equal(standings[2],1,'Counted the same race twice');
    for(let i=0;i<4;i++)assert.equal(standings[5+5*i],points[i],'Tour points after replay');
  }
}

async function device({id,mask,seats,rules,measure,verifyAudio,autoGas,physicsNative,nativeOnly,fullRace,useObjects,grapple,vulcan,dynamite,baseline,candidate}) {
  const native=physicsNative && measure;
  const compareBytes=measure && (native || !!baseline);
  // Historical builds may use a different scheduling policy. Give both
  // models the same lead for byte comparisons. Current-only runs adapt.
  const adaptive=!baseline;
  async function load(predecessor){
    const override=predecessor && baseline?pathToFileURL(resolve(baseline,'rnr.js')):
      native && !predecessor?path('physics-native/rnr.js'):
      candidate?pathToFileURL(resolve(candidate,'rnr.js')):undefined;
    const m=await loadFamilyModule(nativeOnly,override);
    if(predecessor || !native)assert.equal(typeof m._rnr_physics_stats,'undefined','Expected a Family release');
    return m;
  }
  const m=await load(!measure);
  const checkMusic=!nativeOnly && !physicsNative && !candidate && (!baseline || measure);
  if(native)assert.equal(m._rnr_physics_native?.(),1,'Build the native physics target');
  const stats=native?new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_stats(),29):null;
  if(id) assert.ok(m._malloc(96*id)); // Require different heap addresses.
  const library=physicsNative || m._rnr_native_only?.() ? readFileSync(path('build/game.rnrlib')) :
    packLibrary(readFileSync(path("rom/Rock n' Roll Racing (USA).sfc")));
  // Native-only release comparisons need the native opening on both sides.
  // The older Phase 8 diagnostic builds still use classic ticks and slots.
  const independent=!physicsNative && (!baseline || !!m._rnr_native_only?.());
  // A historical Dynamite replay must use the old 3 HP blast on the
  // configurable engine, while the old binary has it built in.
  const referenceBuild=baseline &&
    createHash('sha256').update(readFileSync(resolve(baseline,'rnr.wasm'))).digest('hex');
  if(referenceBuild && measure){
    // The wheel seed enters the saved state even before the gap qualifies.
    // Use the same career rules as the worker restoring this recording.
    const {careerBuild}=replayEngine(nativeBuild,referenceBuild,false);
    m._rnr_legacy_divisions?.(+(careerBuild===twoDivisionBuild));
    m._rnr_legacy_spin_voice?.(+(careerBuild===nameOnlyBuild));
    m._rnr_legacy_prizes?.(+(careerBuild===twoDivisionBuild || careerBuild===singleDivisionBuild));
  }
  const replayRules=module=>referenceBuild && dynamite && module._rnr_weapon_damage
    ? careerRules({build:referenceBuild,rules}) : rules;
  const game=prepare(m,library,replayRules(m),null,independent);
  atCount(game,seats);
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const turns=[], history=new InputLog(), packets=[], confirmedHashes=new Map();
  let previous,started,raceTick,resumed=false,finish;
  const testBoostJump=useObjects && rules.vehicles && !rules.fleet;
  let hookSlot=-1,hookImpact=false;
  let jetsOnly=false,midairNitro=false,boostedJump=false,burst=false,lit=false,detonated=false;
  const normal=[], corrected=[];
  let images=0, replacements=0, batches=0, replayed=0, audioChecks=0;
  const actual=[], expected=[], prior=new Map();
  function capture({audio,tick,replace,corrections}){
    if(corrections){
      batches++;
      const words=new Uint32Array(corrections);
      for(let i=0;i<words.length;){
        const at=words[i++], frames=words[i++];
        assert(frames>0 && i+frames<=words.length);
        replacements++;
        if(verifyAudio)actual.push([at,true,Buffer.from(corrections,i*4,frames*4)]);
        i+=frames;
      }
    }else{
      assert(!replace,'Unexpected unbatched correction');
      if(verifyAudio)actual.push([tick,false,Buffer.from(audio)]);
    }
  }
  // Optionally run the very same packet deliveries in a second module with
  // unfiltered callbacks and compare every PCM record before and after rewind.
  let mirror,reference,compareState,actualState,expectedState,restored,restores=0;
  if(measure && verifyAudio){
    // engine.js owns one module per worker. Isolate the reference engine
    // so preparing it cannot redirect the measured engine's reads.
    const {familyEngine}=await import('../web/engine.js?mirror');
    const core=await load(true);
    const base=boot(core,library),pack=rulePack(rules);
    if(pack){
      const p=core._malloc(pack.length);
      assert(p);
      core.HEAPU8.set(pack,p);
      assert(core._rnr_assets(p,pack.length));
      core._free(p);
    }
    mirror=familyEngine(core,base,replayRules(core),pack,independent);
    mirror.bootTitle(null);
    atCount(mirror,seats);
    assert.equal(mirror.hash(),game.hash());
    if(compareBytes){
      actualState=snapshotReader(game);
      expectedState=snapshotReader(mirror);
      compareState=tick=>{
        assert.equal(restored,undefined,'Missing restore on the stock engine');
        if(stats)assert.equal(stats[8]+stats[9],0,'Vehicle mismatch at tick '+tick+' '+stats.slice(8,16).join('/'));
        assert.ok(actualState().equals(expectedState()),'Rollback state differs at tick '+tick);
      };
      compareState(0);
    }
    reference=new RollbackTimeline({module:core,pool:mirror.pool,seats,localSeatMask:mask,adaptive,
      onRewind:compareBytes?tick=>{
        assert.equal(tick,restored?.tick,'Rollback restore target differs');
        assert.ok(restored.state.equals(expectedState()),'Restored bytes differ at tick '+tick);
        restores++;
        restored=undefined;
      }:undefined,
      epoch:1,retainLog:false,frame(tick,replay,n){
        const p=core._rnr_pcm(), pcm=Buffer.from(core.HEAPU8.slice(p,p+4*n));
        if(!replay || !pcm.equals(prior.get(tick)??Buffer.alloc(0)))expected.push([tick,replay,pcm]);
        prior.set(tick,pcm);
        prior.delete(tick-16);
        if(replay)audioChecks++;
      }});
  }
  if(measure) {
    game.display(mask,true,5);
    game.setSound(capture);
    // Consume the worker's actual HD camera and replacement audio messages.
    // The other worker simulates remote seats without drawing a second view.
    globalThis.postMessage=msg=>{
      if(msg.type==='frame'){
        if(msg.cameras){
          assert.equal(msg.cameras.length,1);
          images++;
        }
        game.ack();
      } else assert.fail('Unexpected presentation message '+msg.type);
    };
  }
  const tl=new RollbackTimeline({
    // Observe the restore before either engine starts to replay delayed inputs.
    onRewind:compareBytes?tick=>{restored={tick,state:actualState()};}:undefined,
    frame:(tick,replay,n)=>{
      if(measure && game.racing())game.frame(tick,replay,n);
      else if(reference && n)capture({tick,replace:replay,audio:m.HEAPU8.slice(m._rnr_pcm(),m._rnr_pcm()+n*4).buffer});
    },
    corrections:measure?game.corrections:undefined,
    onAnchor:(tick,slot,hash)=>{
      assert.equal(hash,game.hash(),'Anchor checksum disagrees at '+tick);
      assert.equal(slot,18+((tick/60)&1));
    },
    seats,localSeatMask:mask,epoch:1,retainLog:false,adaptive,
    module:m,pool:game.pool,resetViews:game.resetViews,
    send:(packet,reliable)=>{
      if(packet.type==='hash')confirmedHashes.set(packet.tick,packet.hash);
      packets.push({packet,reliable});
    },
    onRuns:rows=>history.appendRuns(rows,seats),
    onMismatch:(tick,mine,remote,from)=>assert.fail(
      'Mismatched game state at '+tick+' for mask '+mask+' vs '+from+': '+mine+' vs '+remote)
  });
  function drive() {
    const {mode,turn,phase,choice,driving}=game.status;
    const key=[mode,turn,phase,choice].join('/');
    if(key!==previous) {
      previous=key;
      started=tl.tick;
      if([6,10,24].includes(mode)) turns.push([mode,turn]);
    }
    const age=tl.tick-started;
    if(driving) {
      if(raceTick===undefined) {
        raceTick=tl.tick;
        if(rules.tour){
          const t=new Uint32Array(m.HEAPU8.buffer,m._rnr_tour_view(),28);
          assert.deepEqual([t[0],t[1],t[24]],[2,3,seats]);
        }
        if(rules.circuit===SERIES) {
          assert.equal(m._rnr_series_round(),0);
          assert.equal(ram[0x13bf],240);
          assert.equal(ram[0x1f40],rules.series.rounds[0].laps);
          assert.ok(m._rnr_track_stats(10)>0,'Missing championship pickups');
        }
        if(rules.circuit===37) {
          assert.equal(ram[0x13bf],37);
          assert.equal(ram[0x1f40],2);
          assert.ok(m._rnr_track_stats(10)>0,'Missing authored pickups');
        }
        assert.deepEqual(turns,[24,6,10].flatMap(scene=>
          Array.from({length:seats},(_,car)=>[scene,car])));
        assert.deepEqual([...ram.slice(0x29c,0x29c+seats)],[0,1,3,2].slice(0,seats));
        assert.deepEqual([...ram.slice(0xdf2,0xdf2+seats)],[vulcan?5:3,2,2,3].slice(0,seats));
        assert.deepEqual([...ram.slice(0x2a2,0x2a2+seats)],[4,0,5,3].slice(0,seats));
        if(rules.vehicles)for(let car=0;car<seats;car++){
          const model=ram[0xdf2+car];
          const design=rules.fleet?.cars[rules.fleet.seats[car]-1];
          const code=ram[0xe3b+car];
          const actual=[ram[0xe33+car],ram[0xe37+car],code<8?(6+code)&7:code];
          assert.deepEqual(actual,(design??rules.vehicles[model]).equipment,'Equipment on P'+(car+1));
        }
      }
      if(!fullRace)return raceInput(tl.tick-raceTick);
      const live=m._rnr_race_active?.() ? m.HEAPU8.subarray(m._rnr_race_ram(),m._rnr_race_ram()+0x20000) : ram;
      const pads=racePads(live);
      if(useObjects && ram[0x328]===1){
        if(grapple && tl.tick-raceTick<325){
          const elapsed=tl.tick-raceTick;
          // Steer P2 across the starting straight into P1's lane. Launch
          // just before the first 60-tick agreement eligible for a pause.
          const fire=Math.ceil((raceTick+pauseAge)/60)*60-12;
          if(hookSlot>=0 && live[0xf11+hookSlot] && live[0x11b1+hookSlot]===253)hookImpact=true;
          const heading=live[0xc7b],aim=elapsed<180?16:12;
          const steer=heading===aim?0:heading>aim?right:left;
          // A short tap during the simulated outage forces a repair.
          const launch=elapsed===114?gas:tl.tick===fire?0x4000:0;
          return [launch,(elapsed<230?gas:0)|steer,0,0];
        }
        // Send ordinary presses through the same delayed input path as
        // steering. Vary by seat to exercise other players' corrections.
        for(let i=0;i<seats;i++){
          const phase=(tl.tick-raceTick+19*i)%180;
          if(vulcan && !i){
            // Send a sustained trigger, then let go between bursts.
            if(phase<42)pads[0]|=0x4000;
            if(dynamite){
              // Drop on the first straight and exercise a simultaneous burst.
              if(phase===4 || phase===60)pads[0]|=0x80;
              for(let k=0;k<48;k+=2)if(live[0xf11+k]){
                if(live[0x11b1+k]===250)lit=true;
                if(lit && live[0x11b1+k]===251)detonated=true;
              }
            }else{
              if(phase===12)pads[0]|=0x40;
              if(phase===24)pads[0]|=0x80;
            }
            if(live[0xe95]>0 && live[0xe95]<5)burst=true;
            continue;
          }
          if(testBoostJump && live[0xdf2+i]===2){
            const jumping=live[0xc7e+i] && !live[0xe91+4*7+i];
            const boosting=live[0xe5b+i] && !live[0xe91+4*6+i];
            if(i===1){
              // Separate P2's launch and Nitro taps by more
              // than the prediction window so each peer sees Jets alone.
              if(phase===0)pads[i]|=0x4000;
              if(phase===12)pads[i]|=0x40;
              if(phase===26)pads[i]|=0x80;
              if(jetsOnly && jumping && boosting)midairNitro=true;
              jetsOnly=jumping && !live[0xe5b+i] && live[0xe91+4*6+i]>0;
              continue;
            }
            // P3 keeps the reverse order, with both taps inside the window.
            if(phase===64)pads[i]|=0x40;
            if(jumping && boosting)boostedJump=true;
          }
          if(phase%60===0)pads[i]|=[0x4000,0x80,0x40][phase/60];
        }
      }
      return pads;
    }
    const local=[0,0,0,0];
    if(mode===12 && age%100===70) local[0]=gas;
    if(mode===24 && turn===2 && age===70) local[2]=right;
    // Buying the hatch first leaves the claw over the Marauder for P2–P4.
    if(mode===6 && age===70){
      if(vulcan && (turn===1 || turn===2))local[turn]=right;
      if(!vulcan && turn===3)local[3]=left;
    }
    if(vulcan && mode===6 && turn===0 && (age===70 || age===90))local[0]=right;
    if([6,10,24].includes(mode) && age===140) local[turn]=gas;
    return local;
  }
  parentPort.on('message',async msg=>{
    if(msg.kind==='resume') {
      // The reset scope includes the game, every local slot, journal and
      // controller history. Restore from a verified local count checkpoint.
      assert.ok(!resumed);
      resumed=true;
      tl.rewindToConfirmed();
      game.restore(17);
      history.truncate(msg.tick);
      const tick=await catchUp(game,history.rows,0);
      assert.equal(tick,msg.tick);
      assert.equal(game.hash(),confirmedHashes.get(tick),
        'Reconstructed game must match its original verified race state');
      assert.ok(game.racing());
      if(grapple){
        // Reconstruct the shot from the agreed input journal.
        const r=m.HEAPU8.subarray(m._rnr_race_ram());
        for(let k=0;k<48;k+=2)if(r[0xf11+k] && r[0x11b1+k]===249)hookSlot=k;
        assert.ok(hookSlot>=0,'No Grappling Hook at the reconstructed checkpoint');
      }
      mask=msg.mask;
      if(measure)game.display(mask,true,5);
      tl.reset({epoch:2,startTick:tick,localSeatMask:mask});
      if(reference){
        reference.rewindToConfirmed();
        mirror.restore(17);
        await catchUp(mirror,history.rows,0);
        assert.equal(mirror.hash(),game.hash());
        compareState?.(tick);
        reference.reset({epoch:2,startTick:tick,localSeatMask:mask});
        prior.clear();
      }
      confirmedHashes.clear();
      parentPort.postMessage({hash:game.hash(),tick});
      return;
    }
    if(msg.kind==='close') {
      tl.rewindToConfirmed();
      assert.equal(tl.tick,history.ticks);
      if(fullRace)assert.ok(finish && finish.tick<=msg.agreed,'Unconfirmed podium');
      if(vulcan)assert.ok(burst,'P1 did not fire a partial Vulcan belt');
      if(dynamite)assert.ok(lit && detonated,'P1 did not plant and detonate Dynamite');
      if(grapple)assert.ok(hookImpact,'Restored Grappling Hook did not turn into impact sparks');
      if(testBoostJump){
        assert.ok(midairNitro,'P2 did not spend Nitro after taking off with Jump Jets');
        if(seats>=3)assert.ok(boostedJump,'P3 did not spend Jump Jets under Nitro');
      }
      let physics;
      if(compareBytes){
        assert.equal(reference.rewindToConfirmed(),tl.tick);
        compareState(tl.tick);
        assert.ok(restores>0,'No rollback restores observed');
      }
      if(native){
        const sum=(a,b)=>stats.slice(a,b).reduce((s,n)=>s+n,0);
        const drive=stats[24],position=stats[25];
        assert.ok(stats.slice(0,8).every(n=>n>0),'Missing car movement');
        assert.equal(drive,sum(0,4),'Skipped native drive commit');
        assert.equal(position,sum(4,8),'Skipped native position commit');
        assert.equal(stats[27],drive,'Skipped native steering commit');
        assert.equal(stats[28],drive,'Skipped native speed limit commit');
        const [pairs,hits,horizontal,vertical,walls,rebounds,falls,landings,hard,writes]=
          new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_contacts(),10);
        assert.ok(writes && pairs && walls,'Missing native contact checks');
        assert.equal(hits,horizontal,'Missing horizontal collision response');
        assert.equal(hits,vertical,'Missing vertical collision response');
        if(fullRace)assert.ok(hits && rebounds,'No car or wall impacts during race');
        const [terrain,,,,,takeoffs,flight,,updates,shifts]=
          new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_elevation(),10);
        assert.ok(terrain && updates,'Missing native terrain checks');
        if(fullRace)assert.ok(flight && shifts,'Missing in-flight integration');
        const nav=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_navigation(),15);
        const bots=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_bots(),10);
        const rivals=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_rivals(),12);
        assert.ok(nav[8] && nav[11] && nav[14],'Missing native route updates');
        const automatic=[...nav.slice(4,8)];
        for(let car=0;car<4;car++){
          assert.ok(nav[car],'Missing driver dispatch');
          assert.equal(automatic[car],car<seats?0:nav[car],'Wrong driver for P'+(car+1));
        }
        assert.equal(bots[0],automatic.reduce((sum,v)=>sum+v,0),'Missing bot input pass');
        assert.equal(rivals[0]-rivals[1],3*rivals[8],'Incomplete rival scan');
        assert.equal(rivals[8]>0,seats<4,'Unexpected bot item control');
        if(seats===4)assert.ok(rivals.slice(2,11).every(n=>!n),'Bot actions in all-human race');
        const drivers=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_opponents(),20);
        const plans=Array.from({length:4},(_,i)=>drivers[5*i]);
        for(let i=0;i<4;i++){
          assert.equal(plans[i]>0,i>=seats && !!rules.opponents?.[i],'Unexpected custom controls at P'+(i+1));
          if(fullRace && plans[i])assert.ok(drivers[5*i+4]>0,'No cornering decisions at P'+(i+1));
        }
        const progress=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_laps(),8);
        const places=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_standings(),6);
        const end=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_finish(),9);
        const pickups=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_pickups(),12);
        const damage=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_damage(),10);
        const recovery=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_respawn(),12);
        const motion=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_object_motion(),12);
        const scans=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_object_hits(),12);
        const life=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_object_life(),11);
        const spawn=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_object_spawn(),8);
        const batch=new Uint32Array(m.HEAPU8.buffer,m._rnr_physics_object_batch(),6);
        assert.ok(life[0] && life[1] && life[10],'Missing native object passes');
        if(useObjects){
          assert.ok(spawn[0] && spawn[7] && motion[0] && motion[11],'Missing launch or movement');
          assert.ok(scans[0] && scans[11] && life[2] && life[6],'Missing collision scan or slot reuse');
          assert.ok(batch.every(Boolean),'Missing direct object steps under rollback');
        }
        assert.ok(pickups[0] && pickups[1] && pickups[11] && damage[9] && recovery[0] && recovery[11],
          'Missing native pickup, damage or recovery checks');
        assert.ok(progress[0] && progress[7] && places[0] && places[5] && end[0] && end[8],
          'Missing native race progress');
        if(fullRace){
          const finished=finish.remaining.filter(n=>!n).length;
          const completed=finish.remaining.reduce((sum,n)=>sum+finish.laps-n,0);
          assert.ok(progress[5]>=completed && places[1]>=finished && places[2]>=4-finished,
            'Missing lap, natural finish or assigned place');
          assert.ok(end[2] && end[4]>=15 && end[5] && end[6],'Incomplete finish countdown');
          assert.ok(places[3]>=4 && places[4]===places[3],'Incomplete native podium');
        }
        physics={drive,position,restores,pairs,hits,walls,rebounds,falls,landings,hard,
          terrain,takeoffs,flight,shifts,automatic,opponents:rivals[2],botActions:rivals[6]+rivals[7],
          collections:pickups[5]+pickups[6]+pickups[7],wrecks:damage[8],respawns:recovery[5],
          launches:spawn[0],movements:motion[0],scans:scans[0],impacts:scans[8],releases:life[6],
          objectInstructions:batch[4],plans,
          laps:progress[5],finishers:places[1],podiumPlaces:places[3],exits:end[6]};
      }
      const {rows}=history;
      const timing=values=>{
        values.sort((a,b)=>a-b);
        const ms=p=>+values[Math.ceil(p*values.length)-1].toFixed(2);
        return {count:values.length,medianMs:ms(.5),p95Ms:ms(.95)};
      };
      const view=measure ? {images,replayed,replacements,batches,audioChecks} : undefined;
      // Comparing state adds snapshot costs inside the timed step.
      if(compareBytes)view.restores=restores;
      if(measure && !compareBytes)Object.assign(view,{normal:timing(normal),corrected:timing(corrected)});
      const agreedHash=confirmedHashes.get(msg.agreed), hash=game.hash();
      if(fullRace)await verifySettlement(game,ram,history,msg.agreed,agreedHash,finish,seats,rules.tour,checkMusic);
      parentPort.postMessage({tick:tl.tick,rows,hash,stats:tl.stats,view,physics,agreedHash,finish});
      game.dispose();
      mirror?.dispose();
      return;
    }
    packets.length=0;
    for(const {packet,from} of msg.batch){
      const accepted=tl.receive(packet,from);
      if(reference)assert.equal(reference.receive(packet,from),accepted);
    }
    if(fullRace && m._rnr_music_view && game.racing()){
      const [scene]=new Uint32Array(m.HEAPU8.buffer,m._rnr_music_view(),7);
      assert.equal(scene,1,'Race music should start on the grid');
      // A remote listener can mute the score without changing any hashes.
      if(id)m._rnr_music_volume(0);
    }
    const input=drive();
    if(autoGas)for(let i=0;i<seats;i++){
      // Mix manual and assisted drivers, including changes during prediction.
      if((i+Math.floor(tl.tick/120))%3!==0){
        if(fullRace && game.racing())input[i]^=gas;
        input[i]|=8;
      }
    }
    const start=measure && performance.now();
    const priorBatches=batches;
    const result=tl.step(input);
    if(measure && game.racing() && result.advanced)
      (result.replayed ? corrected : normal).push(performance.now()-start);
    replayed+=result.replayed;
    if(reference){
      assert.deepEqual(reference.step(input),result);
      compareState?.(tl.tick);
      assert.deepEqual(actual,expected,'Changed PCM at tick '+tl.tick);
      // The unfiltered module independently identifies every altered
      // record. A steering correction can leave the entire soundtrack intact.
      const changed=expected.some(([,replay])=>replay);
      assert.equal(batches-priorBatches,+changed,'Expected one batch per changed step at '+tl.tick);
      actual.length=expected.length=0;
    }
    assert.ok(history.ticks>=tl.agreed && history.ticks<=tl.confirmed);
    if(confirmedHashes.has(tl.agreed))assert.equal(tl.agreedHash,confirmedHashes.get(tl.agreed));
    if(fullRace && !finish && ram[0x355]===18 && ram[0x356]===6){
      const ranks=[...ram.slice(0xc39,0xc3d)],laps=ram[0x1f40];
      assert.deepEqual([...ranks].sort(),[0,1,2,3]);
      // The last human starts the coast. At the fade, a computer driver
      // can still be approaching the line with either stock or custom AI.
      // Require every human across and check partial laps independently.
      const remaining=[...ram.slice(0xef1,0xef5)], gates=[...ram.slice(0xc41,0xc45)];
      assert.ok(laps>0);
      for(let car=0;car<4;car++){
        assert.equal(ram[0xefd+ranks[car]],car,'Wrong car at finish');
        const left=remaining[car];
        if(left){
          assert.ok(car>=seats && left<laps,'Unfinished car '+JSON.stringify({car,seats,left,laps}));
          if(!rules.opponents?.[car]){
            assert.equal(left,1,'Stock driver fell more than a lap behind');
            assert.ok(gates[car]>=15*laps-1,'Stock driver did not reach the last sector');
          }
          // The last marker arms the line. A trailing bot can have every
          // checkpoint and still be short of the actual finish stripe.
          assert.ok(gates[car]>=15*(laps-left) && gates[car]<=15*(laps-left+1),
            'Invalid partial lap '+JSON.stringify({remaining,gates,ranks,car,laps}));
          assert.ok(remaining.every((n,i)=>n || ranks[i]<ranks[car]),'Trailing car ahead of finisher');
        }else assert.equal(gates[car],15*laps,'Missing gates');
      }
      if(m._rnr_music_view){
        const [scene,grid,winner,tick]=new Uint32Array(m.HEAPU8.buffer,m._rnr_music_view(),7);
        assert.equal(scene,2,'Expected the awards music scene');
        assert.ok(grid>0);
        if(checkMusic)assert.equal(tick,m._rnr_frame()-grid);
        assert.equal(winner,1+ranks.indexOf(Math.min(...ranks.slice(0,seats))));
      }
      finish={tick:tl.tick,ranks,laps,remaining,gates};
    }
    parentPort.postMessage({tick:tl.tick,raceTick,agreed:tl.agreed,finish,
      confirmed:tl.confirmed,stats:tl.stats,packets});
  });
  parentPort.postMessage({hash:game.hash()});
}

async function main() {
  const seats=process.argv.includes('--two')?2:process.argv.includes('--three')?3:4;
  const masks=mesh?Array.from({length:seats},(_,i)=>1<<i):
    singleView?[1,(1<<seats)-2]:seats===2?[2,1]:seats===3?[1,6]:[5,10];
  const rules=process.argv.includes('--championship')?{...original(),circuit:SERIES,series:exampleSeries()}:
    process.argv.includes('--switchback') ?
    {...original(),circuit:37,laps:[[37,2]]} : {...original(),laps:[[1,2]]};
  if(useOpponents)rules.opponents=[1,2,9,5]; // Include human seats to test ownership.
  // A pre-hatch reference cannot install six-row dealer packs.
  if(grapple || vulcan || process.argv.includes('--vehicles'))rules.vehicles=baseline && !vulcan?familyVehicles().slice(0,5):familyVehicles();
  if(grapple)rules.vehicles[3].equipment[0]=grapplingHook;
  if(dynamite)assert.deepEqual(rules.vehicles[5].equipment,[8,9,7]);
  else if(vulcan)rules.vehicles[5].equipment=[8,6,7]; // Original Vulcan replay fixture.
  if(process.argv.includes('--tour')){
    rules.tour={mode:2,target:3};
    rules.fleet={seats:[1,2,3,1],cars:designs.slice(0,3)};
    rules.drivers=Array.from({length:8},(_,i)=>({name:'PILOT '+i,planet:'EARTH',role:i+1,
      bonus:[0,0,0,0],ability:1+i%2,portrait:Buffer.alloc(2080,2).toString('base64'),voice:''}));
  }
  const workers=masks.map((mask,id)=>new Worker(new URL(import.meta.url),{
    workerData:{id,mask,seats,rules,measure:singleView && !id,verifyAudio,autoGas,physicsNative,nativeOnly,fullRace,useObjects,grapple,vulcan,dynamite,baseline,candidate}
  }));
  const exchange=async next=>Promise.all(workers.map(async (w,i)=>{
    const received=once(w,'message');
    if(next) w.postMessage(next(i));
    return (await received)[0];
  }));
  let seed=50;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const queue=new Map();
  function deliver(t,sender,peer) {
    for(const {packet,reliable} of peer.packets) {
      const age=peer.tick-peer.raceTick;
      for(let to=0;to<masks.length;to++){
        if(to===sender)continue;
        if(!reliable && (random()<.01 || (sender===0 && age>=110 && age<131))) continue;
        const due=t+4+sender+Math.floor(random()*3);
        const inbox=queue.get(due)??masks.map(()=>[]);
        const message={from:masks[sender],packet};
        inbox[to].push(message);
        if(!reliable && random()<.05) inbox[to].push(message);
        queue.set(due,inbox);
      }
    }
  }
  try {
    const initial=await exchange();
    assert.ok(initial.every(p=>p.hash===initial[0].hash));
    console.log(workers.length+' independent WASM workers matched the initial '+seats+'-seat checkpoint.');
    let originalRace,atPause;
    for(let t=0;t<(fullRace?20000:6300);t++) {
      const inbox=queue.get(t);
      queue.delete(t);
      const peers=await exchange(i=>({batch:inbox?.[i]||[]}));
      peers.forEach((p,i)=>deliver(t,i,p));
      const agreed=Math.min(...peers.map(p=>p.agreed));
      const active=peers.every(p=>p.raceTick!==undefined);
      if(active && !originalRace) {
        assert.ok(peers.every(p=>p.raceTick===peers[0].raceTick));
        originalRace=peers[0].raceTick;
        console.log('Hero, dealership, color and garage selections reached the race at tick '+originalRace+'.');
      }
      if(active && !atPause && agreed>=originalRace+pauseAge) {
        assert.ok(peers.every(p=>p.stats.rollbacks>0 && p.stats.mismatches===0));
        assert.ok(peers[1].stats.repairs>0);
        console.log('Before pause',JSON.stringify(peers.map(p=>p.stats)));
        atPause=agreed;
        if(mesh)masks.push(masks.shift());
        else {
          masks[0]=singleView?1<<Math.min(2,seats-1):seats===2?1:seats===4?3:5;
          masks[1]=((1<<seats)-1)^masks[0];
        }
        const restored=await exchange(i=>({kind:'resume',tick:atPause,mask:masks[i]}));
        for(const p of restored.slice(1))assert.deepEqual(restored[0],p);
        console.log('Confirmed controller journal replay and reassignment matched at tick '+atPause+'.');
      }
      if(atPause && agreed>atPause+160 && (!fullRace || peers.every(p=>p.finish && agreed>=p.finish.tick))) {
        const final=await exchange(()=>({kind:'close',agreed}));
        assert.ok(Number.isInteger(final[0].agreedHash));
        for(const p of final.slice(1))assert.equal(final[0].agreedHash,p.agreedHash,'Final agreed checkpoint');
        if(fullRace){
          for(const p of final.slice(1))assert.deepEqual(final[0].finish,p.finish,'Peers disagree on the podium');
          console.log('Confirmed network finish',final[0].finish);
          if(grapple)console.log('Grappling Hook survived the pause and released on impact across all peers.');
        }
        if(physicsNative)console.log('Native commits through confirmed tick '+final[0].tick,final[0].physics);
        if(singleView){
          const {view}=final[0];
          assert(view.images>350 && view.replayed>0);
          assert(view.batches<=view.replacements && view.replacements<view.replayed);
          // Require multi-tick coverage on the scripted inputs that cause
          // sound effects. A full lap driven with steering alone may not.
          if(seats===4 && !rules.circuit && !rules.tour && (!fullRace || useObjects))
            assert(view.batches>0 && view.batches<view.replacements,'Expected multiple changed ticks in a correction batch');
          if(verifyAudio)assert.equal(view.audioChecks,view.replayed);
          console.log('One camera, simulated packet delivery, including presentation work',JSON.stringify(view));
        }
        assert.ok(final.every(p=>p.stats.rollbacks>0 && p.stats.mismatches===0));
        const log=new InputLog(final[0].rows).slice(0,agreed),hashes=new Map();
        for(const p of final){
          assert.deepEqual(log,new InputLog(p.rows).slice(0,agreed));
          if(hashes.has(p.tick))assert.equal(hashes.get(p.tick),p.hash);
          hashes.set(p.tick,p.hash);
        }
        console.log('PASS through verified tick '+agreed+' after seat changes.',JSON.stringify(final.map(p=>p.stats)));
        return;
      }
    }
    assert.fail('Timed out entering or finishing the network race.');
  } finally {
    await Promise.all(workers.map(w=>w.terminate()));
  }
}

if(isMainThread) await main();
else await device(workerData);
