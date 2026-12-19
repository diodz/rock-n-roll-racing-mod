import test from 'node:test';
import assert from 'node:assert/strict';
import {installMotorsport,hatchbackPicture,hatchbackPose,pose} from '../web/coachwork.js';
import {familyVehicles,stockVehicles,dealerPaints,designs} from '../web/motorsport.js';
import {dealerPalettes} from '../web/showroom.js';

// Distinct synthetic shades in the six standard paint rows.
const data=new Uint8Array(0x5a50);
for(let i=0;i<6*16;i++)data[0x590d+2*i]=1+i;
const dealer=dealerPalettes(data);

// Capture the exact buffers sent to the native compositor, without a ROM.
function install(rules,paints=dealer){
  const sheets=new Map(),heap=new Uint8Array(32*48*48*4+4);
  installMotorsport({
    HEAPU8:heap,_malloc:()=>4,_free:()=>{},_rnr_fleet:()=>1,
    _rnr_body(id,p,n){sheets.set(id,heap.slice(p,p+n));return 1;}
  },rules,paints);
  return sheets;
}

test('stock dealer packs skip the hatch sheet, and a Fleet design retains its own RGBA poses',()=>{
  assert.equal(install({vehicles:stockVehicles()}).size,0);
  const fleet={cars:[designs[3]],seats:[0,0,1,0]};
  const sheets=install({vehicles:familyVehicles(),fleet});
  assert.deepEqual([...sheets.keys()].sort(),[2,4]);
  const pixels=new Uint32Array(sheets.get(2).buffer);
  for(let h=0;h<32;h++){
    const expected=hatchbackPose(dealer,4,h);
    assert.deepEqual(pixels.subarray(h*48*48,(h+1)*48*48),expected);
    assert.deepEqual(pose(designs[3],h,1,dealer),expected);
  }
});

test('dealer sheet covers every heading, palette and parts portrait at the native offsets',()=>{
  const sheet=install({vehicles:familyVehicles()}).get(4);
  assert.equal(sheet.length,32*48*48*4);
  const ramps=new Uint32Array(sheet.buffer,0,10*16);
  const poses=sheet.subarray(ramps.byteLength,ramps.byteLength+32*48*48);
  const portrait=sheet.subarray(ramps.byteLength+poses.length,ramps.byteLength+poses.length+224*120);
  const frames=new Set(),painted=new Set();
  const unpack=(paint,data)=>Uint32Array.from(data,k=>ramps[16*paint+k]);
  for(let h=0;h<32;h++){
    const indices=poses.subarray(h*48*48,(h+1)*48*48);
    frames.add(Buffer.from(indices).toString('base64'));
    assert.ok(indices.every((c,i)=>c<16 && (!c || (i>=48 && i<47*48 && i%48!==0 && i%48!==47))));
    const size=indices.filter(Boolean).length;
    assert.ok(size>640 && size<1050,'Turntable footprint at heading '+h);
    assert.ok(indices.filter(i=>i===10).length<size*.04,'Excess chrome at heading '+h);
    assert.deepEqual(unpack(4,indices),hatchbackPose(dealer,4,h));
  }
  assert.equal(frames.size,32);
  for(const [paint] of dealerPaints){
    const {pixels,left,right,top,bottom}=hatchbackPicture(dealer,paint);
    assert.ok(left>0 && right<223 && top>0 && bottom<119);
    assert.deepEqual(unpack(paint,portrait),pixels);
    assert.deepEqual(unpack(paint,poses.subarray(0,48*48)),hatchbackPose(dealer,paint,0));
    assert.deepEqual(ramps.subarray(16*paint,16*paint+16),dealer[paint]);
    painted.add(ramps[16*paint+3]);
  }
  assert.equal(painted.size,dealerPaints.length);
});

test('a new session refreshes paint on the cached geometry',()=>{
  const rules={vehicles:familyVehicles()},next=structuredClone(dealer);
  next[4][3]=0xffbada55;
  const a=install(rules).get(4),b=install(rules,next).get(4);
  const index=16*4+3;
  assert.equal(new Uint32Array(a.buffer)[index],dealer[4][3]);
  assert.equal(new Uint32Array(b.buffer)[index],next[4][3]);
  assert.deepEqual(a.subarray(640),b.subarray(640));
});
