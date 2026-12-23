// Run with node --test scripts/race-transfer.test.mjs after building both
// browser targets. Compare transfers from the same private race and tick.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import createRacer from '../.local/family/rnr.js';
import {createRaceViews} from '../web/race-views.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';
import {prepare,atCount} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const bytes=buffers=>buffers.reduce((sum,b)=>sum+b.byteLength,0);

async function startGrid(t){
  const m=await createRacer({wasmBinary:read('family/rnr.wasm')});
  const game=prepare(m,read('build/game.rnrlib'),original());
  t.after(()=>game.dispose());
  for(let f=1045;f<=5100;f++){
    const [a,b,c,d]=gridInput(f);
    assert.ok(m._rnr_drivers(4,c,d));
    assert.ok(m._rnr_step_replay(a,b));
    assert.ok(m._rnr_read_audio());
  }
  assert.equal(m._rnr_render_count(),4);
  return {m,game};
}

test('packed Family map retains every visible tile, flip, owner, camera pixel and light',async t=>{
  const {m,game}=await startGrid(t);
  const hash=game.hash(),local=createRaceViews(m);
  let message,after;
  globalThis.postMessage=(frame,transfer)=>{
    after=bytes(transfer);
    message=structuredClone(frame,{transfer});
    game.ack();
  };
  t.after(()=>{delete globalThis.postMessage;});
  for(const [mask,hd,light] of [[1,true,5],[10,true,27],[15,true,0],[4,false,0]]){
    // Begin both draws with identical camera and particle history.
    m._rnr_camera_reset();
    const extras=[],full=local.render(mask,{wide:true,hd,light},extras);
    const transfer=[...full.cameras,...extras],before=bytes(transfer);
    const baseline=structuredClone(full,{transfer});
    m._rnr_camera_reset();
    game.display(mask,hd,light);
    game.show();
    assert.equal(game.hash(),hash);
    assert.deepEqual(message.cameras,baseline.cameras);
    assert.equal(message.views.length,baseline.views.length);
    let saved=0;
    for(const [i,view] of message.views.entries()){
      if(!hd){assert.deepEqual(view,baseline.views[i]);continue;}
      const {effects,tiles,owners,visible,...expected}=baseline.views[i];
      const {packed,tiles:words,...metadata}=view;
      assert.deepEqual(metadata,expected);
      assert.equal(packed,true);
      assert.equal(words.length,view.width*view.height);
      for(let k=0;k<words.length;k++){
        const fx=effects[k];
        assert.equal(words[k],tiles[k]!==65535 ? tiles[k]&0xc3ff :
          (fx&0x3fff)<96*128 ? fx+1024 : 65535-owners[k]);
      }
      saved+=effects.byteLength+owners.byteLength+visible.byteLength;
      if(light){
        assert.equal(view.tiles.buffer,view.light.buffer);
        assert.equal(view.light[3],light);
        assert.ok(view.light.length>4);
        assert.equal((view.light.length-4)%6,0);
      }else assert.equal(view.light,undefined);
    }
    assert.equal(before-after,saved);
    t.diagnostic(`mask ${mask}, HD ${hd}, flags ${light}: ${before} → ${after} bytes (${saved} saved)`);
  }
});

test('live shots use the same winning source pixels in packed and full cameras',async t=>{
  const {m,game}=await startGrid(t);
  const views=createRaceViews(m);
  let frames=0,addresses=0;
  for(let tick=0;tick<600 && frames<6;tick++){
    const [a,b,c,d]=raceInput(tick+72);
    assert.ok(m._rnr_drivers(4,c,d) && m._rnr_step(a,b) && m._rnr_read_audio());
    if(tick%5)continue;
    const wide=frames%2===0;
    const render=effectMap=>{
      views.reset();
      return views.render(15,{wide,hd:true,effectMap,light:0},[]);
    };
    const full=render(true);
    if(!full?.views.some(v=>v.sprites.length))continue;
    const hash=game.hash(),packed=render(false);
    assert.equal(hash,game.hash());
    assert.deepEqual(packed.cameras,full.cameras);
    let count=0;
    for(const [i,view] of packed.views.entries()){
      const other=full.views[i];
      assert.deepEqual(view.hud,other.hud);
      assert(view.packed && !view.effects && !view.owners);
      for(let k=0;k<view.tiles.length;k++){
        const word=view.tiles[k],addr=word&16383;
        const decoded=addr>=1024 && addr<13312?word-1024:65535;
        const expected=other.effects[k];
        assert.equal(decoded,(expected&16383)<12288?expected:65535);
        if(decoded!==65535)count++;
      }
    }
    if(count){frames++;addresses+=count;}
  }
  assert.equal(frames,6);
  t.diagnostic(addresses+' effect pixels across both camera widths');
});

