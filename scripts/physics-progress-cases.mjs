import assert from 'node:assert/strict';

// Fork before the drive pass. Only the inputs to a case are staged.
// Every progress change, rank and podium store runs on the race timeline.
export function progressCases(stock,probe,step,drive){
  const r=stock.ram, idle=[0,0,0,0];
  const four=addr=>Array.from(r.subarray(addr,addr+4));
  const progress=()=>[r[0xc39],r[0xc41],r[0xc45],r[0xef1]];
  const anchors={};
  function setup(change,seats=2){
    for(const e of [stock,probe]){
      e.restore(drive);
      assert.ok(e.m._rnr_drivers(seats,0,0));
      change(e.ram);
    }
    assert.equal(r[0x355],28);
  }
  function tick(seats=2,anchor){
    if(anchor){
      assert.equal(seats,2);
      for(const e of [stock,probe])assert.ok(e.m._rnr_drivers(2,0,0));
      anchors[anchor]=Buffer.from(stock.save());
    }
    step(seats,idle,true);
  }

  // Cell 58 can match the current marker, skip one, or miss both. The
  // second drive pass while still in the cell must not award it again.
  setup(r=>{r[0xdb5]=58;});
  tick(2,'gate');
  assert.deepEqual(progress(),[1,1,0,4]);
  for(let i=0;i<3;i++)tick();
  assert.deepEqual(progress(),[1,1,1,4],'duplicate checkpoint credit');
  for(const [cursor,marker,expected] of [
    [0,1,[2,2,0,4]], [0,2,[0,0,55,4]], [2,2,[3,1,0,4]]
  ]){
    setup(r=>{r[0xc39]=cursor;r[0xdb5+marker]=58;});
    tick();
    assert.deepEqual(progress(),expected,'checkpoint '+[cursor,marker]);
    if(expected[1])assert.equal(r[0xc3d],expected[0]-2,'reverse checkpoint');
  }
  for(const [addr,value] of [[0xedf,0],[0xc82,1],[0xef1,0]]){
    setup(r=>{r[0xdb5]=58;r[addr]=value;});
    tick();
    assert.deepEqual(progress().slice(0,3),[0,0,54],'inactive car '+addr);
  }
  for(const [time,expected] of [[0,1],[126,127],[127,128],[128,128],[255,255]]){
    setup(r=>{r[0xc45]=time;});
    tick();
    assert.equal(r[0xc45],expected,'checkpoint timer '+time);
  }
  // A terminator in either lookup arms the line. Hold the previous
  // tile off the line to distinguish this from actual lap credit.
  for(const [cursor,marker] of [[0,0],[0,1],[14,15],[15,15]]){
    setup(r=>{r[0xc39]=cursor;r[0xdb5+marker]=255;r[0xc35]=4;});
    tick();
    assert.deepEqual(progress(),[15,0,55,4],'sentinel '+[cursor,marker]);
  }
  // A reverse marker decrements independently of forward progress.
  // Marker zero wraps to the last real entry of this shortened course.
  for(const [marker,timer,next,warning] of [[2,0,1,200],[0,0,11,200],[2,5,1,4]]){
    setup(r=>{
      r[0xc39]=5;r[0xc3d]=marker;r[0xdb5+marker]=58;
      r[0xdb5+12]=255;r[0x220]=timer;
    });
    tick(2,marker===2 && !timer?'reverse':undefined);
    assert.deepEqual(progress(),[5,0,55,4]);
    assert.deepEqual([r[0xc3d],r[0x220]],[next,warning],'wrong way '+[marker,timer]);
  }

  // The line test uses the incoming tile and freshly projected position.
  // Moving world X increases U and decreases V by the same amount.
  for(const [tile,axis,low,high] of [[21,0xcdd,79,135],[22,0xce1,41,97]]){
    for(const pos of [low-1,low,high-1,high]){
      setup(r=>{
        r[0xc39]=15;r[0xc35]=tile;
        r.writeInt16LE(r.readInt16LE(0xdd)+(pos-r[axis])*(tile===21?1:-1),0xdd);
      });
      tick();
      assert.equal(r[axis],pos);
      const hit=pos>=low && pos<high;
      assert.deepEqual(progress(),hit?[0,1,0,3]:[15,0,55,4],'line '+[tile,pos]);
      assert.equal(r[0xc05],Number(!hit),'line latch');
    }
  }
  for(const [laps,name] of [[4,'line'],[2,'lap']]){
    setup(r=>{r[0xc39]=15;r[0xef1]=laps;});
    tick(2,name);
    assert.deepEqual(progress(),[0,1,0,laps-1],name);
    for(let i=0;i<3;i++)tick();
    assert.deepEqual(progress(),[0,1,1,laps-1],'duplicate lap credit');
    assert.deepEqual([r[0xefd],r[0xb8e]],[8,0],'premature finish');
  }

  // The live table is rebuilt on the third tick. Equal progress and
  // checkpoint time share a rank, leaving the next place empty.
  for(const [gates,elapsed,ranks,counts,name] of [
    [[4,7,8,0],[1,1,1,1],[2,1,0,3],[1,1,1,1],'liveRank'],
    [[4,4,3,3],[55,4,0,0],[0,1,2,2],[1,1,2,0]],
    [[4,4,4,4],[2,3,2,2],[1,0,1,1],[1,3,0,0]],
    [[4,4,4,4],[3,3,3,3],[0,0,0,0],[4,0,0,0]],
    [[4,4,4,4],[127,128,129,255],[2,2,1,0],[1,1,2,0]],
    [[255,128,127,126],[0,0,0,0],[0,1,2,3],[1,1,1,1]]
  ]){
    setup(r=>{r.set(gates,0xc41);r.set(elapsed,0xc45);r.set([3,2,1,0],0xc4d);});
    tick();tick();tick(2,name);
    assert.deepEqual(four(0xc49),[3,2,1,0],'previous places');
    assert.deepEqual(four(0xc4d),ranks,'live places '+[gates,elapsed]);
    assert.deepEqual(four(0xc51),counts,'tied places');
  }

  function finish(r,n){
    r.set([15,15,11,13],0xc39);
    r.set([1,1,2,3],0xef1);
    r.set([59,59,43,24],0xc41);
    r.set([20,20,4,56],0xc45);
    for(let i=2;i<n;i++){r[0xc39+i]=15;r[0xef1+i]=1;}
  }
  // Keep P1 as the sole finisher. Zero ports uses the first group mask,
  // which becomes available one finish pass after the solo check.
  for(const [ports,first,second] of [[0,0,1],[1,1,1],[2,0,0]]){
    setup(r=>{r[0xbff]=ports;r[0xc39]=15;r[0xef1]=1;});
    tick();tick();
    assert.deepEqual([r[0xbfe],r[0xbed]],[first,1],'first finish pass, ports '+ports);
    tick();tick();tick();
    assert.deepEqual([r[0xbfe],r[0xbed]],[second,1],'second finish pass, ports '+ports);
  }
  // All earlier human seats have crossed. The final human still racing
  // prevents the countdown, including when P3 or P4 takes a bot's seat.
  for(const seats of [2,3,4]){
    setup(r=>{
      finish(r,seats-1);
      if(seats===2)r[0xef2]=2;
    },seats);
    tick(seats);tick(seats);
    assert.deepEqual([r[0xbfe],r[0xbed]],[0,(1<<(seats-1))-1],'waiting for P'+seats);
  }
  // Simultaneous crossings take places in slot order. A third player
  // already placed first checks that the inverse table differs from the
  // rank table. Two unplaced bots use their current lap's cursor to sort.
  for(const [seats,variant,places,inverse] of [
    [2,'leaders',[0,1,3,2],[0,1,3,2]],
    [2,'tied bots',[0,1,2,3],[0,1,2,3]],
    [3,'prior winner',[1,2,0,3],[2,0,1,3]],
    [4,'all finish',[0,1,2,3],[0,1,2,3]]
  ]){
    const leaders=variant==='leaders';
    setup(r=>{
      finish(r,seats);
      if(variant==='tied bots')r[0xc3b]=r[0xc3c]=12;
      if(variant==='prior winner'){
        r[0xef3]=0;r[0xc3b]=11;r[0xeff]=0;r[0xb8e]=1;
      }
    },seats);
    tick(seats,leaders?'finishRank':undefined);
    const assigned=places.map((p,i)=>i<seats?p:8);
    assert.deepEqual(four(0xefd),assigned,variant+' finish order');
    assert.equal(r[0xb8e],seats);
    tick(seats,leaders?'waitFinish':undefined);
    assert.deepEqual([r[0xbfe],r[0xbed],r[0xbee]],[1,(1<<seats)-1,15],variant+' countdown');
    tick(seats);
    if(leaders){
      assert.deepEqual(four(0xc4d),[0,0,2,3]);
      assert.deepEqual(four(0xc51),[2,0,1,1]);
    }
    for(let t=4;t<=176;t++){
      const name=t===8?'delay':t===65?'podium':undefined;
      tick(seats,leaders?name:undefined);
      if(t===7 || t===8)assert.equal(r[0xbee],t===7?15:14,variant+' delay');
      if(t===64)assert.deepEqual(four(0xefd),assigned,variant+' duplicate credit');
      if(t===65){
        assert.deepEqual(four(0xc39),places,variant+' podium');
        assert.deepEqual(four(0xefd),inverse,variant+' inverse');
      }
    }
    assert.deepEqual([r[0x328],r[0x355],r[0x356]],[3,18,6],variant+' results screen');
    assert.deepEqual(four(0xc39),places,variant+' final places');
  }
  // Retire both drivers through the pause menu. The first to retire
  // takes fourth and the second takes third. Neither earns a finish.
  for(const e of [stock,probe])e.restore(drive);
  for(let t=0;t<500;t++){
    const pads=[0,0,0,0], age=t%130;
    if(t<260)pads[Math.floor(t/130)]=age===0 || age===70?4096:age===39?256:0;
    if(t===71)anchors.retire=Buffer.from(stock.save());
    step(2,pads,true);
    if(t===71 || t===201){
      const count=t===71?1:2;
      assert.deepEqual(four(0xefd),count===1?[3,8,8,8]:[3,2,8,8],'retirement order');
      assert.equal(r[0xe1e],count+1);
      assert.equal(r[0xb8e],0,'retirement counted as crossing');
    }
  }
  assert.deepEqual([r[0x328],r[0x355],r[0x356]],[3,18,6],'retirement results');
  assert.deepEqual(four(0xc39),[3,2,0,1],'retirements preserved during podium fill');
  assert.deepEqual(four(0xefd),[2,3,1,0],'retirement inverse');
  return anchors;
}
