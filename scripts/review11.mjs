// Exercise the Family build through the real garage and division controls.
// Reuse the first garage, seeding only the career progress that would take
// many races to reach. No snapshots or game data leave this process.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {menuView} from '../web/new-game.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const m=await loadCompatibilityModule();
const game=prepare(m,read('build/game.rnrlib'),original());
const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const confirm=0x8000,left=0x200,right=0x100,start=0x1000;
const active=()=>!!m._rnr_review_active();
const launching=()=>!!m._rnr_launch_active();
const trophy=()=>!!m._rnr_champion_active();
const cpu=()=>m._rnr_instructions();
const round=()=>[...r.slice(0x299,0x29c)];
const points=()=>[...r.slice(0x2a8,0x2aa)];

function step(button=0,seat=game.status.turn,held=false){
  const pads=[0,0,0,0],edges=[0,0,0,0];
  (held?pads:edges)[seat]=button;
  game.advance(pads,edges,true,0,true);
}
function wait(done,label,limit=600){
  for(let n=0;n<limit && !done();n++)step();
  assert.ok(done(),label+' '+JSON.stringify(game.status));
}
function garage(seat){
  wait(()=>game.status.mode===10 && m._rnr_shop_active(),'Missing garage',1200);
  assert.ok(!active(),'Review retained control in the garage');
  assert.equal(menuView(m).player,seat,'Wrong garage controller');
  step();
}
function picture(){
  assert.ok(active() || launching() || trophy());
  const p=m._rnr_menu_pixels(0,0);
  assert.ok(p,'Missing image');
  return m.HEAPU8.slice(p,p+256*224*4);
}
function launch(){
  wait(launching,'Missing planet launch');
  const parked=cpu(),before=picture();
  step(start);
  for(let i=1;i<45;i++)step();
  assert.ok(launching(),'Start skipped the launch too early');
  assert.equal(cpu(),parked,'Compatibility CPU advanced during launch');
  game.save(18);
  const mid=picture();
  for(let i=0;i<180;i++)step();
  const later=picture(),hash=game.hash();
  assert.notDeepEqual(later,before,'Launch did not animate');
  game.restore(18);
  assert.deepEqual(picture(),mid,'Launch image changed on restore');
  for(let i=0;i<180;i++)step();
  assert.equal(game.hash(),hash,'Launch replay diverged');
  assert.deepEqual(picture(),later,'Launch replay changed the picture');
  step(start);
  wait(()=>!launching(),'Start did not skip to the next planet',20);
  promoted([1,1,0]);
  game.restore(18);
  for(let i=45;i<615;i++)step();
  assert.ok(launching(),'Launch ended before the fade');
  assert.equal(r[0x35f],15,'Launch faded too early');
  for(let light=14;light>=0;light--){
    step();
    assert.equal(r[0x35f],light,'Launch fade brightness');
  }
  assert.equal(cpu(),parked,'Compatibility CPU advanced during the launch fade');
  step();
  assert.ok(!launching(),'Launch fade did not end');
  promoted([1,1,0]);
}
function champion(winner){
  wait(trophy,'Missing championship',1200);
  assert.equal(game.status.mode,34);
  assert.ok(!active() && !launching());
  const parked=cpu();
  for(let light=0;light<15;light++){
    assert.equal(r[0x35f],light,'Trophy fade brightness');
    assert.equal(m._rnr_event(5),0,'Premature trophy event');
    if(light===7)game.save(19);
    step();
  }
  assert.equal(m._rnr_event(5),1,'Missing trophy event');
  assert.equal(r[0x35f],15);
  assert.equal(cpu(),parked,'Compatibility CPU advanced during the trophy fade');
  assert.equal(game.status.champion,winner,'Incorrect championship recipient');
  assert.equal(r[0x26f],winner);
  const image=picture(),won=game.hash();
  assert.ok(new Set(new Uint32Array(image.buffer)).size>16,'Blank champion image');
  game.restore(19);
  for(let i=7;i<15;i++)step();
  assert.equal(game.hash(),won,'Trophy fade diverged on restore');
  step(confirm);
  assert.equal(game.hash(),won,'Trophy changed on input');
  game.save(19);
  game.restore(19);
  assert.deepEqual(picture(),image,'Trophy image changed on restore');
  assert.equal(game.hash(),won,'Trophy state changed on restore');
}
function open(seat){
  assert.equal(menuView(m).player,seat);
  assert.equal(r[0x13b8],0,'Expected Race selected in garage');
  step(right,seat);
  step(right,seat);
  assert.equal(r[0x13b8],2,'Division review not selected');
  step(confirm,seat);
  wait(active,'Could not open manual review');
  assert.equal(game.status.mode,16);
  assert.equal(menuView(m).player,seat,'Wrong review controller');
  assert.equal(r[0x35f],15);
  assert.ok(!m._rnr_shop_active());
}
function setup(seat,scores,{planet=0,division=1,difficulty=0,target=10}={}){
  game.restore(17);
  if(seat===1){
    step(confirm,0);
    garage(1);
  }
  r.set([planet,division,6],0x299);
  r[0x336]=difficulty;
  // The garage caches the current driver's points when it opens.
  r.set([...scores,scores[seat],target],0x2a8);
  open(seat);
}
function promoted(expected,seat=0,count=2){
  garage(seat);
  assert.deepEqual(round(),expected,'Incorrect division or planet');
  assert.deepEqual(points(),[0,0],'Division points carried over');
  assert.equal(r[0xbff],count);
  assert.equal(m._rnr_event(5),0,'Premature championship');
}

