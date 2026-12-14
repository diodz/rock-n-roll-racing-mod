// Private, headless grid capture. stdout is a binary stream consumed by tracks.py.
// The pre-race checkpoint lives only in a private in-memory rollback slot.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createRaceViews} from '../race-views-reference.mjs';
import {boot} from '../../web/family/game.js';
import {LIBRARY_SIZE,LIBRARY_SHA256,SOURCE_SHA256,libraryView} from '../../web/library.js';

if (process.stdout.isTTY) throw Error('Use the local asset extractor to capture terrain.');
const audit=process.argv.includes('--audit');
const {default:createRacer}=await import(audit?'../../.local/rom-audit/rnr.js':'../../web/build/rnr.js');
const wasmBinary = readFileSync(new URL(audit?'../../.local/rom-audit/rnr.wasm':'../../.local/build/rnr.wasm',import.meta.url));
const m = await createRacer({wasmBinary,print:console.error});
const check = result => {
  if(!result) throw Error(m.UTF8ToString(m._rnr_error()) || 'Game operation failed.');
  return result;
};
const base = check(audit
  ? boot(m,readFileSync(new URL("../../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url)))
  : m._rnr_boot());
const source = m.HEAPU8.subarray(base,base+(audit?0x100000:LIBRARY_SIZE));
assert.equal(process.argv[2],SOURCE_SHA256,'Unexpected terrain source.');
assert.equal(createHash('sha256').update(source).digest('hex'),audit?SOURCE_SHA256:LIBRARY_SHA256,
  'Private engine and terrain source differ.');
const rom = libraryView(source);
const wram = check(m._rnr_career_ram());
const r = m.HEAPU8.subarray(wram,wram+0x20000);
function step(p1=0,p2=0) {
  check(m._rnr_step(p1,p2));
  m._rnr_read_audio();
}

// Same button presses as the two-player path in scripts/web-test.mjs. Stop
// just before P2 confirms, while $80:80A2 has yet to read the schedule.
for(let f=1;f<=4669;f++) {
  const t=f&~1;
  const p1 = t===1200 ? 0x1000 : t===1450 ? 0x400 :
    [1350,1500,1650,2040,2900,4280].includes(t) ? 0x8000 : 0;
  step(p1,[2600,3500].includes(t) ? 0x8000 : 0);
}
assert.equal(r[0xbff],2);
assert.equal(m._rnr_event(1),0,'Already past the race request.');
const slotSize=m._rnr_state_size(),slot=check(m._malloc(slotSize));
check(m._rnr_state_write(slot,slotSize));
const seed=r.slice(0x1f45,0x1f4f);
const checkpoint=m._rnr_state_hash();
const seen = new Set();
const emit = (bytes,start,length) => {
  const block = bytes.subarray(start,start+length);
  assert.equal(block.length,length);
  process.stdout.write(Buffer.from(block));
};
function terrainDigest(v) {
  // Independently verify the center of the reconstructed map with the
  // browser's renderer. Hide vehicles, HUD and FX on copies only.
  const ram=r.slice(), video=m.HEAPU8.slice(v,v+65536);
  ram.fill(1,0xc86,0xc8a);
  ram.fill(0,0xf11,0xf41);
  ram.fill(255,0x13fa,0x140a);
  video.fill(0,0x6000,0x8000);
  // Camera at 540,119 with look-ahead 128,44 yields origin 1408,344.
  ram.set([0,28,2],0xdc);
  ram.set([0,119,0],0xee);
  const colors=new Uint16Array(m.HEAPU8.buffer,m._rnr_colors(),256);
  const camera=createRaceViews(), look=128|(44<<8);
  const frame=camera.driver(ram,video,colors,look,0);
  // A wide presentation must retain every terrain pixel from the same
  // driver's standard camera. A map hash alone cannot detect recentering.
  const view={};
  const wide=new Uint32Array(camera.driver(ram,video,colors,look,0,{wide:true,hd:true,view}));
  assert.equal(view.left,1408-43);
  assert.equal(view.top,344);
  const center=new Uint32Array(256*224);
  for(let y=0;y<224;y++) center.set(wide.subarray(342*y+43,342*y+299),256*y);
  assert.deepEqual(center,new Uint32Array(frame),'Wide viewport shifted the racing line.');
  return createHash('sha256').update(Buffer.from(frame)).digest();
}
function compareTerrain(track) {
  // Use the live C renderer across the entire map. Clip the final band
  // to its last 16 rows. No vehicles, HUD or camera smoothing.
  const state=m._rnr_state_hash(),hash=createHash('sha256');
  for(let top=0;top<912;top+=224)for(let left=0;left<3072;left+=256) {
    const ptr=check(m._rnr_track_window(left,top));
    hash.update(m.HEAPU8.subarray(ptr,ptr+4*256*Math.min(224,912-top)));
  }
  assert.equal(m._rnr_state_hash(),state,'Terrain draws changed the simulation');
  process.stdout.write(hash.digest());
  const ptr=check(m._rnr_track_audit());
  assert.equal(m.HEAPU8[ptr],track,'Layout load missed');
  assert.equal(m.HEAPU8[ptr+1],track,'Map build missed');
  process.stdout.write(seed);
  emit(m.HEAPU8,ptr+2,20+0x4d3+2*114*192);
}
for(let planet=0;planet<6;planet++) {
  const begin=rom[0x2a4+planet], count=rom[0x29e+planet];
  for(let race=0;race<count;race++) {
    const track=rom[0x2aa+begin+race];
    if(seen.has(track)) continue;
    check(m._rnr_state_read(slot,slotSize));
    assert.equal(m._rnr_state_hash(),checkpoint,'Grid checkpoint changed');
    r.set([planet,1,race],0x299);
    r[0x336]=2;
    r[0x2ab]=rom[0xaf12+planet];
    let active=0;
    for(let ticks=0;ticks<500 && active<32;ticks++) {
      step(0,ticks<2 ? 0x8000 : 0);
      if(r[0x328]===1) active++;
    }
    assert.equal(active,32,'Did not reach a stable starting grid.');
    assert.equal(r[0x13bf],track,'Selected course differs from the schedule.');
    assert.equal(r[0x299],planet);
    assert.equal(check(m._rnr_race_ram()),wram);
    const v=check(m._rnr_vram());
    // Only export map-related ranges. No saves, complete RAM or ROM images.
    process.stdout.write(Buffer.from([track,planet,r[0x1f40],r[0x1f42],r[0x1f43]]));
    emit(r,0x1b00,1024);
    emit(r,0x10000,114*192);
    emit(r,0x3500,114*192);
    emit(r,0x15dc0,5320);
    emit(r,0x189c0,6064);
    // $80:E2BA clones groups of four tiles before placing pickups.
    emit(r,0x185c0,600);
    emit(r,0x1b1c0,2400);
    emit(m.HEAPU8,v+0x8000,32768);
    emit(m.HEAPU8,check(m._rnr_colors()),256);
    emit(m.HEAPU8,v+0x6000,0x1800);
    for(let y=1;y<=8;y++) emit(m.HEAPU8,v+0x7800+64*y+2,16);
    process.stdout.write(terrainDigest(v));
    if(audit)compareTerrain(track);
    seen.add(track);
  }
}
assert.equal(seen.size,36);
m._free(slot);
