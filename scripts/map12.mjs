// Compare a fresh compatibility grid and an independent grid. Supply the
// same timer seed and career schedule position at the last garage. No copy
// of the compatibility map, vehicles or artwork is used as native input.
// Pass --race to drive four full races against the reference and rewind.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFamilyModule,loadCompatibilityModule} from './fixtures/family-module.mjs';
import {boot} from '../web/family/game.js';
import {fromPreset,rulePack} from '../web/family/rules.js';
import {createEditorModel} from '../web/family/editor-model.js';
import {libraryView} from '../web/library.js';
import {designs,fleetBytes} from '../web/motorsport.js';
import {firstSeries,installSeries,FIRST_TRACK,SERIES} from '../web/track-data.js';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=read('build/game.rnrlib');
const data=libraryView(library),word=p=>data[p]|data[p+1]<<8;
const all=[];
for(let planet=0;planet<6;planet++){
  const count=data[0x29e+planet],base=0x2aa+data[0x2a4+planet];
  for(let race=0;race<count;race++){
    const track=data[base+race];
    if(!all.some(x=>x.track===track))all.push({planet,race,track});
  }
}
assert.equal(all.length,36);
const cases=all.flatMap(row=>(row.race===0?[0,1,2]:[2]).map(difficulty=>({...row,difficulty})));
// Compare the return leg against the former Division A opponents.
const divisions=all.filter(row=>!row.race).map(row=>({...row,
  race:data[0x29e+row.planet]/2,division:0,difficulty:row.planet%3}));
// The archived comparison engine knows only the three RNF1 designs.
const fleet=fleetBytes({cars:designs.slice(0,3),seats:[1,2,3,1]});

async function engine(flow,players,family=false,previous=false){
  const m=flow&&!previous?await loadFamilyModule():await loadCompatibilityModule(previous);
  boot(m,library);
  if(family){
    // Use a synthetic driver and the editor's public schema. The private
    // team and existing device preferences never enter this comparison.
    const driver={name:'TEST',planet:'EARTH',role:0,bonus:[3,23,15,2],ability:1,
      portrait:Buffer.alloc(2080).toString('base64'),voice:''};
    const values={...createEditorModel(library).presets.Family,difficulty:3,
      'car.2.topSpeed':45,'driver.1.cornering':3,'upgrade.health.0':7};
    const pack=rulePack({...fromPreset({version:1,values}),drivers:[driver],laps:[[1,2],[37,1]]});
    const input=m._malloc(pack.length);
    assert.ok(input);
    m.HEAPU8.set(pack,input);
    assert.ok(m._rnr_assets(input,pack.length));
    m._free(input);
  }
  m._rnr_native_race(1);
  assert.ok(m._rnr_independent(1));
  assert.ok(m._rnr_native_opening(1) && m._rnr_native_menu(1) && m._rnr_native_shop(1));
  assert.ok(m._rnr_native_results(1) && m._rnr_native_review(1));
  m._rnr_native_flow(+flow);
  const initial=m._rnr_instructions();
  let seats=players;
  const ram=Buffer.from(m.HEAPU8.buffer,m._rnr_career_ram(),0x20000);
  const tick=(a=0,b=0,c=0,d=0)=>{
    assert.ok(m._rnr_drivers(Math.max(2,seats),c,d));
    if(!m._rnr_step_replay(a,b))throw Error(m.UTF8ToString(m._rnr_error())||'Lost game');
    assert.ok(m._rnr_read_audio());
  };
  const wait=(test,max)=>{
    for(let i=0;i<max && !test();i++)tick();
    assert.ok(test(),'Menu timeout, mode '+ram[0x355]);
  };
  const confirm=0x8000;
  for(let i=0;i<1044;i++)tick();
  tick(0x1000);
  wait(()=>m._rnr_opening_active()===2,90);
  tick(confirm);
  wait(()=>m._rnr_opening_active()===3,10);
  if(players===2){tick(0x400);tick();}
  tick(confirm);
  wait(()=>m._rnr_opening_active()===4,10);
  assert.equal(ram[0xbff],players);
  const ready=()=>m._rnr_shop_active() && ram[0x355]===10 && ram[0x33c]===players-1;
  for(let t=0;t<3000 && !ready();t++){
    const button=t%31===9?confirm:0;
    tick(button,button);
  }
  assert.ok(ready(),'Missing garage');
  tick();
  if(flow)assert.equal(m._rnr_instructions(),initial,'Compatibility CPU advanced to garage');
  const size=m._rnr_state_size(),ptr=m._malloc(size);
  assert.ok(ptr && m._rnr_state_write(ptr,size));
  function grid({planet,race,track,difficulty,division=1,extra=0,edited=false,custom=false}){
    installSeries(m,null);
    assert.ok(m._rnr_fleet(0,0));
    assert.ok(m._rnr_state_read(ptr,size));
    if(custom)installSeries(m,firstSeries());
    assert.ok(m._rnr_mods(custom?SERIES:track===37?37:0,100,0));
    // New careers stay in the final division for both passes. Only the
    // reference engines need the old division byte to select the rival tier.
    ram.set([planet,flow&&!previous?0:division,race],0x299);
    ram[0x336]=difficulty;
    if(family){
      ram[0x29c]=15;
      ram[0x212]=40;
    }
    ram[0x2ab]=data[0xaf0c+6*(players-1)+planet];
    ram.fill(0x8f,0x1f45,0x1f4f);
    seats=players+extra;
    for(let i=2;i<seats;i++)assert.ok(m._rnr_profile(i,i+3,i-2,0x48e4));
    if(edited){
      const p=m._malloc(fleet.length);
      m.HEAPU8.set(fleet,p);
      assert.ok(m._rnr_fleet(p,fleet.length));
      m._free(p);
      for(let i=0;i<players;i++){
        for(let j=0;j<4;j++)ram[0xdf6+4*j+i]=(3-j+i)&3;
        for(let j=0;j<8;j++)ram[0xe6f+4*j+i]=(j+i)%7+1;
      }
      // The compatibility garage also writes its active inventory back
      // to the last profile when leaving. Give both copies identical data.
      const last=players-1;
      ram.set([0,2,1,3].map(j=>ram[0xdf6+4*j+last]),0x2e1);
      ram.set([5,4,3,1,2,0,7,6].map(j=>ram[0xe6f+4*j+last]),0x2b5);
    }
    const stat=flow?11:0,before=m._rnr_track_stats(stat);
    tick(players===1?confirm:0,players===2?confirm:0);
    wait(()=>m._rnr_race_active(),600);
    if(flow)assert.equal(m._rnr_instructions(),initial,'Compatibility CPU advanced in grid');
    else assert.ok(m._rnr_instructions()>initial);
    assert.equal(m._rnr_track_stats(stat),before+1,'Expected exactly one map expansion');
    assert.equal(ram[0x13bf],track);
    assert.equal(m._rnr_render_count(),seats);
    if(family){
      assert.equal(ram[0x20c],40);
      if(track===1 || track===37)assert.equal(ram[0x1f40],track===1?2:1);
    }
    const video=m._rnr_vram(),colors=m._rnr_colors();
    assert.ok(video && colors);
    return {ram,video:Buffer.from(m.HEAPU8.buffer,video,65536),
            colors:Buffer.from(m.HEAPU8.buffer,colors,512)};
  }
  const live=()=>Buffer.from(m.HEAPU8.buffer,m._rnr_race_ram(),0x20000);
  return {grid,live,tick,ram,m,dispose:()=>m._free(ptr)};
}

