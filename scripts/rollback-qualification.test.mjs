// Run with node --test scripts/rollback-qualification.test.mjs after building
// the family module. Only the last test needs the local image and WASM.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {qualify} from '../web/family/benchmark.js';
import {boot,captureTitle,createTitle} from '../web/family/game.js';
import {packLibrary} from '../web/library.js';

function fixture({retry=false, fail=false, corrupt=false} = {}) {
  let tick = 0, ms = 0, displayed = 0, freed = 0;
  const slots = new Map();
  const core = {
    HEAPU8:new Uint8Array(4),
    _rnr_state_size:() => 8, _malloc:() => 8, _free:() => freed++,
    _rnr_state_write:p => { slots.set(p,tick); return 1; },
    _rnr_state_read:p => { tick=slots.get(p); return 1; },
    _rnr_state_hash:() => tick,
    _rnr_drivers:() => 1,
    _rnr_render_count:() => 4,
    _rnr_race_ram:() => 1,
    _rnr_step:() => {
      ms += fail || (retry && displayed < 72) ? 20 : 1;
      displayed++;
      return ++tick;
    },
    _rnr_step_replay:() => {
      ms += 1;
      if (corrupt && displayed) tick++;
      return ++tick;
    },
    _rnr_read_audio:() => { core.HEAPU8[0]=tick; return 1; },
    _rnr_pcm:() => 0
  };
  return {core, now:() => ms, freed:() => freed};
}

test('slow timing gets exactly one retry and failed determinism cannot pass', async t => {
  for (const [options, pass, attempts] of [
    [{}, true, 1], [{retry:true}, true, 2], [{fail:true}, false, 2], [{corrupt:true}, false, 0]
  ]) {
    const f = fixture(options);
    const now = t.mock.method(performance, 'now', f.now);
    const result = await qualify(f.core);
    now.mock.restore();
    assert.equal(result.pass, pass);
    assert.equal(result.attempts, attempts);
    assert.equal(f.freed(), 1);
  }
});

test('qualification releases the ring on cancellation and rejects allocation failure', async () => {
  const f = fixture();
  await assert.rejects(qualify(f.core, () => { throw Error('cancelled'); }), /cancelled/);
  assert.equal(f.freed(), 1);
  f.core._malloc = () => 0;
  assert.equal((await qualify(f.core)).pass, false);
  assert.equal(f.freed(), 1);
});

test('fresh family engine runs a four-driver qualification from cold boot', async () => {
  const {default:createRacer} = await import('../.local/family/rnr.js');
  const read = path => readFileSync(new URL('../.local/' + path, import.meta.url));
  const m = await createRacer({wasmBinary:read('family/rnr.wasm')});
  const source = read("rom/Rock n' Roll Racing (USA).sfc");
  boot(m,packLibrary(source));
  const hash = m._rnr_state_hash();
  const progress = [];
  let captured;
  const result = await qualify(m, percent => progress.push(percent), () => {
    assert.equal(m._rnr_frame(),1045);
    assert.equal(captured,undefined);
    captured=captureTitle(m);
  });
  console.log('Local simulation qualification', result);
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 100);
  assert(progress.every((v,i) => Number.isInteger(v) && (!i || v > progress[i-1])));
  assert.equal(m._rnr_render_count(), 4);
  assert.ok(m._rnr_native_frames()>0,'Qualification must use the live camera path');
  // Slow machines can complete this correctness test and still be ineligible.
  assert([1,2].includes(result.attempts));
  assert(result.normalMs > 0 && result.replayMs > 0 && result.correctionMs > 0);
  assert.equal(result.pass, result.normalMs <= 10 && result.replayMs <= 5 && result.correctionMs <= 22);
  assert.throws(()=>boot(m,source),/library/);
  boot(m,packLibrary(source));
  assert.equal(m._rnr_state_hash(), hash);
  assert.ok(captured?.byteLength);
  assert.deepEqual(captured,createTitle(m,packLibrary(source)),
    'First-run qualification must capture the same neutral title as a standalone start');
});
