// node scripts/auto-gas.mjs [--local | --family | --physics | --physics-native] [--independent]
// Two independent instances per target. Compare the assisted controls with
// explicit gas and coast inputs at every tick, including after a restore.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {advanceToTitle} from '../web/engine.js';
import {boot} from '../web/family/game.js';
import {raceInput} from '../web/family/benchmark.js';

const gas=0x8000, assist=8, idle=[0,0,0,0];
const read=f=>readFileSync(new URL('../.local/'+f,import.meta.url));
const independent=process.argv.includes('--independent');

async function check(local,seats,physics){
  async function engine(probe){
    const target=local?'build':probe||'family';
    const {default:create}=await import(local?'../web/build/rnr.js':'../.local/'+target+'/rnr.js');
    const wasmBinary=read(target+'/rnr.wasm');
    const m=await create({wasmBinary});
    if(local) assert(m._rnr_boot());
    else boot(m,read('build/game.rnrlib'));
    if(independent)assert.ok(m._rnr_independent(1) && m._rnr_native_flow(1) && m._rnr_native_results(1) && m._rnr_native_review(1) && m._rnr_native_opening(1));
    m._rnr_native_race(+!local);
    advanceToTitle(m);
    if(independent)assert.equal(m._rnr_instructions(),0);
    const size=m._rnr_state_size(),slot=m._malloc(size);
    assert(slot);
    return {m,ram:m.HEAPU8.subarray(m._rnr_career_ram()),menu:m.HEAPU8.subarray(m._rnr_menu()),
      save:()=>assert(m._rnr_state_write(slot,size)),restore:()=>assert(m._rnr_state_read(slot,size)),
      hash:()=>m._rnr_state_hash()>>>0,
      step(pads,edges,replay){
        let flags;
        if(local){
          // A press and release can arrive between two local ticks.
          if(edges.some(Boolean))m._rnr_play_input(...pads.map((p,i)=>p|edges[i]));
          m._rnr_play_input(...pads);
          flags=m._rnr_play_local();
        }else flags=m._rnr_play_step(...pads,...edges,+replay);
        assert.ok(flags>=0 && flags&1,'Game stalled');
        const pcm=m._rnr_pcm(),n=m._rnr_read_audio();
        assert(n);
        return m.HEAPU8.subarray(pcm,pcm+4*n);
      }};
  }
  const manual=await engine(),auto=await engine(physics),pair=[manual,auto];
  if(physics==='physics-native')assert.equal(auto.m._rnr_physics_native?.(),1);
  const stats=physics?new Uint32Array(auto.m.HEAPU8.buffer,auto.m._rnr_physics_stats(),24):null;
  const {m,ram,menu}=manual;
  let frame=0;
  function compare(buttons,assisted,edges=idle,replay=false){
    const at=' at tick '+(++frame);
    const expected=manual.step(buttons,idle,replay),actual=auto.step(assisted,edges,replay);
    if(stats)assert.ok(!stats[8]&&!stats[9],'Vehicle mismatch'+at+' '+stats.slice(8,16).join('/'));
    assert.ok(Buffer.from(expected).equals(actual),'PCM mismatch'+at);
    assert.equal(auto.hash(),manual.hash(),'Session mismatch'+at);
  }
  // Walk all the actual menus with the held preference toggling. It must
  // never confirm an item, suppress a physical press, or become a tap.
  let last,age=0,selected=false;
  for(let f=1045;!m._rnr_render_count();f++){
    assert(f<6500,'Grid timeout');
    if(seats>1&&!selected&&m._rnr_play_count_screen()){
      for(const e of pair)assert(e.m._rnr_play_select(seats));
      selected=true;
    }
    const mode=ram[0x355],turn=menu[1]||ram[0x33c];
    const key=[mode,turn,menu[2],ram[0xbff]].join('/');
    if(key!==last){last=key;age=0;}
    ++age;
    const pads=idle.slice();
    if(f===1200)pads[0]=0x1000;
    if(f===1350||(f>=1400&&mode===12&&age%100===70))pads[0]=gas;
    if([6,10,24].includes(mode)&&age===140)pads[turn]=gas;
    compare(pads,pads.map(b=>f%3?b|assist:b),idle,true);
  }
  assert.equal(m._rnr_render_count(),seats);
  if(independent)for(const e of pair)assert.ok(e.m._rnr_race_active(),'Expected independent race');
  const flagged=idle.map(()=>assist);
  const race=(t,replay=false)=>{
    const inputs=raceInput(t),expected=idle.slice(),pads=idle.slice(),edges=idle.slice();
    for(let i=0;i<seats;i++){
      const active=(t+i)%7!==0, coast=(t+i)%19<4;
      expected[i]=inputs[i] ^ (coast?gas:0);
      pads[i]=active?(expected[i]^gas)|assist:expected[i];
      // Tap on the first coast tick, after a tick with the physical
      // button released. Repeating an already-held press is not an edge.
      if(active && (t+i)%19===0 && (t+i)%7!==1){pads[i]&=~gas;edges[i]=gas;}
    }
    compare(expected,pads,edges,replay);
  };
  for(let t=0;t<240;t++)race(t);
  for(const e of pair)e.save();
  if(independent){
    // The compatibility RAM is frozen at the grid. Drive through real
    // inputs and sample the presentation copy for movement and laps.
    const live=()=>m.HEAPU8.subarray(m._rnr_race_ram(),m._rnr_race_ram()+0x20000);
    const positions=()=>live().slice(0xdc,0xfa);
    const initial=positions(), history=[];
    const cpu=pair.map(e=>e.m._rnr_instructions());
    for(let i=0;i<54;i++){race(240+i);history.push(manual.hash());}
    assert.notDeepEqual(positions(),initial,'Car positions stayed at the grid');
    for(const e of pair)e.restore();
    assert.deepEqual(positions(),initial,'Restore lost car positions');
    for(let i=0;i<history.length;i++){
      race(240+i,true);
      assert.equal(auto.hash(),history[i],'Rewind changed the independent race');
    }
    if(!local){
      // Held preference and coast samples also survive compressed journal runs.
      const words=new Uint32Array(auto.m.HEAPU8.buffer,auto.m._rnr_timeline_controls(),8);
      for(const coast of [false,true,false]){
        words.set([...flagged.map(p=>coast?p|gas:p),...idle]);
        assert(auto.m._rnr_timeline_replay(9));
        for(let i=0;i<9;i++)manual.step(coast?idle:idle.map(()=>gas),idle,true);
        assert.equal(auto.hash(),manual.hash(),'Assist lost during journal replay');
      }
    }
    const start=0x1000, down=0x400;
    const press=(seat,button,paused=false)=>{
      const laps=live().slice(0xef1,0xef5);
      const buttons=idle.map((_,i)=>i===seat?button:0);
      compare(buttons.map((p,i)=>!paused && i<seats && laps[i]?p|gas:p),buttons.map(p=>p|assist));
    };
    press(seats-1,start);
    const paused=positions();
    for(let t=0;t<36;t++)compare(idle,flagged);
    assert.deepEqual(positions(),paused,'Assisted throttle advanced or resumed pause');
    press(seats-1,start,true);
    for(let t=0;t<18;t++)press(0,0);
    assert.notDeepEqual(positions(),paused,'Assist did not resume after Start');
    // Retire one driver at a time so a coast tap after finishing cannot
    // affect another driver's gas or turn into a menu confirmation.
    for(let i=seats-1;i>=0;i--){
      press(i,start);
      press(i,down,true);
      press(i,start,true);
      assert.equal(live()[0xef1+i],0,'Retirement did not finish P'+(i+1));
      compare(idle.map((_,j)=>j<i?gas:0),flagged,idle.map((_,j)=>j===i?gas:0));
    }
    assert.deepEqual(pair.map(e=>e.m._rnr_instructions()),cpu,'Legacy race CPU advanced');
    for(let i=0;i<800 && ram[0x355]!==18;i++)compare(idle,flagged);
    assert.equal(ram[0x355],18,'Independent podium timeout');
    console.log('PASS independent',local?'Local':'Family',seats+'P,',frame,'ticks matched manual controls and audio.');
    return;
  }
  // A demo uses the race loop too. Simulate its mode flag at a known
  // driving frame and confirm a silent pad remains silent.
  for(const e of pair)e.ram[0x255]=1;
  assert.equal(m._rnr_render_count(),0);
  compare(idle,flagged);
  for(const e of pair)e.restore();
  if(local && seats===1){
    // Route car zero to P2 as after a solo continuation.
    for(const e of pair)e.ram[0x33b]=1;
    for(let t=0;t<10;t++)compare([0,gas,0,0],flagged);
  }else if(!local){
    const history=[];
    for(let i=0;i<12;i++){race(i);history.push(manual.hash());}
    for(const e of pair)e.restore();
    for(let i=0;i<12;i++){
      race(i,true);
      assert.equal(auto.hash(),history[i],'Rewind changed the race');
    }
    // Portable journal recovery replays runs directly inside Wasm.
    for(const e of pair)e.restore();
    const words=new Uint32Array(auto.m.HEAPU8.buffer,auto.m._rnr_timeline_controls(),8);
    words.set([...flagged,...idle]);
    assert(auto.m._rnr_timeline_replay(8));
    for(let i=0;i<8;i++)manual.step(idle.map(()=>gas),idle,true);
    assert.equal(auto.hash(),manual.hash(),'Held assist lost during journal replay');
  }
  for(const e of pair)e.restore();
  let paused=0;
  for(let t=0;t<270;t++){
    const pads=idle.slice();
    if(t===100||t===230)pads[0]=0x1000;
    if(ram[0x355]===32)paused++;
    const driving=m._rnr_render_count();
    compare(pads.map((p,i)=>i<driving?p|gas:p),pads.map(p=>p|assist));
  }
  assert(paused>=100 && m._rnr_render_count()===seats,'Pause/resume failed');
  for(const e of pair){
    e.ram.set([0,1,2,3],0xefd);
    e.ram.fill(0,0xef1,0xef5);
  }
  compare(idle,flagged,flagged.map((_,i)=>i<seats?gas:0));
  for(let i=0;i<800 && ram[0x355]!==18;i++)compare(idle,flagged);
  assert.equal(ram[0x355],18,'Podium timeout');
  for(let t=0;t<45;t++)compare(idle,flagged);
  if(local){
    // Versus has a different menu path and stays on Classic cameras.
    for(const e of pair){
      e.m.FS.writeFile('/race.scsnap',readFileSync(new URL('../.cache/title.scsnap',import.meta.url)));
      assert(e.m._rnr_restore());
      e.m._rnr_play_release();
    }
    for(let f=1045;ram[0x328]!==1;f++){
      assert(f<3600,'Versus grid timeout');
      const confirm=f>=1400 && f%90===50?gas:0;
      const pads=[f===1200?0x1000:f===1310||f===1330?0x400:confirm,confirm,0,0];
      compare(pads,pads.map(b=>b|assist));
    }
    assert.equal(ram[0x31c],1);
    assert.equal(m._rnr_render_count(),0);
    for(let t=0;t<220;t++){
      const coast=t%50<8;
      compare([coast?0:gas,0,0,0],[assist|(coast?gas:0),0,0,0]);
    }
  }
  if(stats)assert.ok(stats.slice(0,8).every(n=>n>0),'Missing vehicle checks');
  console.log('PASS',local?'Local Classic':physics||'Family',seats+'P,',frame,'ticks matched manual controls and audio.');
}

const physics=process.argv.includes('--physics-native')?'physics-native':
  process.argv.includes('--physics')?'physics':undefined;
assert.ok(!independent || !physics,'Use --independent with --local or --family; physics diagnostics use the classic race.');
const local=process.argv.includes('--local'),family=physics||process.argv.includes('--family');
if(!local || family)await check(false,4,physics);
if(!family || local)await check(true,1);
