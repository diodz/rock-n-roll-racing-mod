import test from 'node:test';
import assert from 'node:assert/strict';
import {installMotorsport,hatchbackPicture,hatchbackPose,pose,
  rocketMaster,takeRocketMasters,useRocketMasters} from '../web/coachwork.js';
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

test('one transfer preserves the full-resolution Pocket Rocket at all headings and slopes',()=>{
  install({vehicles:familyVehicles()});
  const raw=takeRocketMasters();
  assert.equal(raw.byteLength,17*9*288*144);
  const received=structuredClone(raw,{transfer:[raw.buffer]});
  assert.equal(raw.byteLength,0);
  assert.equal(takeRocketMasters(),undefined);
  // Compare the packed sheet with fresh renders, including mirrored sevens.
  const examples=[[0,0],[27,4],[12,-4],[4,-3],[8,2],[24,1]].map(([heading,pitch],i)=>{
    const input={colors:dealer[i],heading,pitch};
    return {input,expected:rocketMaster(input)};
  });
  useRocketMasters(received);
  for(const {input,expected} of examples)assert.deepEqual(rocketMaster(input),expected);
  for(let pitch=-4;pitch<=4;pitch++)for(let heading=0;heading<32;heading++){
    const {pixels}=rocketMaster({colors:dealer[4],heading,pitch});
    assert.equal(pixels.length,288*288);
    assert.ok(pixels.some(Boolean),'missing pose '+heading+'/'+pitch);
  }
});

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

const pitchHeader=640+32*48*48+224*120;
test('the packed hatch sheet keeps all headings and eight pitches inside the race sprite',()=>{
  const sheet=install({vehicles:familyVehicles()}).get(4);
  assert.equal(sheet[pitchHeader],1);
  let offset=pitchHeader+5;
  for(const pitch of [-4,-3,-2,-1,1,2,3,4]){
    for(let h=-8;h<=8;h++){
      const pixels=hatchbackPose(dealer,4,h&31,1,pitch);
      const packed=sheet.subarray(offset,offset+48*24);
      offset+=packed.length;
      assert.equal(packed.length,48*24);
      const indices=Uint8Array.from({length:48*48},(_,i)=>packed[i>>1]>>(4*(i&1))&15);
      assert.deepEqual(Uint32Array.from(indices,k=>dealer[4][k]),pixels);
      assert.ok(indices.filter(Boolean).length>500);
      assert.ok(indices.every((c,i)=>!c || (i>=48 && i<47*48 && i%48!==0 && i%48!==47)));
      if(Math.abs(h)<8){
        const reverse=hatchbackPose(dealer,4,16-h,1,pitch);
        assert.deepEqual(reverse,pixels.map((_,i)=>pixels[i+47-2*(i%48)]));
      }
    }
  }
  // Look at the front and rear wheel hubs in the right-facing profile.
  const hub=dealer[4][11];
  let previous=-Infinity;
  for(let pitch=-4;pitch<=4;pitch++){
    const pixels=hatchbackPose(dealer,4,0,1,pitch);
    const rows=[[],[]];
    pixels.forEach((c,i)=>{
      const x=i%48,y=i/48|0;
      if(c===hub && y>=26 && x>11 && x<36)rows[x<24?0:1].push(y);
    });
    const [rear,front]=rows.map(values=>values.reduce((a,b)=>a+b,0)/values.length);
    assert.ok(rear-front>previous,'the nose should rise with pitch '+pitch);
    previous=rear-front;
  }
});

test('Fleet-only hatches use their own paint and release the seat on a new game',()=>{
  const fleet={cars:[{...designs[3],color:0},designs[0],{...designs[3],name:'Silver',color:5}],seats:[1,2,3,1]};
  const paints=sheet=>[...sheet.subarray(pitchHeader+1,pitchHeader+5)];
  assert.deepEqual(paints(install({fleet}).get(4)),[1,0,8,1]);
  assert.deepEqual(paints(install({vehicles:familyVehicles()}).get(4)),[0,0,0,0]);
  fleet.seats=[0,2,0,0];
  assert.equal(install({fleet}).has(4),false);
});
