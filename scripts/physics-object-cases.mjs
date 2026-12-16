import assert from 'node:assert/strict';
import {compareFrame} from './physics-effects-cases.mjs';

const idle=[0,0,0,0],fire=[0x4000,0,0,0];

// Slots 0 and 1 hold the two position badges at the grid. Slot 2 is
// the first available object. The position arrays have a four-byte
// stride, while the other parallel arrays use two bytes per slot.
export function objectCases(stock,probe,step,drive,{wreck,impactP1}){
  const r=stock.ram,anchors={};
  const word=p=>r.readUInt16LE(p),put=(p,v)=>r.writeUInt16LE(v,p);
  const count=()=>word(0xf0f),handler=()=>word(0xf45);
  const xy=(slot=2)=>[r.readIntLE(0xf72+4*slot,3),r.readIntLE(0xfd2+4*slot,3)];
  const save=()=>Buffer.from(stock.save());
  function start(anchor=drive,edit=()=>{}){
    stock.restore(anchor);
    edit();
    probe.restore(stock.save());
  }
  function tick(pads=idle,camera=-1){
    step(4,pads,camera<0);
    if(camera>=0)compareFrame(stock,probe,camera);
  }
  function fill(n){
    for(let i=2;i<n;i++){
      put(0xf11+2*i,1);
      put(0xf41+2*i,0x8b27);
    }
    put(0xf0f,n);
  }

  start();
  tick(Array(4).fill(0x4000),0);
  assert.equal(count(),6);
  for(let i=0;i<4;i++){
    assert.equal(word(0x1155+2*i),i);
    assert.equal(r[0xe95+i],0);
  }
  anchors.simultaneous=save();
  for(const n of [23,24]){
    start(drive,()=>fill(n));
    tick(fire);
    assert.deepEqual([count(),word(0xf3f),r[0xe95]],[24,1,n===24?1:0]);
  }
  start(drive,()=>{fill(24);put(0xf0f,22);put(0xf1b,0);put(0xf2b,0);});
  tick(fire);
  assert.deepEqual([count(),word(0xf1b),word(0xf2b)],[23,1,0],'First free slot');

  // Low-health smoke stops at the cosmetic cap, leaving room for gameplay.
  for(const n of [16,17]){
    start(drive,()=>{fill(n);r[0xedf]=3;r[0x84]=4;});
    tick();
    assert.equal(count(),17);
    assert.equal(r[0xf01],n===16?2:0);
    assert.equal(word(0xf41+2*16),n===16?0x8768:0x8b27);
  }
  start(drive,()=>{r[0xe3b]=0;r[0xea9]=4;});
  tick([0x40,0,0,0]);
  assert.deepEqual([count(),handler(),r[0xea9]],[4,0x8c5b,3]);
  anchors.boostTrail=save();
  for(let t=2;t<=145;t++){
    tick(idle,t===4?0:-1);
    if(t===4)assert.deepEqual([count(),handler()],[6,0x8c65]);
    if(t===6)assert.deepEqual([count(),word(0xf15)],[4,0]);
  }
  assert.equal(count(),2);

  start(drive,()=>{r[0xe33]=3;r[0xe9d]=4;});
  tick(fire);
  for(let t=2;t<=18;t++){
    tick(idle,t===6?0:-1);
    if(t===6)assert.deepEqual([handler(),word(0xf47),word(0x1127)],[0x880e,0x86f4,4]);
    if(t===18)assert.equal(word(0xf17),0);
  }

  start(drive,()=>{r[0xe95]=2;});
  for(let t=1;t<=133;t++){
    if(t===123)anchors.objectExpiry=save();
    if(t===129)anchors.objectRelease=save();
    tick(t===1 || t===133?fire:idle,[6,123,132].includes(t)?0:-1);
    if(t===1 || t===133){
      assert.deepEqual([count(),handler(),...xy(),word(0x1035)],[3,0x829a,44*256,183*256,1]);
    }
    if(t===2)anchors.beforeReverse=save();
    if(t===3)assert.deepEqual([handler(),word(0x10f5)],[0x82a7,40]);
    if(t===6)assert.deepEqual([handler(),...xy(),word(0x10f5)],[0x82c7,44*256-4078,183*256-1901,39]);
    if(t===120)assert.equal(word(0x10f5),1);
    if(t===123 || t===126 || t===129){
      const i=(t-123)/3;
      assert.deepEqual([handler(),word(0x11b5),word(0x10f5)],[0x887c+13*i,i===1?196:192,0]);
    }
    if(t===132)assert.deepEqual([count(),word(0xf15)],[2,0]);
  }

  // The fixed obstacle reverses both velocity components only inside
  // its small footprint. Place it in the live slot before the update.
  for(const dx of [3,4]){
    start(anchors.beforeReverse,()=>{
      put(0xf45,0x88dc);
      put(0xf7b,word(0xdd)+8+dx);
      put(0xfdb,word(0xef)+12);
      put(0x1035,r[0xa45]);
      r[0x80]=12;r[0x84]=0xf8;
    });
    tick();
    assert.deepEqual([r.readInt8(0x80),r.readInt8(0x84)],dx===3?[-12,8]:[12,-8]);
  }
  for(const [p,center,limit] of [[0xe0,20,16],[0xf2,163,20]]){
    for(const delta of [-limit,1-limit,limit-1,limit]){
      start(impactP1,()=>{r[0xee0]=6;r.writeInt16LE(center+delta,p);});
      tick();
      assert.equal(r[0xee0],Math.abs(delta)<limit?4:6);
    }
  }
  for(const [p,value,hp] of [[0xee0,0,0],[0xef2,0,6],[0xa46,10,4],[0xa46,11,6]]){
    start(impactP1,()=>{r[0xee0]=6;r[p]=value;});
    tick();
    assert.deepEqual([r[0xee0],handler()],[hp,hp===4?0x880e:0x82c7]);
  }
  start(impactP1);
  for(let t=0;t<=15;t++){
    tick(idle,t%3===0?1:-1);
    if(t%3===0 && t<15){
      const i=t/3;
      assert.deepEqual([handler(),word(0x11b5),...xy()],[0x880e+13*i,[192,196,200,196,192][i],
        24*256+18,167*256+147]);
    }
  }
  assert.equal(word(0xf15),0);

  start(wreck);
  for(let t=1;t<=116;t++){
    if(t===5)anchors.fragments=save();
    if(t===56)anchors.bounce=save();
    tick(idle,t===5 || t===56?0:-1);
    if(t===1)assert.deepEqual([count(),handler()],[6,0x8905]);
    if(t===5)assert.deepEqual([xy()[0],word(0x1035),word(0x10c5)],[50*256,17,14]);
    if(t===56)assert.deepEqual([word(0x1035),word(0x10c5),word(0x1125)],[0,9,1]);
    if(t===86)assert.equal(word(0xf15),0);
    if(t===116)assert.equal(count(),2);
  }
  for(const [x,y,vx,vy,z,vz] of [[0x7fffff,0x10000,32767,-32768,9,-10],[0xffff,0,1,-1,0,-1]]){
    start(anchors.fragments,()=>{
      r.writeUIntLE(x,0xf7a,3);r.writeUIntLE(y,0xfda,3);
      r.writeInt16LE(vx,0x1065);r.writeInt16LE(vy,0x1095);
      put(0x1035,z);r.writeInt16LE(vz,0x10c5);
    });
    tick();
    assert.deepEqual([r.readUIntLE(0xf7a,3),r.readUIntLE(0xfda,3),word(0x1035),word(0x10c5),word(0x1125)],
      [(x+vx)&0xffffff,(y+vy)&0xffffff,0,(-vz)>>1,1]);
  }

  // P3's tracking object skips its owner. The later seat wins a tie
  // during acquisition, but a surviving target keeps its lock.
  start(drive,()=>{r[0xe35]=4;r[0xea3]=2;});
  tick([0,0,0x4000,0]);
  for(let t=2;t<=17;t++)tick();
  anchors.objectTarget=save();
  tick();
  assert.deepEqual([handler(),word(0x1185)],[0x8356,0]);
  tick();tick();
  anchors.retarget=save();
  for(const anchor of [anchors.objectTarget,anchors.retarget]){
    for(const p of [0xedf,0xef1])for(let n=1;n<=3;n++){
      start(anchor,()=>{for(const i of [0,1,3].slice(0,n))r[p+i]=0;});
      tick();
      assert.equal(handler(),n===3?0x887c:0x8356);
      if(n<3)assert.equal(word(0x1185),n===1?1:3);
    }
    start(anchor,()=>{for(const i of [1,3]){put(0xdd+3*i,48);put(0xef+3*i,176);}});
    tick();
    assert.equal(word(0x1185),anchor===anchors.objectTarget?3:0);
  }
  start(anchors.objectTarget);
  for(let t=0;t<100;t++)tick(idle,t===6?2:-1);

  // A split copies both fractions. Later slots run on the same pass,
  // so all three children start their next pass with 19 ticks left.
  start(drive,()=>{
    r[0xe37]=5;r[0xea5]=2;
    r.writeIntLE(240*256+100,0xdc,3);r.writeIntLE(300*256+60,0xee,3);
    r[0x80]=r[0x48]=28;r[0x84]=10;
  });
  for(let t=1;t<=132;t++){
    if(t===63)anchors.split=save();
    tick(t===1?[0x80,0,0,0]:idle,t===63 || t===66?0:-1);
    if(t===1)assert.deepEqual(xy(),[257*256+100,310*256+60]);
    if(t===33)assert.equal(word(0x1155),9999);
    if(t===63){
      assert.equal(count(),6);
      for(let i=3;i<6;i++){
        assert.deepEqual([...xy(i),word(0xf41+2*i),word(0x10f1+2*i),word(0x1151+2*i)],
          [...xy(),0x85f2,19,9999]);
      }
    }
    if(t===66)assert.equal(xy(3)[1],xy()[1]-500);
    if(t===132)assert.equal(count(),2);
  }
  console.log('PASS slot limits and reuse, four owners, impact edges, flashes, debris, tracking and split timing');
  return anchors;
}
