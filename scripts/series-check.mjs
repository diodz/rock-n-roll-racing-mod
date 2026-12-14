// Build both browser targets before running. Exercise all twelve rounds
// without changing career or championship counters. Accelerate settlement
// by supplying a finish order after an independent AI driving check.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createFamily from '../.local/family/rnr.js';
import createLocal from '../web/build/rnr.js';
import {boot} from '../web/family/game.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';
import {libraryView} from '../web/library.js';
import {createRaceViews} from '../web/race-views.js';
import {exampleSeries,installSeries,seriesBytes,SERIES,FIRST_TRACK,worlds} from '../web/track-data.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const library=read('.local/build/game.rnrlib'), rom=libraryView(library);
const series=exampleSeries();
const square=[1,2,3,4,12,20,28,36,35,34,33,32,24,16,8,0];
for(const [start,name] of [[0,'East'],[4,'South'],[12,'North']]){
  series.tracks.push({name,route:[...square.slice(start),...square.slice(0,start)],
    hills:[],hazards:[],pickups:[]});
}
series.rounds=[
  {track:240,laps:1,world:7},{track:241,laps:1,world:8},{track:37,laps:1,world:9},
  {track:242,laps:1,world:1},{track:243,laps:1,world:2},{track:244,laps:1,world:6},
  {track:36,laps:4,world:0},{track:11,laps:2,world:9},
  {track:240,laps:1,world:3},{track:241,laps:1,world:4},{track:37,laps:1,world:5},
  {track:1,laps:9,world:8}
];
const kinds=['slip','damage','cash','charge','repair'];

