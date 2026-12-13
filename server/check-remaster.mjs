// Reproduce a race using the local cartridge and an isolated browser. All
// snapshots and the synthetic magenta artwork are in memory for this run.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {makeServer} from './server.mjs';
import createRacer from '../web/build/rnr.js';

const {chromium}=createRequire(import.meta.url)('playwright');
const wasm=await readFile(new URL('../.local/build/rnr.wasm',import.meta.url));
const core=await createRacer({wasmBinary:wasm});
assert(core._rnr_boot());
const save=()=>{
  assert(core._rnr_save());
  return Buffer.from(core.FS.readFile('/race.scsnap')).toString('base64');
};
let select,grid;
for(let f=1;f<=5000;f++){
  const t=f&~1;
  const a=t===1200?0x1000:t===1450?0x400:[1350,1500,1650,2040,2900,4280].includes(t)?0x8000:0;
  assert(core._rnr_step(a,[2600,3500,4670].includes(t)?0x8000:0));
  core._rnr_read_audio();
  if(f===1940)select=save();
  if(f===5000)grid=save();
}
assert.equal(core._rnr_render_count(),2);
const server=await makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1400,height:940}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(/Display disabled|INVALID_|GL_INVALID/.test(m.text()))errors.push(m.text());
  });
  // Capture an isolated worker reference only in this disposable test context.
  await page.addInitScript(()=>{
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args);
        window.worker=this;
        this.addEventListener('message',({data})=>{
          if(data.type==='frame' && (data.pixels || data.cameras))window.lastFrame=data;
        });
      }
    };
    localStorage.setItem('rnr.visuals.v1.host',JSON.stringify({mode:'remastered',scale:2,wide:true,effects:'off'}));
  });
  const hash='a'.repeat(64);
  const entries={};
  let sprite;
  await page.route('**/local/graphics**',async route=>{
    const path=new URL(route.request().url()).pathname;
    assert.equal(route.request().method(),'POST');
    if(path==='/local/graphics')return route.fulfill({json:{version:1,entries}});
    assert.equal(path,'/local/graphics/'+hash);
    return route.fulfill({contentType:'image/png',body:sprite});
  });
  const open=async()=>{
    await page.goto(url);
    await page.waitForSelector('#game:visible');
    await page.click('#pause');
    await page.waitForSelector('#resume:visible');
  };
  const restore=async(bytes,seats)=>{
    await page.evaluate(({bytes,seats})=>{
      window.lastFrame=null;
      worker.postMessage({type:'drivers',seats});
      worker.postMessage({type:'restore',bytes:Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)),circuit:0,speed:100});
    },{bytes,seats});
  };
  const race=async n=>{
    await restore(grid,n);
    await page.waitForFunction(n=>lastFrame?.views?.length===n && lastFrame.wide &&
      document.querySelectorAll('#stage .presentation:not([hidden])').length===n,n);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const result=await page.evaluate(()=>{
      const stages=[...document.querySelectorAll('#stage .presentation:not([hidden])')];
      const aspect=stages.map(c=>{const box=c.getBoundingClientRect();return [box.width/box.height,c.width,c.height,c.getContext('webgl2').getError()];});
      const base=document.getElementById('game'),video=base.rnrStreamSource();
      return {aspect,video:[video.width,video.height],base:base.width,frame:lastFrame.views[0].cars.map(c=>c.frame)};
    });
    for(const [ratio,w,h,error] of result.aspect){
      assert(Math.abs(ratio-16/9)<.015,'Incorrect display aspect '+ratio);
      assert.deepEqual([w,h,error],[683,448,0]);
    }
    assert.deepEqual(result.video,[683,448]);assert.equal(result.base,342);
    return result.frame;
  };
  await open();
  await restore(select,2);
  await page.waitForFunction(()=>lastFrame?.scene?.art.some(a=>a.id==='hero-0'));
  const ids=await race(2);
  for(const seats of [3,4])await race(seats);
  const lighting=await page.evaluate(()=>{
    const layer=document.querySelector('#stage .presentation:not([hidden])'),gl=layer.getContext('webgl2');
    function read(fx){
      const select=document.getElementById('graphics-effects');
      select.value=fx;select.dispatchEvent(new Event('change'));
      const rgba=new Uint8Array(layer.width*layer.height*4);
      gl.readPixels(0,0,layer.width,layer.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    const raw=read('off'),lit=read('high'),again=read('high');
    return [raw.some((b,i)=>b!==lit[i]),lit.every((b,i)=>b===again[i]),gl.getError()];
  });
  assert.deepEqual(lighting,[true,true,0]);
  console.log('PASS: high lighting changes real race pixels and is stationary when the frame is paused.');
  if(process.env.RNR_QA_SHOT){
    await page.locator('#stage').screenshot({path:process.env.RNR_QA_SHOT,style:'#resume{visibility:hidden}'});
  }
  await page.evaluate(()=>localStorage.removeItem('rnr.visuals.v1.host'));
  console.log('PASS: real menu, race, two to four separate 16:9 GPU views and per-driver stream size.');
  sprite=Buffer.from(await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=96;
    const ctx=c.getContext('2d');ctx.fillStyle='#ff00fb';ctx.fillRect(0,0,96,96);
    return c.toDataURL().split(',')[1];
  }),'base64');
  for(const frame of ids)entries['frame-'+String(frame).padStart(3,'0')]={width:48,height:48,images:{2:hash}};
  await open();
  await race(2);
  await page.waitForFunction(()=>{
    const canvas=document.querySelector('#stage .presentation:not([hidden])');
    const gl=canvas.getContext('webgl2'),out=new Uint8Array(canvas.width*canvas.height*4);
    gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,out);
    let magenta=0;
    for(let i=0;i<out.length;i+=4)if(out[i]===255 && out[i+1]===0 && out[i+2]===251)magenta++;
    return magenta>100;
  });
  const counts=await page.evaluate(()=>{
    const game=document.getElementById('game'),video=game.rnrStreamSource();
    const scratch=document.createElement('canvas');scratch.width=video.width;scratch.height=video.height;
    const ctx=scratch.getContext('2d');ctx.drawImage(video,0,0);
    function count(c){
      const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let total=0;
      for(let i=0;i<data.length;i+=4)if(data[i]===255 && data[i+1]===0 && data[i+2]===251)total++;
      return total;
    }
    return [count(game),count(scratch)];
  });
  assert.equal(counts[0],0);assert(counts[1]>100);
  assert.deepEqual(errors,[]);
  console.log('PASS: local and stream composites both include the test sprite. The source frame remains intact.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
}
