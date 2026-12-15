// One local camera, four simulated cars. Run from the checkout with
// node scripts/mobile-bench.mjs [--reference DIR] [--rounds 6] [--stdin]
// On a test phone, pipe the verified library to stdin to avoid a file copy.
// This measures the worker's CPU-side preparation, excluding WebGL and I/O.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {qualify,raceInput} from '../web/family/benchmark.js';
import {LIBRARY_SHA256} from '../web/library.js';
import {createRaceViews} from '../web/race-views.js';

const {values}=parseArgs({options:{reference:{type:'string',default:'.local/family'},
  rounds:{type:'string',default:'6'},stdin:{type:'boolean'}}});
const rounds=Number(values.rounds);
assert.ok(Number.isInteger(rounds) && rounds>=1 && rounds<=60,'Use 1–60 ten-second rounds.');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const library=readFileSync(values.stdin?0:'.local/build/game.rnrlib');
assert.equal(sha(library),LIBRARY_SHA256);
const wasmBinary=readFileSync(resolve(values.reference,'rnr.wasm'));
assert.ok(!wasmBinary.includes(library));
const {default:createRacer}=await import(pathToFileURL(resolve(values.reference,'rnr.js')).href);
const m=await createRacer({wasmBinary});
const source=m._malloc(library.length);
assert.ok(source);
m.HEAPU8.set(library,source);
assert.ok(m._rnr_boot_from_bytes(source,library.length));
m._free(source);
const result=await qualify(m);
console.log(JSON.stringify({wasm:sha(wasmBinary),qualify:result}));
assert.ok(result.pass,result.reason);
assert.equal(m._rnr_render_count(),4);
m._rnr_native_race(1);
const size=m._rnr_state_size(),base=m._malloc(size*17);
assert.ok(base);
assert.ok(m._rnr_state_write(base,size));
const period=1000*655171/39375000;
const wait=new Int32Array(new SharedArrayBuffer(4));
const fixed=x=>Number(x.toFixed(3));
const mean=a=>fixed(a.reduce((sum,v)=>sum+v,0)/a.length);
function summary(values){
  const a=values.toSorted((a,b)=>a-b);
  return {mean:mean(a),median:fixed(a[Math.ceil(a.length*.5)-1]),p95:fixed(a[Math.ceil(a.length*.95)-1])};
}
let expected;
const active=[],simulation=[],camera=[];
for(let round=1;round<=rounds;round++){
  assert.ok(m._rnr_state_read(base,size));
  const views=createRaceViews(m);
  const audio=createHash('sha256'),rgba=createHash('sha256');
  const inputHash=m._rnr_state_hash()>>>0;
  let bytes=0;
  const start=performance.now();
  for(let i=0;i<600;i++){
    const [a,b,c,d]=raceInput(i+72),t=performance.now();
    assert.ok(m._rnr_state_write(base+size*(1+(i%16)),size));
    assert.ok(m._rnr_drivers(4,c,d) && m._rnr_step(a,b));
    const frames=m._rnr_read_audio(),pcm=m._rnr_pcm();
    assert.ok(frames);
    const drew=performance.now(),extras=[];
    const {cameras}=views.render(1,{wide:true,hd:true,light:5,effectMap:false},extras);
    const end=performance.now();
    simulation.push(drew-t);camera.push(end-drew);active.push(end-t);
    assert.equal(cameras.length,1);
    assert.equal(cameras[0].byteLength,342*224*4);
    bytes+=cameras[0].byteLength+extras.reduce((n,buffer)=>n+buffer.byteLength,0);
    // Keep diagnostic hashing outside the timed worker work.
    audio.update(m.HEAPU8.subarray(pcm,pcm+frames*4));
    rgba.update(new Uint8Array(cameras[0]));
    const remaining=start+(i+1)*period-performance.now();
    if(remaining>0)Atomics.wait(wait,0,0,remaining);
  }
  const elapsed=performance.now()-start;
  const evidence={inputHash,finalHash:m._rnr_state_hash()>>>0,
    stereo:audio.digest('hex'),rgba:rgba.digest('hex')};
  if(!expected){expected=evidence;console.log(JSON.stringify(evidence));}
  else assert.deepEqual(evidence,expected,'Determinism across repeated rounds');
  console.log(JSON.stringify({round,hz:fixed(600000/elapsed),bytesPerFrame:bytes/600,
    activeMs:summary(active.slice(-600))}));
}
console.log(JSON.stringify({frames:active.length,activeMs:summary(active),
  simulationMs:summary(simulation),cameraMs:summary(camera),overBudget:active.filter(t=>t>period).length}));
m._free(base);
