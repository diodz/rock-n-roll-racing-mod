import assert from 'node:assert/strict';

// Fork one tick at a time. step checks all rollback bytes and audio against
// Family, while these assertions ensure each fixture reached its intended path.
export function contactCases(stock,probe,step,drive,sweep){
  const r=stock.ram, idle=[0,0,0,0];
  function tick(anchor,setup,capture=false){
    for(const engine of [stock,probe]){
      engine.restore(anchor);
      if(setup)setup(engine.ram);
    }
    const before=capture && Buffer.from(stock.save());
    step(4,idle,true);
    return before;
  }
  function place(r,i,x,y,vx,vy){
    r.writeIntLE(x*256,0xdc+3*i,3);
    r.writeIntLE(y*256,0xee+3*i,3);
    r[0x80+i]=vx;
    r[0x84+i]=vy;
  }
  const row=(at,n=2)=>Array.from({length:n},(_,i)=>r.readInt8(at+i));
  const velocity=()=>[r.readInt8(0x80),r.readInt8(0x84)];

  // The next tick integrates positions, then tests pairs. Prepare a reusable
  // head-on checkpoint, including for the independent native control test.
  tick(drive);
  assert.equal(r[0x355],30);
  const grid=Buffer.from(stock.save());
  place(r,0,48,176,20,0);
  place(r,1,62,176,-20,0);
  r[0xc7a]=0;
  r[0xc7b]=16;
  const headOn=Buffer.from(stock.save());
  function pair(label,setup,velocities,hp=[4,6],cooldown=[15,15]){
    tick(headOn,setup);
    assert.deepEqual([...row(0x80),...row(0x84)],velocities,label+' velocities');
    assert.deepEqual(row(0xedf),hp,label+' damage');
    assert.deepEqual(row(0xc8f),cooldown,label+' cooldown');
    assert.deepEqual(row(0xcbd),cooldown[1]?[10,10]:[0,0],label+' slip');
  }
  const hit=[-22,22,2,-2], miss=[20,-20,0,0];
  pair('head-on',null,hit);
  pair('glancing',r=>{place(r,1,62,178,-20,16);r[0x84]=12;},[-22,22,18,10]);
  pair('stationary',r=>{place(r,1,52,176,0,0);r[0x80]=0;},[-2,2,2,-2],[6,6]);
  pair('vertical',r=>{
    place(r,0,48,176,0,28);
    place(r,1,48,183,0,-28);
  },[-2,2,-26,26],[6,6]);
  assert.deepEqual(row(0xc7a),[1,17],'zero horizontal damage nudges both headings');
  // Unequal mass applies a signed correction before the speed clamps.
  pair('lighter first car',r=>r[0xef9]=3,[-68,-43,2,-2]);
  pair('heavier first car',r=>r[0xefa]=3,[-14,30,2,-2]);
  // Opposing velocities close the horizontal gap by 10 before the test.
  for(const [dx,dy,touch] of [
    [-4,0,false],[-3,0,true],[23,0,true],[24,0,false],
    [14,-7,false],[14,-6,true],[14,6,true],[14,7,false]
  ]){
    const setup=r=>place(r,1,48+dx,176+dy,-20,0);
    if(touch)pair('touch '+[dx,dy],setup,hit);
    else pair('clear '+[dx,dy],setup,miss,[6,6],[0,0]);
  }
  pair('height 3',r=>r[0xa45]=3,hit);
  pair('height 4',r=>r[0xa45]=4,miss,[6,6],[0,0]);
  pair('height wrap',r=>r[0xa45]=255,hit);
  pair('cooldown expired',r=>r[0xc8f]=1,hit);
  pair('cooldown active',r=>r[0xc8f]=2,miss,[6,6],[1,0]);
  pair('destroyed',r=>r[0xedf]=0,[0,-20,0,0],[0,6],[0,0]);
  pair('fatal hit',r=>r[0xedf]=1,[0,22,0,-2],[0,6]);
  pair('finished',r=>r[0xef1]=0,miss,[6,6],[0,0]);
  pair('faster first car',r=>r[0x48]=1,hit,[6,4]);

  // All four cars overlap. The first pair must cool down immediately,
  // leaving the third and fourth cars to resolve their own collision.
  tick(grid,r=>{
    for(let i=0;i<4;i++)place(r,i,48,176,12-8*i,6-2*i);
  });
  assert.deepEqual(row(0x80,4),[2,14,-14,-2],'pileup horizontal response');
  assert.deepEqual(row(0x84,4),[6,4,2,0],'pileup vertical response');
  assert.deepEqual(row(0xedf,4),[5,6,5,6],'pileup damage');
  assert.deepEqual(row(0xc8f,4),[15,15,15,15],'pileup cooldown');

  // Track contact happens on the drive tick. Straddle both local wall
  // thresholds (19/20 and 153/154) in each direction, then all four bends.
  function car(r,x,y,vx,vy,heading){
    place(r,0,x,y,vx,vy);
    r[0xc7a]=heading;
    r[0x48]=28;
  }
  let wall, landing, drop;
  for(const [tile,x,y,vx,vy,heading,afterX,afterY,afterHeading=heading] of [
    [21,80,153,20,-20,4,-9,8],[21,79,153,20,-20,4,18,-18],
    [21,14,187,-20,20,20,-18,18],[21,13,187,-20,20,20,8,-9],
    [5,1059,105,-20,-20,12,8,8],[5,1060,105,-20,-20,12,-18,-18],
    [5,1125,139,20,20,28,18,18],[5,1126,139,20,20,28,-9,-9],
    [10,510,-298,20,-20,4,12,12,3],[8,1212,67,20,-20,4,-13,-13,5],
    [9,-66,75,20,-20,4,-13,-13,5],[11,522,368,20,-20,4,12,12,3]
  ]){
    const before=tick(drive,r=>car(r,x,y,vx,vy,heading),!wall);
    wall??=before;
    assert.deepEqual([r[0xc35],...velocity(),r[0xc7a]],[tile,afterX,afterY,afterHeading],
      'track contact at '+[x,y]);
  }
  for(const [tile,x] of [[8,1194],[9,-150]]){
    const before=tick(drive,r=>car(r,x,32,20,-20,4),!drop);
    drop??=before;
    assert.deepEqual([r[0xc35],r[0xa1a],r[0xa1e]],[tile,1,1],'off the bend '+tile);
  }
  for(const height of [18,19]){
    tick(drive,r=>{
      car(r,80,153,20,-20,4);
      r[0xc7e]=r[0xc76]=1;
      r[0xc29]=height;
    });
    assert.equal(r[0xa45],height);
    assert.deepEqual(velocity(),height===18?[-10,9]:[20,-20],'jump clearance '+height);
  }
  // Gravity adds four to the fall speed before the landing threshold of 32.
  for(const fall of [27,28]){
    const before=tick(drive,r=>{
      place(r,0,48,176,21,-15);
      r[0xc7a]=4;
      r[0x48]=26;
      r[0xc7e]=1;
      r[0xc76]=-fall;
      r[0xc29]=r[0xc2d]=0;
    },fall===28);
    if(before)landing=before;
    assert.equal(r[0xc7e],0,'landing');
    assert.deepEqual([...velocity(),r.readInt8(0xc76)],fall===27?[21,-15,-31]:[15,-12,10],
      'landing speed '+fall);
  }
  tick(landing,r=>r[0xc35]=23);
  assert.deepEqual([...velocity(),r.readInt8(0xc76),r[0xc7e]],[21,-15,-32,0],
    'previous tile 23 suppresses the hard bounce');
  if(sweep){
    // Place one flat road cell at the start. Exercise both sides of the
    // intersection thresholds, including paths that ordinary laps avoid.
    const samples=[7,8,19,20,80,153,154,159,160,175,176];
    const tiles=[4,5,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23];
    for(const tile of tiles)for(const du of samples)for(const dv of samples){
      const u=2*192+du,v=7*192+dv,y=Math.round((u+v-1231)/4),x=u-2*y-94;
      tick(drive,r=>{
        car(r,x,y,20,-20,4);
        const cell=0x1b00+58*16;
        r.fill(0,cell,cell+16);
        r[cell]=tile;
      });
      assert.equal(r[0xc35],tile,'road cell '+[tile,du,dv]);
    }
    console.log('PASS',tiles.length*samples.length**2,'road contact cases');
  }
  return {headOn,wall,landing,drop};
}
