// Compare the native wait scheduler with a private pre-optimization build.
// Save both rnr.js and rnr.wasm in DIR/{family,build} before rebuilding.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {boot} from '../web/family/game.js';
import {gridInput,raceInput} from '../web/family/benchmark.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const {values:{reference,local}}=parseArgs({options:{
  reference:{type:'string',default:resolve(root,'.cache/phase7/base')},
  local:{type:'boolean',default:false}
}});
const target=local?'build':'family';
const library=local?null:readFileSync(resolve(root,'.local/build/game.rnrlib'));
async function engine(baseline) {
  const dir=resolve(baseline?reference:resolve(root,'.local'),target);
  const path=local&&!baseline?resolve(root,'web/build/rnr.js'):resolve(dir,'rnr.js');
  const {default:factory}=await import(pathToFileURL(path).href);
  const m=await factory({wasmBinary:readFileSync(resolve(dir,'rnr.wasm'))});
  if(local)assert.ok(m._rnr_boot());
  else boot(m,library);
  const size=m._rnr_state_size(),slot=m._malloc(size);
  assert.ok(size&&slot);
  const bytes=(p,n)=>Buffer.from(m.HEAPU8.buffer,p,n);
  return {
    m,times:[],
    step([a,b,c,d],show){
      assert.ok(m._rnr_drivers(4,c,d));
      const start=performance.now();
      const ok=show?m._rnr_step(a,b):m._rnr_step_replay(a,b);
      this.times.push(performance.now()-start);
      if(!ok)throw Error(m.UTF8ToString(m._rnr_error()));
      const count=m._rnr_read_audio();
      assert.ok(count);
      return bytes(m._rnr_pcm(),4*count);
    },
    save(){
      assert.ok(m._rnr_state_write(slot,size));
      return bytes(slot,size);
    },
    pixels:()=>bytes(m._rnr_pixels(),256*224*4),
    median(){
      const t=this.times.sort((a,b)=>a-b);
      this.times=[];
      return t[t.length>>1].toFixed(3);
    }
  };
}
const old=await engine(true), next=await engine(false);
assert.equal(typeof old.m._rnr_native_waits,'undefined','Reference must predate native waits');
assert.equal(typeof next.m._rnr_native_waits,'function','Rebuild the current engine');
assert.equal(typeof next.m._rnr_native_polls,'function','Rebuild the current engine');
let waits=0,polls=0,images=0;
for(let f=1;f<=5300;f++){
  const pad=f<=5100?gridInput(f):raceInput(f-5101);
  const show=f%53===0||f===1044;
  const a=old.step(pad,show), b=next.step(pad,show);
  assert.ok(a.equals(b),'Stereo PCM at '+f);
  if(show){
    assert.ok(old.pixels().equals(next.pixels()),'Classic pixels at '+f);
    images++;
  }
  // Compare complete rollback slots, including the timing record, CPU
  // counters, event digest and sound state. No normalization or exclusions.
  const snapshot=old.save();
  assert.ok(snapshot.equals(next.save()),'Machine bytes at '+f);
  if(f===1045||f===2850||f===5100){
    // Continue from the previous build's checkpoint at three distinct stages.
    const ptr=next.m._malloc(snapshot.length);
    assert.ok(ptr);
    next.m.HEAPU8.set(snapshot,ptr);
    assert.ok(next.m._rnr_state_read(ptr,snapshot.length));
    next.m._free(ptr);
  }
  if([1045,2850,5100,5300].includes(f)){
    const count=next.m._rnr_native_waits()>>>0, sound=next.m._rnr_native_polls()>>>0;
    if(f<=5100)assert.ok(count>waits,'No native wait instructions through '+f);
    if(f>5100)assert.ok(sound>polls,'No native sound polls in the race');
    console.log(target,'through tick',f,'wait instructions',count-waits,'poll instructions',sound-polls,
      'median step ms',old.median(),'→',next.median());
    waits=count;
    polls=sound;
  }
}
assert.equal(next.m._rnr_render_count(),4,'Race must start');
console.log('PASS',target,waits+polls,'batched instructions, 5300 identical slots and audio blocks,',
  images,'identical pictures, 3 checkpoint restores');
