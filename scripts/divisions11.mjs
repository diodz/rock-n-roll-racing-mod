// Run the complete stock solo careers on a local Family build. Select
// difficulty through the controller. Only the finish order and remaining
// laps are scripted. Never write the round, points, target or winner.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/family/rnr.js';
import {prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const library=read('build/game.rnrlib'),wasmBinary=read('family/rnr.wasm');
const levels=['Rookie','Veteran','Warrior'];
const courses=[4,5,6,7,7,7],targets=[14,20,29,32,32,32];
const confirm=0x8000,down=0x400;

async function run(difficulty){
  const m=await create({wasmBinary});
  const game=prepare(m,library,original());
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const name=levels[difficulty],last=[2,4,5][difficulty];
  const round=()=>[...r.slice(0x299,0x29c)];
  const total=()=>100*decimal(r[0x2ad])+decimal(r[0x2ac]);
  function decimal(byte){
    assert.ok((byte&15)<10 && (byte>>4)<10,'Invalid career score');
    return (byte>>4)*10+(byte&15);
  }
  function step(button=0){
    const pads=[button,0,0,0];
    game.advance(pads,pads,true,0,true);
  }
  function wait(done,label,limit=1200){
    for(let t=0;t<limit&&!done();t++)step();
    assert.ok(done(),'Missing '+label+' '+JSON.stringify(game.status));
  }
  const garage=()=>m._rnr_shop_active() && game.status.mode===10;
  let races=0,reviews=0,launches=0;
  try{
    // Keep native menus, results and review. The compatibility grid
    // accepts the same shortened finish fixture as results11.mjs.
    assert.ok(m._rnr_native_results(1) && m._rnr_native_review(1));
    game.legacyTitle();
    m._rnr_independent(0);
    for(let t=1045;t<1600&&!game.countScreen();t++)
      step(t===1200?0x1000:t===1350?confirm:0);
    assert.ok(game.countScreen());
    step(confirm);
    for(let i=0;i<100;i++)step((i===65&&difficulty>0)||(i===75&&difficulty>1)?down:0);
    step(confirm);
    wait(()=>m._rnr_menu_active(),'driver selection');
    assert.equal(r[0x336],difficulty);
    step(confirm);
    wait(()=>m._rnr_shop_active() && game.status.mode===6,'dealer');
    step(confirm);
    wait(garage,'first garage');
    const hero=r[0x29c];
    for(let planet=0;planet<=last;planet++){
      const first=1+courses.slice(0,planet).reduce((a,b)=>a+b,0);
      const count=courses[planet]*2;
      for(const division of [1,0]){
        for(let race=0;race<count;race++){
          assert.ok(garage());
          assert.deepEqual(round(),[planet,division,race]);
          assert.equal(r[0x2ab],targets[planet],'Qualifying target');
          assert.equal(r[0x2a8],4*race,'Division points');
          assert.equal(total(),4*races,'Cumulative points');
          assert.equal(r[0xbff],1);
          assert.equal(m._rnr_event(5),0,'Premature championship');
          step(confirm);
          wait(()=>game.racing(),'grid');
          assert.equal(r[0x13bf],first+race%courses[planet],'Course order');
          r.set([0,1,2,3],0xefd);
          r.fill(0,0xef1,0xef5);
          wait(()=>m._rnr_results_active(),'podium');
          assert.equal(r[0xc39],0,'Scripted winner');
          step(confirm);
          ++races;
          if(race+1!==count)wait(garage,'next garage');
        }
        wait(()=>m._rnr_review_active(),'automatic review');
        assert.equal(game.status.mode,14);
        assert.equal(r[0x2a8],4*count);
        assert.equal(total(),4*races);
        ++reviews;
        step(confirm);
        step();
        assert.ok(m._rnr_review_active(),'Skipped promotion notice');
        step(confirm);
        assert.ok(!m._rnr_review_active());
        if(!division){
          wait(()=>m._rnr_launch_active(),'planet launch');
          const parked=m._rnr_instructions();
          for(let t=0;t<616;t++)step();
          assert.equal(m._rnr_instructions(),parked,'Compatibility CPU advanced during launch');
          wait(()=>!m._rnr_launch_active(),'launch fade',20);
          ++launches;
        }
        if(planet!==last || division)wait(garage,'garage after promotion');
        console.log(name,'planet',planet+1,division?'B':'A','finished',races,'races');
      }
    }
    wait(()=>m._rnr_champion_active(),'championship');
    wait(()=>m._rnr_event(5)===1,'trophy');
    assert.equal(game.status.mode,34);
    assert.equal(game.status.champion,hero);
    assert.equal(r[0x26f],hero);
    assert.equal(races,[60,116,144][difficulty]);
    assert.equal(reviews,2*(last+1));
    assert.equal(launches,last+1);
    console.log('PASS',name,races,'races,',reviews,'reviews,',launches,'launches and championship');
  }catch(error){
    console.error(name,'after',races,'races at',round());
    throw error;
  }finally{
    game.dispose();
  }
}

if(process.argv[2]){
  const difficulty=levels.findIndex(name=>name.toLowerCase()===process.argv[2].toLowerCase());
  assert.ok(difficulty>=0,'Expected Rookie, Veteran or Warrior');
  await run(difficulty);
}else for(const difficulty of [0,1,2])await run(difficulty);
