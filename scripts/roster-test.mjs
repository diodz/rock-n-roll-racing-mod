// Run with node scripts/roster-test.mjs after building the private web game.
// Replay controller inputs through the actual menus. Snapshots stay in MEMFS.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import createRacer from '../web/build/rnr.js';
import {heroes,newCareer,pack,setCharacters} from './career-reference.mjs';
import {original,rulePack} from '../web/family/rules.js';
import {chooseCount,countScreen,finishTurn,menuMemory} from './career-reference.mjs';

const wasmBinary=readFileSync(new URL('../.local/build/rnr.wasm',import.meta.url));
const m=await createRacer({wasmBinary});
function check(result) {
  if(!result) throw Error(m.UTF8ToString(m._rnr_error()) || 'Game operation failed');
}
check(m._rnr_boot());
const custom=process.argv.includes('--creator');
const drivers=['RIVER','LUNA','RAIN','TWIST','MICA','ASH','ORBIT','NOVA'].map((name,i)=>{
  const portrait=Buffer.alloc(2080);
  for(let j=0;j<2048;j+=2)portrait[j]=(j%32<16)?0x80+i:0;
  portrait.writeUInt16LE(0x421f-i*4,2050);
  const k=i<4?i:i-2;
  return {name,planet:'HOME '+i,role:[1,7,8,0,0,0,0,0][i],ability:i%2+1,
    bonus:[k%4,k*3,k*2,k%3],portrait:portrait.toString('base64'),voice:''};
});
if(custom){
  drivers[0].hd=Buffer.alloc(8192,0x11).toString('base64');
  const data=rulePack({...original(),drivers}),ptr=m._malloc(data.length);
  m.HEAPU8.set(data,ptr);check(m._rnr_assets(ptr,data.length));m._free(ptr);
  setCharacters(data);
}
const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
const menus=menuMemory(m), career=newCareer();
const read=(address,n)=>Array.from(ram.subarray(address,address+n));
const voices=[17,15,14,16,22,27,13,24,23,21,18,19,20,25,26];
if(custom)voices.push(40,41,42,43,44,45,46,47);
const picks=custom?[22,21,20,19]:[7,13,14,8];
assert.deepEqual(picks.map(i=>heroes[i]),custom?['NOVA','ORBIT','ASH','MICA']:['Viper Mackay','Rip','Shred','Grinder X19']);
const left=0x200,right=0x100,confirm=0x8000;

function startFrame() {
  if(custom)return 1;
  // Use the same optional title cache as the host, only for this build.
  try {
    const title=readFileSync(new URL('../.cache/title.scsnap',import.meta.url));
    const checksum=readFileSync(new URL('../.cache/title.sha256',import.meta.url),'utf8');
    if(createHash('sha256').update(wasmBinary).update(title).digest('hex')===checksum) {
      m.FS.writeFile('/race.scsnap',title);
      check(m._rnr_restore());
      assert.equal(m._rnr_frame(),1045);
      return 1045;
    }
  } catch(error) {
    if(error.code!=='ENOENT') throw error;
  }
  return 1;
}

function save() {
  check(m._rnr_save());
  return {snapshot:m.FS.readFile('/race.scsnap'),menus:menus.slice()};
}
function restore(slot) {
  m.FS.writeFile('/race.scsnap',slot.snapshot);
  check(m._rnr_restore());
  menus.set(slot.menus);
}
function step(pads,extra,seats) {
  check(m._rnr_drivers(Math.max(2,seats),pads[2],pads[3]));
  check(m._rnr_step(extra?0:pads[0],pads[extra||1]));
  m._rnr_read_audio();
}

// Each row gives the cursor at rest and after each press. P1 wraps left
// from 0. P3 skips Rip in both directions. P4 skips Shred and Rip at the
// wrap, then skips Viper in both directions on the way to Grinder.
const paths=custom?[[0,22],[0,21],[0,20,19,20],[0,19,18,19]]:[
  [0,14,13,12,11,10,9,8,7],
  [0,14,13],
  [0,14,12,14],
  [0,12,11,10,9,8,6,8],
];
function selectDrivers() {
  const turns=[];
  let previous='',age=0,count=1,restored=false;
  for(let f=startFrame();f<14000;f++) {
    const mode=ram[0x355], extra=menus[1], car=extra || ram[0x33c];
    const key=[mode,car,menus[2]].join('/');
    if(previous!==key) {previous=key;age=0;}
    ++age;
    const pads=[0,0,0,0];
    if((f&~1)===1200) pads[0]=0x1000;
    if([1350,1500,1650].includes(f&~1)) pads[0]=confirm;
    if(countScreen(ram)) {
      const down=[1400,1420,1440].includes(f)?0x400:0;
      count=chooseCount(ram,count,down,false);
    }
    if(career.nativeCount && [24,6,10].includes(mode)) {
      if(age===65) turns.push([mode,car]);
      if(mode===24 && age%70===0) {
        const path=paths[car], i=age/70-1;
        if(i<path.length) {
          assert.equal(ram[0x13b8],path[i],'P'+(car+1)+' cursor at step '+i);
          if(car===2 && i===2) {
            // The host saves the loaned P2 profile separately from WRAM.
            const slot=save();
            menus.fill(0);
            ram[0x13b8]=0;
            restore(slot);
            assert.equal(menus[1],2);
            assert.equal(ram[0x13b8],path[i]);
            restored=true;
          }
          if(i===path.length-1) {
            if(custom){
              const card=Buffer.from(ram.subarray(0xdb00,0xdf00)).map(c=>c+32).toString('latin1');
              const ability=car%2?'PIT CREW':'RESERVE';
              assert((card+card).includes(ability),'Missing '+ability+' on P'+(car+1)+' hero card');
            }
            pads[car]=confirm;
            console.log('P'+(car+1)+' selected '+heroes[path[i]]);
          } else pads[car]=car>=2 && i===path.length-2 ? right : left;
        }
      }
      if(mode!==24 && age===140) pads[car]=confirm;
    }
    step(pads,extra,4);
    if(!career.nativeCount && m._rnr_event(0)) {
      assert.equal(count,4);
      menus[0]=career.nativeCount=count;
      menus[2]=1;
    }
    if(extra && menus[1]!==extra) {
      finishTurn(career,menus,extra);
      const d=career.drivers[extra-2];
      assert.equal(d.hero,picks[extra]);
      check(m._rnr_profile(extra,d.hero,d.model,pack(d)));
    }
    if(m._rnr_event(1)) {
      assert.ok(restored);
      assert.deepEqual(turns,[24,6,10].flatMap(mode=>[0,1,2,3].map(car=>[mode,car])));
      assert.deepEqual(read(0x29c,2),picks.slice(0,2));
      assert.deepEqual(read(0x212,2),picks.slice(0,2).map(i=>voices[i]));
      assert.deepEqual(career.drivers.map(d=>d.hero),picks.slice(2));
      return save();
    }
  }
  assert.fail('Timed out in menu '+previous+' at cursor '+ram[0x13b8]);
}

