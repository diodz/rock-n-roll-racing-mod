// Drive both entry paths with controller input. Use the Family build and
// this device's library, without modifying a career or injecting menu state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/family/rnr.js';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const m=await create({wasmBinary:read('family/rnr.wasm')});
const game=prepare(m,read('build/game.rnrlib'),original());
const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const title=1,main=2,count=3,level=4;
const start=0x1000,confirm=0x8000,down=0x400,up=0x800,right=0x100;
const page=()=>m._rnr_opening_active();
const parked=m._rnr_instructions();

function tick(a=0,b=0){
  const flags=m._rnr_play_step(0,0,0,0,a,b,0,0,1);
  assert.ok(flags>0 && flags&1,m.UTF8ToString(m._rnr_error())||'Opening stalled');
  const n=m._rnr_read_audio();
  assert.ok(n>0,'Opening lost audio');
  if(page())assert.equal(m._rnr_instructions(),parked,'Compatibility CPU advanced inside opening');
  return Buffer.from(m.HEAPU8.buffer,m._rnr_pcm(),n*4);
}
function tap(button,ticks=2){
  tick(button);
  for(let i=1;i<ticks;i++)tick();
}
function wait(done,limit,label){
  for(let i=0;i<limit && !done();i++)tick();
  assert.ok(done(),label+' '+JSON.stringify(game.status));
}
function picture(){
  const p=m._rnr_menu_pixels(game.status.choice,0);
  assert.ok(p,'Missing opening frame');
  return Buffer.from(m.HEAPU8.slice(p,p+256*224*4));
}
function rewind(ticks,button=0){
  game.save(19);
  const before=picture();
  const sound=Array.from({length:ticks},(_,i)=>Buffer.from(tick(i?0:button)));
  const hash=game.hash(),after=picture();
  game.restore(19);
  assert.ok(picture().equals(before),'Restored opening picture changed');
  for(let i=0;i<ticks;i++)assert.ok(tick(i?0:button).equals(sound[i]),'Opening audio diverged');
  assert.equal(game.hash(),hash,'Opening replay diverged');
  assert.ok(picture().equals(after),'Replayed opening picture changed');
}
function rejectInvalidPage(){
  game.save(19);
  const {core,state}=game.localCopy(19);
  // A difficulty page cannot be restored before a player count is set.
  // Recompute the checksum to exercise the scene validator itself.
  const offset=m._rnr_classic_size(),session=offset-88*4;
  const bytes=new DataView(core.buffer,core.byteOffset,core.byteLength);
  assert.equal(bytes.getUint32(session+4,true),14);
  core[offset+2]=level;
  let hash=bytes.getUint32(0,true);
  for(let i=session+8;i<offset+8;i+=4)hash=Math.imul(hash^bytes.getUint32(i,true),16777619);
  bytes.setUint32(session,hash,true);
  tick();
  const current=game.hash();
  assert.throws(()=>game.localRestore(core,state),/Invalid or incompatible/);
  assert.equal(game.hash(),current,'Rejected restore changed the live menu');
}
function local(button=0){
  m._rnr_play_input(button,0,0,0);
  const flags=m._rnr_play_local();
  assert.ok(flags>=0,m.UTF8ToString(m._rnr_error()));
  if(flags&1)assert.ok(m._rnr_read_audio()>0);
  assert.equal(m._rnr_instructions(),parked);
}
function difficulty(seats){
  wait(()=>page()===level,8,'Missing difficulty');
  assert.equal(r[0xbff],Math.min(seats,2));
  assert.equal(game.status.seats,Math.max(2,seats));
  tick(0,down|confirm);
  tick();
  assert.equal(page(),level,'P2 advanced difficulty');
  assert.equal(r[0x13b8],0,'P2 moved difficulty');
}

