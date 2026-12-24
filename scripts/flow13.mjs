// Controller-only career. Exercise both full device checkpoints and the
// compact prediction ring against live stereo PCM, including music changes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {atCount,catchUp,prepare} from '../web/family/game.js';
import {familyEngine} from '../web/engine.js';
import {prizeView} from '../web/new-game.js';
import {original,rulePack} from '../web/family/rules.js';
import {createEditorModel,familyRules} from '../web/family/editor-model.js';
import {InputLog} from '../web/family/storage.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=name=>readFileSync(new URL('../.local/'+name,import.meta.url));
const local=process.argv.includes('--local'),legacy=process.argv.includes('--legacy');
const m=local?await (await import('../web/build/native/rnr.js')).default({wasmBinary:read('build/native/rnr.wasm')}):await loadFamilyModule();
const careerRules=process.argv.includes('--family-preset')
  ?familyRules(createEditorModel(read('build/game.rnrlib')),original(),0)
  :original();
function openCareer(rules){
  m._rnr_legacy_divisions(+legacy);
  m._rnr_legacy_prizes(+legacy);
  if(!local)return prepare(m,read('build/game.rnrlib'),rules);
  const base=m._rnr_boot(),pack=rulePack(rules);
  if(pack){
    const p=m._malloc(pack.length);
    assert.ok(p);
    try{
      m.HEAPU8.set(pack,p);
      assert.ok(m._rnr_assets(p,pack.length));
    }finally{m._free(p);}
  }
  const game=familyEngine(m,base,rules,pack);
  game.bootTitle();
  return game;
}
const idle=[0,0,0,0];
const sampleHash=block=>createHash('sha256').update(block).digest('hex');
const song=()=>m.HEAPU8[m._rnr_career_ram()+0x1fd07];
const zero=()=>assert.equal(m._rnr_instructions(),0,'Compatibility instructions in native game');
function tick(pads,replay=false){
  const flags=m._rnr_play_step(...pads,...pads,+replay);
  assert.ok(flags&1 && flags>0,m.UTF8ToString(m._rnr_error())||'Simulation stalled');
  const n=m._rnr_read_audio();
  assert.ok(n>500 && n<560,'Missing or discontinuous stereo samples at '+m._rnr_frame()+' ('+n+')');
  zero();
  return m.HEAPU8.slice(m._rnr_pcm(),m._rnr_pcm()+4*n);
}