function assertGrid(humans,opponents) {
  assert.equal(ram[0x328],1);
  assert.deepEqual(read(0x29c,humans.length),humans);
  // CPU slots only own a race voice, not a saved human profile.
  const drivers=[...humans,...opponents];
  const actual=read(0x20c,4);
  assert.deepEqual(actual,drivers.map(i=>voices[i]));
  assert.equal(new Set(actual).size,4);
  console.log('Grid',humans.length+'P',drivers.map(i=>heroes[i]).join(', '));
}
function race(humans,opponents) {
  for(let i=0;i<500 && ram[0x328]!==1;i++) step([0,0,0,0],0,humans.length);
  assertGrid(humans,opponents);
}

const setup=selectDrivers();
assert.equal(m._rnr_profile(2,heroes.length,0,0),0,'Unknown driver must be rejected');
race(picks,[]);
const grid=save();
step([0,0,0,0],0,4);
restore(grid);
assertGrid(picks,[]);

if(custom){
  for(let car=0;car<4;car++){
    const values=[0xee5,0xee9,0xeed,0xedb].map(p=>ram[p+car]);
    assert.deepEqual(values,[[37,175,42,4],[36,172,40,3],[39,169,38,2],[38,166,36,4]][car]);
  }
  for(let i=0;i<205;i++)step([0,0,0,0],0,4);
  ram.set([2,3,0,1],0xefd);ram.fill(0,0xef1,0xef5);
  for(let i=0;i<360;i++)step([0,0,0,0],0,4);
  assert.deepEqual(read(0xc39,4),[2,3,0,1]);
  const queue=Buffer.from(ram.subarray(0xdb00,0xdf00)).map(c=>c+32).toString('latin1');
  for(const car of [2,3,0])assert.ok((queue+queue).includes(heroes[picks[car]]),'Missing podium name '+heroes[picks[car]]);
  ram.set([2,0,11],0x299);ram[0x336]=0;ram[0x2ab]=25;
  check(m._rnr_points(28,27));
  for(let i=0;i<1950 && !m._rnr_event(5);i++){
    const pad=i%40<2?confirm:0;
    step([pad,pad,0,0],0,4);
  }
  assert.equal(m._rnr_event(5),1);
  assert.equal(ram[0x26f],picks[2]);
  assert.deepEqual(read(0x2100,32),[...Buffer.from(drivers[picks[2]-15].portrait,'base64').subarray(2048)]);
  console.log('PASS custom podium and P3 Hall of Heroes');
}

// Replay the instant before setup with fewer humans. Keep the stock two
// controller ports for 3P and clear the absent profiles and extra menus.
for(const [humans,opponents] of custom?[
  [[22,21,20],[15]], [[22,21],[15,16]], [[15,16],[7,13]], [[15,7],[0,16]], [[0],[15,16,17]]
]:[
  [[7,13,14],[0]],  // P3 keeps Shred, Snake takes Viper's slot.
  [[7,13],[0,1]],   // Both the boss and Rip have been selected.
  [[7,0],[1,13]],   // Snake is already taken. Cyberhawk fills in.
  [[7],[0,13,14]],  // Solo retains Rip and Shred.
  [[13],[7,0,14]],  // Solo retains Viper and Shred.
]) {
  restore(setup);
  menus.fill(0);
  const native=Math.min(2,humans.length);
  ram[0xbff]=native;
  ram.set(humans.slice(0,native),0x29c);
  ram.set(humans.slice(0,native).map(i=>voices[i]),0x212);
  for(let car=2;car<4;car++) {
    const d=career.drivers[car-2];
    if(car<humans.length) check(m._rnr_profile(car,d.hero,d.model,pack(d)));
    else check(m._rnr_profile(car,-1,-1,0));
  }
  race(humans,opponents);
}
console.log('Roster passed selection, save and restore, and all four player counts.');
