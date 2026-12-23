// Freeze real race views and switch only the scenery light off in WebGL.
// --family skips the laptop engine. --webkit selects the second browser.
// Optional --screenshots compares Effects Off and High in .cache/light-remaster.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const root=new URL('../',import.meta.url),origin='https://lighting.invalid';
const output=new URL('.cache/light-remaster/',root),shots=process.argv.includes('--screenshots');
if(shots)await mkdir(output,{recursive:true});

async function exercise({local,shots}){
  const {default:create}=await import('/rnr.js');
  const {boot}=await import('/family/game.js');
  const {libraryView}=await import('/library.js');
  const {createRaceViews}=await import('/race-views.js');
  const {pipeline,preferences,racePreferences}=await import('/display.js');
  const {remaster}=await import('/remaster.js');
  const {materials,materialTable}=await import('/track-materials.js');
  const read=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer());
  const m=await create({wasmBinary:await read('/rnr.wasm')});
  const library=await read('/library'),data=libraryView(library);
  function check(ok,message){if(!ok)throw Error(message);}
  check(local?m._rnr_boot():boot(m,library),'Failed to boot');
  m._rnr_native_race(1);
  check(m._rnr_independent(1) && m._rnr_native_flow(1) && m._rnr_native_opening(1) &&
    m._rnr_native_menu(1) && m._rnr_native_shop(1) && m._rnr_native_results(1) &&
    m._rnr_native_review(1),'Missing native flow');
  const views=createRaceViews(m),confirm=0x8000;
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  function tick(a=0){
    if(!m._rnr_drivers(2,0,0) || !m._rnr_step_replay(a,0) || !m._rnr_read_audio())
      throw Error(m.UTF8ToString(m._rnr_error())||'Game stopped');
  }
  function wait(test,label,press=false){
    for(let t=0;t<3000 && !test();t++)tick(press && t%31===9?confirm:0);
    check(test(),'Missing '+label);
  }
  for(let i=0;i<1044;i++)tick();
  tick(0x1000);
  wait(()=>m._rnr_shop_active() && ram[0x355]===10,'garage',true);
  tick();
  const size=m._rnr_state_size(),garage=m._malloc(size);
  check(garage && m._rnr_state_write(garage,size),'Cannot save garage');

  const source=document.createElement('canvas'),canvas=document.createElement('canvas');
  const plugin=remaster({count:0,entry:()=>null,get:()=>null});
  let suppress,clock;
  const draw=pipeline(canvas,{...plugin,init(gl,uniform,program){
    const update=plugin.init(gl,uniform,program),air=uniform('airClock');
    check(air,'Missing atmosphere shader');
    return (...args)=>{
      update(...args);
      clock=gl.getUniform(program,air);
      if(suppress)gl.uniform2f(air,0,0);
    };
  }});
  const gl=canvas.getContext('webgl2'),rows=[];
  const prefs=preferences({mode:'remastered',effects:'high',smooth:0,sharp:0,crt:0});
  const auto=racePreferences(prefs);
  if(!local)check(auto.scale===2 && auto.effects==='low','Automatic phone profile');
  const same=(a,b)=>a.every((v,i)=>v===b[i]);
  // Track 27 exposes a much larger snow field than NHO’s first grid.
  for(const [planet,track] of [1,5,10,16,27,30].entries()){
    const start=0x2aa+data[0x2a4+planet];
    const race=data.subarray(start,start+data[0x29e+planet]).indexOf(track);
    check(race>=0 && m._rnr_state_read(garage,size),'Invalid course '+track);
    ram.set([planet,1,race],0x299);
    ram[0x336]=2;
    ram[0x2ab]=data[0xaf0c+planet];
    tick(confirm);
    wait(()=>m._rnr_race_active(),'grid '+track);
    views.reset();
    const hash=m._rnr_state_hash(),scale=planet===0?4:planet===2?6:2;
    const {views:[view],cameras:[pixels]}=views.render(1,
      {wide:planet!==0,hd:true,light:5,effectMap:local},[]);
    check(!!view.packed!==local && view.light?.length>4 && view.track===track &&
      view.planet===planet && view.hud.seats===1,'Wrong camera or lighting on '+track);
    source.width=view.width;source.height=view.height;
    function render(frame,opt=prefs,disable=false,density=scale,camera=view,picture=pixels){
      suppress=disable;
      clock=null;
      check(draw(source,opt,density,{view:camera,pixels:picture,frame}),'Lost WebGL');
      const {width,height}=canvas,rgba=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      check(clock && gl.getError()===gl.NO_ERROR,'Track shader unavailable on '+track);
      return new Uint32Array(rgba.buffer);
    }
    const time=67;
    const base=render(time,prefs,true);
    const {width,height}=canvas;
    const shot=shots && document.createElement('canvas').getContext('2d');
    if(shot){
      shot.canvas.width=width*2;shot.canvas.height=height;
      render(time,{...prefs,effects:'off'});
      shot.drawImage(canvas,0,0);
    }
    const live=render(time);
    check(clock[0]===time && clock[1]===2,'High atmosphere missing on '+track);
    if(shot){
      shot.drawImage(canvas,width,0);
      await window.saveFrame(track,shot.canvas.toDataURL().split(',')[1]);
    }
    check(same(live,render(time)),'Paused lighting changed on '+track);
    // The pool and spill cycle repeats after 128 frames. Only the new
    // atmosphere should move while reusing the frozen camera at this offset.
    const later=render(time+128);
    const kinds=materialTable(planet);
    function field(i){
      const word=view.tiles[i];
      return word!==65535 && (!view.packed || (word&16383)<1024) &&
        kinds[word&1023]===materials.field;
    }
    let changed=0,moving=0,leaks=0;
    for(let i=0;i<live.length;i++){
      if(live[i]===base[i] && live[i]===later[i])continue;
      const x=(i%width+.5)*view.width/width,y=Math.floor((height-1-Math.floor(i/width))/scale);
      const n=y*view.width+Math.floor(x);
      // Widescreen fragments exactly on a texel border can pick either side.
      if(!field(n) && !(Number.isInteger(x) && field(n-1)))leaks++;
      if(live[i]!==base[i])changed++;
      if(live[i]!==later[i])moving++;
    }
    check(changed>100 && moving>100 && !leaks,'Field mask '+JSON.stringify({track,changed,moving,leaks}));
    check(same(live,render(time)),'Rewind changed atmosphere on '+track);
    check(same(live,render(time+2048)) && clock[0]===time,'Clock wrap on '+track);
    const medium=render(time,{...prefs,effects:'medium'});
    check(clock[1]===1 && !same(medium,live),'Medium atmosphere on '+track);
    for(const change of [{effects:'low'},{performance:'speed'},{reducedMotion:true},{effects:'off'}]){
      const opt={...prefs,...change};
      const still=render(time,opt);
      check(!clock[1] && same(still,render(time+47,opt)),'Motion on '+track+' '+JSON.stringify(change));
      if(opt.effects!=='off')continue;
      // These surfaces are opaque at all resolutions. Include the countdown,
      // ammo, driver label and armor while allowing gaps around the map.
      const mid=view.width/2;
      for(const [x,y,w,h] of [[8,76,17,6],[mid-50,49,100,17],[mid-23,14,8,10],[view.width-65,6,50,18]]){
        let hits=0;
        for(let j=y*scale;j<(y+h)*scale;j++){
          const left=Math.ceil(x*width/view.width),right=Math.floor((x+w)*width/view.width);
          for(let k=left;k<right;k++){
            const i=(height-1-j)*width+k;
            check(still[i]===live[i],'Lighting covered the dashboard on '+track+' at '+k+','+j);
            hits++;
          }
        }
        check(hits>0,'Empty HUD region');
      }
    }
    if(!local){
      // Repaint a pending high-detail worker frame after the mobile
      // presenter switches to Automatic, before the next worker update.
      const first=render(time,auto,false,auto.scale);
      check(!clock[1] && canvas.height===2*view.height &&
        same(first,render(time+47,auto,false,auto.scale)),'Automatic phone rendering on '+track);
    }
    check(same(live,render(time)),'Settings left stale lighting on '+track);
    check(m._rnr_state_hash()===hash,'Lighting changed race state on '+track);
    if(planet===0){
      // Compare a real racing frame with the same car lights masked out.
      // Disable the headlights only, leaving the shadows and speed trails.
      wait(()=>m.HEAPU8[m._rnr_race_ram()+0xbeb],'green light');
      for(let n=0;n<69;n++)tick(confirm);
      const now=m._rnr_frame(),before=m._rnr_state_hash();
      const {views:[race],cameras:[picture]}=views.render(1,{wide:false,hd:true,light:5,effectMap:local},[]);
      const unlit={...race,cars:race.cars.map(c=>({...c,hp:0}))};
      const dark=render(now,prefs,false,scale,unlit,picture);
      const lit=render(now,prefs,false,scale,race,picture);
      if(shot)await window.saveFrame('race',canvas.toDataURL().split(',')[1]);
      let bright=0;
      for(let i=0;i<lit.length;i++){
        if(lit[i]===dark[i])continue;
        const x=(i%width+.5)/scale,y=(height-.5-Math.floor(i/width))/scale;
        check(race.cars.some(c=>{
          const angle=c.heading*Math.PI/16;
          return (x-c.x-24)*Math.cos(angle)-2*(y-c.y-32-c.clearance)*Math.sin(angle)>0;
        }),'Headlamp behind car');
        if((lit[i]&255)>(dark[i]&255)+8)bright++;
      }
      check(bright>100 && m._rnr_state_hash()===before,'Missing beams or race state changed');
      check(same(dark,render(now,prefs,false,scale,unlit,picture)),'Stale headlight on pause');
    }
    rows.push({track,changed,moving});
  }
  m._free(garage);
  return rows;
}

