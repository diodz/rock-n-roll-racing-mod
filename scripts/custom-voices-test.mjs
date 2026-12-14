// Run after building the family engine. Replay a genuine two-word race call
// with synthetic BRR, then restore halfway through the longest name.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import createRacer from '../.local/family/rnr.js';
import {gridInput} from '../web/family/benchmark.js';
import {boot} from '../web/family/game.js';
import {packLibrary} from '../web/library.js';
import {original,rulePack} from '../web/family/rules.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const m=await createRacer({wasmBinary:read('.local/family/rnr.wasm')});
const ok=value=>assert.ok(value,m.UTF8ToString(m._rnr_error()));
boot(m,packLibrary(read(".local/rom/Rock n' Roll Racing (USA).sfc")));
function tone(blocks,byte) {
  const data=Buffer.alloc(9*blocks,byte);
  for(let k=0;k<blocks;k++)data[9*k]=0xa0+Number(k===blocks-1);
  return data.toString('base64');
}
const voices=[tone(200,0x35),tone(200,0x35),tone(200,0x47),'',tone(1,0),tone(455,0x67)];
const drivers=voices.map((voice,i)=>({name:'TEST '+i,planet:'EARTH',role:0,bonus:[0,0,0,0],
  portrait:Buffer.alloc(2080).toString('base64'),voice}));
const pack=rulePack({...original(),drivers});
const p=m._malloc(pack.length);
ok(p);
m.HEAPU8.set(pack,p);
ok(m._rnr_assets(p,pack.length));
m._free(p);
const size=m._rnr_state_size(),slot=m._malloc(size*2);
ok(slot);
for(let f=1;f<=5180;f++){
  const [a,b]=gridInput(f);
  ok(m._rnr_drivers(4,0,0));
  ok(m._rnr_step_replay(a,b));
  ok(m._rnr_read_audio());
}
const address=m._rnr_race_ram();
ok(address);
const ram=m.HEAPU8.subarray(address,address+0x20000);
const word=i=>ram[i]+256*ram[i+1];
assert.equal(word(0x1ae4)|ram[0x1ae6]|ram[0xdb],0);
ok(m._rnr_state_write(slot,size));

function tick(hash) {
  ok(m._rnr_step_replay(0,0));
  const n=m._rnr_read_audio(),src=m._rnr_pcm();
  ok(n);
  hash.update(m.HEAPU8.subarray(src,src+n*4));
}
function call(i,muted=false){
  ok(m._rnr_state_read(slot,size));
  const command=i<0?17:40+i;
  ram[0x20c]=command;
  ram[0x335]=Number(muted);
  ram[0x21e]=ram[0x21f]=0;
  ram.fill(0,0x232,0x236);
  ram[0x232]=7;
  const hash=createHash('sha256');
  let name=false,phrase=false,tail;
  for(let n=0;n<68;n++){
    tick(hash);
    if(i===5 && n===17) {
      assert.equal(ram[0xdb],0xe5);
      ok(m._rnr_state_write(slot+size,size));
      tail=hash.copy();
    }
    if(!ram[0x1ae6])continue;
    const source=word(0x1ae9)+(ram[0x1aeb]<<16);
    if(word(0x1ae4)===0x204){
      assert.equal(word(0x202),command);
      assert.equal(source,i<0?0x86c28c:0xe08000+0x10000*i);
      name=true;
    }
    if(word(0x1ae4)===0x206){
      assert(name);
      assert.equal(word(0x204),3);
      assert.equal(source,0x84c431);
      phrase=true;
    }
  }
  assert.equal(name,!muted);
  assert.equal(phrase,!muted);
  const digest=hash.digest('hex');
  if(tail){
    const state=m._rnr_state_hash();
    ok(m._rnr_state_read(slot+size,size));
    for(let n=18;n<68;n++)tick(tail);
    assert.equal(tail.digest('hex'),digest,'Changed PCM after rollback');
    assert.equal(m._rnr_state_hash(),state,'Changed simulation state after rollback');
  }
  return digest;
}
const audio=voices.map((_,i)=>call(i));
assert.equal(audio[0],audio[1],'Identical recordings sound different across slots');
assert.notEqual(audio[0],audio[2],'Different recordings of equal length sound identical');
assert.equal(audio[3],audio[4],'A missing recording should play a silent block');
assert.equal(new Set([...audio,call(-1),call(0,true)]).size,6);
m._free(slot);
console.log('PASS six custom names, original name, shared commentary, mute and mid-name rollback');
