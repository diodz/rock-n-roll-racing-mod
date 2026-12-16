// Local, offline rollback regression and timing probe. No camera, network,
// physical controller, user saves or cached title frame are involved.
// To time a previous local pair, pass --reference=.cache/phase6d/base/family.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {performance} from 'node:perf_hooks';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {gridInput, raceInput} from '../web/family/benchmark.js';
import {LIBRARY_SIZE,packLibrary} from '../web/library.js';

const {values}=parseArgs({options:{
  reference:{type:'string',default:fileURLToPath(new URL('../.local/family/',import.meta.url))},
  frames:{type:'string',default:'300'},'compare-private':{type:'boolean'}
}});
const frames = Number(values.frames);
assert(Number.isInteger(frames) && frames >= 60 && frames <= 3600, '--frames must be 60–3600');
assert(values.reference && !/^[\\/]{2}/.test(values.reference), '--reference must be a local directory');
const dir = resolve(values.reference);
const {default:createRacer} = await import(pathToFileURL(resolve(dir,'rnr.js')).href);
const wasmBinary = readFileSync(resolve(dir,'rnr.wasm'));
const read = path => readFileSync(new URL('../' + path, import.meta.url));
const rom = read(".local/rom/Rock n' Roll Racing (USA).sfc");
const library = Buffer.from(packLibrary(rom));
assert.equal(library.length,LIBRARY_SIZE);
assert.equal(wasmBinary.includes(rom), false, 'Embedded image in family build');
assert.equal(wasmBinary.includes(library), false, 'Embedded library in family build');
const slots = 16;
function nativeScenes(m) {
  if (!m._rnr_native_only?.()) return;
  for (const api of ['independent','native_flow','native_opening','native_menu','native_shop','native_results','native_review'])
    assert(m['_rnr_'+api](1),api);
  m._rnr_native_race(1);
}
function boot(m) {
  const p = m._malloc(Math.max(rom.length,LIBRARY_SIZE));
  assert(p);
  // Only the offline diagnostic accepts an original image directly.
  m.HEAPU8.set(rom, p);
  assert.equal(m._rnr_boot_from_bytes(p, rom.length), 0);
  m.HEAPU8.set(library, p);
  assert.equal(m._rnr_boot_from_bytes(p, LIBRARY_SIZE-1), 0);
  m.HEAPU8[p+LIBRARY_SIZE-1] ^= 1;
  assert.equal(m._rnr_boot_from_bytes(p, LIBRARY_SIZE), 0);
  assert.match(m.UTF8ToString(m._rnr_error()), /SHA-256/);
  m.HEAPU8[p+LIBRARY_SIZE-1] ^= 1;
  const image = m._rnr_boot_from_bytes(p, LIBRARY_SIZE);
  assert(image && image !== p);
  m.HEAPU8.fill(0, p, p + Math.max(rom.length,LIBRARY_SIZE));
  m._free(p);
  assert(library.equals(m.HEAPU8.subarray(image, image + LIBRARY_SIZE)));
  nativeScenes(m);
}

async function engine(offset) {
  const m = await createRacer({wasmBinary});
  assert.equal(m._rnr_boot, undefined);
  if (offset) assert(m._malloc(offset)); // Require distinct heap addresses.
  boot(m);
  const size = m._rnr_state_size();
  const p = m._malloc(slots * size);
  assert(p && size > 0 && size % 8 === 0);
  const ptr = n => p + n * size;
  const write = n => assert.equal(m._rnr_state_write(ptr(n), size), 1);
  const restore = n => assert.equal(m._rnr_state_read(ptr(n), size), 1);
  const view = n => m.HEAPU8.subarray(ptr(n), ptr(n) + size);
  const hash = () => m._rnr_state_hash() >>> 0;
  const base = hash();
  assert(base);
  write(0);
  assert.equal(m._rnr_state_write(p, size - 1), 0);
  assert.equal(m._rnr_state_read(p + 1, size), 0);
  assert.equal(m._rnr_state_read(m.HEAPU8.length - 8, size), 0);
  assert.equal(m._rnr_state_read(p, size + 8), 0);
  for (const i of [0, size >> 1, size - 12]) {
    view(0)[i] ^= 1;
    assert.equal(m._rnr_state_read(p, size), 0);
    assert.equal(hash(), base, 'Bad slot changed running state');
    view(0)[i] ^= 1;
  }
  // Save while the extended driver taps have not yet been consumed.
  assert(m._rnr_drivers(4, 0x8000, 0x4000));
  assert(m._rnr_profile(2, 4, 2, 0x123));
  assert(m._rnr_points(5, 6));
  m.HEAPU8[m._rnr_menu() + 3] = 29;
  write(1);
  const modified = hash();
  assert.notEqual(modified, base);
  restore(0);
  assert.equal(hash(), base);
  restore(1);
  assert.equal(hash(), modified);
  assert.equal(m.HEAPU8[m._rnr_menu() + 3], 29);
  assert(m._rnr_step_replay(0, 0));
  assert(m._rnr_read_audio());
  boot(m);
  assert.equal(hash(), base, 'Second boot retained state');
  return {m, size, write, restore, view, hash};
}

