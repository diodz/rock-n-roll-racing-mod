// Stock engine, fresh boot. The private build and its snapshots are never
// needed. Run this in the simulation worker before joining a family race.
const grid = 5100, depth = 4, groups = 18, slots = 16;
const p1 = [1350,1500,1650,2040,2900,4280], p2 = [2600,3500,4670];
export function gridInput(f) {
  const t = f & ~1;
  return [t === 1200 ? 0x1000 : t === 1450 ? 0x400 : p1.includes(t) ? 0x8000 : 0,
    p2.includes(t) ? 0x8000 : 0, 0, 0];
}
export function raceInput(f) {
  return [0,1,2,3].map(i => {
    const phase = (f + 29 * i) % 99;
    return 0x8000 | (phase < 21 ? 0x100 : phase >= 70 ? 0x200 : 0) |
      (phase === 17 ? 0x4000 : phase === 61 ? 0x40 : 0);
  });
}

const percentile = (values, fraction) =>
  values.sort((a,b) => a-b)[Math.ceil(fraction * values.length) - 1];

// Each sample includes ring capture. Leave ~6ms of a 16.64ms ordinary tick
// for JavaScript, cameras and presentation. Occasional four-tick corrections
// can miss one presentation, but must leave room to advance the next tick.
export async function qualify(m, progress = () => {}, captureTitle) {
  m._rnr_independent?.(1);
  m._rnr_native_flow?.(1);
  m._rnr_native_opening?.(1);
  m._rnr_native_menu?.(1);
  m._rnr_native_shop?.(1);
  m._rnr_native_results?.(1);
  m._rnr_native_review?.(1);
  const size = m._rnr_ring_stride?.() ?? m._rnr_state_size();
  const ring = size && m._malloc(size * slots);
  const fail = reason => ({pass:false, reason, attempts:0, normalMs:null,
    replayMs:null, correctionMs:null});
  if (!ring) return fail('Insufficient memory for the rollback buffer.');
  const check = value => {
    if (!value) throw Error(m.UTF8ToString(m._rnr_error()) || 'Race simulation failed.');
  };
  const save = i => check(m._rnr_ring_save?.(ring,i) ?? m._rnr_state_write(ring + i * size, size));
  const restore = i => check(m._rnr_ring_load?.(ring,i) ?? m._rnr_state_read(ring + i * size, size));
  function step([a,b,c,d], replay) {
    check(m._rnr_drivers(4,c,d));
    check(replay ? m._rnr_step_replay(a,b) : m._rnr_step(a,b));
    const count = m._rnr_read_audio();
    check(count);
    return m.HEAPU8.subarray(m._rnr_pcm(), m._rnr_pcm() + count * 4);
  }
  let channel;
  try {
    // Allow input, cancellation, and progress callbacks without the nested
    // timeout clamp on browsers or running synchronously for the whole test.
    channel = new MessageChannel();
    const yieldWorker = () => new Promise(resolve => {
      channel.port1.onmessage = () => resolve();
      channel.port2.postMessage(0);
    });
    progress(0);
    let start = performance.now(), previous = 0;
    for (let f=1; f<=grid; f++) {
      // The race warmup already visits the unmodified title before any
      // input. Render it once, well before the timed groups begin.
      const atTitle = f===1044 && !!captureTitle;
      step(gridInput(f), !atTitle);
      if (atTitle) captureTitle();
      if (performance.now() - start < 40) continue;
      const percent = Math.floor(f * 90 / grid);
      if (percent > previous) progress(previous = percent);
      await yieldWorker();
      start = performance.now();
    }
    if (m._rnr_render_count() !== 4 || !m._rnr_race_ram())
      return fail('The four-driver test race did not start.');
    // Match the live family worker's individual camera path.
    m._rnr_native_race?.(1);
    save(slots - 1);
    const trace = Array.from({length:groups * depth}, (_,i) => raceInput(i));
    let result;
    for (let attempt=1; attempt<=2; attempt++) {
      if (attempt === 2) {
        await yieldWorker();
        restore(slots - 1);
      }
      const normal = [], replay = [], corrections = [];
      for (let i=0; i<trace.length; i+=depth) {
        const audio = [];
        for (let j=0; j<depth; j++) {
          const t = performance.now();
          save(j);
          const chunk = step(trace[i+j], false);
          normal.push(performance.now() - t);
          audio.push(chunk.slice());
        }
        const expected = m._rnr_state_hash();
        const t0 = performance.now();
        restore(0);
        for (let j=0; j<depth; j++) {
          const t = performance.now();
          save(j);
          const chunk = step(trace[i+j], true);
          replay.push(performance.now() - t);
          if (chunk.length !== audio[j].length || chunk.some((v,k) => audio[j][k] !== v))
            return fail('The replay audio did not match the original race.');
        }
        corrections.push(performance.now() - t0);
        if (expected !== m._rnr_state_hash())
          return fail('The replay state did not match the original race.');
        const percent = 90 + 5 * (attempt - 1) + Math.floor((i + depth) * 5 / trace.length);
        if (percent > previous && percent < 100) progress(previous = percent);
        await yieldWorker();
      }
      const normalMs = percentile(normal, .95);
      const replayMs = percentile(replay, .95);
      const correctionMs = percentile(corrections, .90);
      const pass = normalMs <= 10 && replayMs <= 5 && correctionMs <= 22;
      result = {pass, normalMs, replayMs, correctionMs, attempts:attempt,
        reason:pass ? '' : 'This device could not replay the race fast enough.'};
      if (pass) break;
    }
    progress(100);
    return result;
  } finally {
    m._rnr_native_race?.(0);
    channel?.port1.close();
    channel?.port2.close();
    m._free(ring);
  }
}
