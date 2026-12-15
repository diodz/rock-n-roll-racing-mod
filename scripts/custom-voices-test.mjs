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
import {designs,fleetBytes} from '../web/motorsport.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url));
const m=await createRacer({wasmBinary:read('.local/family/rnr.wasm')});
const ok=value=>assert.ok(value,m.UTF8ToString(m._rnr_error()));
boot(m,packLibrary(read(".local/rom/Rock n' Roll Racing (USA).sfc")));
function tone(blocks,byte) {
  const data=Buffer.alloc(9*blocks,byte);
  for(let k=0;k<blocks;k++)data[9*k]=0xa0+Number(k===blocks-1);
  return data.toString('base64');
}
const voices=[tone(200,0x35),tone(200,0x35),tone(200,0x47),'',tone(1,0),tone(455,0x67),tone(150,0x54),tone(455,0x38)];
const drivers=voices.map((voice,i)=>({name:'TEST '+i,planet:'EARTH',role:0,bonus:[0,0,0,0],
  portrait:Buffer.alloc(2080).toString('base64'),voice,...(i>=6?{ability:i-5}:{})}));
const pack=rulePack({...original(),drivers});
const p=m._malloc(pack.length);
ok(p);
m.HEAPU8.set(pack,p);
ok(m._rnr_assets(p,pack.length));
m._free(p);
// A four-HP custom vehicle makes the ability cap distinguishable from
// the original six-HP armor limit.
const body=fleetBytes({seats:[1,0,0,0],cars:[designs[0]]});
const design=m._malloc(body.length);
ok(design);
m.HEAPU8.set(body,design);
ok(m._rnr_fleet(design,body.length));
m._free(design);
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
    if((i===5||i===7) && n===17) {
      assert.equal(ram[0xdb],0xe0+i);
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
assert.equal(new Set([...audio,call(-1),call(0,true)]).size,8);

// Insert a synthetic pickup at the P1 contact tile on this transient grid.
// Replay from the same snapshot twice to catch missed or repeated effects.
function pickup(hero,kind,hp=2){
  ok(m._rnr_state_read(slot,size));
  const x=((word(0xdd)*2+480)&0xffff)>>3;
  const y=((word(0xef)+word(0xad9)-ram[0xa4b]+(word(0x32e)?0:56)+256)&0xffff)>>3;
  assert(x<384 && y<115);
  const block=word(0x10000+192*y+2*(x>>2));
  const tile=0x189c0+word(0x15dc0+block)+2*(x%4);
  assert(tile>=0x189c0 && tile+1<ram.length);
  ram.set([kind,0x23],tile);
  ram[0x29c]=hero;
  ram[0xedf]=hp;
  const charge=0xea9+4*ram[0xe3b];
  ram[charge]=0;
  ok(m._rnr_state_write(slot+size,size));
  function replay(){
    ok(m._rnr_state_read(slot+size,size));
    const hash=createHash('sha256');
    for(let i=0;i<95;i++)tick(hash);
    return [ram[0xedf],ram[charge],m._rnr_state_hash(),hash.digest('hex')];
  }
  const result=replay();
  assert.deepEqual(replay(),result);
  return result.slice(0,2);
}
assert.deepEqual(pickup(20,0xfa),[2,0],'Legacy driver gets cash only');
assert.deepEqual(pickup(21,0xfa),[4,0],'Pit Crew repairs on cash');
assert.deepEqual(pickup(21,0xfa,3),[4,0],'Pit Crew respects the custom car armor limit');
assert.deepEqual(pickup(22,0xfa),[2,1],'Reserve recharges on cash');
assert.equal(pickup(21,0xfc)[0],4,'Pit Crew repairs on charge');
assert.equal(pickup(22,0xfe)[1],1,'Reserve recharges on repair');
m._free(slot);
console.log('PASS eight custom names, commentary, mute and deterministic voice and ability rollback');