async function run(family) {
  const wasmBinary=read(family?'.local/family/rnr.wasm':'.local/build/rnr.wasm');
  const m=await (family?createFamily:createLocal)({wasmBinary});
  function check(n){
    if(!n)throw Error(m.UTF8ToString(m._rnr_error())||'Engine call failed');
    return n;
  }
  check(family?boot(m,library):m._rnr_boot());
  const base=check(m._rnr_career_ram()),ram=m.HEAPU8.subarray(base,base+0x20000);
  const word=p=>ram[p]|ram[p+1]<<8;
  const step=([a,b])=>{
    check(family?m._rnr_step_replay(a,b):m._rnr_step(a,b));
    m._rnr_read_audio();
  };
  const views=createRaceViews(m),stats=()=>Array.from({length:11},(_,i)=>m._rnr_track_stats(i));
  assert.equal(m._rnr_series_round(),-1);
  assert.equal(m._rnr_mods(SERIES,100),0);
  installSeries(m,series);
  check(m._rnr_mods(SERIES,100));
  const bytes=seriesBytes(series);
  const p=check(m._malloc(bytes.length));
  m.HEAPU8.set(bytes,p);
  assert.equal(m._rnr_series(p,bytes.length-1),0);
  assert.equal(m._rnr_series(0xffffffff,bytes.length),0);
  m._free(p);
  if(family){
    for(let i=1;i<3900 && ram[0x328]!==1;i++){
      const t=i&~1;
      step([t===1200?0x1000:[1350,1500,1650,2040,2310,3090].includes(t)?0x8000:0,0]);
    }
    assert.equal(ram[0x328],1);
    assert.equal(ram[0x13bf],FIRST_TRACK);
    assert.equal(ram[0x1f40],1);
    assert.equal(m._rnr_series_round(),0);
    assert.equal(m._rnr_render_count(),1);
    check(m._rnr_reset());
    assert.equal(m._rnr_series_busy(),0);
    check(m._rnr_mods(SERIES,100));
    console.log('PASS solo championship and restart');
  }
  for(let i=1;i<=4669;i++)step(gridInput(i));
  assert.equal(ram[0xbff],2);
  const n=m._rnr_state_size(),slot=check(m._malloc(n)),tail=check(m._malloc(n));
  check(m._rnr_state_write(slot,n));
  const mismatch=structuredClone(series);
  mismatch.rounds.at(-1).laps=8;
  installSeries(m,mismatch);
  assert.equal(m._rnr_state_read(slot,n),0,'Accepted checkpoint under different rules');
  installSeries(m,null);
  assert.equal(m._rnr_series_round(),-1);
  assert.equal(m._rnr_state_read(slot,n),0,'Accepted checkpoint without a series');
  installSeries(m,series);
  if(!family)check(m._rnr_play_resume(slot,n,2));
  check(m._rnr_state_read(slot,n));
  assert.equal(m._rnr_series_round(),0);
  assert.equal(m._rnr_series_busy(),0);
  check(m._rnr_series_restart());
  const tinted=[];
  let tick=0;
  function advance(){
    const pad=tick%40<2?0x8000:0;
    step(tick<25?gridInput(4670+tick):ram[0x328]===1?[0,0]:[pad,pad]);
    tick++;
  }
  for(let i=0;i<(family?series.rounds.length:1);i++){
    const {track,laps,world}=series.rounds[i];
    const planet=[0,0,1,2,3,4,5,2,3,4][world];
    const before=stats();
    let grid=0,loading=false;
    for(let f=0;f<1600 && grid<32;f++){
      advance();
      if(m._rnr_series_busy() && !grid)loading=true;
      if(ram[0x328]===1)grid++;
    }
    assert.ok(loading,'Missing championship guard during loading');
    assert.equal(grid,32,'Missing starting grid for '+track);
    assert.deepEqual([...ram.slice(0x299,0x29c)],[0,Number(i<8),i%8]);
    assert.equal(m._rnr_series_busy(),1);
    assert.equal(m._rnr_series_restart(),0);
    check(m._rnr_mods(SERIES,110));
    assert.equal(m._rnr_series_round(),i);
    check(m._rnr_mods(SERIES,100));
    assert.equal(ram[0x13bf],track);
    assert.equal(ram[0x1f40],laps);
    assert.equal(ram[0x1f44],rom[0x4320+planet]);
    const delta=stats().map((x,i)=>x-before[i]);
    assert.deepEqual(delta.slice(0,7),[1,0,0,Number(track<=36),0,0,0]);
    assert.equal(delta[10],Number(track>36));
    if(track>=FIRST_TRACK){
      const {route,hills,hazards,pickups}=series.tracks[track-FIRST_TRACK];
      assert.equal(ram[0x1f42],route[0]);
      assert.equal(ram[0x1f43],route[1]<route[0]?2:1);
      for(const [j,cell] of route.entries())
        assert.equal(ram[0xa99+cell],route[(j+1)%route.length]);
      for(const cell of hills)assert.equal(ram[0x1b06+16*cell],3);
      for(const cell of hazards)assert.equal(ram[0x1b0f+16*cell],rom[0x431a+planet]);
      for(const {cell,kind} of pickups){
        const x=190+24*(cell%8-(cell>>3)),y=11+6*(cell%8+(cell>>3));
        const ref=word(0x10000+2*(96*y+(x>>2)));
        const pos=0x189c0+word(0x15dc0+ref)+2*(x&3);
        const tile=0x23f6+2*kinds.indexOf(kind);
        assert.deepEqual([word(pos),word(pos+2)],[tile,tile+1]);
      }
    }
    views.reset();
    const frame=views.render(3,{wide:true,hd:true},[]);
    assert.equal(frame.views.length,2);
    for(const view of frame.views){
      assert.equal(view.planet,planet);
      assert.equal(view.track,track);
      assert.equal(view.hud.laps,laps);
    }
    assert.ok(frame.cameras.every(p=>new Set(new Uint32Array(p)).size>16));
    if(i<3)tinted.push(frame);
    if(i>=8 && i<=10){
      const other=tinted[i-8];
      const pixels=new Uint32Array(frame.cameras[0]),alternate=new Uint32Array(other.cameras[0]);
      const tiles=frame.views[0].tiles,previous=other.views[0].tiles;
      let changed=0;
      for(let k=0;k<tiles.length;k++)
        if(tiles[k]===previous[k]&&(tiles[k]&1023)<1014&&pixels[k]!==alternate[k])changed++;
      assert.ok(changed>1000,'Missing world palette');
    }
    check(m._rnr_state_write(tail,n));
    for(let f=0;f<64;f++)step(raceInput(f));
    const hash=m._rnr_state_hash();
    check(m._rnr_state_read(tail,n));
    for(let f=0;f<64;f++)step(raceInput(f));
    assert.equal(m._rnr_state_hash(),hash,'Race diverged after restore');
    if(family && i<6){
      for(let f=64;f<5200 && (ram[0xef3]||ram[0xef4]);f++)step(raceInput(f));
      assert.deepEqual([...ram.slice(0xef3,0xef5)],[0,0],'AI failed to finish track '+track);
      assert.deepEqual([...ram.slice(0xc43,0xc45)],[15,15],'Missing checkpoints');
    }
    check(m._rnr_state_read(tail,n));
    assert.equal(m._rnr_series_round(),i);
    assert.equal(m._rnr_series_busy(),1);
    for(let f=32;f<205;f++)advance();
    ram.set([0,1,2,3],0xefd);
    ram.fill(0,0xef1,0xef5);
    for(let f=0;f<1200 && m._rnr_series_busy();f++)advance();
    assert.equal(m._rnr_series_busy(),0);
    assert.equal(m._rnr_series_round(),(i+1)%series.rounds.length);
    console.log('PASS',family?'Family':'Local',track,worlds[world],laps,'laps',family&&i<6?'both AI finished':'');
  }
  check(m._rnr_series_restart());
  assert.equal(m._rnr_series_round(),0);
  check(m._rnr_state_read(slot,n));
  assert.equal(m._rnr_series_round(),0);
  check(m._rnr_mods(0,100));
  assert.equal(m._rnr_series_round(),-1);
  m._free(tail);
  m._free(slot);
}
await run(false);
await run(true);
