// Drive the shared options screen through real garage turns and checkpoints.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/family/rnr.js';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {menuView} from '../web/new-game.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const m=await create({wasmBinary:read('family/rnr.wasm')});
const game=prepare(m,read('build/game.rnrlib'),original());
const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const confirm=0x8000,up=0x800,down=0x400,left=0x200,right=0x100;
const options=()=>!!m._rnr_options_active(),garage=()=>m._rnr_shop_active() && r[0x355]===10;
const cursor=()=>r[0x13b8],switches=()=>[r[0x334],r[0x333],r[0x335]];
const picture=()=>{
  const p=m._rnr_menu_pixels(0,0);
  assert.ok(p,'No menu picture');
  return Buffer.from(m.HEAPU8.slice(p,p+4*256*224));
};
function tick(key=0,seat=0,hold=false,replay=true){
  const held=[0,0,0,0],edges=[0,0,0,0];
  (hold?held:edges)[seat]=key;
  assert.ok(m._rnr_play_step(...held,...edges,+replay)>=0,m.UTF8ToString(m._rnr_error()));
  const n=m._rnr_read_audio();
  return Buffer.from(m.HEAPU8.slice(m._rnr_pcm(),m._rnr_pcm()+4*n));
}
function wait(done,label,limit=1200){
  while(!done() && limit-->0)tick();
  assert.ok(done(),label+' mode '+r[0x355]);
}
function pcm(n,replay=true){
  return Buffer.concat(Array.from({length:n},()=>tick(0,0,false,replay)));
}
function checkpoint(){
  game.save(19);
  const seen=picture(),hash=game.hash();
  tick();
  game.restore(19);
  assert.equal(game.hash(),hash,'Snapshot changed the state');
  assert.deepEqual(picture(),seen,'Snapshot changed the picture');
}
function visit(seat){
  assert.ok(garage());
  assert.equal(menuView(m).player,seat);
  if(!cursor())tick(left,seat);
  assert.equal(cursor(),4);
  tick(confirm,seat,true);
  checkpoint();
  for(let i=0;i<40 && !options();++i)tick(confirm,seat,true);
  assert.ok(options(),'Held confirm skipped the menu');
  tick(confirm,seat,true);
  tick();
  assert.equal(cursor(),3);
  assert.equal(menuView(m).player,seat);
  tick(down,seat^1);
  tick(confirm,seat^1);
  assert.ok(options(),'Wrong pad closed menu');
  assert.equal(cursor(),3);
  checkpoint();
}
function exit(seat){
  assert.equal(cursor(),3);
  tick(confirm,seat);
  checkpoint();
  wait(garage,'No return to garage',40);
  assert.equal(menuView(m).player,seat);
  assert.equal(cursor(),4);
}
function start(seats){
  atCount(game,seats);
  for(let t=0;t<6000 && !garage();++t)
    tick(t===70 || m._rnr_menu_active() || m._rnr_shop_active()?confirm:0,game.status.turn);
  assert.ok(garage());
  tick();
}
try{
  start(2);
  game.save(17);
  const parked=m._rnr_instructions();
  visit(0);
  assert.deepEqual(switches(),[0,0,0]);
  tick(down);
  assert.ok(pcm(20).some(Boolean),'Missing menu music');
  tick(confirm,0,true);
  tick(confirm,0,true);
  tick();
  assert.deepEqual(switches(),[1,0,0]);
  pcm(90);
  assert.ok(!pcm(30).some(Boolean),'Music did not stop');
  tick(down);
  assert.ok(pcm(20).some(Boolean),'Sound switch lost the cursor effect');
  tick(left);
  assert.deepEqual(switches(),[1,1,0]);
  pcm(90);
  tick(down);
  assert.ok(!pcm(30).some(Boolean),'Muted cursor still audible');
  tick(confirm);
  assert.deepEqual(switches(),[1,1,1]);
  pcm(90);
  tick(0x10);
  assert.ok(!pcm(90).some(Boolean),'Muted Larry still previewed');
  tick(down);
  exit(0);
  visit(0);
  assert.deepEqual(switches(),[1,1,1],'Garage return forgot switches');
  tick(up);
  tick(right);
  pcm(6);
  game.save(18);
  const voice=pcm(100,false),end=game.hash();
  assert.ok(voice.some(Boolean),'No Larry on preview');
  game.restore(18);
  assert.deepEqual(pcm(100),voice,'Restored voice differs from live audio');
  assert.equal(game.hash(),end,'Voice cursor diverged on replay');
  tick(0x10);
  assert.ok(pcm(50).some(Boolean),'No shoulder preview');
  tick(up);
  tick(confirm);
  tick(up);
  tick(confirm);
  pcm(90);
  assert.ok(pcm(180).some(Boolean),'Music did not restart');
  assert.deepEqual(switches(),[0,0,0]);
  tick(up);
  exit(0);
  assert.equal(m._rnr_instructions(),parked,'Compatibility CPU advanced in options');
  console.log('PASS native options, audio toggles, previews, saved settings, held inputs and fades');

  // Promote only P2 using the same career score fixture as review11.mjs.
  game.restore(17);
  tick(confirm);
  wait(garage,'No P2 garage');
  tick();
  r.set([0,1,6],0x299);
  r.set([4,12,12,10],0x2a8);
  tick(right,1);tick(right,1);tick(confirm,1);
  wait(()=>m._rnr_review_active(),'No manual review');
  tick(right,1);tick(confirm,1);tick(left,1);tick(confirm,1);
  wait(garage,'No solo P2 garage');
  assert.equal(r[0xbff],1);
  assert.equal(r[0x33b],1);
  const solo=m._rnr_instructions();
  visit(1);
  tick(down,1);
  tick(confirm,1);
  assert.deepEqual(switches(),[1,0,0]);
  tick(up,1);
  exit(1);
  assert.equal(m._rnr_instructions(),solo);
  console.log('PASS solo P2 options ownership and return to garage');

  start(4);
  for(let seat=0;seat<4;seat++){
    visit(seat);
    if(!seat){
      for(let i=0;i<3;i++){
        tick(down,seat);
        tick(confirm,seat);
      }
      tick(down,seat);
      pcm(90);
    }
    assert.deepEqual(switches(),[1,1,1]);
    exit(seat);
    tick(right,seat);
    tick(confirm,seat);
    wait(()=>!garage(),'No garage departure');
    wait(seat<3?garage:()=>m._rnr_race_active(),'No next turn or race');
    tick();
  }
  pcm(90,false);
  const muted=pcm(300,false);
  assert.ok(muted.length && !muted.some(Boolean),'Muted race produced audio');
  assert.equal(m._rnr_instructions(),parked);
  console.log('PASS P1–P4 garage turns, shared mute settings and muted race');
} finally {
  game.dispose();
}
