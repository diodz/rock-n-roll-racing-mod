import assert from 'node:assert/strict';

// Leave the four-car grid intact but release the two extra controllers.
// Fork before the input pass so step compares the whole state and stereo PCM
// after each decision, including the effects of the selected controls.
export function botCases(stock,probe,step,drive){
  const r=stock.ram, idle=[0,0,0,0];
  function tick(setup,capture=false){
    for(const e of [stock,probe]){
      e.restore(drive);
      assert.ok(e.m._rnr_drivers(2,0,0));
      setup(e.ram);
    }
    const anchor=capture && Buffer.from(stock.save());
    step(2,idle,true);
    return anchor;
  }
  // P3 at the right edge of a straight. Values below are the resulting
  // control latches, independent of the subsequent vehicle response.
  function straight(r){
    r[0xc37]=4;
    r[0xcb3]=1;
    r[0xca9]=0;
    r[0xcdf]=100;
    r[0xce3]=120;
    r[0x4a]=20;
  }
  const pedals=()=>[r[0xa78],r[0xa70],r[0xa6c],r[0xa7c],r[0xa80]];
  function steering(side,label){
    assert.deepEqual([r[0xa64],r[0xa68]],[Number(side===1),Number(side===-1)],label);
  }
  const pedal=tick(straight,true);
  assert.deepEqual(pedals(),[64,1,0,0,0],'P3 throttle');
  for(const [tile,limit] of [[4,64],[8,44],[11,44],[20,64]]){
    for(const speed of [limit-1,limit,limit+1]){
      tick(r=>{straight(r);r[0xc37]=tile;r[0x4a]=speed;});
      assert.deepEqual(pedals(),[limit,Number(speed<limit),Number(speed>=limit),0,0],
        'speed limit '+[tile,speed]);
    }
  }
  // Reverse recovery has separate coast and throttle timers. Include a
  // return to forward travel both before and during the throttle interval.
  for(const [speed,coast,gas,expected] of [
    [-1,0,0,[64,0,0,89,0]],[-1,2,0,[64,0,0,1,0]],[-1,1,0,[64,1,0,0,29]],
    [-1,0,30,[64,1,0,0,29]],[-1,0,1,[64,1,0,0,0]],
    [64,2,0,[64,0,1,0,0]],[64,0,2,[64,1,0,0,0]]
  ]){
    tick(r=>{straight(r);r[0x4a]=speed;r[0xa7c]=coast;r[0xa80]=gas;});
    assert.deepEqual(pedals(),expected,'recovery '+[speed,coast,gas]);
  }
  tick(r=>{
    r[0xee1]=0;
    r[0xa64]=r[0xa68]=r[0xa70]=r[0xa6c]=1;
  });
  steering(0,'destroyed bot');
  assert.deepEqual([r[0xa70],r[0xa6c]],[0,0],'clear stale pedals');

  const turn=tick(r=>{straight(r);r[0xce3]=112;},true);
  steering(1,'outer edge');
  for(const [v,side] of [[79,-1],[80,0],[111,0],[112,1]]){
    for(const speed of [20,-1]){
      tick(r=>{straight(r);r[0xce3]=v;r[0x4a]=speed;});
      steering(speed<0?-side:side,'straight '+[v,speed]);
    }
  }
  for(const [tile,side] of [[4,0],[8,1],[10,-1],[20,0]]){
    for(const u of [79,80]){
      tick(r=>{straight(r);r[0xcdf]=u;r[0xce3]=100;r[0xd35]=tile;});
      steering(u===79?side:0,'look ahead '+[u,tile]);
    }
  }
  // At the bend's distance threshold, signed steering errors produce
  // opposite turns. The sentinel error depends on the bend orientation.
  for(const tile of [8,9,10,11,12,16]){
    for(const [error,side,latch] of [[1,1,0],[-1,-1,0],[2,1,1],[-3,-1,1],
      [128,[8,9,12].includes(tile)?-1:1,1]]){
      for(const distance of [24,25]){
        tick(r=>{
          straight(r);
          r[0xc37]=tile;
          r[0xca9]=128;
          r[0xcaf]=0;
          r[0xa59]=error;
          r[0xcf0]=distance;
        });
        const label='bend '+[tile,error,distance];
        steering(distance===24?0:side,label);
        assert.equal(r[0xa84],latch,label+' latch');
      }
    }
  }
  for(let tile=12;tile<=19;tile++)for(const exit of [20,21]){
    tick(r=>{
      straight(r);
      r[0xc37]=tile;
      r[0xca9]=1;
      r[0xcaf]=2;
      r[0xcb3]=12;
      r[0xa99+12]=exit;
    });
    const label='junction '+[tile,exit];
    steering(exit===21?0:[1,-1,-1,1][tile%4],label);
    assert.equal(r[0xa78],exit===20?44:64,label+' limit');
  }

  // Stock RNG states recorded after one and two draws. Pin the full ten
  // bytes so even an unused extra draw fails the test on the same tick.
  const randomStates={
    0:['a100dda7284ca7284c49'],
    1:['a101dda7294ca7294c49','a7294c492b29492b29f1'],
    2:['a102dda72a4ca72a4c49'],
    3:['a103dda72b4ca72b4c49','a72b4c492f29492f29f1'],
    7:['a107dda72f4ca72f4c49'],
    8:['a108dda7304ca7304c49','a7304c493929493929f1']
  };
  function decision(setup,seed,draws,expected,label,capture=false){
    const before=Buffer.from('05286fa11cdda11cdda6','hex');
    before[4]=seed;
    const anchor=tick(r=>{
      setup(r);
      r.set(before,0x1f45);
    },capture);
    const after=draws?randomStates[seed][draws-1]:before.toString('hex');
    assert.equal(r.subarray(0x1f45,0x1f4f).toString('hex'),after,label+' draw sequence');
    assert.deepEqual([r[0xeb7],r[0xebb],r[0xecb]],expected,label+' actions');
    return anchor;
  }
  function adjacent(r){
    r[0xc35]=r[0xc37]=4;
    r[0xcb1]=r[0xcb3]=r[0xca9]=58;
    r[0xa4f]=r[0xa51]=0;
    r[0xce1]=r[0xce3]=r[0xcdd]=r[0xcdf]=100;
  }
  const none=[0,0,0], first=[1,0,0], second=[0,2,0], fast=[0,0,1];
  const rival=decision(adjacent,0,1,second,'adjacent P1',true);
  for(const [at,value] of [[0xe27,0],[0xee1,0],[0xef1,0],[0xedf,0],
    [0xc37,21],[0xc35,21],[0xc35,8],[0xc35,19],[0xa4f,8],[0xa4f,23]]){
    decision(r=>{adjacent(r);r[at]=value;},0,0,none,'excluded rival '+[at,value]);
  }
  for(const offset of [-12,-11,9,10]){
    const near=offset===-11 || offset===9;
    decision(r=>{adjacent(r);r[0xcdd]+=offset;},0,near?1:0,near?second:none,'gap '+offset);
  }
  for(const [next,target,action] of [[58,50,first],[58,57,none],[58,66,second],
    [57,57,second],[57,59,first],[57,66,none]]){
    decision(r=>{adjacent(r);r[0xca9]=next;r[0xcb1]=target;},0,action===none?0:1,
      action,'neighbor '+[next,target]);
  }
  decision(r=>{adjacent(r);r[0xa4f]=r[0xa51]=8;},0,1,first,'reverse orientation');
  decision(adjacent,1,1,none,'failed roll');
  for(let heading=0;heading<32;heading++){
    decision(r=>{adjacent(r);r[0xce1]--;r[0xc7c]=heading;},0,1,
      heading%8===4?first:none,'heading '+heading);
  }
  decision(r=>{adjacent(r);r[0xce1]--;r[0xc4d]=1;},0,1,none,'protected rival');
  decision(r=>{adjacent(r);r[0xce1]--;},1,2,none,'fallback roll');
  // P1 misses the roll, P2 gets the next draw and changes the result.
  decision(r=>{
    adjacent(r);
    r[0xc36]=4;
    r[0xcb2]=58;
    r[0xce2]=99;
    r[0xcde]=100;
    r[0xa50]=0;
  },8,2,first,'ordered rivals');

  function boostLane(r){
    r[0xe3d]=0;
    r[0xeab]=1;
    r[0xc37]=4;
    r[0xca9]=59;
  }
  const boost=decision(boostLane,3,1,fast,'clear lane',true);
  assert.equal(r[0xeab],0,'boost charge consumed');
  for(const seed of [0,1,2,7]){
    decision(boostLane,seed,1,seed===7?fast:none,'boost roll '+seed);
    assert.equal(r[0xeab],seed===7?0:1,'boost charge');
  }
  for(const [at,value] of [[0xe27,0],[0xe3d,1],[0xeab,0]]){
    decision(r=>{boostLane(r);r[at]=value;},3,0,none,'boost eligibility '+at);
  }
  // Both upcoming cells must be clear before the engine draws a number.
  for(const at of [0xc37,0x1b00+59*16,0x1b00+60*16]){
    for(const tile of [7,8,19,20,21,22,23]){
      const clear=tile<8 || (tile>=20 && tile!==23);
      decision(r=>{boostLane(r);r[at]=tile;},3,clear?1:0,clear?fast:none,'lane '+[at,tile]);
    }
  }
  decision(r=>{adjacent(r);boostLane(r);},3,2,fast,'boost before rival');
  return {pedal,rival,boost,turn};
}
