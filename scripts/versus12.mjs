// Both local Versus paths use actual controller input. This also exercises
// restores in the shared garage, where each pad has an independent cursor.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {designs} from '../web/motorsport.js';
import {installMotorsport} from '../web/coachwork.js';
import {createRaceViews} from '../web/race-views.js';
import {racePads} from './fixtures/race-pads.mjs';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const m=await loadFamilyModule();
const game=prepare(m,read('build/game.rnrlib'),original());
const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const start=0x1000,ok=0x8000,up=0x800,down=0x400,left=0x200,right=0x100,select=0x2000;
const parked=m._rnr_instructions(),cursor=()=>r[0x13b8];
const screen=mode=>r[0x355]===mode && r[0x35f]===15;
let frame;
globalThis.postMessage=(message,transfer)=>{
  frame=structuredClone(message,{transfer});
  game.ack();
};

function tick(a=0,b=0){
  const flags=m._rnr_play_step(a,b,0,0,0,0,0,0,1);
  assert.ok(flags>0 && flags&1,m.UTF8ToString(m._rnr_error())||'Versus stalled');
  assert.equal(m._rnr_instructions(),parked,'Compatibility CPU ran in Versus');
  const n=m._rnr_read_audio();
  assert.ok(n>0,'Lost Versus audio');
  return Buffer.from(m.HEAPU8.buffer,m._rnr_pcm(),n*4);
}
function tap(key,port=0){
  tick(port?0:key,port?key:0);
  tick();
}
function wait(done,label,limit=400){
  for(let i=0;i<limit && !done();i++)tick();
  assert.ok(done(),label+' '+JSON.stringify(game.status));
}
function visit(mode,player=0){
  wait(()=>screen(mode) && r[0x33c]===player,'Missing screen '+mode+' P'+(player+1));
  game.show();
  assert.equal(frame.scene.mode,mode);
  assert.equal(frame.pixels.byteLength,256*224*4);
  return frame.scene.art;
}
function picture(){
  const p=m._rnr_menu_pixels(0,0);
  assert.ok(p,'Missing menu picture');
  return Buffer.from(m.HEAPU8.slice(p,p+256*224*4));
}
function rewind(ticks){
  game.save(19);
  const before=picture();
  const sound=Array.from({length:ticks},()=>Buffer.from(tick()));
  const hash=game.hash(),after=picture();
  game.restore(19);
  assert.ok(before.equals(picture()),'Restored picture changed');
  for(const pcm of sound)assert.ok(tick().equals(pcm),'Restored audio diverged');
  assert.equal(game.hash(),hash,'Versus replay diverged');
  assert.ok(after.equals(picture()),'Replayed picture changed');
}
function rejectInvalidGarage(){
  game.save(19);
  const {core,state}=game.localCopy(19);
  const bytes=new DataView(core.buffer,core.byteOffset,core.byteLength);
  const end=m._rnr_classic_size(),session=end-88*4;
  assert.equal(bytes.getUint32(session+4,true),2);
  const marker=Buffer.from(core).indexOf(Buffer.from([82,78,82,12,5]));
  assert.ok(marker>=0x1fd00,'Missing native Versus state');
  const ram=marker-0x1fd00;
  assert.equal(core[ram+0x355],10);
  // Recompute both checksums so rejection depends on the scene invariants.
  for(const [offset,value] of [[0x2a0,8],[0x1fa00,0],[0x31c,0]]){
    const saved=core[ram+offset];
    core[ram+offset]=value;
    let hash=2166136261;
    for(let i=4;i<session;i+=4)hash=Math.imul(hash^bytes.getUint32(i,true),16777619);
    bytes.setUint32(0,hash,true);
    for(let i=session+8;i<end;i+=4)hash=Math.imul(hash^bytes.getUint32(i,true),16777619);
    bytes.setUint32(session,hash,true);
    const before=game.hash();
    assert.throws(()=>game.localRestore(core,state),/Invalid or incompatible/);
    assert.equal(game.hash(),before,'Rejected garage changed live state');
    core[ram+offset]=saved;
  }
}
function enter(count,tryTwo=count===2){
  tap(start);
  wait(()=>m._rnr_opening_active()===2,'Missing main menu');
  tap(up);
  tap(ok);
  if(tryTwo)tap(down);
  tap(ok);
  wait(()=>m._rnr_opening_active()===4,'Missing difficulty');
  tap(up);
  tap(ok);
  visit(24);
  assert.deepEqual([r[0x31c],r[0xbff],r[0x336]],[1,count,2]);
}
function setup(count){
  game.restore(16);
  enter(count);
  tap(left,1);
  assert.equal(cursor(),0,'P2 moved P1’s choice');
  tap(left);
  assert.equal(cursor(),14);
  rewind(12);
  tap(right);
  tap(ok);
  rewind(9);
  if(count===2){
    visit(24,1);
    assert.equal(cursor(),1);
    tap(left,1);
    assert.equal(cursor(),14,'P2 must skip P1’s driver');
    tap(ok,1);
  }
  for(let i=0;i<count;i++){
    visit(6,i);
    assert.equal(cursor(),1);
    tap(up,i);
    tap(ok,i);
    rewind(10);
    assert.ok(screen(6),'Dealer allowed purchase-free exit');
    tap(down,i);
    const model=r[0xdf2+r[0x2c8]];
    tap(ok,i);
    rewind(80);
    assert.equal(r[0x2a0+i],model);
  }
  const ids=visit(10).filter(a=>a.id.startsWith('hero-')).map(a=>a.id);
  assert.deepEqual(ids,['hero-0',count===2?'hero-14':'hero-7']);
  rejectInvalidGarage();
}
function filtered(){
  game.restore(16);
  const unfiltered=game.hash();
  // Only Tarquinn, Viper and Shred remain. Olaf is between the first two.
  assert.equal(m._rnr_hidden_drivers(0x7fff ^ (1<<5 | 1<<7 | 1<<14)),1);
  const hash=game.hash();
  assert.notEqual(hash,unfiltered,'Different selection rules produced the same session hash');
  assert.throws(()=>game.restore(16),/Invalid or incompatible/);
  assert.equal(game.hash(),hash,'Accepted a title checkpoint from another preset');
  game.save(19);
  enter(2);
  assert.equal(cursor(),5);
  tap(right);
  assert.equal(cursor(),7);
  tap(left);
  assert.equal(cursor(),5);
  tap(ok);
  visit(24,1);
  assert.equal(cursor(),7);
  tap(left,1);
  assert.equal(cursor(),14,'P2 did not wrap past hidden and taken drivers');
  tap(ok,1);
  visit(6);
  assert.deepEqual([...r.slice(0x29c,0x29e)],[5,14]);

  game.restore(19);
  assert.equal(m._rnr_hidden_drivers(0x7fff ^ (1<<5)),1);
  enter(1,true);
  for(const key of [left,right]){
    tap(key);
    assert.equal(cursor(),5);
  }
  rewind(6);
  tap(ok);
  visit(6);
  tap(ok);
  const ids=visit(10).filter(a=>a.id.startsWith('hero-')).map(a=>a.id);
  assert.deepEqual(ids,['hero-5','hero-7'],'Hiding Viper for humans changed the AI opponent');
  console.log('PASS filtered Versus 2P, solo-only selection, checkpoint isolation and AI opponent');
}
function garage(port){
  tap(right,port);
  tap(ok,port);
  visit(4,port);
  tap(right,port);
  assert.notEqual(cursor(),0);
  rewind(14);
  tap(left,port);
  tap(ok,port);
  visit(10);
  tap(right,port);
  tap(right,port);
  tap(ok,port);
  visit(24,port);
  assert.equal(r[0x2d4],1);
  for(let i=0;i<6;i++){
    assert.equal(cursor(),i);
    assert.ok(visit(24,port).some(a=>a.id==='hero-'+(i+7)));
    tap(right,port);
    rewind(16);
  }
  tap(ok,port);
  visit(10);
  tap(left,port);
  tap(left,port);
  tap(ok,port);
  visit(6,port);
  assert.equal(cursor(),0);
  tap(ok,port);
  visit(10);
  tap(left,port);
  tap(ok,port);
  visit(22,port);
  tap(up,port);
  assert.equal(cursor(),2);
  const announcer=r[0x335];
  tap(ok,port);
  assert.equal(r[0x335],announcer^1);
  rewind(12);
  tap(ok,port);
  assert.equal(r[0x335],announcer);
  tap(down,port);
  tap(ok,port);
  visit(10);
}
function play(count,round){
  const score=Array.from({length:count},(_,i)=>r[0x2ac+2*i]);
  tap(ok);
  if(count===2){
    rewind(25);
    assert.ok(screen(10),'Started before P2 was ready');
    tap(ok,1);
  }
  wait(()=>m._rnr_race_active(),'Missing Versus grid');
  assert.equal(m._rnr_render_count(),count);
  assert.equal(r[0x31e],round);
  if(round===1 && count===2)checkFleet();
  let places;
  for(let i=0;m._rnr_race_active();i++){
    assert.ok(i<18000,'Versus did not finish');
    const p=m._rnr_race_ram(),ram=m.HEAPU8.subarray(p,p+0x20000);
    if(!ram[0xef1] && (count===1 || !ram[0xef2]))places=[...ram.slice(0xefd,0xf01)];
    tick(...racePads(ram));
  }
  assert.deepEqual(places?.toSorted(),[0,1,2,3]);
  visit(18);
  assert.deepEqual([...r.slice(0xc39,0xc3d)],places);
  places.forEach((place,car)=>assert.equal(r[0xefd+place],car,'Wrong car at podium place '+place));
  tick();
  rewind(330);
  tap(ok,count-1);
  rewind(8);
  visit(10);
  score.forEach((old,i)=>assert.equal(r[0x2ac+2*i],old+[4,2,1,0][places[i]],'Incorrect Versus score'));
}

