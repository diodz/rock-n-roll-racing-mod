// Real local build, disposable settings, empty private graphics folder. No
// tunnel, existing browser profile, save slot or editor project is needed.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeServer} from './server.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const graphicsRoot=await mkdtemp(join(tmpdir(),'rnr-display-'));
const server=await makeServer({graphicsRoot});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||undefined});
  const page=await browser.newPage({serviceWorkers:'block'});
  const errors=[], requests=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.on('request',req=>{
    const {origin,pathname}=new URL(req.url());
    if(origin!==url) errors.push('Unexpected origin');
    if(pathname.startsWith('/local/graphics')) requests.push([req.method(),pathname]);
  });
  const field=k=>page.locator('#graphics-'+k);
  const select=(k,v)=>field(k).selectOption(String(v));
  const status=()=>page.locator('.display-status').textContent();
  const open=async()=>{
    await page.click('#garage');
    await page.click('#visuals summary');
  };
  const close=()=>page.click('#settings form button:last-child');
  const ready=async()=>{
    await page.waitForSelector('#game:visible');
    // Detect colored pixels in the game itself, not a loaded but blank overlay.
    await page.waitForFunction(()=>{
      const game=document.getElementById('game');
      const pixels=game.getContext('2d').getImageData(0,0,256,224).data;
      return pixels.some((v,i)=>i%4!==3 && v>90);
    });
  };
  const raw=async()=>{
    assert(await page.evaluate(()=>{
      const c=document.getElementById('game');
      return !c.hidden && getComputedStyle(c).opacity==='1' &&
        !document.querySelector('.presentation:not([hidden])');
    }),'Original game canvas should be visible');
  };
  async function rendered(scale,hd=false) {
    const result=await page.evaluate(()=>{
      const c=document.getElementById('game');
      const layer=document.querySelector('.presentation:not([hidden])');
      if(!layer) throw Error(document.querySelector('.display-status').textContent);
      const gl=layer.getContext('webgl2');
      const program=gl.getParameter(gl.CURRENT_PROGRAM);
      if(!program || !gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error('Unlinked program');
      window.programs??=[];
      if(!window.programs.includes(program)) window.programs.push(program);
      const a=c.getBoundingClientRect(), b=layer.getBoundingClientRect();
      const pixels=new Uint8Array(layer.width*layer.height*4);
      gl.readPixels(0,0,layer.width,layer.height,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
      return {
        program:window.programs.indexOf(program),error:gl.getError(),
        colored:pixels.some((v,i)=>i%4!==3 && v>90),
        aligned:['x','y','width','height'].every(k=>Math.abs(a[k]-b[k])<1),
        raw:[c.width,c.height,c.dataset.aspect,c.dataset.hd,getComputedStyle(c).opacity],
        size:[layer.width,layer.height]
      };
    });
    assert.equal(result.error,0);
    assert(result.colored,'GPU output must contain game pixels');
    assert(result.aligned,'Presentation must cover the original game rectangle');
    assert.deepEqual(result.raw,[256,224,'classic',hd?'1':'0','0']);
    assert.deepEqual(result.size,[256*scale,224*scale]);
    return result.program;
  }

  await page.goto(url);
  await ready();
  await raw();
  await open();
  assert.equal(await field('mode').inputValue(),'original');
  assert(await field('scale').isDisabled());
  assert.deepEqual(requests,[]);
  await select('mode','enhanced');
  assert(await field('effects').isDisabled());
  await select('performance','quality');
  await select('scale',4);
  const enhanced=await rendered(4);
  await select('scale',6);
  assert.equal(await rendered(6),enhanced);
  await select('performance','speed');
  assert.equal(await rendered(2),enhanced);
  // Verify the whole image and its orientation with both filters off. WebGL
  // reads from the bottom row whereas the game canvas starts at the top.
  await select('smooth',0);
  await select('sharp',0);
  const comparePixels=()=>page.evaluate(()=>{
    const game=document.getElementById('game');
    const gl=document.querySelector('.presentation').getContext('webgl2');
    const source=game.getContext('2d').getImageData(0,0,256,224).data;
    const output=new Uint8Array(512*448*4);
    gl.readPixels(0,0,512,448,gl.RGBA,gl.UNSIGNED_BYTE,output);
    let changed=0;
    for(let y=0;y<448;y++) for(let x=0;x<512;x++) {
      const a=((y>>1)*256+(x>>1))*4,b=((447-y)*512+x)*4;
      for(let i=0;i<3;i++) if(Math.abs(source[a+i]-output[b+i])>1) changed++;
    }
    return changed;
  });
  assert.equal(await comparePixels(),0,'Nearest-neighbor pass must preserve all game pixels');
  await select('crt',2);
  assert(await comparePixels()>500,'CRT should affect bright pixels');
  await select('crt',0);
  await select('smooth',1);
  await select('sharp',1);
  assert.deepEqual(requests,[]);
  console.log('PASS: Original, Enhanced, 4x and 6x scaling, 2x performance cap, pixel alignment and CRT.');

  await select('mode','remastered');
  const hd=await rendered(2,true);
  assert.notEqual(hd,enhanced,'Remastered must use its own linked shader');
  await select('effects','low');
  await field('reducedFlash').check();
  await field('reducedMotion').check();
  await field('wide').check();
  assert.equal(await rendered(2,true),hd);
  await select('mode','enhanced');
  assert.equal(await rendered(2),enhanced);
  await select('mode','remastered');
  assert.equal(await rendered(2,true),hd);
  assert.deepEqual(requests,[['POST','/local/graphics']]);
  console.log('PASS: separate cached shaders, widescreen preference keeps menus 4:3.');

  const compare=page.locator('#settings .compare');
  await compare.hover();
  await page.mouse.down();
  await raw();
  assert.equal(await compare.getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>{
    const game=document.getElementById('game');
    const stream=game.rnrStreamSource();
    return game.dataset.hd==='1' && stream!==game && stream.width===512 && stream.height===448;
  }),true,'Host comparison must leave the private guest picture enhanced');
  await page.mouse.up();
  assert.equal(await rendered(2,true),hd);
  await close();
  await page.keyboard.down('ShiftLeft');
  await raw();
  await page.keyboard.up('ShiftLeft');
  assert.equal(await rendered(2,true),hd);
  console.log('PASS: pointer and Shift comparison restore the chosen mode and preserve the guest source.');

  await page.reload();
  await ready();
  await open();
  assert.equal(await field('mode').inputValue(),'remastered');
  assert.equal(await field('scale').inputValue(),'6');
  assert.equal(await field('effects').inputValue(),'low');
  assert.equal(await field('performance').inputValue(),'speed');
  for(const opt of ['wide','reducedFlash','reducedMotion']) assert(await field(opt).isChecked());
  await rendered(2,true);
  console.log('PASS: settings survive a reload with the game running.');

  await page.evaluate(()=>{
    const gl=document.querySelector('.presentation').getContext('webgl2');
    window.loss=gl.getExtension('WEBGL_lose_context');
    window.loss.loseContext();
  });
  await page.waitForSelector('.presentation',{state:'hidden'});
  await raw();
  await select('smooth',2);
  assert.match(await status(),/GPU filter unavailable/i);
  await page.evaluate(()=>window.loss.restoreContext());
  await page.waitForSelector('.presentation:visible');
  await rendered(2,true);
  assert.doesNotMatch(await status(),/unavailable/i);
  console.log('PASS: context loss shows the source, context restoration rebuilds the live shader.');

  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext=function(type,...args){
      return type==='webgl2'?null:original.call(this,type,...args);
    };
  });
  await page.reload();
  await ready();
  await raw();
  await open();
  assert.match(await status(),/GPU filter unavailable/i);
  await select('mode','original');
  await raw();
  assert.doesNotMatch(await status(),/unavailable/i);
  assert.deepEqual(errors,[]);
  console.log('PASS: unavailable WebGL at boot leaves the real game visible and controls usable.');

  const decals=await page.evaluate(async()=>{
    const {decalArt}=await import('./decal-art.js');
    const seen=new Set();
    for(let planet=0;planet<6;planet++) for(let tile=1014;tile<=1023;tile++) {
      const c=decalArt(tile,planet);
      const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      if(c.width!==48 || c.height!==48 || !rgba.some((v,i)=>i%4===3 && !v) ||
          !rgba.some((v,i)=>i%4===3 && v===255)) throw Error('Invalid decal tile '+tile);
      if(!planet) seen.add(c.toDataURL());
    }
    return seen.size;
  });
  assert.equal(decals,10);
  console.log('PASS: ten distinct transparent decal halves at 6x for all six planets.');
  const detailed=await page.evaluate(async()=>{
    const {crashArt}=await import('./crash-art.js');
    const {surfaceArt,surfaces}=await import('./surface-art.js');
    const unique=new Set();
    for(let n=225;n<=229;n++){
      const c=crashArt(n);
      if(c.width!==288 || c.height!==288)throw Error('Invalid crash size');
      unique.add(c.toDataURL());
    }
    let count=0;
    for(const [planet,ids] of surfaces.entries())for(const id of ids){
      const c=surfaceArt(planet,id);
      if(c.width!==48||c.height!==48)throw Error('Invalid terrain size');
      const pixels=c.getContext('2d').getImageData(0,0,48,48).data;
      if(!pixels.some((v,i)=>i%4===3&&v!==0))throw Error('Missing terrain detail');
      count++;
    }
    return [unique.size,count];
  });
  assert.deepEqual(detailed,[5,24]);
  console.log('PASS: five crash frames and hand-drawn surface details for six planets.');
} finally {
  await browser?.close();
  await new Promise(resolve=>server.close(resolve));
  await rm(graphicsRoot,{recursive:true,force:true});
}