const timing = {};
function timed(name, operation) {
  const t = performance.now();
  const result = operation();
  (timing[name] ??= []).push(performance.now() - t);
  return result;
}
function report(name, samples) {
  samples.sort((a,b) => a - b);
  const value = pct => samples[Math.ceil(pct * samples.length) - 1].toFixed(3);
  console.log(`${name}, ${samples.length} samples, median ${value(.5)} ms, p95 ${value(.95)} ms, p99 ${value(.99)} ms`);
}
function step(m, seats, [a,b,c,d], replay) {
  assert(m._rnr_drivers(seats, c, d));
  if (!(replay ? m._rnr_step_replay(a,b) : m._rnr_step(a,b)))
    assert.fail(m.UTF8ToString(m._rnr_error()));
  const n = m._rnr_read_audio();
  assert(n > 0);
  return Buffer.from(m.HEAPU8.buffer, m._rnr_pcm(), n * 4);
}
function pixels(m) {
  // Camera easing depends on how many speculative frames were shown. Compare
  // both simulations at the corrected position with the same view history.
  m._rnr_camera_reset?.();
  const ptr=m._rnr_pixels();
  assert(ptr,m.UTF8ToString(m._rnr_error()) || 'Missing picture');
  return Buffer.from(m.HEAPU8.buffer,ptr,256*224*4);
}
const ram = m => Buffer.from(m.HEAPU8.buffer, m._rnr_career_ram(), 0x20000);
const a = await engine(0), b = await engine(81920);
const embedded = values['compare-private']
  ? await (await import('../web/build/native/rnr.js')).default({wasmBinary:read('.local/build/native/rnr.wasm')})
  : undefined;
