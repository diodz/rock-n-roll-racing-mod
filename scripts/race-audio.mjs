// Run after a Family build. The private samples stay on device. Compare
// simultaneous music, effects and callouts without opening a sound device.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import {boot} from '../web/family/game.js';
import {gridInput} from '../web/family/benchmark.js';
import {original,rulePack} from '../web/family/rules.js';
import create from '../.local/family/rnr.js';

const file=path=>new URL('../.local/'+path,import.meta.url);
const digest=data=>createHash('sha256').update(data).digest('hex');
const library=readFileSync(file('build/game.rnrlib'));
const m=await create({wasmBinary:readFileSync(file('family/rnr.wasm'))});
function check(ok){
  if(!ok)throw Error(m.UTF8ToString(m._rnr_error())||'Audio test failed.');
}
boot(m,library);
const packFile=file('family/presets/family-team-v1.json');
const drivers=existsSync(packFile)?JSON.parse(readFileSync(packFile,'utf8')).drivers:[];
if(drivers.length){
  const pack=rulePack({...original(),drivers}), p=m._malloc(pack.length);
  check(p);
  m.HEAPU8.set(pack,p);
  check(m._rnr_assets(p,pack.length));
  m._free(p);
}
check(m._rnr_independent(1));
check(m._rnr_native_menu(1));
check(m._rnr_native_shop(1));
m._rnr_native_race(1);
const size=m._rnr_state_size(),ptr=m._malloc(size);
check(ptr);
const bytes=(p,n)=>Buffer.from(m.HEAPU8.buffer,p,n);
function save(){
  check(m._rnr_state_write(ptr,size));
  return Buffer.from(bytes(ptr,size));
}
function restore(snapshot){
  m.HEAPU8.set(snapshot,ptr);
  check(m._rnr_state_read(ptr,size));
}
function frame([a,b,c,d],replay=false){
  check(m._rnr_drivers(4,c,d));
  check(replay?m._rnr_step_replay(a,b):m._rnr_step(a,b));
  const n=m._rnr_read_audio();
  check(n);
  return Buffer.from(bytes(m._rnr_pcm(),n*4));
}

function beforeGrid(){
  for(let t=1;t<=5100;t++){
    const snapshot=t>4900?save():null;
    frame(gridInput(t),true);
    if(m._rnr_race_active()){
      assert.ok(snapshot,'Independent grid entered before fixture');
      return snapshot;
    }
  }
  throw Error('Independent grid did not start');
}
const base=beforeGrid();
const request=192, duration=348, depth=6;
let rewound=0;
function render(id,{mute=false,boost=true,rewind=false}={}){
  restore(base);
  const r=bytes(m._rnr_career_ram(),0x20000);
  r[0x335]=Number(mute);
  r[0x20f]=id; // P4's name command is captured at the grid handoff.
  frame([0,0,0,0]);
  assert.ok(m._rnr_race_active());
  const pcm=[];
  for(let t=0;t<duration;t+=depth){
    const before=rewind?save():null;
    const pads=Array.from({length:depth},(_,j)=>[0,0,0,boost&&t+j===request?0x40:0]);
    const frames=pads.map(p=>frame(p));
    if(rewind){
      const expected=m._rnr_state_hash();
      restore(before);
      pads.forEach((p,i)=>{
        assert.ok(frame(p,true).equals(frames[i]),'Audio diverged at tick '+(t+i));
        rewound++;
      });
      assert.equal(m._rnr_state_hash(),expected);
    }
    pcm.push(...frames);
  }
  return pcm;
}
const range=(pcm,first,end)=>Buffer.concat(pcm.slice(first,end));
function level(pcm){
  let power=0;
  for(let i=0;i<pcm.length;i+=2){
    const v=pcm.readInt16LE(i);
    assert.ok(v!==32767 && v!==-32768,'Clipped stereo mix');
    power+=v*v;
  }
  return Math.sqrt(2*power/pcm.length);
}

// Obtain durations independently from the validated third library section.
// One BRR block is 16 samples, followed by four interpolation tail samples.
const audio=12+8*library.readUInt32LE(8)+library.readUInt32LE(16)+library.readUInt32LE(24);
assert.equal(library.readUInt32LE(28),0x10000);
const start=i=>library.readUIntLE(audio+0x10b49+3*i,3);
const words=Array.from({length:15},(_,i)=>({id:i+13,length:start(i+14)-start(i+13)}));
for(const [i,d] of drivers.entries()){
  const length=Buffer.from(d.voice,'base64').length;
  if(length)words.push({id:40+i,length});
}
const music=render(17,{mute:true,boost:false});
const effects=render(17,{mute:true});
assert.ok(level(range(music,0,duration))>200,'Silent race music');
assert.ok(!range(music,request,250).equals(range(effects,request,250)),'Silent boost');
const names=new Set(), phrases=new Set(), intros=new Set();
for(const {id,length} of words){
  const pcm=render(id,{rewind:id===17||id===words[15]?.id});
  const intro=range(pcm,0,125);
  assert.ok(!intro.equals(range(effects,0,125)) && level(intro)>1000,'Missing countdown');
  intros.add(digest(intro));
  assert.ok(range(pcm,156,request).equals(range(effects,156,request)),'Countdown leaked');
  const first=pcm.findIndex((block,t)=>t>=request && !block.equals(effects[t]));
  assert.ok(first>=request && first<request+3,'Missing boost call for word '+id);
  assert.ok(range(pcm,321,duration).equals(range(effects,321,duration)),'Speech leaked');
  const source=range(effects,first,321), mix=range(pcm,first,321);
  assert.ok(level(mix)>1000);
  // Remove the music/effects after the 256-sample ducking ramp. The two
  // residual channels must be identical and every name must lead into the
  // exact same phrase, regardless of the first word's length.
  const end=Math.ceil((length/9*16+4)*4096/1149)*4;
  for(let k=1024;k<end+44000;k+=4){
    const speech=i=>mix.readInt16LE(i)-Math.trunc(source.readInt16LE(i)*.75);
    const left=speech(k), right=speech(k+2);
    assert.equal(left,right,'Uncentered voice or lost music for word '+id);
    mix.writeInt16LE(left,k);
    mix.writeInt16LE(right,k+2);
  }
  const name=mix.subarray(1024,end), phrase=mix.subarray(end+4000,end+44000);
  assert.ok(level(name)>200 && level(phrase)>1000,'Missing word '+id+' or follow-up');
  names.add(digest(name));
  phrases.add(digest(phrase));
}
assert.equal(names.size,words.length);
assert.equal(phrases.size,1);
assert.equal(intros.size,1);
m._free(ptr);
console.log('PASS: race music, boost, countdown, mute, 15 stock and '+(words.length-15)+
  ' custom names with matching follow-up, '+rewound+' replay frames matched');