// Versus uses fully upgraded cars. Include the two empty seats in the
// assignment to ensure their opponents do not inherit those designs.
function checkFleet(){
  const {views}=createRaceViews(m).render(3,{wide:true,hd:true},[]);
  assert.equal(views.length,2);
  for(const {car,hud} of views){
    const {equipment,stats,gains}=designs[car];
    assert.equal(hud.hp,stats[5]+gains[5]);
    assert.equal(hud.maxHp,hud.hp);
    assert.deepEqual(hud.equipment,[equipment[0],equipment[2],equipment[1]]);
    // P1 chose driver 0 (+1 speed), P2 chose driver 14 (ability 4).
    assert.equal(r[0xee5+car],stats[0]+gains[0]+(car===0?1:0));
  }
  assert.ok(r[0xedf+2]>1 && r[0xedf+3]>1,'Fleet armor leaked to opponents');
}

try{
  for(const count of [1,2]){
    if(count===2){
      const spare={...designs[2],stats:[36,185,190,6,46,1],gains:[4,12,12,1,12,0]};
      game.restore(16);
      installMotorsport(m,{fleet:{seats:[1,2,3,3],cars:[designs[0],designs[1],spare]}});
      game.save(16);
    }
    setup(count);
    garage(count-1);
    play(count,1);
    play(count,2);
    tap(select);
    tap(ok);
    assert.ok(screen(10),'Exited without confirmation');
    tap(select,count-1);
    tap(right,count-1);
    rewind(6);
    tap(ok,count-1);
    wait(()=>m._rnr_opening_active()===1,'Missing title after exit');
    assert.equal(r[0x31c],0);
    console.log('PASS native Versus',count+'P, all garage visits, full races 1–2, scoring, replay and exit');
  }
  filtered();
}finally{
  delete globalThis.postMessage;
  game.dispose();
}
