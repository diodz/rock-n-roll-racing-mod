// Drive the Family display with a deterministic clock, synthetic worker
// frames and a striped HD portrait. No cartridge, accounts or network.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {asset,sourceFile} from './family/assets.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch(process.env.CHROME_CHANNEL?
  {channel:process.env.CHROME_CHANNEL,args:['--enable-gpu']}:{args:['--enable-unsafe-swiftshader']});
try{
  const errors=[];
  const serve=async route=>{
    const url=new URL(route.request().url()),item=asset(url.pathname);
    if(url.origin!=='http://127.0.0.1'||!item||item.private)return route.abort();
    const path=fileURLToPath(new URL('../'+sourceFile(item.file),import.meta.url));
    // Only this disposable page exposes the renderer and skips login.
    if(item.file==='family/app.js'){
      const source=await readFile(path,'utf8');
      return route.fulfill({contentType:'text/javascript',body:source+
        '\nexport {paint,plugin,prefs,hd,light};'});
    }
    if(item.file==='family/net.js')return route.fulfill({contentType:'text/javascript',
      body:'export class FamilyNet {connect(){return new Promise(()=>{});}}'});
    return route.fulfill({path});
  };
  async function open(options){
    const page=await browser.newPage(options);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',serve);
    await page.goto('http://127.0.0.1/');
    return page;
  }
  const page=await open();
  const cache=await page.evaluate(async()=>{
    const {createPortraits}=await import('/portraits.js');
    function surface(w,h){
      const canvas=document.createElement('canvas');
      canvas.width=w;canvas.height=h;
      return canvas.getContext('2d');
    }
    async function png(size){
      const c=surface(size,size);
      c.fillStyle='#00f';c.fillRect(0,0,size,size);
      return new Response(await new Promise(resolve=>c.canvas.toBlob(resolve)));
    }
    const a={face:new Uint8Array(2080),hd:new Uint8Array(8192).fill(17),colors:[[],[255,0,0]]};
    const b={...a,face:a.face.slice(),colors:[[],[0,255,0]]};
    b.face[0]=1;
    let release,started,ready=0;
    const requested=new Promise(resolve=>{started=resolve;});
    const queued=[()=>new Promise(resolve=>{release=resolve;started();}),
      ()=>new Response(null,{status:204}),()=>png(64),()=>png(384)];
    const faces=createPortraits(surface,{load:()=>queued.shift()(),onReady:()=>++ready});
    function rgb(scale){
      const c=surface(1,1);
      c.drawImage(faces.get('hero-15',scale),0,0);
      return Array.from(c.getImageData(0,0,1,1).data.slice(0,3));
    }
    const old=faces.set([a]);
    await requested;
    const initial=rgb(6);
    await faces.set([b]);
    release(await png(384));
    await old;
    const missing=rgb(6);
    await faces.set([b]);
    const wrongSize=rgb(6);
    const upgrade=faces.set([b]);
    const waiting=rgb(4);
    await upgrade;
    const loaded=[2,4,6].map(rgb);
    await faces.set([]);
    return {initial,missing,wrongSize,waiting,loaded,ready,cleared:!faces.get('hero-15',6)};
  });
  const green=[0,255,0],blue=[0,0,255];
  assert.deepEqual(cache,{initial:[255,0,0],missing:green,wrongSize:green,waiting:green,
    loaded:[blue,blue,blue],ready:1,cleared:true});
  console.log('PASS: late, missing and wrong-sized images retain the correct driver. Valid art refreshes every scale.');
  const result=await page.evaluate(async()=>{
    const {paint,plugin,prefs,hd,light}=await import('/family/app.js');
    const source=document.querySelector('#screens canvas');
    plugin.setPortraits([{hd:new Uint8Array(8192).fill(0x12),colors:[[0,0,0],[255,0,0],[0,255,0]]}]);
    prefs.scale=6;
    const mask=new Uint8Array(64*64).fill(1);
    const art=[{id:'hero-15',x:16,y:16,width:64,height:64,mask}];
    const menu={pixels:new ArrayBuffer(256*224*4),scene:{mode:24,art}};
    const race={wide:true,cameras:[new ArrayBuffer(342*224*4)]};
    let now=1;
    performance.now=()=>now;
    paint(menu);
    const layer=document.querySelector('#screens .presentation');
    const gl=layer.getContext('webgl2');
    function picture(){
      if(layer.hidden)return 'raw';
      const scale=layer.width/256;
      const row=new Uint8Array(4*scale);
      gl.readPixels(20*scale,layer.height-20*scale,scale,1,gl.RGBA,gl.UNSIGNED_BYTE,row);
      return [scale,row[0],row[1],row.at(-4),row.at(-3)];
    }
    const hero=picture();
    // Slow frames first cap the presenter's automatic resolution. The
    // Family controller also limits effects, then drops the race to raw.
    for(let i=0;i<41;i++){now+=50;paint(race);}
    const slower=[layer.height/224,hd(),light()];
    for(let i=0;i<4;i++){now+=1100;paint(race);}
    const slowest=[layer.hidden,hd(),light()];
    menu.scene.mode=18;
    now+=16;paint(menu);
    const podium=picture();
    paint(race);
    const stillLimited=layer.hidden && !hd();
    prefs.performance='speed';paint(menu);
    const speed=picture();
    prefs.mode='original';paint(menu);
    const original=layer.hidden && source.style.opacity==='';
    return {hero,slower,slowest,podium,stillLimited,speed,original,error:gl.getError()};
  });
  const stripes=[6,255,0,0,255];
  assert.deepEqual(result,{hero:stripes,slower:[2,true,0],slowest:[true,false,0],
    podium:stripes,stillLimited:true,speed:[2,255,0,0,255],original:true,error:0});
  assert.deepEqual(errors,[]);
  console.log('PASS: slow races retain their limits while menu portraits retain HD, explicit Speed and Original.');
  const phone=await open({viewport:{width:844,height:390},deviceScaleFactor:3,hasTouch:true,isMobile:true});
  const mobile=await phone.evaluate(async()=>{
    const {paint,prefs,light}=await import('/family/app.js');
    const {racePreferences}=await import('/display.js');
    document.body.classList.add('playing');
    const race={wide:true,cameras:[new ArrayBuffer(342*224*4)],
      venue:{number:1,total:2,world:7,title:'Test'}};
    const layer=()=>document.querySelector('#screens .presentation');
    function frame(){
      paint(race);
      return [layer().width,layer().height,light(),document.querySelector('.world-fx').dataset.weather];
    }
    const auto=frame();
    paint({pixels:new ArrayBuffer(256*224*4),scene:{mode:18,art:[]}});
    const menu=layer().height/224;
    const unchanged=[prefs.scale,prefs.performance,prefs.effects];
    prefs.performance='quality';
    const quality=frame();
    prefs.performance='auto';prefs.scale=4;
    const manual=frame();
    prefs.scale=0;prefs.effects='off';prefs.reducedFlash=true;
    const quiet=frame();
    prefs.effects='medium';
    const reduced=light();
    const enhanced=racePreferences({...prefs,mode:'enhanced'}).scale;
    return {auto,menu,unchanged,quality,manual,quiet,reduced,enhanced,error:layer().getContext('webgl2').getError()};
  });
  assert.deepEqual(mobile,{auto:[683,448,3,'still'],menu:6,unchanged:[0,'auto','medium'],
    quality:[2048,1344,1,'on'],manual:[1365,896,1,'on'],quiet:[683,448,0,'off'],
    reduced:19,enhanced:2,error:0});
  assert.deepEqual(errors,[]);
  console.log('PASS: phone Automatic draws a 2× race, keeps 6× menus and respects manual settings.');
}finally{
  await browser.close();
}
