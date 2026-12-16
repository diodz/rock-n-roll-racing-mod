// Check Larry's burst trigger in the original US routines. Run after a
// Family build with a private local library. Leave the independent engine off.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {boot} from '../web/family/game.js';
import {gridInput} from '../web/family/benchmark.js';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const m=await loadCompatibilityModule();
boot(m,read('build/game.rnrlib'));
function check(value){
  if(!value)throw Error(m.UTF8ToString(m._rnr_error())||'Reference run failed');
  return value;
}
const size=m._rnr_state_size(),snapshot=check(m._malloc(size));
const ram=Buffer.from(m.HEAPU8.buffer,check(m._rnr_career_ram()),0x20000);
function step([a,b=0,c=0,d=0]){
  check(m._rnr_drivers(4,c,d));
  check(m._rnr_step_replay(a,b));
  m._rnr_read_audio();
}

// Use the same grid as race-audio.mjs. Wait for the countdown and
// introductory speech to clear before varying just the trigger input.
for(let f=1;f<=5140;f++)step(f<5100?gridInput(f):[0]);
assert.ok(ram[0x328] && !ram[0xbef] && ram[0xbeb] && !ram[0x335] && !ram[0x1ae6]);
assert.equal(m._rnr_race_active(),0);
ram[0xe33]=1;
ram[0xe95]=3;
ram.writeUInt16LE(0,0x21e);
ram.fill(0,0x232,0x236);
check(m._rnr_state_write(snapshot,size));
for(const shots of [1,2,3]){
  check(m._rnr_state_read(snapshot,size));
  const peaks=[];
  let first;
  for(let frame=0;frame<48;frame++){
    const before=ram[0xe95];
    step([frame<shots*12 && frame%12<2?0x4000:0]);
    if(ram[0xe95]<before)peaks.push([frame,ram[0x232]]);
    if(!first && ram.readUInt16LE(0x21e)){
      first=[frame,ram[0x232],ram.readUInt16LE(0x21e),ram[0x202],ram[0x204]];
    }
  }
  assert.deepEqual(peaks,[[2,5],[14,6],[26,7]].slice(0,shots));
  assert.deepEqual(first,shots===3?[29,6,200,ram[0x20c],3]:undefined);
}
m._free(snapshot);
console.log('PASS: original game stayed silent for one or two shots and requested Hot Fury on frame 29 for three');
