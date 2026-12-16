// Developer-only Family integration check. Drive the menus, then shorten
// the compatibility race at the finish line for a known order. The actual
// results, payments, division changes and trophy run in the browser build.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/family/rnr.js';
import {atCount,prepare} from '../web/family/game.js';
import {createEditorModel,toRules} from '../web/family/editor-model.js';
import {original} from '../web/family/rules.js';
import {menuView} from '../web/new-game.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const wasmBinary=read('family/rnr.wasm'),library=read('build/game.rnrlib');
const model=createEditorModel(library);
const prizes=[10000,7000,4000,0],points=[4,2,1,0],accept=0x8000;
function decimal(r,start,size){
  let value=0;
  for(let i=start+size-1;i>=start;i--){
    const pair=r[i];
    assert.ok((pair>>4)<10 && (pair&15)<10,'Invalid decimal at '+i.toString(16));
    value=value*100+10*(pair>>4)+(pair&15);
  }
  return value;
}

async function run(seats,ranks,{edited=false,quit=0}={}){
  const m=await create({wasmBinary});
  const rules=edited?toRules(model,model.presets.Family):original();
  const game=prepare(m,library,rules);
  // Enable full snapshots before entering a classic grid. The migration
  // boundary is independent for racing, the shop and the podium.
  assert.ok(m._rnr_native_results(1) && m._rnr_native_review(1));
  m._rnr_independent(0);
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const ports=Math.min(2,seats),award=game.career.gameplay?.prizes??prizes;
  const balances=()=>ranks.slice(0,seats).map((_,i)=>
    i<2?decimal(r,0xe06+4*i,4):game.career.drivers[i-2].cash);
  const results=()=>!!m._rnr_results_active();
  const mode=()=>r[0x355];
  let frame;
  globalThis.postMessage=(data,transfer)=>{
    frame=structuredClone(data,{transfer});
    game.ack();
  };
  function step(button=0,seat=game.status.turn){
    const pads=[0,0,0,0];
    pads[seat]=button;
    game.advance(pads,pads,true,0,true);
  }
  function wait(done,name,limit=600,confirm=false,seat=0){
    for(let n=0;n<limit&&!done();n++)step(confirm&&n%40===35?accept:0,seat);
    assert.ok(done(),seats+'P '+name+' '+JSON.stringify(game.status));
  }
  function garage(player=0){
    wait(()=>mode()===10 && m._rnr_shop_active(),'No native garage');
    assert.equal(menuView(m).player,player,'Wrong controller in the next garage');
    const cpu=m._rnr_instructions();
    for(let i=0;i<8;i++)step();
    assert.equal(m._rnr_instructions(),cpu,'Compatibility CPU ran in the next garage');
  }
  function grid(){
    let key='',age=0;
    for(let t=0;t<7500&&!game.racing();t++){
      const {mode,turn,phase,choice}=game.status;
      const next=[mode,turn,phase,choice].join('/');
      if(key!==next){age=0;key=next;}
      ++age;
      const tap=(mode===12 && age%100===70) || ([24,6,10].includes(mode) && age===140);
      step(tap?accept:0);
    }
    assert.equal(m._rnr_render_count(),seats,'Missing grid');
    assert.equal(m._rnr_race_active(),0,'Fixture needs a compatibility grid');
    for(let t=0;t<205;t++)step();
  }
  try{
    if(seats===1){
      game.legacyTitle();
      for(let t=1045;t<1500 && !game.countScreen();t++)
        step(t===1200?0x1000:t===1350?accept:0);
      assert.ok(game.countScreen());
      step(accept);
    }else atCount(game,seats,false,true);
    grid();
    const start=balances();
    const expected=start.map((cash,i)=>cash+((quit>>i)&1?0:award[ranks[i]]));
    const heroes=[...r.slice(0x29c,0x29c+seats)];
    r.set(ranks,0xefd);
    r.fill(0,0xef1,0xef5);
    for(let i=0;i<ports;i++)r[0xe1c+i]=(quit>>i)&1;
    wait(results,'No native podium');
    assert.equal(mode(),18);
    assert.deepEqual([...r.slice(0xc39,0xc3d)],ranks);
    const fourth=ranks.indexOf(3);
    assert.equal(menuView(m).fourth,fourth<seats && !(quit&(1<<fourth))?fourth+1:0);
    const before=balances();
    assert.deepEqual(before.slice(0,ports),start.slice(0,ports),'Premature payment');
    for(let i=2;i<seats;i++){
      const d=game.career.drivers[i-2];
      assert.deepEqual([d.races,d.points,d.total,d.wins,d.last.rank,d.last.prize,d.cash],
        [1,points[ranks[i]],points[ranks[i]],+(ranks[i]===0),ranks[i],award[ranks[i]],expected[i]]);
    }
    function animate(){
      const cpu=m._rnr_instructions();
      for(let t=0;t<325;t++)step();
      assert.ok(results(),'Podium dismissed without a button');
      assert.equal(m._rnr_instructions(),cpu,'Compatibility CPU ran on the open podium');
      assert.deepEqual(balances(),before,'Paid while idle');
      game.show();
      assert.equal(frame.scene.mode,18);
      assert.equal(frame.pixels.byteLength,256*224*4);
      assert.ok(new Set(new Uint32Array(frame.pixels)).size>16,'Blank results screen');
      const menu=menuView(m);
      const portraits=frame.scene.art.filter(a=>a.id.startsWith('hero-'));
      assert.equal(portraits.length,3,'Missing HD podium portrait');
      for(const [rank,x] of [8,184,8].entries()){
        const face=portraits.find(a=>a.y===8+72*rank);
        assert.equal(face?.id,'hero-'+menu.drivers[ranks.indexOf(rank)],'Wrong podium driver');
        assert.equal(face.x,x,'Portrait did not settle');
      }
      if(edited && fourth<seats && !(quit&(1<<fourth)))
        assert.equal(frame.prize,'P'+(fourth+1)+'   4TH   +$'+award[3].toLocaleString('en-US'));
      return game.hash();
    }
    game.save(18);
    const settled=animate(),picture=frame.pixels;
    game.restore(18);
    assert.equal(animate(),settled,'Podium replay diverged');
    assert.deepEqual(frame.pixels,picture,'Restored results changed the picture');
    game.save(19);
    function leave(rewind=false){
      step(seats===4?0x1000:accept,seats-1);
      assert.ok(!results(),'Last driver could not confirm');
      if(rewind)game.save(18);
      wait(()=>mode()!==18,'Podium did not close');
      if(rewind){
        const paid=game.hash();
        game.restore(18);
        wait(()=>mode()!==18,'Restored confirmation did not close');
        assert.equal(game.hash(),paid,'Payment changed after restoring the confirmation');
      }
      assert.deepEqual(balances(),expected,'Incorrect prize or duplicate payment');
      for(let i=0;i<ports;i++){
        assert.equal(r[0x2a8+i],points[ranks[i]],'Incorrect division points');
        assert.equal(decimal(r,0x2ac+2*i,2),points[ranks[i]],'Incorrect career points');
      }
      return game.hash();
    }
    const normal=leave(true);
    game.restore(19);
    assert.equal(leave(),normal,'Payment changed on restore');
    garage();
    assert.deepEqual([...r.slice(0x299,0x29c)],[0,1,1],'Race index');
    assert.deepEqual(balances(),expected,'Payment changed in the garage');

    // Miss the threshold and let both notices expire. A save during
    // the exit fade must reopen the same division without paying twice.
    if(seats===1){
      game.restore(19);
      r.set([0,1,7],0x299);
      r[0x2ab]=5;
      leave();
      wait(()=>m._rnr_review_active(),'Missing replay review');
      const cpu=m._rnr_instructions();
      for(let i=0;i<599;i++)step();
      assert.ok(m._rnr_review_active());
      assert.equal(m._rnr_instructions(),cpu,'Compatibility CPU ran during replay notices');
      step();
      assert.ok(!m._rnr_review_active());
      game.save(18);
      garage();
      const replayed=game.hash();
      game.restore(18);
      garage();
      assert.equal(game.hash(),replayed,'Division replay diverged during exit fade');
      assert.deepEqual([...r.slice(0x299,0x29c)],[0,1,0]);
      assert.equal(r[0x2a8],0,'Old division points carried over');
      assert.equal(decimal(r,0x2ac,2),4,'Career points changed on replay');
      assert.deepEqual(balances(),expected,'Prize changed on replay');
    }

    // Replay this result as a division finale. Only the winner reaches
    // 300 points. A single P3 or P4 qualifier must promote the whole team.
    if(seats===2){
      game.restore(19);
      r.set([0,1,7],0x299);
      r[0x2ab]=3;
      leave();
      wait(()=>mode()===14 && r[0x35f]===15,'Missing two-player review');
      // Hero, announcer, chassis, paint, upgrades, equipment and stock.
      const profile=i=>[0x29c,0x212,0x2a0,0x2a2,0xdf6,0xdfa,0xdfe,0xe02,0xe33,0xe37,
        0xe3b,0xe6f,0xe73,0xe77,0xe7b,0xe7f,0xe83,0xe87,0xe8b].map(at=>r[at+i]);
      const profiles=[profile(0),profile(1)];
      assert.ok(m._rnr_review_active());
      const cpu=m._rnr_instructions();
      game.save(18);
      for(let t=0;t<299;t++)step();
      assert.equal(menuView(m).player,0);
      step();
      assert.equal(menuView(m).player,1,'Five-second timer did not reach the P2 decision');
      game.restore(18);
      step(accept,1);
      for(let t=0;t<310;t++)step(accept,1);
      assert.ok(m._rnr_review_active(),'Held input or timeout chose a solo response');
      step(accept,0);
      assert.ok(m._rnr_review_active(),'P1 cannot answer for P2');
      assert.equal(menuView(m).player,1);
      assert.equal(m._rnr_instructions(),cpu,'Compatibility CPU ran in division review');
      game.show();
      assert.equal(frame.scene.mode,14);
      assert.ok(new Set(new Uint32Array(frame.pixels)).size>16,'Blank division review');
      const decision=frame.pixels;
      game.save(18);
      for(const solo of [false,true]){
        game.restore(18);
        // The default choice repeats Division B with both players. A
        // horizontal tap switches to the qualified P2 continuing alone.
        game.show();
        assert.deepEqual(frame.pixels,decision,'Split review changed on restore');
        step(solo?0x100:0,1);
        wait(()=>mode()===10,'Missing garage after split',1000,true,1);
        garage(+solo);
        assert.deepEqual([...r.slice(0x299,0x29c)],[0,solo?0:1,0]);
        assert.equal(r[0xbff],solo?1:2);
        assert.equal(r[0x33b],Number(solo),'P2 continuation input routing');
        assert.deepEqual(profile(0),profiles[+solo],'Wrong driver or vehicle after split');
        assert.equal(decimal(r,0xe06,4),expected[+solo],'Wrong wallet after split');
        assert.equal(decimal(r,0x13bb,4),expected[+solo],'Stale garage balance');
        assert.equal(decimal(r,0x2ac,2),points[ranks[+solo]],'Wrong career score after split');
      }
    }else{
      // Cover the last Division A on Rookie (solo), Veteran (3P) and
      // Warrior (4P). The generated field stays the same for each replay.
      const difficulty=seats===1?0:seats-2;
      const last=[[2,0,11],[4,0,13],[5,0,13]][difficulty];
      for(const final of [false,true]){
        game.restore(19);
        r.set(final?last:[0,1,7],0x299);
        r[0x336]=difficulty;
        r[0x2ab]=3;
        leave();
        wait(()=>m._rnr_review_active(),'Missing native review');
        const cpu=m._rnr_instructions();
        game.save(18);
        for(let i=0;i<301;i++)step();
        const notice=game.hash();
        assert.equal(m._rnr_instructions(),cpu,'Compatibility CPU ran during review timeout');
        game.restore(18);
        for(let i=0;i<301;i++)step();
        assert.equal(game.hash(),notice,'Timed review diverged on restore');
        wait(()=>final?m._rnr_event(5)===1:r[0x29a]===0,'Missing division review',2200,true);
        if(final){
          const winner=heroes[ranks.indexOf(0)];
          assert.equal(mode(),34);
          assert.equal(game.status.champion,winner,'Wrong trophy recipient');
          assert.equal(r[0x26f],winner);
          const won=game.hash();
          step(accept);
          assert.equal(game.hash(),won,'Champion screen changed on input');
        }else{
          if(seats>2)assert.equal(m._rnr_event(4),1,'Missing extra seat reset');
          assert.deepEqual([...r.slice(0x299,0x29c)],[0,0,0]);
          for(let i=2;i<seats;i++){
            const d=game.career.drivers[i-2];
            assert.deepEqual([d.points,d.total],[0,points[ranks[i]]]);
          }
        }
        game.save(18);
        const reviewed=game.hash();
        game.restore(18);
        assert.equal(game.hash(),reviewed,'Review did not restore');
        game.restore(19);
        assert.equal(game.hash(),settled,'Review changed the saved podium');
      }
    }
    console.log('PASS native results',seats+'P',edited?'edited':'stock',quit?'retirement':'finish',expected);
  }finally{
    game.dispose();
    delete globalThis.postMessage;
  }
}

await run(1,[0,1,2,3]);
await run(2,[2,0,1,3],{edited:true,quit:1});
await run(3,[2,1,0,3]);
await run(4,[3,2,1,0],{edited:true});
