// Exercise the shipping compositor with live game inputs in an isolated
// browser. Optional comparison images stay in the ignored .cache tree.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const root=new URL('../',import.meta.url),origin='https://menus.invalid';
const shots=process.argv.includes('--screenshots');
const dir=new URL('.cache/menus/',root);
if(shots)await mkdir(dir,{recursive:true});

async function exercise({local,shots}){
  const {default:create}=await import('/rnr.js');
  const {atCount,prepare}=await import('/family/game.js');
  const {familyEngine}=await import('/engine.js');
  const {original}=await import('/family/rules.js');
  const {gridInput}=await import('/family/benchmark.js');
  const {drawMenu}=await import('/menu-art.js');
  const {drawLabels,drawTitleNumber}=await import('/hd-labels.js');
  const {pipeline,preferences}=await import('/display.js');
  const {remaster}=await import('/remaster.js');
  const read=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer());
  const m=await create({wasmBinary:await read('/rnr.wasm')});
  const game=local?familyEngine(m,m._rnr_boot(),original()):prepare(m,await read('/library'),original());
  if(local)game.bootTitle();
  let frame;
  window.postMessage=(data,transfer)=>{frame=structuredClone(data,{transfer});game.ack();};
  const pack={entry:()=>null,get:()=>null,count:0};
  const canvas=document.createElement('canvas'),src=document.createElement('canvas').getContext('2d');
  const overlay=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  src.canvas.width=256;src.canvas.height=224;
  const render=pipeline(canvas,remaster(pack));
  const opt=preferences({mode:'remastered',effects:'off',smooth:0,sharp:0,crt:0});
  const check=(value,msg)=>{if(!value)throw Error(msg);};
  const covers=[];
  // Both clients first paint the raw menu to a 2D canvas. The numeral must
  // survive comparison, HD scaling and the fallback shown after context loss.
  function source(name,sign){
    const pixels=new Uint8ClampedArray(frame.pixels);
    src.putImageData(new ImageData(pixels,256,224),0,0);
    check(drawTitleNumber(src,frame)===sign,name+' title marker');
    if(!sign)return;
    const original=src.getImageData(0,0,256,224).data;
    let changed=0;
    for(let i=0;i<pixels.length;i+=4){
      if(original[i]===pixels[i] && original[i+1]===pixels[i+1] && original[i+2]===pixels[i+2])continue;
      const x=i/4%256,y=Math.floor(i/1024);
      check(x>=211 && x<251 && y>=51 && y<95,name+' changed existing lettering');
      changed++;
    }
    check(changed>280,name+' missing numeral');
  }
  function checkHD(name,scale){
    const gl=canvas.getContext('webgl2'),w=40*scale,h=44*scale;
    const rgba=new Uint8Array(w*h*4);
    gl.readPixels(211*scale,129*scale,w,h,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
    let bright=0;
    for(let i=0;i<rgba.length;i+=4)if(rgba[i]>235 && rgba[i+1]>145 && rgba[i+2]<70)bright++;
    check(bright>75*scale*scale,name+' missing HD numeral at '+scale+'x');
  }
  async function capture(name,mode,phrase){
    const hash=game.hash();
    game.show();
    const {scene,pixels}=frame,menuPixels=new Uint32Array(pixels);
    const data={scene,menuPixels},before=menuPixels.slice();
    check(scene.mode===mode && scene.brightness===15,name+' mode '+scene.mode+' light '+scene.brightness);
    const text=scene.rows?.map(r=>r.text).join(' ');
    if(phrase)check(text?.includes(phrase),name+' had '+text);
    if(name==='pair')check(scene.pair && scene.rowLimit===2 && !scene.count,'Expected the two-choice menu');
    if(name==='count')check(scene.count?.choice===3 && scene.rowLimit===4,'Missing three-player choice');
    source(name,mode===12);
    for(const scale of [2,4,6]){
      overlay.canvas.width=scale*256;overlay.canvas.height=scale*224;
      check(!drawMenu(overlay,{...scene,brightness:6},scale,pack,data),'Fade');
      if(scene.background)check(!drawMenu(overlay,scene,scale,{entry:()=>true},data),'Private art');
      check(drawMenu(overlay,scene,scale,pack,data),name+' missing remastered layer');
      if(mode===12)check(drawLabels(overlay,scene,scale,pack),name+' missing labels');
      const raw=overlay.getImageData(0,0,256*scale,224*scale).data;
      const rgba=new Uint32Array(raw.buffer);
      let detail=0;
      for(let y=0;y<224;y++)for(let x=0;x<256;x++){
        const p=(256*y*scale+x)*scale;
        if(rgba[p]!==rgba[p+scale-1])detail++;
      }
      check(detail>14,name+' lacks subpixel detail');
      function untouched(x,y,w,h){
        for(let j=y*scale;j<(y+h)*scale;j++)for(let i=x*scale;i<(x+w)*scale;i++)
          if(rgba[j*scale*256+i])throw Error(name+' obscured '+[x,y,w,h]);
      }
      if(mode===24){untouched(15,118,64,64);untouched(14,7,225,97);}
      if(mode===12)untouched(0,0,256,93);
      function hasGold(x,y,w,h){
        for(let j=y*scale;j<(y+h)*scale;j++)for(let i=x*scale;i<(x+w)*scale;i++){
          const pixel=rgba[j*scale*256+i];
          if((pixel&255)>195 && (pixel>>8&255)>112 && (pixel>>16&255)<175)return true;
        }
        return false;
      }
      if(mode===8){
        untouched(63,110,10,1);
        for(const x of [64,80,160,176]){
          let bright=0;
          for(let j=176*scale;j<184*scale;j++)for(let i=x*scale;i<(x+8)*scale;i++)
            if((rgba[j*scale*256+i]>>8&255)>152)bright++;
          check(bright>5*scale,'Missing password action at '+x);
        }
      }
      if(mode===22)for(let y=48;y<=96;y+=16){
        const shown=menuPixels[(y+3)*256+79]===0xff00fff7;
        check(hasGold(78,y,16,12)===shown,'Option cursor at '+y);
      }
      check(render(src.canvas,opt,scale,data),'WebGL failed');
      if(mode===12)checkHD(name,scale);
      if(shots && scale===6){
        const page=document.createElement('canvas').getContext('2d');
        page.canvas.width=768;page.canvas.height=672;
        page.drawImage(canvas,0,0,768,672);
        await window.saveMenu(name,page.canvas.toDataURL().split(',')[1]);
      }
      covers.push(name+'-'+scale);
    }
    check(before.every((v,i)=>v===menuPixels[i]) && game.hash()===hash,name+' changed source');
  }

  game.display(3,false,0);
  game.show();
  source('original',true);
  game.display(3,true,0);
  game.show();
  const titlePixels=new Uint32Array(frame.pixels),beforeTitle=titlePixels.slice(),titleHash=game.hash();
  source('title',true);
  for(const scale of [2,4,6]){
    check(render(src.canvas,opt,scale,{scene:frame.scene,menuPixels:titlePixels}),'WebGL title');
    checkHD('title',scale);
    if(shots && scale===2)await window.saveMenu('title',canvas.toDataURL().split(',')[1]);
    covers.push('title-'+scale);
  }
  check(game.hash()===titleHash && beforeTitle.every((v,i)=>v===titlePixels[i]),
    'Title changed game state or source pixels');
  const wait=f=>{for(let i=0;i<700;i++){if(f())return;step();}throw Error('Menu timeout');};
  function step(a=0,seat=0){
    const pads=[0,0,0,0];pads[seat]=a;
    check(m._rnr_play_step(...pads,0,0,0,0,1)>0 && m._rnr_read_audio(),'Native step');
  }
  function tap(a,seat){step(a,seat);step();}
  function menu(mode,turn){
    const r=m._rnr_career_ram();
    wait(()=>m.HEAPU8[r+0x355]===mode && m.HEAPU8[r+0x35f]===15 && m.HEAPU8[r+0x33c]===turn);step();
  }
  // Main menu, two-choice selectors, difficulty, driver, dealer, garage and parts.
  for(let f=1045;f<=4300;f++){
    const [a,b,c,d]=gridInput(f);
    const btn=f===4000?256:f===4110?32768:f>4000?0:a;
    check(m._rnr_drivers(4,c,d)&&m._rnr_step_replay(btn,b)&&m._rnr_read_audio(),'Replay tick '+f);
    if(f===1260)await capture('main',12);
    if(f===1410)await capture('pair',12);
    if(f===1560)await capture('difficulty',12);
    if(f===1940)await capture('driver',24,'+1 ACCELERATION');
    if(f===2820)await capture('dealer',6,'COST: $18,000');
    if(f===3970){game.save(18);await capture('garage',10,'START RACE');}
    if(f===4300)await capture('parts',4,'RETURN TO MENU');
  }
  game.restore(18);
  tap(512);tap(128);menu(22,0);
  await capture('options',22,'MUSIC ON');
  game.restore(16);
  tap(4096);wait(()=>m._rnr_opening_active()===2);tap(1024);tap(128);tap(128);
  menu(8,0);
  await capture('password',8,'ENTER PASSWORD');
  const first=frame.scene.revision;
  tap(256);tap(128);game.show();
  check(frame.scene.revision!==first,'Password cursor did not refresh');
  game.restore(16);
  tap(4096);wait(()=>m._rnr_opening_active()===2);tap(2048);tap(128);tap(1024);tap(128);
  wait(()=>m._rnr_opening_active()===4);tap(128);
  for(let i=0;i<2;i++){menu(24,i);tap(128,i);}
  for(let i=0;i<2;i++){menu(6,i);tap(128,i);}
  menu(10,0);tap(256);tap(256);tap(128);menu(24,0);
  await capture('planet',24,'CHEM VI');
  atCount(game,3);
  await capture('count',12);
  game.dispose();
  return covers;
}
const browser=process.argv.includes('--webkit')?await webkit.launch({executablePath:process.env.RNR_WEBKIT}):
  await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,channel:process.env.CHROME_CHANNEL,
    args:['--enable-unsafe-swiftshader']});