async function run(browser,local){
  const page=await browser.newPage(local?{}:{viewport:{width:844,height:390},
    screen:{width:844,height:390},deviceScaleFactor:2,hasTouch:true,isMobile:true});
  const build=local?'local':'family',errors=[];
  if(!local)await page.addInitScript(()=>{
    // Windows WebKit exposes touch events but reports zero touch points.
    if(!navigator.maxTouchPoints)Object.defineProperty(navigator,'maxTouchPoints',{value:5});
  });
  page.on('pageerror',e=>errors.push(e.message));
  if(shots)await page.exposeFunction('saveFrame',async(track,png)=>{
    assert.ok(Number.isInteger(track) || track==='race');
    await writeFile(new URL(build+'-'+track+'.png',output),Buffer.from(png,'base64'));
  });
  const files={
    '/rnr.js':local?'web/build/native/rnr.js':'.local/family/rnr.js',
    '/rnr.wasm':local?'.local/build/native/rnr.wasm':'.local/family/rnr.wasm',
    '/library':'.local/build/game.rnrlib'
  };
  await page.route('**/*',route=>{
    const {origin:site,pathname}=new URL(route.request().url());
    if(site!==origin)return route.abort();
    if(pathname==='/')return route.fulfill({contentType:'text/html',
      body:'<!doctype html><meta name="viewport" content="width=device-width"><title>Atmosphere test</title>'});
    const path=files[pathname]??(/^\/(?:[\w-]+\/)*[\w-]+\.js$/.test(pathname)?'web'+pathname:null);
    if(!path)return route.abort();
    return route.fulfill({path:fileURLToPath(new URL(path,root))});
  });
  await page.goto(origin);
  const rows=await page.evaluate(exercise,{local,shots});
  await page.close();
  assert.deepEqual(errors,[]);
  assert.equal(rows.length,6);
  console.log('PASS',build,'atmosphere, replay and HUD. Track, changed/moving pixels:',
    rows.map(({track,changed,moving})=>track+' '+changed+'/'+moving).join(', '));
}
const browser=process.argv.includes('--webkit')?
  await webkit.launch({executablePath:process.env.RNR_WEBKIT}):
  await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,channel:process.env.CHROME_CHANNEL,
    args:process.env.CHROME_CHANNEL?['--enable-gpu']:['--enable-unsafe-swiftshader']});
try{
  await run(browser,false);
  if(!process.argv.includes('--family'))await run(browser,true);
}finally{await browser.close();}
