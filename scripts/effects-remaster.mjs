// Real pad inputs through both WebAssembly builds. Toggle only the effects
// sampler over a frozen frame. No remote requests or published game data.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const root=new URL('../',import.meta.url),origin='https://race-effects.invalid';
const output=new URL('.cache/effects-remaster/',root);
const shots=process.argv.includes('--screenshots');
if(shots)await mkdir(output,{recursive:true});

async function exercise({local,shots}){
  const {default:create}=await import('/rnr.js');
  const {atCount,prepare}=await import('/family/game.js');
  const {familyEngine}=await import('/engine.js');
  const {original,rulePack}=await import('/family/rules.js');
  const {stockVehicles,defaultWeaponDamage,grapplingHook}=await import('/motorsport.js');
  const {createRaceViews}=await import('/race-views.js');
  const {pipeline,preferences}=await import('/display.js');
  const {remaster}=await import('/remaster.js');
  const {markSpecial}=await import('/race-effects.js');
  const read=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer());
  const m=await create({wasmBinary:await read('/rnr.wasm')});
  const library=await read('/library');
  function check(ok,message){if(!ok)throw Error(message);}
  function start(id){
    const rules={...original(),vehicles:stockVehicles()};
    rules.vehicles[3].equipment=[id,2,7];
    if(id===3){
      // Guarantee a wreck with the single missile in a starter slot.
      rules.weaponDamage=[...defaultWeaponDamage];
      rules.weaponDamage[id]=6;
    }
    if(!local)return prepare(m,library,rules);
    const base=m._rnr_boot(),pack=rulePack(rules);
    if(pack){
      const ptr=m._malloc(pack.length);
      m.HEAPU8.set(pack,ptr);
      check(m._rnr_assets(ptr,pack.length),'Cannot apply loadout');
      m._free(ptr);
    }
    const engine=familyEngine(m,base,rules,pack);
    engine.bootTitle();
    return engine;
  }
  const source=document.createElement('canvas'),canvas=document.createElement('canvas');
  const prefs=preferences({mode:'remastered',effects:'off',smooth:0,sharp:0,crt:0});
  const overrides=new Map();
  const plugin=remaster({get:id=>overrides.get(id),entry:id=>overrides.has(id),get count(){return overrides.size;}});
  let enabled;
  const draw=pipeline(canvas,{...plugin,init(gl,uniform,program){
    const update=plugin.init(gl,uniform,program),layers=uniform('layers');
    return (...args)=>{
      update(...args);
      const flags=gl.getUniform(program,layers);
      check(flags&16,'Missing effects layer');
      if(!enabled)gl.uniform1i(layers,flags&~16);
    };
  }});
  const gl=canvas.getContext('webgl2'),rows=[];
  async function inspect(cameras,name,tile,scale,wide,seat=0){
    const before=m._rnr_state_hash();
    const {views:[view],cameras:[pixels]}=cameras.render(1<<seat,{wide,hd:true,effectMap:local,light:0},[]);
    check(!!view.packed!==local,name+' wrong map format');
    if(seat)check(view.offscreenHook && !view.sprites.some(s=>s.tile===tile),'Missing offscreen cable');
    else check(view.sprites.some(s=>s.tile===tile),name+' missing native sprite');
    const map=view.effects?.slice()??view.tiles.map(word=>
      (word&16383)>=1024 && (word&16383)<13312?word-1024:65535);
    markSpecial(view,new Uint32Array(pixels),map);
    source.width=view.width;source.height=view.height;
    function render(show){
      enabled=show;
      check(draw(source,prefs,scale,{view,pixels,frame:m._rnr_frame()}),'Lost WebGL');
      const {width,height}=canvas;
      const bytes=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,bytes);
      check(gl.getError()===gl.NO_ERROR,name+' GL error');
      return new Uint32Array(bytes.buffer);
    }
    const base=render(false),hd=render(true);
    if(shots)await window.saveFrame(name,canvas.toDataURL().split(',')[1]);
    let changed=0,detail=0,leaks=0;
    const {width,height}=canvas;
    for(let j=0;j<height;j++)for(let i=0;i<width;i++){
      const k=j*width+i;
      if(hd[k]===base[k])continue;
      const x=(i+.5)*view.width/width,y=view.height-1-Math.floor(j/scale);
      const n=y*view.width+Math.floor(x);
      if(map[n]===65535){
        // Either texel can win on a widescreen pixel boundary.
        if(!Number.isInteger(x) || map[n-1]===65535)leaks++;
        continue;
      }
      // Both smoke and native fireballs can be present with a custom weapon.
      const addr=map[n]&16383;
      if(tile>=249?addr<112*128:tile>=192?addr<64*128:addr>=64*128)continue;
      if(tile===100 && (addr>=32*128 || addr<16*128))continue;
      if(tile===128 && addr<32*128)continue;
      changed++;
      if(j%scale && hd[k]!==hd[k-width])detail++;
    }
    check(changed>5 && detail>1 && !leaks,name+' '+JSON.stringify({changed,detail,leaks}));
    rows.push({name,changed,detail});
    if(name==='plasma'){
      // Simulate a private replacement arriving after drawing the built-in sheet.
      const blank=document.createElement('canvas');
      blank.width=128*scale;blank.height=64*scale;
      overrides.set('tiles-80',blank);
      check(render(true).every((p,i)=>p===base[i]),'Private override ignored');
      overrides.clear();
      check(render(true).every((p,i)=>p===hd[i]),'Built-in sheet not restored');
    }
    check(m._rnr_state_hash()===before,name+' modified race state');
  }
  for(const [id,frames] of [
    [3,[[2,'rogue',70,6],[5,'smoke',100,4],[11,'impact',200,4],[20,'debris',128,6]]],
    [1,[[5,'plasma',96,4]]],
    [4,[[2,'sundog',108,2]]],
    [5,[[2,'scatter',110,6]]],
    [6,[[5,'nitro',204,4]]],
    [8,[[5,'tracer',252,6]]],
    [9,[[5,'fuse',250,6],[126,'shockwave',251,2]]],
    [10,[[10,'grapple',249,4],[12,'cable',249,4,1],[29,'sparks',253,6]]]
  ]){
    // The original vehicle configuration predates the optional hook slot.
    if(id===10 && grapplingHook===undefined)continue;
    const game=start(id);
    const idle=[0,0,0,0],gas=0x8000,fire=0x4000;
    const ram=()=>m.HEAPU8.subarray(m._rnr_race_ram());
    const step=(pads=idle)=>game.advance(pads,pads,true,-1,true);
    atCount(game,4);
    for(let i=0;i<8000 && !game.racing();i++){
      const pads=idle.slice();
      if(i%20===0)pads[game.status.turn]=gas;
      step(pads);
    }
    check(game.racing(),'Failed to enter race');
    const cameras=createRaceViews(m);
    for(let i=0;i<240 && !ram()[0xbeb];i++)step();
    check(ram()[0xbeb],'Failed to reach green light');
    // Line up a real grappling target on the Chem VI starting straight.
    if(id===10)for(let i=0;i<180;i++){
      const heading=ram()[0xc7a+2],aim=i<38?8:12;
      step([0,0,(i<69?gas:0)|(heading===aim?0:heading>aim?0x100:0x200),0]);
    }
    step([fire,0,0,0]);
    let tick=0;
    for(const [sample,name,tile,scale,seat] of frames){
      while(tick<sample){step();tick++;}
      await inspect(cameras,name,tile,scale,!seat && id!==4 && id!==5,seat);
    }
    game.dispose();
  }
  check(rows.length===(grapplingHook===undefined?11:14),'Unexpected race frame count');
  return rows;
}