try{
  for(const local of [false,true]){
    const page=await browser.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    if(shots&&!local)await page.exposeFunction('saveMenu',async(name,png)=>{
      assert.match(name,/^[a-z]+$/);
      await writeFile(new URL(name+'.png',dir),Buffer.from(png,'base64'));
    });
    const files={'/rnr.js':local?'web/build/native/rnr.js':'.local/family/rnr.js',
      '/rnr.wasm':local?'.local/build/native/rnr.wasm':'.local/family/rnr.wasm',
      '/library':'.local/build/game.rnrlib'};
    await page.route('**/*',route=>{
      const {origin:site,pathname}=new URL(route.request().url());
      if(site!==origin)return route.abort();
      if(pathname==='/')return route.fulfill({body:'<!doctype html>',contentType:'text/html'});
      const path=files[pathname]??(/^\/(?:[\w-]+\/)*[\w-]+\.js$/.test(pathname)?'web'+pathname:null);
      if(!path)return route.abort();
      return route.fulfill({path:fileURLToPath(new URL(path,root))});
    });
    await page.goto(origin);
    const covered=await page.evaluate(exercise,{local,shots:shots&&!local});
    assert.equal(new Set(covered).size,36);
    assert.deepEqual(errors,[]);
    console.log('PASS',local?'Laptop':'Family',covered.length,'remastered menu checks');
    await page.close();
  }
}finally{await browser.close();}
