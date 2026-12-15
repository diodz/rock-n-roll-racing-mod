import assert from 'node:assert/strict';

// Start each branch on the drive phase. The caller compares complete rollback
// bytes and stereo PCM on every tick, including the flight through touchdown.
export function terrainCases(stock,probe,step,drive){
  const r=stock.ram, idle=[0,0,0,0], cell=0x1b00+58*16;
  function tick(setup,capture=false){
    for(const engine of [stock,probe]){
      engine.restore(drive);
      setup(engine.ram);
    }
    const before=capture && Buffer.from(stock.save());
    step(4,idle,true);
    return before;
  }
  const rising=[0,1,2,3,4,5,6], hills=[3,5,4,4,2,3,1];
  // Missing row leaves both cell and U untouched. Missing column still
  // commits the row offset, even though there is no road at this position.
  for(const [x,expected] of [[1138,[58,23,110,63]],[-95,[48,23,63,80]]]){
    tick(r=>{
      r.writeIntLE(x*256,0xdc,3);
      r.writeIntLE(0,0xee,3);
    });
    assert.deepEqual([r[0xc31],r[0xc35],r[0xcdd],r[0xce1]],expected,'off-grid '+x);
  }
  function road(r,tile,profile){
    r.fill(0,cell,cell+16);
    r[cell]=tile;
    r.set(profile,cell+3);
    r[0x80]=19;
    r[0x84]=13;
    r[0xc7a]=28;
    r[0x48]=23;
  }
  const surface=()=>[r.readInt8(0xc25),r[0xbac],r[0xa4b],r.readInt8(0xc76)];
  const airborne=()=>[r[0xc29],r[0xc2d],r[0xa45],r.readInt8(0xc76),r[0xc7e]];
  const slope=tick(r=>road(r,4,rising),true);
  assert.deepEqual([r[0xcdd],r[0xce1],...surface()],[110,97,1,27,27,6],'uphill');
  const launch=tick(r=>road(r,4,hills),true);
  assert.deepEqual(surface(),[-2,25,25,-4],'steep downhill');
  assert.deepEqual(airborne(),[25,255,25,-4,1],'natural launch');

  // Both straights have six 32-unit segments. Walk the full length of each
  // in grid cell 58, staying clear of the walls on the perpendicular axis.
  for(const tile of [4,5])for(let pos=0;pos<192;pos++){
    tick(r=>{
      road(r,tile,hills);
      const dy=pos>>2, x=2+pos-2*dy, y=tile===4?144+dy:200-dy;
      r.writeIntLE(x*256,0xdc,3);
      r.writeIntLE(y*256,0xee,3);
    });
    const segment=pos>>5, grade=hills[segment+1]-hills[segment];
    const height=hills[segment]*8+Math.trunc(grade*(pos%32)/4);
    const jump=tile===4 && grade===-2;
    // The car coasts to (14,14). Each projected component rounds down
    // before addition, giving 3+3 on tile 4 and 3-4 on tile 5.
    const speed=jump?-4:tile===4?6*grade:-grade;
    assert.deepEqual([r[0xc31],r[0xc35],tile===4?r[0xcdd]:191-r[0xce1],...surface(),r[0xc7e]],
      [58,tile,pos,grade,height,height,speed||0,Number(jump)],'slope '+[tile,pos]);
  }
  for(const [tile,vx,vy,heading,speed] of [[4,-19,-13,12,-8],[5,19,-13,4,6],[5,-19,13,20,-8]]){
    tick(r=>{
      road(r,tile,rising);
      r[0x80]=vx;
      r[0x84]=vy;
      r[0xc7a]=heading;
    });
    assert.equal(r.readInt8(0xc76),speed,'signed road speed '+[tile,vx,vy]);
  }
  for(const [tile,height] of [[8,8],[20,24],[21,8],[22,8],[23,0]]){
    tick(r=>road(r,tile,[1,2,3,4,5,6,7]));
    assert.deepEqual(surface(),[0,height,height,0],'non-sloping tile '+tile);
  }

  // An eight-unit difference stays grounded. At nine the car starts from
  // the higher of the old and new floors, with a full fractional byte.
  for(const [speed,last,expected] of [
    [14,0,[0,0,27,6,0]],[15,0,[29,223,29,11,1]],[15,32,[34,223,34,11,1]]
  ]){
    tick(r=>{road(r,4,rising);r[0xc76]=speed;r[0xbac]=last;});
    assert.deepEqual(airborne(),expected,'takeoff '+[speed,last]);
    assert.equal(r[0xb67],expected[4],'takeoff counter');
  }
  function fly(r,z,fraction,speed,gravity){
    r[0xc7e]=1;
    r[0xc29]=z;
    r[0xc2d]=fraction;
    r[0xc76]=speed;
    r[0x1f41]=gravity;
  }
  // The landing window on a raised floor spans 1 through 16 below it.
  // Include a one-bit fractional borrow, a carry, and a saturated descent.
  for(const [z,frac,vz,g,expected] of [
    [7,0,0,4,[7,0,7,-4,1]], [8,0,0,4,[8,0,24,-4,0]],
    [24,31,-1,9,[23,255,24,-10,0]], [24,32,-1,9,[24,0,24,-10,1]],
    [23,255,1,4,[24,31,24,-3,1]], [30,0,-31,8,[26,32,26,-32,1]],
    [116,248,31,1,[120,216,120,30,1]]
  ]){
    tick(r=>{road(r,21,[3]);fly(r,z,frac,vz,g);});
    assert.deepEqual(airborne(),expected,'airborne '+[z,frac,vz,g]);
  }
  const flight=tick(r=>fly(r,8,128,13,4),true);
  assert.deepEqual(airborne(),[10,32,10,9,1],'climb');
  for(let t=2;t<=31;t++){
    step(4,idle,true);
    if(t===10)assert.deepEqual(airborne(),[12,0,12,-3,1],'apex');
    if(t===28)assert.deepEqual(airborne(),[2,64,2,-27,1],'descent');
  }
  assert.deepEqual(airborne(),[254,224,0,-31,0],'touchdown');
  return {slope,launch,flight};
}
