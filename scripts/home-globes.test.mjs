// Synthetic RGB555 palette and screen. No cartridge or driver assets.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHomeGlobes} from '../web/showroom.js';

const center=55*256+128,source=0xff0000ff,earth=0xffff0000;
function setup() {
  const r=new Uint8Array(0x20000);
  r[0x355]=24;r[0x13b8]=15;
  r[0x2c4]=200;r[0x2c5]=255; // signed BG scroll -56
  r[0x2004]=r[0x35c4]=31;r[0x3505]=124;
  const draw=createHomeGlobes(['EARTH','CALIFORNIA','CARIBBEAN','LUNA'].map(planet=>({planet})));
  const frame=()=>{
    const pixels=new Uint32Array(256*224);
    pixels[105*256]=0xff000094;
    pixels.fill(source,center-32,center+32);
    pixels[center-1]=0xffeeeeee; // overlaid lettering
    pixels[55*256+30]=source; // outside the moving globe
    pixels[110*256+128]=source; // driver card
    const phase=r[0x298];
    draw({mode:r[0x355],selector:r[0x2d4],hero:r[0x13b8],globePhase:phase,
      paletteReady:r[0x2004]===r[0x35c4],globe:r.subarray(0x35c0,0x35e0),
      earth:r.subarray(0x3500,0x3520),globeLeft:25-new DataView(r.buffer).getInt16(0x2c4,true)
        +(phase===0?0:phase<=3?-4:4)},pixels);
    assert.equal(pixels[center-1],0xffeeeeee);
    assert.equal(pixels[55*256+30],source);
    assert.equal(pixels[110*256+128],source);
    return pixels.slice(center-32,center+32);
  };
  return {r,frame};
}

test('new and unrecognized home names use the first hero’s live Earth palette',()=>{
  assert.equal(createHomeGlobes([]),null);
  const {r,frame}=setup(),before=r.slice();
  assert.equal(frame()[32],earth);
  assert.deepEqual(r,before);
  r[0x13b8]=18;
  assert.equal(frame()[32],earth);
  r[0x3505]=0;r[0x3504]=0xe0;
  assert.equal(frame()[32],0xff003900);
});

test('the selected landscape follows the incoming globe in both directions',()=>{
  const {r,frame}=setup();
  r[0x13b8]=16;
  const west=frame();
  assert.ok(new Set(west).size>5);
  r[0x13b8]=17;r[0x298]=1;
  r[0x2c4]-=4;
  assert.deepEqual(frame(),west);
  r[0x298]=3;
  const island=frame();
  assert.ok(new Set(island).size>5);
  assert.notDeepEqual(west,island);
  r[0x298]=4;r[0x13b8]=14;
  r[0x2c4]+=8;
  assert.deepEqual(frame(),island);
  r[0x298]=6;
  assert.equal(frame()[32],source);
});

test('stock drivers, planet selection and other screens keep their pixels',()=>{
  const {r,frame}=setup();
  for(let i=0;i<15;i++){
    r[0x13b8]=i;
    assert.equal(frame()[32],source);
  }
  r[0x13b8]=16;
  r[0x2d4]=1;
  assert.equal(frame()[32],source);
  r[0x2d4]=0;r[0x355]=26;
  assert.equal(frame()[32],source);
  r[0x355]=24;r[0x2004]=0;
  assert.equal(frame()[32],source);
});