async function races(){
  const log=new InputLog(), audio=[], inputs=[];
  const game=openCareer({...original(),laps:[[1,2],[2,2]],tour:{mode:1,target:3}});
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  try{
    zero();
    assert.equal(song(),6);
    atCount(game,4);
    let route,key,age=0,races=0,results=0,frames=0,coast=0;
    const songs=[],stereo=[],history=[];
    let resume,offset=0,ring=0;
    for(let t=0;t<20000;t++){
      const {mode,turn,phase,choice,driving}=game.status;
      const next=[mode,turn,phase,choice].join('/');
      if(key!==next){key=next;age=0;}
      age++;
      let pads=idle;
      if(driving){
        const view=m.HEAPU8.subarray(m._rnr_race_ram(),m._rnr_race_ram()+0x20000);
        if(!route){
          assert.equal(races,results);
          assert.equal(m._rnr_render_count(),4);
          assert.equal(ram[0x29b],races);
          songs.push(song());
          route=raceRoute(view);
          races++;
          frames=0;
          coast=0;
        }
        if(view.subarray(0xef1,0xef5).every(n=>!n))coast++;
        pads=racePads(view,route);
        if(frames===100){
          game.save(18);
          resume=game.localCopy(18);
          offset=t;
        }
        if(!local && (frames===180 || frames===360)){
          assert.ok(m._rnr_ring_save(game.pool,0));
          ring=t;
        }
        frames++;
      }else{
        if(route){
          assert.ok(coast>=105,'Missing finish coast');
          assert.equal(mode,18);
          results++;
          assert.equal(game.status.results,true);
          assert.deepEqual(game.career.drivers.map(d=>d.races),[results,results]);
          const places=[...ram.slice(0xc39,0xc3d)];
          assert.deepEqual(places.toSorted(),[0,1,2,3]);
          assert.deepEqual([...ram.slice(0xefd,0xf01)],places.map((_,rank)=>places.indexOf(rank)));
          route=null;
          console.log('Race',results,'in',frames,'ticks, coast',coast);
        }
        if(results===2 && mode===10)break;
        pads=idle.slice();
        if(mode===12 && age%100===70)pads[0]=0x8000;
        if([6,10,24].includes(mode) && age===60)pads[turn]=0x8000;
        if(mode===18 && age===450)pads[0]=0x8000;
      }
      log.append(pads,pads);
      inputs.push(pads);
      const block=tick(pads);
      audio.push(sampleHash(block));
      if(driving && frames<80)stereo.push(block);
      if(ring && t===ring+7){
        const expected=game.hash();
        assert.ok(m._rnr_ring_load(game.pool,0));
        for(let j=ring;j<=t;j++)
          assert.equal(sampleHash(tick(inputs[j],true)),audio[j],'Rollback PCM drift at '+j);
        assert.equal(game.hash(),expected,'Rollback changed race state');
        history.push(ring);
        ring=0;
      }
      if(resume && t===offset+340){
        const expected=game.hash();
        game.localRestore(resume.core,resume.state);
        for(let j=offset;j<=t;j++)
          assert.equal(sampleHash(tick(inputs[j],true)),audio[j],'Resume PCM drift at '+j);
        assert.equal(game.hash(),expected,'Device restore changed race state');
        resume=null;
      }
    }
    assert.equal(results,2);
    assert.equal(ram[0x29b],2);
    assert.equal(history.length,local?0:4);
    assert.deepEqual(songs,[7,3]);
    // Allow the sound driver two ticks to key on at the score change.
    // The countdown call does not begin until tick 23.
    for(const start of [0,79]){
      assert.ok(stereo.slice(start+2,start+22).every(b=>b.some(x=>x)),'Silent grid music');
    }
    assert.notEqual(sampleHash(stereo[14]),sampleHash(stereo[93]),'Identical music after song change');
    const expected=game.hash();
    // The laptop build has device saves but no online input journal or ring.
    if(!local){
      game.restore(17);
      assert.equal(await catchUp(game,log.rows,0),log.ticks);
      assert.equal(game.hash(),expected,'Cold journal diverged');
    }
    zero();
    game.restore(17);
    for(let j=0;j<inputs.length;j++)
      assert.equal(sampleHash(tick(inputs[j],true)),audio[j],'Cold PCM drift at '+j);
    assert.equal(game.hash(),expected);
    console.log('PASS two 4P career races, zero CPU instructions, two songs, full replay,',history.length,'rollbacks and device PCM',log.ticks);
  }finally{game.dispose();}
}

