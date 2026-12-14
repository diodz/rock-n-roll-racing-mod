// Exercise the private build with in-memory, synthetic overrides. No asset
// files, host saves or launch settings are written.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import createRacer from '../web/build/rnr.js';
import {LIBRARY_SIZE,LIBRARY_SHA256,libraryView} from '../web/library.js';
import {decodeShowroom} from '../web/showroom.js';

const wasmBinary=readFileSync(new URL('../.local/build/rnr.wasm',import.meta.url));
const m=await createRacer({wasmBinary});
const check=value=>assert.ok(value,m.UTF8ToString(m._rnr_error()));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function words(...values) {
  const bytes=Buffer.alloc(4*values.length);
  values.forEach((v,i)=>bytes.writeUInt32LE(v,4*i));
  return bytes;
}
function pack(...entries) {
  return Buffer.concat([Buffer.from('RNRPACK1'),words(entries.length),
    ...entries.flatMap(([kind,id,data])=>[words(kind,id,data.length),data])]);
}
function apply(bytes) {
  const p=m._malloc(bytes.length);
  check(p);
  try {
    m.HEAPU8.set(bytes,p);
    return m._rnr_assets(p,bytes.length);
  } finally { m._free(p); }
}
const boot=m._rnr_boot();
check(boot);
const archive=m.HEAPU8.subarray(boot,boot+LIBRARY_SIZE);
assert.equal(hash(archive),LIBRARY_SHA256);
const original=libraryView(archive);
// Menu data deliberately omits audio. Read only the adjacent voice offsets
// from the verified package to size a synthetic sample for the native mixer.
function voiceLength(id) {
  const bytes=Buffer.from(archive.buffer,archive.byteOffset,archive.length);
  const addr=0x20b49+3*id, count=bytes.readUInt32LE(8);
  let pos=12+8*count;
  for(let i=0;i<count;i++){
    const start=bytes.readUInt32LE(12+8*i), size=bytes.readUInt32LE(16+8*i);
    if(addr>=start && addr+6<=start+size){
      const ptr=pos+addr-start;
      return bytes.readUIntLE(ptr+3,3)-bytes.readUIntLE(ptr,3);
    }
    pos+=size;
  }
  assert.fail('Missing voice table in library');
}
const silence=Buffer.alloc(voiceLength(17));
assert.ok(silence.length>=18 && silence.length%9===0);
silence[silence.length-9]=1;
const tiles=Buffer.alloc(2048,0xff), colors=Buffer.alloc(32);
colors.writeUInt16LE(0x7c1f,30);
const face=[1,0x3f,tiles], paint=[1,0x46,colors], lap=[4,1,Buffer.of(8)];
const car=[2,0,Buffer.alloc(0x480)];
const name=[3,17,silence];
for(const invalid of [Buffer.alloc(12),Buffer.concat([pack(),Buffer.of(0)]),pack(face,face),
  pack(face).subarray(0,-1),pack([1,0x3e,tiles]),pack([1,0x46,tiles]),pack([2,230,car[2]]),
  pack([3,40,silence]),pack([3,17,silence.subarray(9)]),pack([3,17,Buffer.alloc(silence.length)]),
  pack([4,0,Buffer.of(1)]),pack([4,37,Buffer.of(1)]),pack([4,1,Buffer.of(10)]),
  pack([4,1,Buffer.of(0)]),pack([4,1,Buffer.of(1,1)]),pack([5,0,tiles]),pack(car,lap,lap)]) {
  assert.equal(apply(invalid),0);
  assert.equal(m._rnr_asset_id(),0);
  assert.equal(m._rnr_resource(face[1]),0);
}
check(apply(pack()));
assert.equal(m._rnr_asset_id(),0);
const file='/race.scsnap';
const save=()=>{check(m._rnr_save());return m.FS.readFile(file);};
const load=bytes=>{m.FS.writeFile(file,bytes);return m._rnr_restore();};
const tap=(f,...times)=>times.some(t=>f===t || f===t+1);
const read=(ptr,n)=>m.HEAPU8.subarray(ptr,ptr+n);
const screen=()=>read(m._rnr_pixels(),256*224*4);
const frameCount=230;
const frames=Array.from({length:frameCount},(_,id)=>[2,id,car[2]]);
const laps=Array.from({length:36},(_,id)=>[4,id+1,lap[2]]);
const custom=pack(face,paint,name,...frames,...laps);
function race(modded) {
  const ram=read(m._rnr_career_ram(),0x20000);
  let hero,menuInstructions;
  for(let f=1;f<=5000;f++) {
    const a=tap(f,1200)?0x1000:tap(f,1450)?0x400:tap(f,1350,1500,1650,2040,2900,4280)?0x8000:0;
    check(m._rnr_step(a,tap(f,2600,3500,4670)?0x8000:0));
    m._rnr_read_audio();
    if(f===1930) {
      hero=hash(screen());
      menuInstructions=m._rnr_instructions();
      if(modded) {
        assert.deepEqual(Buffer.from(ram.subarray(0x2200,0x2a00)),tiles);
        assert.deepEqual(Buffer.from(ram.subarray(0x2120,0x2140)),colors);
        const pixels=new Uint32Array(screen().buffer,screen().byteOffset,256*224);
        assert(pixels.filter(c=>c===0xffff00ff).length>3000,'Expected the synthetic magenta portrait');
      }
    }
  }
  const laps=ram[0x1f40];
  assert.equal(ram[0x328],1);
  assert.deepEqual([...ram.slice(0xef1,0xef5)],Array(4).fill(laps));
  if(modded) assert.equal(laps,8);
  const vram=read(m._rnr_vram(),0x10000);
  // First car uses the upper-left six columns in the OBJ sheet.
  const carBytes=Buffer.concat(Array.from({length:6},(_,row)=>
    vram.subarray(0x4000+row*512,0x4000+row*512+192)));
  assert.equal(carBytes.every(v=>v===0),modded);
  const video=hash(carBytes);
  const grid=hash(screen());
  const atGrid=save();
  const announce=()=>{
    // Force Snake's existing race event, keeping ordinary APU transfers.
    assert.equal(ram[0x20c],17);
    ram[0x21e]=ram[0x21f]=0;
    ram.fill(0,0x232,0x236);
    ram[0x232]=7;
    const pcm=createHash('sha256');
    for(let i=0;i<65;i++) {
      check(m._rnr_step(0,0));
      const n=m._rnr_read_audio();
      pcm.update(read(m._rnr_pcm(),n*4));
    }
    return pcm.digest('hex');
  };
  const audio=announce();
  check(load(atGrid));
  assert.equal(hash(screen()),grid);
  assert.equal(announce(),audio);
  return {hero,video,grid,audio,menuInstructions,atGrid};
}
const stock=race(false);
assert.equal(apply(custom),0,'Cannot switch packs after starting');
check(m._rnr_boot());
check(apply(custom));
assert.equal(m.UTF8ToString(m._rnr_asset_id()),hash(custom));
assert.equal(load(stock.atGrid),0);
const showroom=decodeShowroom(original,(id,size)=>{
  const p=m._rnr_resource(id);
  return p?read(p,size).slice():null;
});
assert.deepEqual(Buffer.from(showroom.drivers[0].tiles),tiles);
assert.deepEqual(showroom.drivers[0].colors[15],[255,0,255]);
const modified=race(true);
assert.equal(modified.menuInstructions,stock.menuInstructions);
for(const key of ['hero','video','grid','audio']) assert.notEqual(stock[key],modified[key],key);
assert.equal(hash(archive),LIBRARY_SHA256);
check(m._rnr_reset());
check(load(modified.atGrid));
check(m._rnr_boot());
check(apply(pack(face)));
assert.equal(load(modified.atGrid),0);
check(m._rnr_boot());
assert.equal(load(modified.atGrid),0);
check(load(stock.atGrid));
console.log('PASS: asset validation, character art, car frames, voice, laps, replay and isolated saves.');