if (embedded) {
  assert(embedded._rnr_boot());
  nativeScenes(embedded);
}
assert.notEqual(a.m._rnr_career_ram(), b.m._rnr_career_ram());
console.log(`Two independent WASM modules. ${slots} × ${a.size} bytes = ${slots*a.size} bytes per ring.`);
function compare(reason) {
  a.write(15);
  b.write(15);
  assert(Buffer.from(a.view(15)).equals(b.view(15)), 'Different rollback bytes at ' + reason);
  assert.equal(a.hash(), b.hash(), 'Different hashes at ' + reason);
}
compare('boot');
for (let f=1; f<=5100; f++) {
  const pads = gridInput(f);
  const rendered = step(a.m, 4, pads, false);
  const headless = step(b.m, 4, pads, f !== 5100);
  assert(rendered.equals(headless), 'Different intro/menu PCM at ' + f);
  if (embedded) {
    assert(rendered.equals(step(embedded, 4, pads, false)), 'Private PCM mismatch at ' + f);
    assert(ram(a.m).equals(ram(embedded)), 'Private RAM mismatch at ' + f);
    assert(pixels(a.m).equals(pixels(embedded)), 'Private pixels mismatch at ' + f);
  }
  if (f % 60 === 0) compare(f);
}
assert.equal(a.m._rnr_render_count(), 4, 'Script did not reach a four-driver race');
assert(pixels(a.m).equals(pixels(b.m)));
console.log('Reached four-driver race from cold boot. Menu, grid and audio match.');
for (const e of [a,b]) e.write(14);
for (const seats of [4,3,2]) {
  for (const e of [a,b]) e.restore(14);
  for (let f=0; f<frames; f++) {
    const slot = f % 12;
    const pads = raceInput(f);
    timed('write', () => b.write(slot));
    const rendered = timed('rendered', () => step(a.m, seats, pads, false));
    const replay = timed('replay', () => step(b.m, seats, pads, true));
    assert(rendered.equals(replay), 'Different PCM at race tick ' + f);
    if (embedded && seats === 4) {
      assert(rendered.equals(step(embedded, seats, pads, false)), 'Different private race PCM at ' + f);
      assert(ram(a.m).equals(ram(embedded)), 'Different private race memory at ' + f);
      assert(pixels(a.m).equals(pixels(embedded)), 'Different private race output at ' + f);
    }
    if (f % 12 !== 11) continue;
    const age = [2,4,6,8,10,12][(f - 11) / 12 % 6];
    const first = f + 1 - age;
    timed('read', () => b.restore(first % 12));
    for (let j=first; j<=f; j++) step(b.m, seats, [0,0,0,0], true);
    assert.notEqual(b.hash(), a.hash(), 'Prediction did not diverge');
    timed('correction ' + age, () => {
      b.restore(first % 12);
      for (let j=first; j<=f; j++) {
        b.write(j % 12);
        const pcm = step(b.m, seats, raceInput(j), j !== f);
        if (j === f) assert(rendered.equals(pcm), 'Replayed PCM mismatch');
      }
    });
    timed('hash', b.hash);
    assert(pixels(a.m).equals(pixels(b.m)), 'Different first visible frame after rollback');
    compare(f);
  }
  assert(a.m._rnr_race_ram());
  compare('end of race probe');
  console.log(`${seats} seats, ${frames} live ticks, identical state after every correction.`);
}
if (embedded) console.log('Private build and family RAM, pixels and PCM matched at every tested 4P tick.');
// Start each correction from a real rendered prediction. Compare identical
// inputs (audio history reuse) with changes that can alter sound bus timing
// or commands. Depth 13 deliberately exceeds the live 12-tick window.
for (const e of [a,b]) e.restore(14);
let changedAudio = 0, divergent = 0;
const depths = [4,4,4,12,8,10,13];
for (let f=0, group=0; f<frames; group++) {
  const depth = Math.min(depths[group % depths.length], frames-f);
  // Reserve slot 13 for the baseline. Replays refresh only slots 0–12.
  b.write(13);
  const expected = [];
  for (let j=0; j<depth; j++) {
    const pads = raceInput(f+j);
    expected.push(Buffer.from(step(a.m,4,pads,false)));
    assert(step(b.m,4,pads,false).equals(expected[j]), 'Prediction PCM mismatch at ' + (f+j));
  }
  const correct = label => {
    timed(label + ' inputs ' + depth, () => {
      b.restore(13);
      for (let j=0; j<depth; j++) {
        b.write(j);
        assert(step(b.m,4,raceInput(f+j),true).equals(expected[j]),
          'Wrong audio replaying ' + label + ' inputs at ' + (f+j));
      }
    });
    compare(label + ' inputs ' + (f+depth));
  };
  correct('same');
  b.restore(13);
  for (let j=0; j<depth; j++) {
    const pads = raceInput(f+j);
    pads[1] = (pads[1] & ~0x300) | (pads[1] & 0x100 ? 0x200 : 0x100);
    if (group % 3 === 0) pads[1] |= 0x4000;
    if (group % 2 === 0) pads[3] = 0;
    if (!step(b.m,4,pads,false).equals(expected[j])) changedAudio++;
  }
  // The game can ignore a changed button during a transition.
  if (a.hash() !== b.hash()) divergent++;
  correct('changed');
  f += depth;
}
assert(divergent > 0, 'Remote input changes never affected the race');
console.log(`Corrected ${frames} frames, including ${divergent} divergent predictions and ${changedAudio} frames of changed audio.`);
for (const [name, samples] of Object.entries(timing)) report(name, samples);
