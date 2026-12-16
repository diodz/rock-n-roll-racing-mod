// Local-only. Requires the pinned compatibility engine and the developer's own ROM.
// Optional --reference DIR runs the same inputs against an earlier build in
// DIR/.local/family and DIR/web. Neither snapshots nor media are written.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const {values:{reference,candidate=root}}=parseArgs({options:{
  reference:{type:'string'},candidate:{type:'string'}
}});
const rom=readFileSync(resolve(root,".local/rom/Rock n' Roll Racing (USA).sfc"));
const gas=0x8000,left=0x200,right=0x100,up=0x800,down=0x400;
const buyJets=[down,right,right,right,gas,left,left,left,up,gas];
const sha=()=>createHash('sha256');

// Captured on the JS career engine before the migration. Each marker is a
// [completed ticks, legacy hash] pair. Additional hashes are sampled after
// each rewind. No binary game data or personal custom drivers are fixtures.
const baseline={
  3:{
    markers:{count:[0,598418385],grid1:[3246,2060222826],win:[3903,3516765560],
      grid2:[5613,4110526996],race2:[5896,2838799078]},
    samples:'1b576bb484709af37eaa8174f7a99d3ddf902f8d9a647c41e556e585540bc944',
    pcm:'a19d470839518bbb5835b742e084378b9b5120a28dfffa364037da6300379121',
    memory:'20aa4e100ea75a5dcb4f7de49dbcfb1650968fc8b1798d11a3e984a011582e54',
    // Captured with the shipped Phase 14 shell and the verified 12B–13 engine.
    video:'4f11b1247c7cf5b21add54a708a0a9701fdbd8b0e0f43d5ee92de457571847c1',
    menus:'9f65d4027e3cde89e5c968c7585c8c84f18302388870d98e56ce859167763fdd'
  },
  4:{
    markers:{count:[0,72205128],grid1:[4311,4221269076],win:[4968,2532664031],
      grid2:[6921,1828300291],race2:[7204,2559368705]},
    samples:'def46f8dbf9dc836e44accd8316073a21e7bc60f24c9dbc616325d553200dd84',
    pcm:'98a01a992055b8f551adb67a0523a0963ac31bc52b085fd1bc97b97898372e39',
    memory:'f14c8bfdece512ef8dada2cc004a9882d4636c9241233b3993fa7cef665cc9d9',
    // The edited P3 card now renders +1 ACCELERATION. State and PCM are unchanged.
    video:'55c8c955ab81d098eafda5ebad7a3566f473534b91cfbed73357e04610df8e9d',
    menus:'ae9b8131d3212b07a94e69f6d021dd0c6ddc785845a5128d983828e0c622d7ca'
  }
};

let output;
globalThis.postMessage=message=>{output=message;};

