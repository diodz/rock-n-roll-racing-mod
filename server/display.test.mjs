import test from 'node:test';
import assert from 'node:assert/strict';
import {presenter} from '../web/display.js';

test('a hidden stream draws only the latest frame on demand, while idle seats release it',t=>{
  const previous=globalThis.ImageData;
  globalThis.ImageData=class {
    constructor(bytes,width,height) {
      assert.deepEqual([width,height],[1,1]);
      this.data=bytes;
    }
  };
  t.after(()=>{if(previous)globalThis.ImageData=previous;else delete globalThis.ImageData;});
  const draws=[];
  const source={hidden:true,style:{},width:1,height:1,getContext(kind){
    assert.equal(kind,'2d');
    return {putImageData:image=>draws.push(image.data[0])};
  }};
  const p=presenter(source);
  const frame=n=>({pixels:Uint8Array.of(n,0,0,255).buffer});
  p.paint({mode:'original'},frame(1));
  p.paint({mode:'remastered'},frame(2));
  assert.deepEqual(draws,[]);
  assert.equal(p.raw(),source);
  p.raw();
  assert.deepEqual(draws,[2]);
  p.paint({mode:'original'},frame(3));
  p.hide();
  p.raw();
  assert.deepEqual(draws,[2]);
  source.hidden=false;
  p.paint({mode:'original'},frame(4));
  assert.deepEqual(draws,[2,4]);
});
