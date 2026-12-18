// Exercise the private embedded build and its disposable title. All synthetic
// packs, snapshots and menu inputs stay in memory. No personal saves are read.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import createRacer from '../web/build/rnr.js';
import {fields,original,rulePack} from '../web/family/rules.js';
import {designs} from '../web/motorsport.js';
import {installMotorsport} from '../web/coachwork.js';
import {installSeries,exampleSeries,SERIES} from '../web/track-data.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const wasmBinary=read('.local/build/rnr.wasm'),title=read('.cache/title.scsnap');
assert.equal(createHash('sha256').update(wasmBinary).update(title).digest('hex'),
  read('.cache/title.sha256').toString().trim(),'Rebuild the private title for this engine.');
const m=await createRacer({wasmBinary});
const check=ok=>{if(!ok)throw Error(m.UTF8ToString(m._rnr_error())||'Engine failed');};
const file='/race.scsnap';
function boot(rules=original(),pack=rulePack(rules)){
  check(m._rnr_boot());
  if(pack){
    const p=m._malloc(pack.length);
    check(p);
    try{
      m.HEAPU8.set(pack,p);
      check(m._rnr_assets(p,pack.length));
    }finally{m._free(p);}
  }
  installMotorsport(m,rules);
  installSeries(m,rules.series);
  check(m._rnr_mods(rules.circuit,rules.speed));
}
function save(){
  check(m._rnr_save());
  return m.FS.readFile(file);
}
function reject(bytes,load=m._rnr_title){
  const hash=m._rnr_state_hash(),frame=m._rnr_frame();
  m.FS.writeFile(file,bytes);
  assert.equal(load(),0);
  assert.equal(m._rnr_frame(),frame);
  assert.equal(m._rnr_state_hash(),hash,'Rejection changed the active game');
}
function shared(){
  m.FS.writeFile(file,title);
  check(m._rnr_title());
  assert.equal(m._rnr_frame(),1045);
  assert.equal(m._rnr_read_audio(),0);
}
function audio(digest){
  const n=m._rnr_read_audio(),p=m._rnr_pcm();
  digest.update(m.HEAPU8.subarray(p,p+4*n));
}
function intro(skip){
  const pcm=createHash('sha256');
  for(let i=0;i<1044;i++){
    check(skip&&i<1043?m._rnr_step_replay(0,0):m._rnr_step(0,0));
    audio(pcm);
  }
  assert.equal(m._rnr_frame(),1045);
  return pcm.digest('hex');
}
function enterMenu(rules){
  assert.equal(m._rnr_play_settings(),rules.speed<<8|rules.circuit);
  const pcm=createHash('sha256'),pixels=createHash('sha256');
  const hashes=[m._rnr_state_hash()];
  function capture(){
    const p=m._rnr_pixels();
    pixels.update(m.HEAPU8.subarray(p,p+4*256*224));
  }
  capture();
  for(let frame=1045;frame<1800;frame++){
    const a=frame===1200?0x1000:[1350,1500,1650].includes(frame)?0x8000:0;
    check(m._rnr_play_step(a,0,0,0,a,0,0,0,0)>=0);
    audio(pcm);
    capture();
    if(frame%100===99)hashes.push(m._rnr_state_hash());
  }
  assert.notEqual(m.HEAPU8[m._rnr_career_ram()+0x355],12,'Still on the title');
  return {hashes,pixels:pixels.digest('hex'),pcm:pcm.digest('hex')};
}

boot();
check(m._rnr_step(0,0));
m._rnr_read_audio();
const wrongFrame=save(); // Valid stock snapshot, but not at the title.
boot();
reject(wrongFrame);
reject(title.subarray(0,-1));
const damaged=Buffer.from(title);
damaged[damaged.length-1]^=1;
reject(damaged);
shared();
reject(title); // A live machine must never accept the startup shortcut.

// Existing portrait, car and voice replacements can affect the intro.
// Stock voice 17 takes 243 BRR blocks, with the final block marked as end.
for(const [kind,id,size] of [[1,0x3f,2048],[2,0,0x480],[3,17,243*9]]){
  const pack=Buffer.alloc(24+size);
  pack.write('RNRPACK1');
  [1,kind,id,size].forEach((v,i)=>pack.writeUInt32LE(v,8+4*i));
  if(kind===3)pack[pack.length-9]=1;
  boot(original(),pack);
  reject(title);
}

const drivers=Array.from({length:8},(_,i)=>({
  name:'TEST '+i,planet:'EARTH',role:i+1,bonus:[1,1,2,0],ability:1+i%2,
  portrait:Buffer.alloc(2080,i+1).toString('base64'),
  voice:Buffer.from([1,0,0,0,0,0,0,0,0]).toString('base64')
}));
const rules={...original(),settings:fields.map(([,lo,hi])=>hi),speed:110,
  circuit:SERIES,series:exampleSeries(),drivers,tour:{mode:1,target:4},
  fleet:{cars:designs.slice(0,3),seats:[1,2,3,1]}};
boot(rules);
reject(title,m._rnr_restore);
shared();
const packed=save();
const fast=enterMenu(rules);
boot(rules);
reject(packed);
check(m._rnr_restore()); // Same pack remains valid for ordinary saves.
boot({...original(),speed:75,circuit:37,laps:[[1,1],[37,8]]});
reject(packed,m._rnr_restore);
shared();
assert.equal(m._rnr_play_settings(),75<<8|37);

boot(rules);
const pcm=intro(false);
const reference=enterMenu(rules);
assert.deepEqual(fast,reference,'Shared title diverged from full startup');
boot(rules);
assert.equal(intro(true),pcm,'Skipping intro pixels changed sound');
assert.deepEqual(enterMenu(rules),reference,'Skipped intro diverged from full startup');
console.log('Startup passed: full, replay and shared title agree through menu entry. Invalid titles and mismatched saves rejected.');
