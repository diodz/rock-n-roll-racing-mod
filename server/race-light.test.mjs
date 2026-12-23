import assert from 'node:assert/strict';
import test from 'node:test';
import {createLighting,createLightCommands,lightFlags} from '../web/race-light.js';

test('race light options select the native flags for the current camera',()=>{
  assert.equal(lightFlags({effects:'off',reducedFlash:true}),0);
  assert.equal(lightFlags({effects:'medium'}),1);
  assert.equal(lightFlags({effects:'high',performance:'speed'}),3);
  assert.equal(lightFlags({effects:'high',reducedMotion:true,reducedFlash:true}),29);
  assert.equal(lightFlags({effects:'low'}),3);
});

function scene(){
  return {width:160,height:120,planet:1,
    cars:[{car:0,heading:0,x:56,y:32,jump:12,clearance:0,hp:4}],
    light:new Float32Array([1,1,.98,5, 0,81.5,76,17.2,6.98,.26])};
}
const high={effects:'high'};
function groups(list){
  const rows=[];
  for(let i=4;i<list.length;i+=6)rows.push([...list.subarray(i,i+6)]);
  return rows;
}

test('the road receives both axles and the headlight pair at every heading',()=>{
  const compose=createLightCommands(),view=scene(),car=view.cars[0];
  const original=view.light.slice();
  for(let h=0;h<32;h++){
    car.heading=h;
    const [a,b,left,right,far]=groups(compose(view,high));
    assert.equal(a[0],14);
    assert.equal(b[0],14);
    assert.equal(left[0],right[0]);
    assert.ok(Math.abs(Math.hypot(a[1]-b[1],2*(a[2]-b[2]))-14)<.001);
    const angle=h*Math.PI/16;
    const forward=lamp=>(lamp[1]-80)*Math.cos(angle)-2*(lamp[2]-64)*Math.sin(angle);
    assert.ok(forward(left)>20 && forward(right)>20 && forward(far)>forward(left));
    assert.ok(Math.abs(forward(left)-forward(right))<.001);
  }
  car.heading=0;
  const grounded=groups(compose(view,high));
  car.jump=0;
  assert.deepEqual(groups(compose(view,high)),grounded,'bridge height is not airborne clearance');
  car.bodywork={pitch:4};
  assert.ok(groups(compose(view,high))[2][1]>grounded[2][1]);
  car.clearance=30;
  const airborne=groups(compose(view,high));
  assert.equal(airborne.length,2);
  assert.ok(airborne[0][2]>grounded[0][2]+30 && airborne[0][3]>grounded[0][3]);
  assert.ok(airborne[0][5]<grounded[0][5]);
  car.clearance=-1;
  assert.equal(compose(view,high).length,4,'no contact over a pit');
  car.clearance=0;
  car.hp=0;
  assert.equal(groups(compose(view,high)).length,2,'a wreck has no lamps');
  assert.deepEqual(view.light,original);
});

test('quality changes on pause rebuild just the requested lighting',()=>{
  const compose=createLightCommands(),view=scene();
  const first=compose(view,high).slice();
  assert.equal(groups(first).length,5);
  assert.equal(groups(compose(view,{effects:'medium'})).length,4);
  assert.equal(groups(compose(view,{effects:'low'})).length,1);
  assert.equal(groups(compose(view,{...high,performance:'speed'})).length,1);
  assert.deepEqual(compose(view,{...high,reducedMotion:true,reducedFlash:true}),first);
  view.light[3]=3;
  assert.equal(groups(compose(view,high)).length,1,'respect pending low worker frame');
  view.light[3]=5;
  assert.deepEqual(compose(view,high),first);
});