function divisions(difficulty){
  // Play the full career calendar through every automatic review and launch.
  const lengths=[8,10,12,14,14,14].slice(0,[3,5,6][difficulty]);
  const rounds=[30,58,72][difficulty]*(legacy?2:1),tracks=new Set();
  // Retiring in a fixed order keeps the test short. P4 wins the most points,
  // so the temporarily borrowed P2 profile cannot stand in for the champion.
  const game=openCareer(careerRules);
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  function advance(key=0,seat=0){
    const pads=idle.slice();
    pads[seat]=key;
    tick(pads,true);
  }
  function until(ready,label){
    for(let t=0;t<1300 && !ready();t++)advance();
    assert.ok(ready(),label+' '+JSON.stringify(game.status));
  }
  function choose(){
    advance(0x8000,game.status.turn);
    advance();
  }
  try{
    atCount(game,4);
    until(()=>m._rnr_opening_active()===4,'Difficulty missing');
    for(let i=0;i<difficulty;i++){
      advance(0x400);
      advance();
    }
    choose();
    for(let i=0;i<4;i++){
      until(()=>m._rnr_menu_active(),'Driver selection missing');
      choose();
    }
    for(let i=0;i<4;i++){
      until(()=>game.status.mode===6 && m._rnr_shop_active(),'Dealer missing');
      choose();
    }
    assert.equal(ram[0x336],difficulty);
    let grids=0,drivers,settled;
    const wallets=()=>[...ram.slice(0xe06,0xe0e),...game.career.drivers.map(d=>d.cash)];
    for(const [world,length] of lengths.entries())for(const division of legacy?[1,0]:[0]){
      for(let i=0;i<length;i++){
        for(let seat=0;seat<4;seat++){
          until(()=>game.status.mode===10 && m._rnr_shop_active(),'Garage missing');
          assert.equal(game.status.turn,seat);
          assert.deepEqual([...ram.slice(0x299,0x29c)],[world,division,i]);
          choose();
        }
        until(()=>game.status.driving,'Grid missing');
        tracks.add(ram[0x13bf]);
        const ids=[...ram.slice(0x29c,0x2a0)];
        drivers??=ids;
        assert.deepEqual(ids,drivers);
        if(settled)assert.deepEqual(wallets(),settled,'Retirement paid a placement prize');
        assert.deepEqual([...ram.slice(0x2a8,0x2aa),...game.career.drivers.map(d=>d.points)],[0,i,2*i,4*i]);
        assert.equal(song(),3+(4+grids)%5);
        for(let t=0;t<155;t++)advance();
        for(let seat=0;seat<4;seat++){
          for(const key of [0x1000,0,0x400,0,0x1000,0])advance(key,seat);
        }
        until(()=>game.status.results,'Results missing');
        ++grids;
        // On-track credits may have changed the wallet before the podium.
        // No placement prize is due when the driver retired.
        settled=wallets();
        assert.deepEqual([...ram.slice(0xe1c,0xe1e)],[1,1]);
        assert.deepEqual(game.career.drivers.map(d=>d.last.prize),[0,0]);
        assert.deepEqual([...ram.slice(0xc39,0xc3d)],[3,2,1,0]);
        assert.deepEqual(game.career.drivers.map(d=>[d.races,d.total]),[[grids,2*grids],[grids,4*grids]]);
        choose();
        // Official points still count on retirement. The same player
        // falls 800 behind after race two, then stays last all world.
        if(!legacy && i===1){
          until(()=>prizeView(m),'Missing comeback spin');
          assert.deepEqual([prizeView(m).player,prizeView(m).gap],[1,800]);
          assert.deepEqual(wallets(),settled,'Retirement paid a placement prize');
          choose();
          until(()=>prizeView(m)?.phase===3,'No spin payout');
          settled=wallets();
          until(()=>!prizeView(m),'Wheel did not close');
        }
      }
      until(()=>m._rnr_review_active(),'Automatic review missing');
      game.save(19);
      choose();
      choose();
      const after=game.hash();
      game.restore(19);
      choose();
      choose();
      assert.equal(game.hash(),after,'Division decision changed after resume');
      if(!division){
        until(()=>m._rnr_launch_active(),'Launch missing');
        for(let t=0;t<40;t++)advance();
        advance(0x1000);
      }
    }
    until(()=>m._rnr_champion_active() && ram[0x35f]===15,'Missing trophy');
    assert.equal(game.status.champion,drivers[3]);
    assert.equal(grids,rounds);
    assert.equal(m._rnr_event(4),(legacy?2:1)*lengths.length-1);
    assert.equal(tracks.size,[15,29,36][difficulty]);
    console.log('PASS 4P', ['Rookie','Veteran','Warrior'][difficulty],grids,'grids,',tracks.size,'tracks, automatic reviews, launches and P4 trophy');
  }finally{game.dispose();}
}

await races();
for(const level of process.argv.includes('--all')?[0,1,2]:[0])divisions(level);