async function run(dir,seats){
  const load=file=>import(pathToFileURL(resolve(dir,file)).href);
  const {prepare,atCount}=await load('web/family/game.js');
  const {original}=await load('web/family/rules.js');
  const {createEditorModel,toRules}=await load('web/family/editor-model.js');
  const {raceInput}=await load('web/family/benchmark.js');
  const custom=seats===4, model=createEditorModel(rom);
  const driver={name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],
    portrait:Buffer.alloc(2080,2).toString('base64'),voice:''};
  const rules=custom?toRules(model,{...model.presets.Family,'price.jets':5000},
    {...original(),drivers:[driver]}):original();
  const m=resolve(dir)===resolve(root)?await loadCompatibilityModule():
    await (await load('.local/family/rnr.js')).default({wasmBinary:readFileSync(resolve(dir,'.local/family/rnr.wasm'))});
  // Older comparison checkouts predate the resource library.
  const data=m._rnr_track_stats ? (await load('web/library.js')).packLibrary(rom) : rom;
  // Exercise historical journals, including the old RAM-based podium fixture.
  const game=prepare(m,data,rules,null,false);
  const bytes=(p,n)=>m.HEAPU8.subarray(p,p+n);
  const ram=bytes(m._rnr_career_ram(),0x20000), bank=bytes(m._rnr_menu(),82);
  const legacy=()=>game.legacyHash?.()??game.hash();
  const pcm=sha(),memory=sha(),video=sha(),menus=sha();
  const markers={},samples=[];
  function mark(name,t){
    markers[name]=[t,legacy()];
    assert.deepEqual(markers[name],baseline[seats].markers[name],seats+'P at '+name);
    game.save(18);
    return (game.career??game.localCopy(18).state.career).drivers;
  }
  // Branch from the real podium into two controlled division reviews,
  // then rewind to the original route before buying an upgrade.
  function review() {
    game.save(19);
    const atPodium=game.hash();
    for(const final of [false,true]){
      const drive=(a=0)=>{
        const pad=[a,a,0,0];
        game.advance(pad,pad,true,-1,true);
      };
      for(let i=0;i<170;i++)drive();
      ram.set(final?[2,0,11]:[0,1,7],0x299);
      ram[0x336]=0;
      // Keep the actual 4/2 point scores and lower the review target so
      // only P3 qualifies. The next sync always uses the career's scores.
      ram[0x2ab]=3;
      for(let i=0;i<2200&&!m._rnr_event(final?5:4);i++)drive(i%40<2?gas:0);
      if(final){
        assert.equal(game.status.champion,15,'P3 custom champion');
        const finished=game.hash();
        drive(gas);
        assert.equal(game.hash(),finished,'champion screen should hold');
      }else{
        assert.equal(m._rnr_event(4),1,'division review');
        for(let i=0;i<175 && ram[0x29a];i++)drive();
        assert.equal(ram[0x29a],0,'qualified for division A');
        assert.deepEqual(game.career.drivers.map(d=>[d.points,d.total]),[[0,4],[0,2]]);
      }
      game.save(18);
      const reviewed=game.hash();
      game.restore(18);
      assert.equal(game.hash(),reviewed,'restore division or trophy screen');
      game.restore(19);
      assert.equal(game.hash(),atPodium,'rewind after review');
      assert.equal(game.status.champion,undefined);
    }
  }
  // Go down a wrong branch, rewind, run the real input, then restore the
  // device checkpoint and verify that the same input yields identical PCM.
  function rewind(buttons,t){
    game.save(18);
    const copy=game.localCopy(18),before=game.hash();
    if(t===0 && game.legacyHash){
      // The migrated session is covered by the binary slot's checksum.
      // Neither an old sidecar nor a damaged session may alter the game.
      assert.deepEqual(copy.state,{version:2});
      assert.throws(()=>game.localRestore(copy.core,{version:1}));
      const bad=copy.core.slice();
      bad[bad.length-1]^=1;
      assert.throws(()=>game.localRestore(bad,copy.state));
      assert.equal(game.hash(),before,'rejected checkpoint changed the game');
    }
    const wrong=[down,left,gas,right];
    for(let i=0;i<4;i++) game.advance(wrong,wrong,true,t+i,true);
    game.restore(18);
    assert.equal(game.hash(),before,'rollback at '+t);
    output=null;
    game.advance(buttons,buttons,true,t);
    const after=game.hash(),audio=Buffer.from(output.audio);
    game.localRestore(copy.core,copy.state);
    assert.equal(game.hash(),before,'local resume at '+t);
    output=null;
    game.advance(buttons,buttons,true,t);
    assert.equal(game.hash(),after,'replay at '+t);
    assert.ok(audio.equals(Buffer.from(output.audio)),'PCM replay at '+t);
    samples.push([t,legacy()]);
  }
  try {
    atCount(game,seats);
    game.display((1<<seats)-1,true);
    mark('count',0);
    let prev,age=0,race=0,won=false,upgraded=false,round=0;
    for(let t=0;t<8000;t++){
      const {choice,mode,phase,turn,driving}=game.status;
      const key=[mode,turn,phase,choice].join('/');
      if(key!==prev){prev=key;age=0;}
      age++;
      let buttons=[0,0,0,0];
      if(mode===12 && age%100===70) buttons[0]=gas;
      if(mode===24 && turn===2 && age===70) buttons[2]=custom?left:right;
      if(mode===6 && turn===3 && age===70) buttons[3]=left;
      if(mode===10 && won && turn===2 && age===74) buttons[2]=upgraded?left:right;
      if([6,10,24].includes(mode)&&age===140) buttons[turn]=gas;
      if(mode===4 && won && turn===2){
        const i=(age-80)/20;
        if(buyJets[i]) buttons[2]=buyJets[i];
        if(i===5) upgraded=true;
      }
      if(mode===18 && age>150 && age%55===0) buttons[0]=buttons[1]=gas;
      if(driving&&!won&&round===1){
        if(race<72) buttons=raceInput(race);
        // Force just the finishing order and laps remaining. The engine must
        // still process the flag, results, credits and the next garage visit.
        if(++race===205){ram.set([2,3,0,1],0xefd);ram.fill(0,0xef1,0xef5);}
      }
      output=null;
      if(t%240===0 || (turn>=2 && buttons[turn] && !driving)) rewind(buttons,t);
      else game.advance(buttons,buttons,t%30!==0,t);
      assert.ok(output?.audio.byteLength && output.tick===t,'missing audio at '+t);
      pcm.update(new Uint8Array(output.audio));
      memory.update(ram).update(bank);
      menus.update(key+' '+game.milestone()+'\n');
      if(output.type==='frame'){
        for(const frame of output.cameras??[output.pixels]) video.update(new Uint8Array(frame));
        game.ack();
      }
      if(m._rnr_event(1)>round){
        const [p3,p4]=mark('grid'+(++round),t+1);
        assert.deepEqual([p3.hero,p3.model,p3.levels[6]],[custom?15:3,2,round-1]);
        assert.equal(p3.cash,round===1?(custom?32000:2000):(custom?42000:6000));
        if(custom)assert.deepEqual([p4.hero,p4.model,p4.cash],[2,3,round===1?32000:42000]);
      }
      if(!won&&game.status.results){
        won=true;
        const [p3,p4]=mark('win',t+1);
        assert.deepEqual([p3.wins,p3.races,p3.points,p3.cash],[1,1,4,custom?47000:12000]);
        if(custom)assert.deepEqual([p4.wins,p4.races,p4.points,p4.cash],[0,1,2,42000]);
        if(custom && game.legacyHash)review();
      }
      if(game.racing()&&round===2){
        mark('race2',t+1);
        assert.ok(won&&upgraded);
        assert.equal(ram[0xeaf],2,'P3 Jump Jets applied in race two');
        return {markers,samples,pcm:pcm.digest('hex'),memory:memory.digest('hex'),
          video:video.digest('hex'),menus:menus.digest('hex')};
      }
    }
    assert.fail('Second race never started for '+seats+' players');
  } finally {game.dispose();}
}
for(const seats of [3,4]){
  const actual=await run(candidate,seats);
  if(reference){
    const previous=await run(reference,seats);
    // Only accept the exact earlier rendering in a reference checkout.
    if(seats===3 && previous.video==='c7e81fb8ef9c725a0641839b517df169ea2022111201cb1dc75abc30717008aa')
      previous.video=baseline[3].video;
    if(seats===4 && previous.video==='655a17570b0b500a59e4d0c9937e02c91fa1fbc6e7390ff9a9ff3821268d66e2')
      previous.video=baseline[4].video;
    assert.deepEqual(actual,previous);
  }
  const samples=sha().update(JSON.stringify(actual.samples)).digest('hex');
  assert.deepEqual({...actual,samples},baseline[seats]);
  console.log(seats+'P parity passed, '+actual.markers.race2[0]+' ticks, '+
    actual.samples.length+' rollback and resume checks.');
}