test('an overpass hides lamps, shadows and brake light without hiding unrelated particles',()=>{
  const compose=createLightCommands();
  for(const packed of [true,false]){
    const view={...scene(),packed};
    const map=view[packed?'tiles':'owners']=new Uint16Array(view.width*view.height);
    view.light=new Float32Array([...view.light,1,70,48,8,8,.4,4,30,28,1,1,.7]);
    assert.deepEqual(groups(compose(view,high)).map(([k])=>k),[4]);
    map[69*view.width+57]=packed?65534:1;
    assert.equal(groups(compose(view,high)).length,7);
  }
});

test('weapon light follows the winning sprite, clipped and mirrored in either layout',()=>{
  const compose=createLightCommands();
  for(const packed of [false,true]){
    const view={...scene(),packed,sprites:[{tile:74,x:-4,y:54,size:16,attr:193}]};
    const map=view[packed?'tiles':'effects']=new Uint16Array(view.width*view.height).fill(65535);
    if(packed)map[56*view.width+80]=65534;
    const plain=compose(view,high).slice();
    const at=62*view.width+4;
    map[at]=0xc000+(packed?1024:0)+7*128+87;
    const bolt=groups(compose(view,high)).at(-1);
    assert.deepEqual(bolt.slice(0,3),[18,4,62]);
    assert.deepEqual(compose(view,{...high,reducedFlash:true}),plain);
    map[at]++;
    assert.deepEqual(compose(view,high),plain,'other sprite occupies this location');
    map[at]=65534;
    assert.deepEqual(compose(view,high),plain,'covered by car');
    view.sprites[0].tile=251;
    const special=new Uint16Array(map.length).fill(65535);
    special[at]=112*128+40;
    assert.deepEqual(groups(compose(view,high,special)).at(-1).slice(0,4),[17,4,62,54]);
    assert.deepEqual(compose(view,high),plain,'no stale blast on the next view');
  }
});

test('the canvas consumes native lights and respects changed preferences before the next frame',t=>{
  const events=[];
  const context={
    setTransform(){},clearRect(){},beginPath(){},fill(){},
    createRadialGradient(...args){
      assert.deepEqual(args,[110,75,.1,110,75,24]);
      const colors=[];
      return {colors,addColorStop(at,color){colors.push([at,color]);}};
    },
    ellipse(...args){events.push([this.fillStyle,...args]);},
    fillRect(...args){events.push([this.fillStyle.colors??this.fillStyle,...args]);}
  };
  const canvas={getContext:()=>context};
  const old=globalThis.document;
  t.after(()=>{if(old===undefined)delete globalThis.document;else globalThis.document=old;});
  globalThis.document={createElement:()=>canvas};
  const paint=createLighting();
  const view={width:342,height:224,light:new Float32Array([
    1,1,.98,5,
    0,111.5,81,16,6.5,.32,
    3,110,75,24,24,.35,
    4,98.5,80,1,1,.87
  ])};
  const draw=options=>{
    events.length=0;
    return paint(view,{effects:'high',...options});
  };
  const fx=draw({});
  assert.equal(fx.canvas,canvas);
  assert.deepEqual(fx.tint,new Float32Array([1,1,.98]));
  assert.deepEqual([canvas.width,canvas.height],[684,448]);
  assert.deepEqual(events,[
    ['#070918',111.5,81,16,6.5,0,0,Math.PI*2],
    [[[0,'#ffc565'],[1,'#ffc56500']],86,51,48,48],
    ['#ffd989',98.5,80,1,1]
  ]);
  assert.equal(draw({}).unchanged,true);
  assert.equal(events.length,0);
  view.light[5]+=1;
  assert.ok(!draw({}).unchanged);
  assert.equal(events[0][1],112.5);
  draw({reducedFlash:true});
  assert.deepEqual(events.map(e=>e[0]),['#070918','#bc8860']);
  draw({reducedMotion:true});
  assert.deepEqual([canvas.width,canvas.height],[342,224]);
  assert.equal(events.length,2);
  draw({performance:'speed'});
  assert.equal(events.length,1);
  assert.equal(draw({effects:'off'}),undefined);
  assert.equal(events.length,0);
  assert.equal(paint({},{effects:'medium'}),undefined);
});