function firstGarage(seats,legacyFlow=false){
  atCount(game,seats,false,legacyFlow);
  for(let t=0;t<6000 && game.status.mode!==10;t++)
    step(t===70 || m._rnr_menu_active() || m._rnr_shop_active()?confirm:0);
  garage(0);
}
function team(){
  // A short finish fixture gives each driver a distinct wallet and score.
  // The next garage lends P2's slot to P3 and P4 in turn.
  m._rnr_independent(0);
  firstGarage(4,true);
  for(let seat=1;seat<4;seat++){
    step(confirm);
    garage(seat);
  }
  step(confirm);
  wait(()=>game.racing(),'Missing team grid',1200);
  for(let i=0;i<205;i++)step();
  game.save(18);
  const extras=()=>game.career.drivers.map(d=>[d.hero,d.cash,d.total,d.points]);
  for(const qualifier of [1,3]){
    game.restore(18);
    const ranks=qualifier===1?[3,0,1,2]:[3,2,1,0];
    r.set(ranks,0xefd);
    r.fill(0,0xef1,0xef5);
    wait(()=>m._rnr_results_active(),'Missing team podium');
    step(confirm);
    garage(0);
    const heroes=[...r.slice(0x29c,0x2a0)];
    const wallets=[...r.slice(0xe06,0xe0e)];
    const totals=[...r.slice(0x2ac,0x2b0)];
    const expected=extras().map(([hero,cash,total])=>[hero,cash,total,0]);
    assert.ok(r[0x2a9]>0,'P2 must have points to clear');
    step(confirm);
    garage(1);
    step(confirm);
    garage(2);
    // Only P2 or P4 qualifies. Both scores live outside the loaned slot.
    const owner=qualifier===1?3:2;
    if(owner===3){
      step(confirm,2);
      garage(3);
    }
    r[0x2ab]=3;
    game.save(17);
    open(owner);
    game.save(19);
    step(right,1);
    step(confirm,1);
    assert.ok(active(),'P2 controlled another driver’s review');
    game.restore(19);
    step(right,owner);
    step(confirm,owner);
    promoted([0,0,0],owner);
    assert.equal(m._rnr_event(4),1,'Missing or duplicate team reset');
    if(owner===2){
      step(confirm,2);
      garage(3);
    }
    step(confirm,3);
    wait(()=>game.racing(),'Missing promoted grid',1200);
    assert.deepEqual([...r.slice(0x29c,0x2a0)],heroes,'P2 profile was not restored');
    assert.deepEqual([...r.slice(0xe06,0xe0e)],wallets,'Team promotion changed wallets');
    assert.deepEqual([...r.slice(0x2ac,0x2b0)],totals,'Team promotion changed career totals');
    assert.deepEqual(extras(),expected,'Team promotion damaged an extra driver');
    assert.deepEqual(points(),[0,0],'P2 regained points from the previous division');

    // Reuse these scores on the last Rookie planet. The qualifying driver
    // must receive the trophy even while another driver owns the garage.
    game.restore(17);
    r.set([2,0,7],0x299);
    r[0x336]=0;
    open(owner);
    step(right,owner);
    step(confirm,owner);
    champion(heroes[qualifier]);
    console.log('PASS P'+(owner+1)+' team promotion and P'+(qualifier+1)+' championship');
  }
}

