// Run after the private build with node scripts/web-test.mjs --menus --voices
// Reuse the four-player replay's first race. All snapshots live in WASM memory.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {heroes} from '../web/career.js';

// Expected name command and start address of its sample in the USA cartridge.
// Keep this independent of production lookup code. Hero order is the seven
// original drivers, the six planet bosses, Rip and Shred.
const names=[
  [0x11,0x86c28c], [0x0f,0x86b3a4], [0x0e,0x86aabf], [0x10,0x86bb69],
  [0x16,0x86f5c5], [0x1b,0x87a6c7], [0x0d,0x86a1c8], [0x18,0x878951],
  [0x17,0x86fd9c], [0x15,0x86ebf6], [0x12,0x86cb17], [0x13,0x86da3e],
  [0x14,0x86e1a9], [0x19,0x87938c], [0x1a,0x879c83]
];

export function checkRosterVoices(m) {
  const ok=value=>assert.ok(value,m.UTF8ToString(m._rnr_error()));
  const base=m._rnr_race_ram();
  assert.ok(base,'Expected an active race');
  const r=m.HEAPU8.subarray(base,base+0x20000);
  const word=address=>r[address] | r[address+1]<<8;
  assert.equal(names.length,heroes.length);
  assert.equal(word(0x1ae4) | r[0x1ae6] | r[0xdb],0,'Wait for an idle announcer');
  assert.equal(r[0x335],0,'Enable Larry in Options');
  const frame=m._rnr_frame();
  const file='/race.scsnap';
  const previous=m.FS.analyzePath(file).exists?m.FS.readFile(file):null;
  ok(m._rnr_save());
  function replay(i,muted=false) {
    ok(m._rnr_restore());
    const [voice,sample]=names[i], car=i%4;
    const label=heroes[i]+' on P'+(car+1);
    // Exercise the native race event at $92:FD0C. Set a single driver's
    // counter above its threshold and clear only that event's cooldown.
    // The game queues both words and performs the actual APU transfers.
    r[0x20c+car]=voice;
    r[0x335]=Number(muted);
    r[0x21e]=r[0x21f]=0;
    r.fill(0,0x232,0x236);
    r[0x232+car]=7;
    const pcm=createHash('sha256');
    let heardName=false, heardPhrase=false;
    for(let n=0;n<64;n++) {
      ok(m._rnr_step(0,0));
      const samples=m._rnr_read_audio(), start=m._rnr_pcm();
      assert.ok(samples>0,label+' missing audio');
      pcm.update(m.HEAPU8.subarray(start,start+4*samples));
      if(!r[0x1ae6]) continue;
      const source=word(0x1ae9) | r[0x1aeb]<<16;
      if(word(0x1ae4)===0x204 && !heardName) {
        assert.deepEqual([word(0x202),word(0x204),word(0x206)],[voice,3,0xffff],label);
        assert.equal(source,sample,label+' wrong name sample');
        heardName=true;
      }
      if(word(0x1ae4)===0x206 && !heardPhrase) {
        assert.ok(heardName,label+' phrase preceded the name');
        assert.equal(source,0x84c431,label+' wrong follow-up phrase');
        heardPhrase=true;
      }
    }
    assert.equal(heardName,!muted,label+' name transfer');
    assert.equal(heardPhrase,!muted,label+' phrase transfer');
    return pcm.digest('hex');
  }
  try {
    // Music alone produces nonzero PCM. Compare with the same muted race
    // and require a distinct rendered stereo stream for every name.
    const digests=new Set([replay(0,true)]);
    for(let i=0;i<names.length;i++) {
      const digest=replay(i);
      assert.ok(!digests.has(digest),heroes[i]+' unchanged or duplicate PCM');
      digests.add(digest);
    }
  } finally {
    ok(m._rnr_restore());
    if(previous) m.FS.writeFile(file,previous);
    else m.FS.unlink(file);
  }
  assert.equal(m._rnr_frame(),frame);
  console.log('WASM PASS: 15 announcer name samples across all four seats, follow-up phrases and distinct stereo audio.');
}
