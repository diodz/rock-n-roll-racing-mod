// Offline only. Send stage names and bit masks to rom_audit.py. Never write
// the cartridge, memory snapshots, player data or decoded asset values.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {boot} from '../web/family/game.js';
import {packLibrary} from '../web/library.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';
import {createEditorModel,toRules} from '../web/family/editor-model.js';
import {rulePack} from '../web/family/rules.js';
import {decodeShowroom,createMenuScenes,menuSprites} from '../web/showroom.js';
import {readGameplay} from '../web/career.js';
import {createRaceViews} from '../web/race-views.js';

if(process.stdout.isTTY)throw Error('Run python scripts/rom_audit.py instead.');
const file=name=>new URL('../.local/'+name,import.meta.url);
const rom=new Uint8Array(readFileSync(file("rom/Rock n' Roll Racing (USA).sfc")));
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(sha(rom),process.argv[2]);
const all=process.argv.includes('--tracks');
const verify=process.argv.includes('--compare');
const stages=new Map();
let readers;
let libraryGrids;
const browser=128; // Other bits are defined in rnr_rom_audit.h
function record(label,mask){
  assert.equal(mask.length,rom.length);
  assert.ok(!stages.has(label));
  stages.set(label,mask.slice());
}

// Read-only instrumentation of these specific browser decoders. Fail on
// a new typed-array method until its byte access can be accounted for.
function observe(bytes,mask){
  return new Proxy(bytes,{
    get(target,key){
      if(key==='length')return target.length;
      if(key==='subarray')return (from,to)=>{
        const view=target.subarray(from,to),start=view.byteOffset-target.byteOffset;
        for(let i=start;i<start+view.length;i++)mask[i]|=browser;
        return view;
      };
      const i=Number(key);
      if(!Number.isInteger(i)||i<0||i>=target.length)throw Error('Unexpected image access '+String(key));
      mask[i]|=browser;
      return target[i];
    }
  });
}
const editorMask=new Uint8Array(rom.length);
const model=createEditorModel(observe(rom,editorMask));
assert.deepEqual(model,createEditorModel(rom));
record('editor-defaults',editorMask);
const pack=rulePack(toRules(model,model.presets.Family));

function presentation(bytes,m){
  const mask=new Uint8Array(rom.length),source=observe(bytes,mask);
  const showroom=decodeShowroom(source),scene=createMenuScenes(showroom,source);
  assert.equal(showroom.drivers.length,15);
  assert.equal(showroom.models.length,5);
  menuSprites(source);
  // Explicitly exercise lazy dealer decoders for every model and paint.
  const menu={mode:6,models:[0,0,0],paints:[0,0,0],sprites:new Uint8Array(84)};
  const rgba=new Uint32Array(256*224);
  for(let car=0;car<5;car++)for(let paint=0;paint<9;paint++){
    menu.models[0]=car;menu.paints[0]=paint;
    scene(menu,rgba);
  }
  assert.ok(readGameplay(m,source));
  record('showroom-and-bonuses',mask);
}

