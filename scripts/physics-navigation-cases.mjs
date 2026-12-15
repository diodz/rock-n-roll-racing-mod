import assert from 'node:assert/strict';

// Fork from the last frame before the controller pass. P3 and P4 still
// have a real driver, vehicle and route when the extra pads are released.
export function navigationCases(stock,probe,step,drive,nav,bots,rivals){
  const r=stock.ram, idle=[0,0,0,0];
  function test(setup){
    for(const e of [stock,probe]){
      e.restore(drive);
      assert.ok(e.m._rnr_drivers(2,0,0));
      setup(e.ram);
    }
    const anchor=Buffer.from(stock.save());
    step(2,idle,true);
    return anchor;
  }
  let heading,crossing;
  // The turn uses the previous tile, while lookahead uses the tile just
  // sampled by the elevation pass. Exercise both at the same position.
  for(const [next,want] of [[57,12],[59,28],[50,4],[66,20]]){
    const before=test(r=>{r[0xa99+58]=next;r[0xa51]=15;});
    assert.deepEqual([r[0xa51],r[0xca9],r[0xcaf]],[want,next,128],'route to '+next);
    heading??=before;
  }
  for(const [tile,timer,remaining] of [[20,0,0],[20,1,0],[4,1,0],[21,4,3],[21,255,254]]){
    test(r=>{r[0xc37]=tile;r[0xa51]=15;r[0xa5d]=timer;});
    assert.deepEqual([r[0xa51],r[0xa5d]],[15,remaining],'hold heading '+[tile,timer]);
  }
  for(const [current,previous,next] of [[58,59,57],[58,57,59],[58,50,66],[59,60,57],[57,56,59]]){
    const before=test(r=>{
      r[0x1b00+58*16]=20;
      r[0xcb3]=current;
      r[0xcb7]=previous;
    });
    assert.deepEqual([r[0xcb7],r[0xcb3],r[0xca9],r[0xcaf]],
      [current===58?previous:current,58,next,128],'crossing '+[current,previous]);
    crossing??=before;
  }

  // Change the seat count on actual dispatch ticks. The extra cars keep
  // tracking the course but do not receive bot actions under human control.
  for(const e of [stock,probe])e.restore(drive);
  const trace=[];
  for(const seats of [4,2,3,4,3,2,4]){
    assert.equal(r[0x355],28);
    const n=nav.slice(),b=bots.slice(),p=rivals.slice();
    for(let t=0;t<3;t++){
      const {state,pcm}=step(seats,idle,false);
      trace.push({seats,state:Buffer.from(state),pcm:Buffer.from(pcm)});
    }
    for(let i=0;i<4;i++){
      assert.equal(nav[i]-n[i],1,'one input pass per driver');
      assert.equal(nav[4+i]-n[4+i],Number(i>=seats),'ownership P'+(i+1));
      assert.equal(r[0xa6e+i],Number(i>=seats),'pedal P'+(i+1));
    }
    assert.equal(nav[11]-n[11],2,'both opponent slots retain their routes');
    assert.equal(bots[0]-b[0],4-seats,'automatic controls');
    assert.equal(rivals[0]-p[0],12,'all ordered pairs');
    assert.equal(rivals[1]-p[1],3*seats,'human actors skipped');
    assert.equal(rivals[8]-p[8],4-seats,'automatic boost checks');
  }
  // Predict that everyone stayed on their controllers, then correct the
  // seat changes. Compare all intermediate slots including stochastic state.
  probe.restore(drive);
  for(const _ of trace)probe.step(4,idle,true);
  assert.ok(!probe.save().equals(trace.at(-1).state),'Expected a different seat prediction');
  for(const e of [stock,probe])e.restore(drive);
  for(const expected of trace){
    const {state,pcm}=step(expected.seats,idle,true);
    assert.ok(state.equals(expected.state) && pcm.equals(expected.pcm),'Seat correction');
  }
  return {heading,crossing,replayed:trace.length};
}