test('battery saver halves race pictures and preserves every PCM block and game state',async t=>{
  const {game}=await startGrid(t);
  t.after(()=>{delete globalThis.postMessage;});
  game.save(18);
  function run(saver){
    game.restore(18);
    game.display(1,true,saver?0:5,saver);
    const audio=[],pictures=[],states=[];
    game.setSound(({tick,audio:pcm,replace})=>{
      assert.equal(tick,audio.length);
      assert.ok(!replace && pcm.byteLength);
      audio.push(pcm);
    },()=>true);
    globalThis.postMessage=frame=>{
      assert.equal(frame.cameras.length,1);
      pictures.push(frame.tick);
      game.ack();
    };
    for(let tick=0;tick<300;tick++){
      game.advance(raceInput(tick+72),[0,0,0,0],false,tick);
      states.push(game.hash());
    }
    assert.equal(audio.length,300);
    return {audio,pictures,states};
  }
  const full=run(false),saver=run(true);
  assert.deepEqual(full.pictures,Array.from({length:300},(_,i)=>i));
  assert.deepEqual(saver.pictures,full.pictures.filter(tick=>tick%2===0));
  assert.deepEqual(saver.states,full.states);
  for(const [i,pcm] of full.audio.entries())assert.deepEqual(saver.audio[i],pcm,'PCM at tick '+i);
});

test('retired camera buffers reduce churn without changing pixels, light maps or race state',async t=>{
  const {m,game}=await startGrid(t);
  game.save(18);
  function run(mask,frames,reuse){
    game.restore(18);
    const views=createRaceViews(m), hash=createHash('sha256'), returned=new WeakSet();
    let fresh=0,total=0,displayed=[];
    for(let n=0;n<frames;n++){
      const [a,b,c,d]=raceInput(n+72);
      assert.ok(m._rnr_drivers(4,c,d) && m._rnr_step(a,b) && m._rnr_read_audio());
      const extras=[];
      const frame=views.render(mask,{wide:true,hd:true,light:5,effectMap:false},extras);
      const transfer=[...frame.cameras,...extras];
      for(const buffer of transfer){
        total+=buffer.byteLength;
        if(!returned.has(buffer))fresh+=buffer.byteLength;
      }
      const message=structuredClone(frame,{transfer});
      for(const pixels of message.cameras)hash.update(new Uint8Array(pixels));
      // The backing store includes the variable length lighting commands.
      for(const view of message.views)hash.update(new Uint8Array(view.tiles.buffer));
      if(reuse){
        // Keep the latest pixels available for context loss until replaced.
        const retired=[...displayed,...message.views.map(v=>v.tiles.buffer)];
        displayed=message.cameras;
        const back=structuredClone(retired,{transfer:retired});
        for(const data of back)returned.add(data);
        views.recycle(back);
      }
    }
    return {result:[game.hash(),hash.digest('hex'),total],fresh};
  }
  for(const [mask,frames] of [[1,600],[15,150]]){
    const before=run(mask,frames,false), after=run(mask,frames,true);
    assert.deepEqual(after.result,before.result);
    assert.ok(after.fresh<before.fresh/4);
    const rate=bytes=>(bytes/frames*60/1e6).toFixed(2);
    t.diagnostic(`mask ${mask}, ${frames} frames, new buffer storage at 60 Hz: ${rate(before.fresh)} → ${rate(after.fresh)} MB/s`);
  }
});

