// Legacy WRAM fixtures require the private recovery build. Use only a
// disposable profile and temporary artwork.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {makeServer} from './server.mjs';
import createRacer from '../web/build/rnr.js';

const {chromium}=createRequire(import.meta.url)('playwright');
const timing=process.argv.includes('--timing');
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
// Put each car on a pickup in a disposable copy of the first track.
// Replace just the last pair of tiles so the race includes a refill.
assert(core._rnr_drivers(4,0,0));
const advance=()=>{assert(core._rnr_step(0,0));core._rnr_read_audio();};
for(let i=0;i<130;i++)advance();
const ram=new DataView(core.HEAPU8.buffer,core._rnr_career_ram(),0x20000);
const word=p=>ram.getUint16(p,true),write=(p,v)=>ram.setUint16(p,v,true);
const cell=(x,y)=>0x189c0+word(0x15dc0+word(0x10000+192*y+2*(x>>2)))+2*(x&3);
for(const [i,[x,y]] of [[72,37],[307,40],[64,39],[76,42]].entries()){
  write(0xdd+3*i,4*x-238);write(0xef+3*i,8*y-352);
  ram.setUint8(0xedf+i,2);
}
write(cell(76,42),0x23fc);write(cell(77,42),0x23fd);
const beforePickup=save(), pickupFrame=core._rnr_frame()+1;
const notices=()=>[6,7,8,9].map(i=>core._rnr_event(i));
advance();
assert.deepEqual(notices(),[0x3fa,0x3fe,0x3fa,0x3fc]);
assert.equal(word(0xe06),0x3000);
assert.equal(ram.getUint8(0xee0),6);
assert.equal(core._rnr_event(2),1000);
for(let i=0;i<60;i++)advance();
assert.deepEqual(notices(),[0,0,0,0]);
const server=await makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,...(timing || process.env.CHROME_CHANNEL ?
    {channel:process.env.CHROME_CHANNEL||'chrome',args:['--enable-gpu']} :
    {args:['--enable-unsafe-swiftshader']})});
  const page=await browser.newPage({viewport:{width:1400,height:940}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(/Display disabled|Using canvas lighting|INVALID_|GL_INVALID/.test(m.text()))errors.push(m.text());
  });
  // Capture an isolated worker reference only in this disposable test context.
  await page.addInitScript(()=>{
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args);
        window.worker=this;
        this.addEventListener('message',({data})=>{
          if(data.type!=='frame')return;
          // Read lengths here, before the app transfers PCM to Web Audio.
          window.measure?.(data);
          if(data.pixels || data.cameras)window.lastFrame=data;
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
    await page.evaluate(encoded=>new Promise((resolve,reject)=>{
      const open=indexedDB.open('rnr-snes',1);
      open.onupgradeneeded=()=>open.result.createObjectStore('slots');
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>{
        const db=open.result,tx=db.transaction('slots','readwrite');
        tx.objectStore('slots').put({bytes:Uint8Array.from(atob(encoded),c=>c.charCodeAt(0)),
          seats:2,circuit:0,speed:100},'v1');
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>reject(tx.error);
      };
    }),select);
    await page.click('#garage');
    await page.click('#recover');
    await page.getByText('Older save loaded. Restart to return to the current game.',{exact:true}).waitFor();
    await page.click('#settings form button:last-child');
  };
  const restore=async(bytes,seats)=>{
    await page.evaluate(({bytes,seats})=>{
      window.lastFrame=null;
      worker.postMessage({type:'restore',seats,bytes:Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)),circuit:0,speed:100});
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
  await race(3);
  await page.click('#controls');
  const gas=page.locator('#autoGas .auto-gas');
  assert.equal(await gas.count(),3);
  assert.deepEqual(await gas.evaluateAll(bs=>bs.map(b=>b.ariaPressed)),['true','true','true']);
  await gas.nth(1).click();
  assert.deepEqual(await gas.evaluateAll(bs=>bs.map(b=>b.ariaPressed)),['true','false','true']);
  await gas.nth(1).click();
  await page.click('#help form button');
  if(timing) for(const count of [3,4]) {
    // Measure simulation and visible frames separately. The worker can still
    // run audio and input at full speed when a picture misses the refresh.
    if(count===4)await race(count);
    const result=await page.evaluate(async count=>{
      const effects=document.getElementById('graphics-effects');
      effects.value='medium';effects.dispatchEvent(new Event('change'));
      const sleep=ms=>new Promise(done=>setTimeout(done,ms));
      const positions=Array.from({length:count},()=>new Set());
      let samples=0,frames=0,painted=0,copies=0,lightPasses=0;
      const observe=data=>{
        frames++;
        samples+=data.audio.byteLength/4;
        data.views?.forEach(({left,top},i)=>positions[i].add(left+','+top));
      };
      const game=document.getElementById('game').getContext('2d');
      const put=game.putImageData;
      game.putImageData=function(...args){copies++;return put.apply(this,args);};
      const gl=document.querySelector('#stage .presentation:not([hidden])').getContext('webgl2');
      const draw=gl.drawArrays,instances=gl.drawArraysInstanced;
      gl.drawArrays=function(...args){painted++;return draw.apply(this,args);};
      gl.drawArraysInstanced=function(...args){lightPasses++;return instances.apply(this,args);};
      document.getElementById('resume').click();
      const controls=setInterval(()=>{
        const t=Math.floor(lastFrame.frame/18);
        const pad=i=>8|[0,0x100,0,0x200,0][(t+i)%5];
        worker.postMessage({type:'controls',a:pad(0),b:pad(1),c:pad(2),d:count===4?pad(3):0});
      },40);
      await sleep(2000);
      painted=copies=lightPasses=0;
      window.measure=observe;
      const start=performance.now();
      await sleep(10000);
      const seconds=(performance.now()-start)/1000;
      delete window.measure;
      clearInterval(controls);
      delete game.putImageData;
      delete gl.drawArrays;
      delete gl.drawArraysInstanced;
      document.getElementById('pause').click();
      return {updates:frames/seconds,display:painted/seconds,pcm:samples/seconds,copies,lightPasses,
        positions:positions.map(p=>p.size)};
    },count);
    console.log(count+'P timing',result);
    assert.equal(result.copies,0,'Hidden race canvas was still being repainted');
    assert(result.lightPasses>50,'Missing GPU lighting draws');
    assert(result.updates>=58 && result.updates<=62 && result.display>=50);
    assert(result.pcm>31000 && result.pcm<33000 && result.positions.every(n=>n>50));
  }
  await race(4);
  const lighting=await page.evaluate(async()=>{
    const layer=document.querySelector('#stage .presentation:not([hidden])'),gl=layer.getContext('webgl2');
    async function read(fx){
      const select=document.getElementById('graphics-effects');
      // Lighting is prepared with the next worker picture, including a
      // paused redraw. Wait for that exact setting before sampling WebGL.
      select.value=fx;select.dispatchEvent(new Event('change'));
      const until=performance.now()+4000;
      while(!!lastFrame.views[0].light!==(fx!=='off')){
        if(performance.now()>until)throw Error('No updated lighting from worker');
        await new Promise(requestAnimationFrame);
      }
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const rgba=new Uint8Array(layer.width*layer.height*4);
      gl.readPixels(0,0,layer.width,layer.height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      return rgba;
    }
    const raw=await read('off'),lit=await read('high'),again=await read('high');
    return [raw.some((b,i)=>b!==lit[i]),lit.every((b,i)=>b===again[i]),gl.getError()];
  });
  assert.deepEqual(lighting,[true,true,0]);
  console.log('PASS: high lighting changes real race pixels and is stationary when the frame is paused.');
  // Exercise the lazy source with distinct real cameras. Keeping the app
  // paused would normally refresh its own raw canvases for screenshots.
  const fallback=await page.evaluate(async()=>{
    const {presenter}=await import('./display.js');
    const {remaster}=await import('./remaster.js');
    const parent=document.createElement('div'),s=document.createElement('canvas');
    parent.append(s);document.body.append(parent);
    const first={pixels:lastFrame.cameras[0],view:lastFrame.views[0]};
    const next={pixels:lastFrame.cameras[1],view:lastFrame.views[1]};
    s.width=first.view.width;s.height=first.view.height;
    const ctx=s.getContext('2d',{alpha:false});
    const matches=({pixels})=>{
      const bytes=new Uint8Array(pixels);
      return ctx.getImageData(0,0,s.width,s.height).data.every((b,i)=>i%4===3 || b===bytes[i]);
    };
    const p=presenter(s,{plugin:remaster({get:()=>null,entry:()=>null,count:0})});
    const opt={mode:'remastered',effects:'high',scale:2,smooth:0,sharp:0,crt:0};
    p.paint(opt,first);
    const layer=parent.querySelector('.presentation'),gl=layer.getContext('webgl2');
    const read=()=>{
      const data=new Uint8Array(layer.width*layer.height*4);
      gl.readPixels(0,0,layer.width,layer.height,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    };
    const gpu=read();
    const {owners,tiles,effects,visible,...scene}=first.view;
    const packed=tiles.map((v,k)=>v!==65535?v&0xc3ff:
      (effects[k]&0x3fff)<96*128?effects[k]+1024:65535-owners[k]);
    p.paint(opt,{pixels:first.pixels,view:{...scene,packed:true,tiles:packed}});
    const sameFamily=read().every((b,i)=>b===gpu[i]);
    const deferred=!matches(first) && !layer.hidden;
    p.paint(opt,first,true);
    const compare=matches(first) && layer.hidden && !matches(next);
    p.paint(opt,next);
    const stream=p.raw()===s && matches(next) && !layer.hidden;
    p.paint({...opt,mode:'original'},first);
    const original=matches(first) && layer.hidden;
    s.hidden=true;
    p.paint(opt,next);
    const hidden=matches(first) && p.raw()===s && matches(next);
    s.hidden=false;
    p.paint(opt,first);
    const loss=gl.getExtension('WEBGL_lose_context');
    const event=name=>new Promise(resolve=>layer.addEventListener(name,resolve,{once:true}));
    const lost=event('webglcontextlost');
    loss.loseContext();
    await lost;
    const current=matches(first) && layer.hidden && p.failed;
    p.paint(opt,next);
    const updating=matches(next);
    const restored=event('webglcontextrestored');
    setTimeout(()=>loss.restoreContext(),0);
    await restored;
    // Force only the light target to fail after context restoration.
    // The HD picture should still include the Canvas 2D lights.
    gl.checkFramebufferStatus=()=>gl.FRAMEBUFFER_UNSUPPORTED;
    const warn=console.warn;
    let warned=false;
    console.warn=(message,...args)=>{
      if(message==='Using canvas lighting')warned=true;
      else warn(message,...args);
    };
    try{p.paint(opt,first);}
    finally{delete gl.checkFramebufferStatus;console.warn=warn;}
    const cpu=read();
    p.paint({...opt,effects:'off'},first);
    const unlit=read();
    let signal=0,difference=0;
    gpu.forEach((b,i)=>{signal+=Math.abs(b-unlit[i]);difference+=Math.abs(b-cpu[i]);});
    const lighting=warned && !p.failed && !layer.hidden && signal>0 && difference<signal*.15;
    const error=gl.getError();
    parent.remove();
    return {sameFamily,deferred,compare,stream,original,hidden,current,updating,lighting,error};
  });
  assert.deepEqual(fallback,{sameFamily:true,deferred:true,compare:true,stream:true,original:true,hidden:true,
    current:true,updating:true,lighting:true,error:0});
  console.log('PASS: current raw race frame on compare, Original, hidden stream and context loss. HD survives a failed lighting target.');
  await restore(beforePickup,4);
  await page.waitForFunction(f=>lastFrame?.frame===f-1,pickupFrame);
  await page.evaluate(()=>{
    worker.postMessage({type:'play'});
    worker.postMessage({type:'pause'});
  });
  await page.waitForFunction(f=>lastFrame?.frame>=f,pickupFrame);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const feedback=await page.evaluate(()=>{
    const layers=[...document.querySelectorAll('#stage .presentation:not([hidden])')];
    return ['game','p2','p3','p4'].map((id,i)=>{
      const source=document.getElementById(id);
      const read=c=>{
        const gl=c.getContext('webgl2'),pixels=new Uint8Array(224*16*4);
        gl.readPixels(262,c.height-80,224,16,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
        return pixels;
      };
      const local=read(layers[i]),guest=read(source.rnrStreamSource());
      const text=source.getContext('2d').getImageData(131,32,112,8).data;
      const white=a=>a.reduce((sum,v,k)=>sum+Number(k%4===0 && v>235 && a[k+1]>235 && a[k+2]>235),0);
      return [white(text),white(local),white(guest)];
    });
  });
  for(const [raw,local,guest] of feedback){
    assert(raw>100 && local>raw*3 && guest>raw*3,'Missing pickup text '+JSON.stringify(feedback));
  }
  console.log('PASS: simultaneous pickup feedback on all four cameras and their guest video sources.');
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
