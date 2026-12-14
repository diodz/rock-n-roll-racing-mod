import assert from 'node:assert/strict';
import test from 'node:test';
import {createLighting,lightFlags} from '../web/race-light.js';

test('race light options select the native flags for the current camera',()=>{
  assert.equal(lightFlags({effects:'off',reducedFlash:true}),0);
  assert.equal(lightFlags({effects:'medium'}),1);
  assert.equal(lightFlags({effects:'high',performance:'speed'}),3);
  assert.equal(lightFlags({effects:'high',reducedMotion:true,reducedFlash:true}),29);
  assert.equal(lightFlags({effects:'low'}),3);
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