async function run(folder,trace){
  const factory=(await import(file(folder+'/rnr.js'))).default;
  const m=await factory({wasmBinary:readFileSync(file(folder+'/rnr.wasm'))});
  assert.equal(typeof m._rnr_rom_audit,trace?'function':'undefined');
  const checks=[];
  let ticks=0;
  function finish(label){
    checks.push([label,m._rnr_state_hash()>>>0,ticks]);
    if(!trace)return;
    const p=m._rnr_rom_audit(0);
    record(label,m.HEAPU8.subarray(p,p+rom.length));
    m._rnr_rom_audit(1);
  }
  const audio=createHash('sha256');
  function step([a,b,c,d],replay=true){
    assert.ok(m._rnr_drivers(4,c,d));
    assert.ok(replay?m._rnr_step_replay(a,b):m._rnr_step(a,b));
    const count=m._rnr_read_audio();
    assert.ok(count>0);
    const p=m._rnr_pcm();
    audio.update(m.HEAPU8.subarray(p,p+4*count));
    ticks++;
  }
  const pictures=createHash('sha256');
  const views=createRaceViews(m);
  function draw(){
    assert.equal(m._rnr_render_count(),4);
    const extras=[],result=views.render(15,{wide:true,hd:true,light:5},extras);
    assert.equal(result.cameras.length,4);
    for(const frame of [...result.cameras,...extras])pictures.update(new Uint8Array(frame));
  }
  const data=trace?rom:packLibrary(rom);
  boot(m,data);
  finish('boot');
  const n=m._rnr_state_size(),slot=m._malloc(n);
  assert.ok(slot);
  for(let i=1;i<=4669;i++)step(gridInput(i));
  assert.ok(m._rnr_state_write(slot,n));
  finish('title-and-menus');
  for(let i=4670;i<=5100;i++)step(gridInput(i));
  draw();
  finish('first-grid');
  for(let i=0;i<600;i++){
    step(raceInput(i),false);
    draw();
  }
  finish('driving');
  if(all){
    const seen=new Set();
    const stats=()=>Array.from({length:10},(_,i)=>m._rnr_track_stats(i));
    const start=trace?null:stats();
    // The fixture reads schedule entries to pick inputs. These reads do
    // not pass through the engine and must stay out of measured coverage.
    for(let planet=0;planet<6;planet++){
      const first=rom[0x2a4+planet];
      for(let race=0;race<rom[0x29e+planet];race++){
        const track=rom[0x2aa+first+race];
        if(seen.has(track))continue;
        const before=trace?null:stats();
        assert.ok(m._rnr_state_read(slot,n));
        const p=m._rnr_career_ram(),ram=m.HEAPU8.subarray(p,p+0x20000);
        ram.set([planet,1,race],0x299);
        ram[0x336]=2;ram[0x2ab]=rom[0xaf12+planet];
        let grid=0;
        for(let i=0;i<500 && grid<32;i++){
          step(gridInput(4670+i));
          if(ram[0x328]===1)grid++;
        }
        assert.equal(grid,32);
        assert.equal(ram[0x13bf],track);
        assert.equal(ram[0x299],planet);
        if(!trace){
          const delta=stats().map((x,i)=>x-before[i]);
          assert.deepEqual(delta.slice(0,7),[1,0,0,1,0,0,0],
            'Track '+track+' decoder or pickup mismatch: '+delta.join(','));
        }
        views.reset();draw();
        seen.add(track);
        checks.push([track,m._rnr_state_hash()>>>0,ticks]);
        // Exercise each course beyond its grid, with steering and triggers.
        // Replay the tail from a local slot and require identical state.
        for(let i=0;i<240;i++)step(raceInput(i));
        const tail=m._malloc(n);
        assert.ok(tail && m._rnr_state_write(tail,n));
        for(let i=240;i<256;i++)step(raceInput(i));
        const expected=m._rnr_state_hash()>>>0;
        assert.ok(m._rnr_state_read(tail,n));
        for(let i=240;i<256;i++)step(raceInput(i));
        assert.equal(m._rnr_state_hash()>>>0,expected,'Rollback diverged on track '+track);
        checks.push(['drive-'+track,expected,ticks]);
        m._free(tail);
        draw();
      }
    }
    assert.equal(seen.size,36);
    if(!trace){
      const delta=stats().map((x,i)=>x-start[i]);
      libraryGrids={maps:delta[0],pickups:delta[3],standard:delta[7],alternate:delta[8],clones:delta[9]};
    }
    finish('all-36-grids');
  }
  m._free(slot);
  const base=boot(m,data);
  const p=m._malloc(pack.length);
  assert.ok(p);
  m.HEAPU8.set(pack,p);
  assert.ok(m._rnr_assets(p,pack.length));
  m._free(p);
  if(trace)presentation(m.HEAPU8.subarray(base,base+rom.length),m);
  assert.ok(m._rnr_profile(2,7,0,0));
  assert.ok(m._rnr_profile(3,8,1,0));
  for(let i=1;i<=5100;i++)step(gridInput(i));
  views.reset();draw();
  finish('family-night-grid');
  if(trace){
    const address=m._rnr_rom_readers();
    readers=m.HEAPU8.slice(address,address+4*rom.length);
  }
  return {checks,ticks,audio:audio.digest('hex'),pictures:pictures.digest('hex')};
}
const result=await run('rom-audit',true);
if(verify)assert.deepEqual(result,await run('family',false),'Audit changed engine output');
const header={version:1,cartridge:sha(rom),stages:[...stages.keys()],ticks:result.ticks,
  compared:verify,checkpoints:result.checks.length,libraryGrids};
process.stdout.write(JSON.stringify(header)+'\n');
for(const mask of stages.values())process.stdout.write(mask);
process.stdout.write(readers);