function compare(row,ref,native){
  const label='Track '+row.track+' difficulty '+row.difficulty+' extra '+(row.extra||0);
  const classic=ref.grid(row), current=native.grid(row);
  function match(bank,at,n,field){
    const a=classic[bank].subarray(at,at+n),b=current[bank].subarray(at,at+n);
    const i=a.findIndex((x,i)=>x!==b[i]);
    if(i!==-1)assert.equal(b[i],a[i],label+' '+field+' at '+bank+' '+(at+i).toString(16));
  }
  const size=id=>word(0x98000+word(0x98000+4*id)+32768*word(0x98002+4*id));
  const planet=row.custom?2:row.planet;
  const terrain=word(0x434a+2*planet),groups=word(0x4326+2*planet);
  const count=classic.ram.readUInt16LE(0x1266)-0x2800;
  assert.ok(count>0 && count<=2400 && count%8===0);
  for(const [at,n,field] of [
    [0x1b00,1024,'driving cells'],[0xa99,64,'route'],[0xd75,80,'markers'],
    [0x1f00,69,'course header'],[0x1f45,10,'grid seed'],[0xad9,18,'camera offsets'],
    [0x3500,22080,'road layer'],[0x10000,22080,'scenery and items'],
    [0x15dc0,5320,'dictionary'],[0x189c0,size(groups),'tile groups'],
    [0x1264,4,'allocation'],[0x185c0,600,'strip pointers'],[0x1b1c0,count,'live strips'],
    [0x20c,4,'voices'],[0x29c,4,'roster'],[0xdf2,4,'models'],[0xdf6,16,'upgrades'],
    [0xe2d,4,'paint'],[0xe33,12,'equipment'],[0xed7,8,'grip and damping'],
    [0xedf,4,'health'],[0xee5,12,'speed, acceleration and shocks'],
    [0xef1,4,'laps'],[0xef9,4,'mass']
  ])match('ram',at,n,field);
  assert.deepEqual(current.ram.subarray(0x2a2,0x2a6),classic.ram.subarray(0xe2d,0xe31),
    label+' HD paint');
  for(let car=0;car<4;car++)for(let slot=0;slot<3;slot++){
    const type=classic.ram[0xe33+4*slot+car]+(slot===2?6:0);
    match('ram',0xe91+4*type+car,1,'charges');
  }
  match('colors',0,512,'terrain and sprite palettes');
  // Include all four 48x48 poses and the four used shadow rows. The
  // other eight right-margin rows are unused texture space.
  for(let y=0;y<12;y++)match('video',0x4000+512*y,y>=4 && y<8?512:384,'poses and shadows');
  match('video',0x5800,2048,'effects');
  match('video',0x8000,size(terrain),'terrain patterns');
  match('video',0xfec0,320,'decals');
  match('video',0x6000,6144,'HUD');
  for(let y=0;y<8;y++)match('video',0x7842+64*y,16,'minimap');
}

