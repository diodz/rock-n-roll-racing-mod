// Drive the Family display with a deterministic clock, synthetic worker
// frames and a striped HD portrait. No cartridge, accounts or network.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {asset,sourceFile} from './family/assets.mjs';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const browser=process.argv.includes('--webkit')?await webkit.launch({executablePath:process.env.RNR_WEBKIT}):
  await chromium.launch(process.env.CHROME_CHANNEL?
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
        '\nexport {paint,plugin,prefs,hd,light,net};'});
    }
    if(item.file==='family/net.js')return route.fulfill({contentType:'text/javascript',
      body:'export class FamilyNet {connect(){return new Promise(()=>{});}}'});
    return route.fulfill({path});
  };
  async function open(options){
    const page=await browser.newPage(options);
    // Desktop WebKit on Windows reports zero touch points even with hasTouch.
    if(options?.hasTouch && browser.browserType()===webkit)await page.addInitScript(()=>{
      if(!navigator.maxTouchPoints)Object.defineProperty(navigator,'maxTouchPoints',{value:5});
    });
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
      const blob=await new Promise(resolve=>c.canvas.toBlob(resolve));
      return new Response(await blob.arrayBuffer(),{headers:{'Content-Type':'image/png'}});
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
    // Slow frames cap race resolution and effects without dropping HD cars.
    for(let i=0;i<41;i++){now+=50;paint(race);}
    const slower=[layer.height/224,hd(),light()];
    for(let i=0;i<4;i++){now+=1100;paint(race);}
    const slowest=[layer.hidden,hd(),light(),layer.height/224];
    menu.scene.mode=18;
    now+=16;paint(menu);
    const podium=picture();
    paint(race);
    const stillLimited=!layer.hidden && hd() && !light() && layer.height===448;
    prefs.performance='speed';paint(menu);
    const speed=picture();
    prefs.mode='original';paint(menu);
    const original=layer.hidden && source.style.opacity==='';
    return {hero,slower,slowest,podium,stillLimited,speed,original,error:gl.getError()};
  });
  const stripes=[6,255,0,0,255];
  assert.deepEqual(result,{hero:stripes,slower:[2,true,0],slowest:[false,true,0,2],
    podium:stripes,stillLimited:true,speed:[2,255,0,0,255],original:true,error:0});
  assert.deepEqual(errors,[]);
  console.log('PASS: slow races retain their limits while menu portraits retain HD, explicit Speed and Original.');
  await page.close();
  const options={viewport:{width:844,height:390},deviceScaleFactor:3,hasTouch:true,isMobile:true};
  const phone=await open(options);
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
  await phone.close();
  const settings=await open({...options,reducedMotion:'reduce'});
  settings.setDefaultTimeout(4500);
  const field=name=>settings.getByRole(['Graphics','Performance','Effects'].includes(name)?'combobox':'checkbox',
    {name,exact:true,includeHidden:true});
  const flags=()=>settings.evaluate(async()=>(await import('/family/app.js')).light());
  await settings.locator('#options').click();
  assert.equal(await field('Reduced motion').isChecked(),true);
  await field('Reduced motion').uncheck();
  await field('Effects').selectOption('high');
  assert.equal(await flags(),3); // Automatic on phones
  await field('Performance').selectOption('quality');
  assert.equal(await flags(),5);
  await field('Reduced motion').check();
  await field('Reduced flashes').check();
  assert.equal(await flags(),29);
  await field('Performance').selectOption('speed');
  assert.equal(await flags(),27);
  await field('Battery saver').check();
  await field('Performance').selectOption('quality');
  assert.equal(await flags(),0);
  await field('Battery saver').uncheck();
  assert.equal(await flags(),29);
  await field('Graphics').selectOption('original');
  assert.equal(await field('Effects').isVisible(),false);
  assert.equal(await flags(),0);
  await field('Graphics').selectOption('remastered');
  await field('Reduced motion').uncheck();
  await settings.reload();
  // In a landscape guest race the Settings button lives under Network.
  await settings.evaluate(async()=>{
    const {net}=await import('/family/app.js');
    net.device={id:'guest'};
    net.room={leader:'host',peers:[{id:'guest',mask:2}]};
    document.body.classList.add('playing');
    document.getElementById('network').hidden=false;
  });
  assert.equal(await settings.locator('#options').isVisible(),false);
  await settings.locator('#network').click();
  await settings.getByRole('button',{name:'Settings',exact:true}).click();
  assert.equal(await field('Effects').inputValue(),'high');
  assert.equal(await field('Reduced motion').isChecked(),false);
  assert.equal(await field('Reduced flashes').isChecked(),true);
  assert.equal(await flags(),21);
  await field('Effects').selectOption('off');
  for(const value of ['auto','speed','quality']){
    await field('Performance').selectOption(value);
    assert.equal(await flags(),0);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: Family graphics and accessibility preferences persist through caps, reload and guest play.');
  await settings.close();
  const slowPhone=await open(options);
  // A real 6× portrait with alternating single-pixel stripes. The indexed
  // fallback is solid red so a larger canvas alone cannot pass this test.
  const png=await slowPhone.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=384;
    const c=canvas.getContext('2d');
    c.fillStyle='#00f';c.fillRect(0,0,384,384);
    c.fillStyle='#0f0';
    for(let x=1;x<384;x+=2)c.fillRect(x,0,1,384);
    return canvas.toDataURL().split(',')[1];
  });
  await slowPhone.route('http://127.0.0.1/family/portraits/*',r=>r.fulfill({
    contentType:'image/png',body:Buffer.from(png,'base64')}));
  const detail=await slowPhone.evaluate(async()=>{
    const {paint,plugin,hd,light}=await import('/family/app.js');
    document.body.classList.add('playing');
    await plugin.setPortraits([{face:new Uint8Array(2080),hd:new Uint8Array(8192).fill(17),colors:[[],[255,0,0]]}]);
    const pixels=new ArrayBuffer(256*224*4);
    const face={id:'hero-15',x:16,y:16,width:64,height:64,mask:new Uint8Array(64*64).fill(1)};
    const hero={pixels,scene:{mode:24,art:[face]}};
    const bodywork={model:3,heading:9,pitch:0,paint:4,
      colors:[0xffb2d6ff,0xff6165fd,0xff162ad9,0xff0b109b,0xff05045c]};
    const x=120,y=112,car={x,y,bodywork};
    const shop={pixels,scene:{mode:6,art:[{...car,id:'frame-144',width:48,height:48,
      mask:new Uint8Array(48*48).fill(1),brightness:1}]}};
    const tiles=new Uint16Array(342*224).fill(65535);
    for(let j=y;j<y+48;j++)tiles.fill(65534,j*342+x,j*342+x+48);
    const race={wide:true,cameras:[new ArrayBuffer(342*224*4)],views:[{
      width:342,height:224,planet:0,top:0,left:0,packed:true,tiles,
      road:new Uint32Array(4*48*48).fill(0xff000000),cars:[{...car,car:0,frame:144}]}]};
    let now=1;
    performance.now=()=>now;
    function run(frame,count){
      for(let i=0;i<count;i++){now+=1000/30;paint(frame);}
    }
    run(hero,42);
    const layer=document.querySelector('#screens .presentation'),gl=layer.getContext('webgl2');
    function sample(x,y,size){
      const scale=layer.height/224,side=size*scale;
      const data=new Uint8Array(side*side*4);
      gl.readPixels(x*scale,layer.height-(y+size)*scale,side,side,gl.RGBA,gl.UNSIGNED_BYTE,data);
      return data;
    }
    function portrait(){
      if(layer.hidden)return 'raw';
      return Array.from(sample(20,20,1)).filter((_,i)=>i%4===1).slice(0,6);
    }
    // The input frames are black. Require both real car colors and detail
    // *within* source pixels so a nearest-neighbor fallback cannot pass.
    function vehicle(){
      if(layer.hidden)return 'raw';
      const scale=layer.height/224,side=48*scale,px=new Uint32Array(sample(x,y,48).buffer);
      let fine=0;
      for(let j=0;j<side;j+=scale)for(let i=0;i<side;i+=scale){
        const k=j*side+i;
        if(px[k]!==px[k+scale-1]||px[k]!==px[k+side*(scale-1)])fine++;
      }
      return [scale,new Set(px).size>=8,fine>60];
    }
    function racing(){
      const program=gl.getParameter(gl.CURRENT_PROGRAM);
      const bits=gl.getUniform(program,gl.getUniformLocation(program,'layers'));
      return [vehicle(),hd(),light(),!!(bits&64),!!(bits&128)];
    }
    const selection=portrait();
    run(shop,42);
    const showroom=vehicle();
    run(race,66);
    const slower=racing();
    run(race,70);
    const slowest=racing();
    run(shop,1);
    const returned=vehicle();
    run(hero,1);
    return {selection,showroom,slower,slowest,returned,portrait:portrait(),error:gl.getError()};
  });
  const master=[0,255,0,255,0,255],shopCar=[6,true,true],raceCar=[2,true,true];
  assert.deepEqual(detail,{selection:master,showroom:shopCar,slower:[raceCar,true,0,true,true],
    slowest:[raceCar,true,0,true,false],returned:shopCar,portrait:master,error:0});
  assert.deepEqual(errors,[]);
  console.log('PASS: 30 Hz phone keeps master portraits, showroom and race car detail through both limits and back.');
}finally{
  await browser.close();
}