test('spare display storage is bounded and excludes duplicates, detached buffers and the heap',()=>{
  const heap=new Uint8Array(64);
  const pool=createRaceViews({_rnr_camera_reset(){},_rnr_camera_begin(){},HEAPU8:heap});
  const data=new ArrayBuffer(64),detached=new ArrayBuffer(64),oversized=new ArrayBuffer(342*224*4+1);
  structuredClone(detached,{transfer:[detached]});
  pool.recycle([heap.buffer,detached,oversized,data,data]);
  assert.equal(pool.take(64),data);
  const next=pool.take(64);
  assert.notEqual(next,data);
  assert.notEqual(next,heap.buffer);
  assert.notEqual(pool.take(0),detached);
  assert.notEqual(pool.take(oversized.byteLength),oversized);
  const inputs=Array.from({length:24},()=>new ArrayBuffer(64));
  pool.recycle(inputs);
  const retained=new Set(Array.from({length:24},()=>pool.take(64)));
  assert.equal(inputs.filter(data=>retained.has(data)).length,12);
});

test('a muted four-player finish fades every camera and restores directly into results',async t=>{
  const m=await createRacer({wasmBinary:read('family/rnr.wasm')});
  const game=prepare(m,read('build/game.rnrlib'),{...original(),laps:[[1,2]]});
  let frame;
  globalThis.postMessage=(d,transfer)=>{frame=structuredClone(d,{transfer});game.ack();};
  t.after(()=>{game.dispose();delete globalThis.postMessage;});
  atCount(game,4);
  game.display(15,true,5);
  const idle=[0,0,0,0];
  const step=(pads=idle)=>game.advance(pads,pads,true,0,true);
  for(let tick=0;tick<6000 && !m._rnr_race_active();tick++){
    const {mode,turn}=game.status, pads=idle.slice();
    if(tick%55===3 && [6,10,12,24].includes(mode))pads[turn]=0x8000;
    step(pads);
  }
  assert(m._rnr_race_active());
  const live=()=>new Uint8Array(m.HEAPU8.buffer,m._rnr_race_ram(),0x20000);
  const next=raceRoute(live());
  for(let n=0;n<7000 && m._rnr_race_active() && m._rnr_finish_light()===15;n++)
    step(racePads(live(),next));
  for(let level=14;level>0;level--){
    game.show();
    assert.equal(frame.finishLight,level/15);
    assert.equal(frame.cameras.length,4);
    if(level===7)game.save(18);
    step();
  }
  // Replay never painted menus. The backing buffer still contains a stale
  // picture, so every tick before the podium must explicitly present black.
  function expectBlack(){
    game.show();
    assert.equal(frame.pixels.byteLength,256*224*4);
    assert(!frame.cameras && !frame.scene?.art.length && !frame.standings && !frame.prize);
    assert(new Uint32Array(frame.pixels).every(c=>c===0xff000000));
  }
  for(let n=0;n<200 && game.status.mode!==18;n++){
    expectBlack();
    step();
  }
  assert.equal(game.status.mode,18);
  // The second driver enters from the left. Preserve the visible part of
  // the original portrait in HD even while the sprite X byte wraps.
  const second=new Set();
  for(let n=0;n<320;n++){
    step();
    game.show();
    for(const item of frame.scene.art)if(item.y===80)second.add(item.x);
  }
  assert.deepEqual([...second],Array.from({length:31},(_,i)=>-56+8*i));
  game.save(19);
  game.show();
  assert.equal(frame.finishLight,1);
  assert.equal(frame.scene.background,'scene-84');
  assert.equal(frame.scene.art.length,3);
  const podium=frame.pixels;
  game.restore(18);
  game.show();
  assert.equal(frame.finishLight,7/15);
  assert.equal(frame.cameras.length,4);
  game.restore(19);
  game.show();
  assert.equal(frame.finishLight,1);
  assert.deepEqual(frame.pixels,podium);
  step([0,0,0x8000,0]);
  // The native handoff fades the podium itself to black and opens the
  // garage on the next tick, without an intermediate loading screen.
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  for(let light=14;light>=0;light--){
    assert.equal(game.status.mode,18);
    assert.equal(ram[0x35f],light);
    if(!light)expectBlack();
    step();
  }
  assert.equal(game.status.mode,10);
  assert(m._rnr_shop_active(),'Second-round garage stayed on the compatibility path');
  assert.equal(m._rnr_instructions(),0);
  game.show();
  assert.equal(frame.finishLight,1);
  assert.equal(frame.scene.mode,10);
  assert.equal(frame.scene.art.filter(a=>a.id.startsWith('hero-')).length,2);
});