async function run(browser,local){
  const page=await browser.newPage(),errors=[],build=local?'local':'family';
  page.on('pageerror',e=>errors.push(e.message));
  if(shots)await page.exposeFunction('saveFrame',async(name,png)=>{
    assert.match(name,/^[\w-]+$/);
    await writeFile(new URL(build+'-'+name+'.png',output),Buffer.from(png,'base64'));
  });
  const files={
    '/rnr.js':local?'web/build/native/rnr.js':'.local/family/rnr.js',
    '/rnr.wasm':local?'.local/build/native/rnr.wasm':'.local/family/rnr.wasm',
    '/library':'.local/build/game.rnrlib'
  };
  await page.route('**/*',route=>{
    const {origin:site,pathname}=new URL(route.request().url());
    if(site!==origin)return route.abort();
    if(pathname==='/')return route.fulfill({body:'<!doctype html><title>Effects test</title>',contentType:'text/html'});
    const path=files[pathname]??(/^\/(?:[\w-]+\/)*[\w-]+\.js$/.test(pathname)?'web'+pathname:null);
    if(!path)return route.abort();
    return route.fulfill({path:fileURLToPath(new URL(path,root))});
  });
  await page.goto(origin);
  const rows=await page.evaluate(exercise,{local,shots});
  await page.close();
  assert.deepEqual(errors,[]);
  console.log('PASS',build,rows.length,'race frames. Changes/detail:',
    rows.map(({name,changed,detail})=>name+' '+changed+'/'+detail).join(', '));
}
const browser=process.argv.includes('--webkit')?
  await webkit.launch({executablePath:process.env.RNR_WEBKIT}):
  await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,channel:process.env.CHROME_CHANNEL,
    args:process.env.CHROME_CHANNEL?['--enable-gpu']:['--enable-unsafe-swiftshader']});
try{
  await run(browser,false);
  if(!process.argv.includes('--family'))await run(browser,true);
}finally{await browser.close();}