try{
  assert.equal(m._rnr_frame(),1045);
  tick();
  assert.equal(page(),title);
  const initial=picture();
  tap(start,12);
  assert.equal(page(),title);
  assert.ok(!picture().equals(initial),'Title failed to fade');
  rewind(20);
  assert.equal(page(),title);
  tick();
  assert.equal(page(),main);
  rejectInvalidPage();
  game.save(17);
  rewind(6,down);
  assert.equal(r[0x13b8],1,'Password not selected');
  tap(confirm);
  assert.equal(page(),count);
  assert.ok(!game.countScreen(),'Password entered career setup');
  tap(down);
  tap(confirm);
  wait(()=>game.status.mode===8 && r[0x35f]===15,300,'Missing password entry');
  assert.equal(r[0xbff],2);

  game.restore(17);
  tap(up);
  assert.equal(r[0x13b8],2,'Main cursor did not wrap to Versus');
  tap(confirm);
  assert.equal(page(),count);
  assert.ok(!game.countScreen(),'Versus entered career setup');
  tap(down);
  tap(confirm);
  assert.equal(page(),count);
  rewind(1);
  assert.equal(page(),level,'Versus difficulty missing on tick three');
  difficulty(2);
  tap(down);
  tap(confirm);
  wait(()=>game.status.mode===24,420,'Missing Versus driver select');
  assert.deepEqual([r[0x31c],r[0x336]],[1,1]);

  game.restore(17);
  tap(confirm);
  assert.ok(game.countScreen());
  game.save(18);
  for(let seats=1;seats<=4;seats++){
    game.restore(18);
    for(let i=1;i<seats;i++){
      local(right);
      local();
    }
    assert.equal(game.status.choice,seats);
    if(seats>1){
      local(confirm);
      assert.ok(game.status.setup);
      m._rnr_play_setup_done(0);
      local(confirm);
      assert.ok(!game.status.setup && game.countScreen(),'Held confirm reopened setup');
      local();
      local(confirm);
      assert.ok(game.status.setup);
      m._rnr_play_setup_done(1);
    }else local(confirm);
    for(let i=0;i<6;i++)local();
    difficulty(seats);
    rewind(5,up);
    assert.equal(r[0x13b8],2,'Difficulty did not wrap to Warrior');
    tap(confirm);
    assert.equal(r[0x35f],14);
    rewind(5);
    for(let light=8;light>=0;light--){
      tick();
      assert.equal(r[0x35f],light,'Incorrect exit fade');
      assert.equal(page(),level,'Opening released before fade completed');
    }
    wait(()=>m._rnr_menu_active(),450,'Missing career driver select');
    assert.deepEqual([r[0x31b],r[0x31c],r[0x336]],[1,0,2]);
    assert.equal(page(),0);
  }
  for(let seats=2;seats<=4;seats++){
    atCount(game,seats);
    assert.equal(page(),count);
    assert.equal(game.status.choice,seats);
    rewind(6);
    difficulty(seats);
  }
  tap(confirm);
  wait(()=>m._rnr_menu_active(),450,'Missing online driver select');
  assert.equal(r[0x336],0,'Rookie did not remain selected');
  game.restore(16);
  tap(0,638);
  assert.equal(page(),title,'Attract started early');
  tick();
  assert.equal(r[0x35f],14,'Attract missed the title timeout');
  wait(()=>!page(),20,'Title never timed out');
  wait(()=>r[0xf0e]===3 && r[0x35f]===15,400,'Missing attract demo');
  assert.equal(m._rnr_race_active(),1);
  assert.equal(m._rnr_instructions(),0);
  const auto=8;
  for(let i=0;i<180;i++){
    assert.equal(m._rnr_play_step(auto,auto,0,0,0,0,0,0,1),1);
    assert.ok(m._rnr_read_audio());
  }
  assert.equal(m._rnr_race_active(),1,'Automatic gas skipped the demo');
  assert.equal(m._rnr_ring_save(game.pool,0),0,'Demo was eligible for prediction');
  game.save(18);
  const run=()=>{
    for(let i=0;i<360;i++)tick();
    const live=m._rnr_race_ram();
    assert.ok(live && m.HEAPU8[live+0xc41],'Demo driver made no checkpoint progress');
    return game.hash();
  };
  const demo=run();
  tick(start);
  wait(()=>page()===title,10,'Start did not exit the demo');
  game.restore(18);
  assert.equal(run(),demo);
  wait(()=>page()===title,1600,'Attract did not return to title');
  assert.deepEqual([r[0xbff],r[0x31c],r[0x328],r[0xf0e]],[0,0,0,1]);
  assert.equal(m._rnr_instructions(),0);
  tap(start);
  wait(()=>page()===main,40,'Cannot start after attract');
  console.log('PASS native opening, 1-4 local, 2-4 online, difficulty, Password, Versus, attract and replay');
}finally{
  game.dispose();
}