function race(ref,native,seats){
  const {m}=native;
  const parked=m._rnr_instructions();
  const ring=m._malloc(m._rnr_ring_stride()*16);
  const address=m._malloc(m._rnr_state_size());
  assert.ok(ring && address);
  const target=raceRoute(ref.live());
  const fields=[[0x48,4],[0x80,8],[0xdc,12],[0xee,12],[0xc31,24],[0xc4d,4],
                [0xc7a,16],[0xedf,4],[0xef1,4],[0xefd,4]];
  let tick=0,pads,places;
  try{
    while(ref.m._rnr_race_active() && tick<24000){
      assert.ok(m._rnr_race_active(),'Native race closed early');
      if(tick%3===0){
        const expected=ref.live(),current=native.live();
        for(const [offset,n] of fields)
          assert.ok(expected.subarray(offset,offset+n).equals(current.subarray(offset,offset+n)),
            seats+'P race mismatch at tick '+tick+' field '+offset.toString(16));
        places=Array.from(current.subarray(0xefd,0xf01));
        pads=racePads(expected,target);
      }
      if(tick===330 || tick===660){
        const quick=tick===330;
        const size=m._rnr_state_size();
        assert.ok(quick?m._rnr_ring_save(ring,5):m._rnr_state_write(address,size));
        // Predict twelve frames, replace those inputs, then repeat the
        // corrected timeline to check that all rollback state is covered.
        const restore=()=>assert.ok(quick?m._rnr_ring_load(ring,5):m._rnr_state_read(address,size));
        for(let i=0;i<12;i++)native.tick(0x200,0x100,0x200,0x100);
        restore();
        for(let i=0;i<12;i++)native.tick(...pads);
        const hash=m._rnr_state_hash();
        restore();
        for(let i=0;i<12;i++)native.tick(...pads);
        assert.equal(m._rnr_state_hash(),hash,'Rollback diverged');
        restore();
      }
      ref.tick(...pads);
      native.tick(...pads);
      ++tick;
    }
    assert.ok(tick>660 && tick<24000 && !m._rnr_race_active(),seats+'P race did not finish');
    assert.deepEqual(places.toSorted(),[0,1,2,3]);
    assert.deepEqual(Array.from(native.ram.subarray(0xc39,0xc3d)),places);
    assert.deepEqual(Array.from(native.ram.subarray(0xefd,0xf01)),places.map((_,rank)=>places.indexOf(rank)));
    assert.deepEqual(Array.from(native.ram.subarray(0xef1,0xef1+seats)),Array(seats).fill(0));
    for(const [first,last] of [[0xc41,0xc45],[0xe06,0xe0e],[0xef1,0xef5]])
      assert.deepEqual(native.ram.subarray(first,last),ref.ram.subarray(first,last));
    assert.equal(native.ram[0x355],18);
    assert.equal(m._rnr_instructions(),parked,'Compatibility CPU advanced during race');
    console.log('PASS '+seats+'P complete race, '+tick+' ticks, standings, rewards and both rollback paths');
  }finally{
    m._free(address);
    m._free(ring);
  }
}

let compared=0;
for(const players of [1,2]){
  const ref=await engine(false,players),native=await engine(true,players);
  try{
    const rows=[...divisions,{...divisions[2],edited:true},{...divisions[3],track:37},
                {...divisions[5],track:FIRST_TRACK,custom:true}];
    if(players===2){
      for(const extra of [1,2])for(const edited of [false,true])rows.push({...divisions[4],extra,edited});
      rows.push(...cases);
    }
    for(const row of rows){compare(row,ref,native);compared++;}
    if(process.argv.includes('--race')){
      // The earlier loader is the grid oracle. Phase 14 changed handling
      // of landings and finish lines, so use that race engine once moving.
      const previous=await engine(true,players,false,true);
      try{
        for(const extra of players===1?[0]:[0,1,2]){
          const row={...all[extra],difficulty:2,extra};
          compare(row,ref,native);
          compare(row,previous,native);
          compared++;
          race(previous,native,players+extra);
        }
      }finally{previous.dispose();}
    }
  }finally{
    ref.dispose();
    native.dispose();
  }
}
const classic=await engine(false,2,true),current=await engine(true,2,true);
try{
  for(const row of [divisions[0],{...divisions[3],track:37},{...divisions[4],edited:true,extra:2}]){
    compare(row,classic,current);
    compared++;
  }
}finally{
  classic.dispose();
  current.dispose();
}
console.log('PASS all 36 tracks, track 37, custom course, '+compared+' grids, 1–4P, terrain, HUD, Fleet, editor settings, drivers, equipment, handling and RNG');
