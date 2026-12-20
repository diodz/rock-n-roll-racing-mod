import assert from 'node:assert/strict';
import test from 'node:test';
import {crc32} from 'node:zlib';
import {modelColors,modelMaster,renderModel} from '../web/bodywork.js';
import {modelDraws} from '../web/coachwork.js';
import {modelNames,designs} from '../web/motorsport.js';

const names=[...modelNames,...designs.slice(0,3).map(d=>d.name)];
const ramp=Uint32Array.of(0xffffffff,0xffaaaaaa,0xff666666,0xff333333,0xff111111);
for(const [model,name] of names.entries()){
  test(name+' stays in frame through all 32 headings and nine inclinations',()=>{
    for(let heading=0;heading<32;heading++){
      const poses=new Set();
      for(let pitch=-4;pitch<=4;pitch++){
        const {pixels,width,height}=renderModel(model,heading,pitch);
        assert.equal(width,288);
        assert.equal(height,288);
        let count=0,paint=0;
        for(let i=0;i<pixels.length;i++){
          if(!pixels[i])continue;
          count++;
          if(pixels[i]<=5)paint++;
          if(pixels[i]>15)assert.fail('Invalid paint or trim');
          if(i<width||i>=pixels.length-width||i%width===0||i%width===width-1)
            assert.fail('Clipped at heading '+heading+', pitch '+pitch);
        }
        assert.ok(count>5000 && paint>10,'Recognizable body and paint at '+heading+', '+pitch);
        poses.add(crc32(pixels));
      }
      assert.equal(poses.size,9);
    }
  });
}
test('individual silhouettes, dealer portraits, recoloring and pose reuse',()=>{
  assert.equal(new Set(names.map((_,i)=>crc32(renderModel(i,24).pixels))).size,8);
  for(let model=0;model<5;model++){
    const options={model,colors:ramp,heading:-1,pitch:0};
    const {pixels,width,height}=modelMaster(options);
    assert.equal(width,1344);
    assert.equal(height,720);
    assert.ok(pixels.includes(ramp[2]));
    const a=modelMaster({...options,heading:27});
    const b=modelMaster({...options,heading:27,colors:ramp.map(c=>c^0x77)});
    assert.notEqual(crc32(a.pixels),crc32(b.pixels));
    assert.equal(crc32(a.pixels),crc32(modelMaster({...options,heading:27}).pixels));
  }
  const paints=Array.from({length:6},(_,i)=>modelColors(null,i)[2]);
  assert.equal(new Set(paints).size,6);
});
test('the model bridge borrows only the backdrop and tolerates previous engines',()=>{
  assert.equal(modelDraws({}),undefined);
  const m={HEAPU8:new Uint8Array(512),_rnr_model_draws:()=>4,_rnr_model_background:()=>256};
  assert.equal(modelDraws(m),undefined);
  const words=new Int32Array(m.HEAPU8.buffer,4,53);
  words.set([1,2,-1,90,27,-3,8,0,1,...ramp]);
  const {draws,background}=modelDraws(m);
  words.fill(0);
  assert.equal(background,256);
  assert.deepEqual(draws,[{model:2,x:-1,y:90,heading:27,pitch:-3,paint:8,flags:0,pose:1,colors:ramp}]);
});
