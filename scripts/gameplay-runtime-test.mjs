// Validate the shared settings parser and replay two native drivers through
// the dealership, first grid and real payout code. No user files are written.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createRacer from '../web/build/rnr.js';

const wasmBinary=readFileSync(new URL('../.local/build/rnr.wasm',import.meta.url));
const m=await createRacer({wasmBinary});
const check=value=>assert.ok(value,m.UTF8ToString(m._rnr_error()));
const settings=Buffer.alloc(152);
settings.set([200,99,98,97,96,110,130,225,225,149]);
settings.fill(12,10,30);
for(let i=0;i<5;i++) settings.set([48,170,180,6,34],30+i*5);
for(let i=0;i<15;i++) settings.set([2,22,15,3],55+i*4);
settings.fill(22,115,127);
settings[127]=3;
settings.set([0,1,3,6,0,6,12,20,0,1,2,14,0,1,2,3,0,4,8,12,8,9,10,11],128);

function apply(data,id=1,count=1) {
  const header=Buffer.alloc(12);
  header.write('RNRPACK1');
  header.writeUInt32LE(count,8);
  const entry=Buffer.alloc(12);
  entry.writeUInt32LE(5);
  entry.writeUInt32LE(id,4);
  entry.writeUInt32LE(data.length,8);
  const bytes=Buffer.concat([header,...Array(count).fill(Buffer.concat([entry,data]))]);
  const p=m._malloc(bytes.length);
  check(p);
  try {
    m.HEAPU8.set(bytes,p);
    return m._rnr_assets(p,bytes.length);
  } finally { m._free(p); }
}

check(m._rnr_boot());
assert.equal(m._rnr_gameplay(),0);
assert.equal(apply(settings,0),0);
assert.equal(apply(settings,1,2),0);
assert.equal(apply(settings.subarray(0,151)),0);
assert.equal(apply(Buffer.concat([settings,Buffer.of(0)])),0);
for(const [i,n] of [[0,0],[0,148],[1,100],[4,100],[6,0],[10,251],[29,0],
  [30,49],[36,95],[42,233],[48,1],[54,65],[55,5],[60,25],[65,17],[114,4],
  [115,33],[121,0],[126,57],[127,4],[128,1],[130,0],[135,21],[147,13],[148,0],[151,13]]) {
  const invalid=Buffer.from(settings);
  invalid[i]=n;
  assert.equal(apply(invalid),0,'invalid setting at '+i);
  assert.equal(m._rnr_gameplay(),0);
  assert.equal(m._rnr_asset_id(),0);
}
for(const starter of [2,3,4]) {
  const oneAffordable=Buffer.from(settings);
  oneAffordable[0]=1;
  oneAffordable[5+starter]=1;
  check(apply(oneAffordable));
  check(m._rnr_boot());
}
check(apply(settings));
const p=m._rnr_gameplay();
assert.deepEqual(Buffer.from(m.HEAPU8.subarray(p,p+settings.length)),settings);
const base=m._rnr_career_ram();
const ram=m.HEAPU8.subarray(base,base+0x20000);
const read=(offset,n=2)=>[...ram.subarray(offset,offset+n)];
const wallet=offset=>read(offset,4).reverse().reduce((a,b)=>a*100+10*(b>>4)+(b&15),0);
const wallets=()=>[wallet(0xe06),wallet(0xe0a)];
for(let f=1;f<=5190;f++) {
  const tap=f&~1;
  // Only the Air Blade fits this budget. Move left from each driver's
  // original dealer position to buy it in the very first showroom.
  const p1=tap===1200?0x1000:tap===1450?0x400:tap===2820?0x200:
    [1350,1500,1650,2040,2900,4280].includes(tap)?0x8000:0;
  const p2=[3300,3360].includes(tap)?0x200:[2600,3500,4670].includes(tap)?0x8000:0;
  check(m._rnr_step(p1,p2));
  m._rnr_read_audio();
  if(f===1900) assert.deepEqual(wallets(),[200000,200000]);
}
assert.equal(ram[0x328],1);
assert.deepEqual(read(0xdf2),[4,4]);
assert.deepEqual(wallets(),[51000,51000]);
assert.equal(ram[0x2ab],22);
assert.equal(ram[0x336],0,'Rookie progression with Warrior opponents');
assert.deepEqual(read(0xedf),[8,8]);
assert.deepEqual(read(0xee5),[48,48],'nitro speed ceiling');
assert.deepEqual(read(0xee9),[192,192]);
assert.deepEqual(read(0xed7),[180,180]);
assert.deepEqual(read(0xedb),[9,9]);
assert.deepEqual(read(0xeed),[49,49]);

// Place a repair tile at P1's current position in the in-memory track.
// Let the actual pickup routine restore the custom base health, then
// discard the temporary map and damage before settling the race.
check(m._rnr_save());
const word=at=>ram[at]+(ram[at+1]<<8);
const x=((word(0xdd)*2+480)&0xffff)>>3;
const y=((word(0xef)+word(0xad9)-ram[0xa4b]+(word(0x32e)?0:56)+256)&0xffff)>>3;
assert(x>=0 && x<384 && y>=0 && y<115);
const block=word(0x10000+192*y+2*(x>>2));
const tile=0x189c0+word(0x15dc0+block)+2*(x%4);
assert(tile>=0x189c0 && tile+1<ram.length);
ram.set([0xfe,0x23],tile);
ram[0xedf]=2;
for(let i=0;i<90 && ram[0xedf]===2;i++) {
  check(m._rnr_step(0,0));
  m._rnr_read_audio();
}
assert.equal(ram[0xedf],8,'repair uses tuned armor');
check(m._rnr_restore());

// Set a finish order then let the unmodified results routine settle the race.
function podium(order,amounts) {
  ram.set(order,0xefd);
  ram.fill(0,0xef1,0xef5);
  for(let f=5191;f<=6100;f++) {
    check(m._rnr_step(f>5400 && f%20===0?0x8000:0,0));
    m._rnr_read_audio();
  }
  assert.deepEqual(read(0xc39,4),order);
  assert.deepEqual(wallets(),amounts);
}
podium([3,1,2,0],[147000,149000]);
check(m._rnr_restore());
podium([0,2,1,3],[150000,148000]);
console.log('PASS: gameplay pack validation, wallets, vehicle stats, driver bonuses, armor repair and all four payouts.');