try{
  assert.ok(m._rnr_native_review(1));
  firstGarage(2);
  game.save(17);

  // P2 has enough points. P1 cannot use P2's score to advance.
  setup(0,[9,12]);
  const parked=cpu();
  game.save(18);
  step(right,1);
  step(confirm,1);
  const ignored=picture();
  game.restore(18);
  step();
  step();
  assert.deepEqual(picture(),ignored,'P2 moved P1’s cursor');
  game.restore(18);
  step(right,0,true);
  step(right,0,true);
  assert.notDeepEqual(picture(),ignored,'Held direction failed to select Advance once');
  step(confirm);
  for(let i=0;i<320;i++)step();
  assert.ok(active(),'Blocked review timed out or promoted');
  assert.equal(cpu(),parked,'Compatibility CPU advanced in the blocked review');
  step(left);
  step(start);
  garage(0);
  assert.deepEqual(round(),[0,1,6]);
  assert.deepEqual(points(),[9,12]);
  assert.equal(r[0x13b8],2,'Cancel lost the garage cursor');
  console.log('PASS manual review ownership, held direction, blocked promotion and cancel');

  for(const seat of [0,1]){
    const scores=seat?[4,12]:[12,4];
    setup(seat,scores);
    const hero=r[0x29c+seat],instructions=cpu();
    step(right,seat);
    step(confirm,seat,true);
    assert.ok(active(),'Skipped the solo decision');
    assert.equal(menuView(m).player,seat);
    game.save(18);
    const split=picture();
    step(confirm,seat,true);
    step();
    step(confirm,seat^1);
    assert.ok(active(),'Held or wrong-controller input escaped the solo choice');
    step(confirm,seat);
    assert.ok(active(),'Declining solo should return to the manual menu');
    step(confirm,seat);
    garage(seat);
    assert.deepEqual(points(),scores);
    assert.deepEqual(round(),[0,1,6]);
    assert.equal(r[0xbff],2);

    function solo(){
      game.restore(18);
      assert.deepEqual(picture(),split,'Solo decision changed on restore');
      step(confirm,seat,true);
      step();
      step(left,seat);
      assert.equal(cpu(),instructions,'Compatibility CPU advanced in the solo choice');
      step(confirm,seat);
      promoted([0,0,0],seat,1);
      assert.equal(r[0x29c],hero,'Wrong driver after solo promotion');
      assert.equal(r[0x33b],seat,'Wrong physical controller after solo promotion');
      return game.hash();
    }
    assert.equal(solo(),solo(),'Solo handoff diverged on replay');
    open(seat);
    step(confirm,seat^1);
    assert.ok(active(),'Wrong controller closed solo review');
    step(confirm,seat);
    garage(seat);
    console.log('PASS P'+(seat+1)+' solo decline, replay, promotion and controller routing');
  }

  setup(0,[10,12]);
  step(left);
  step(confirm);
  promoted([0,0,0]);
  setup(0,[12,10],{division:0});
  step(right);
  step(start);
  launch();
  console.log('PASS two-player Division B to A and next planet');

  for(const [difficulty,planet,target] of [[0,2,25],[1,4,28],[2,5,28]]){
    // Both qualify. Check a tie as well as a higher-scoring second driver.
    const tie=difficulty===1;
    setup(0,[target,target+Number(!tie)],{planet,division:0,difficulty,target});
    const winner=r[0x29c+(tie?0:1)];
    step(right);
    step(confirm);
    champion(winner);
    console.log('PASS manual championship', ['Rookie','Veteran','Warrior'][difficulty]);
  }
  team();
}finally{
  game.dispose();
}
