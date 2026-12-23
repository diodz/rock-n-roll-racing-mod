// Compare the new track material pass on and off over identical race frames.
// Both engines run in an isolated browser, with all requests fulfilled locally.
// --screenshots saves private comparisons under .cache/terrain-remaster.
// --family skips the laptop build. --webkit selects Playwright WebKit.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const root=new URL('../',import.meta.url),origin='https://terrain.invalid';
const output=new URL('.cache/terrain-remaster/',root);
const shots=process.argv.includes('--screenshots');
if(shots)await mkdir(output,{recursive:true});

async function exercise({local,shots}){
  const {default:create}=await import('/rnr.js');
  const {boot}=await import('/family/game.js');
  const {libraryView}=await import('/library.js');
  const {createRaceViews}=await import('/race-views.js');
  const {pipeline,preferences}=await import('/display.js');
  const {remaster}=await import('/remaster.js');
  const {materials:kind,materialTable}=await import('/track-materials.js');
  const {firstSeries,exampleSeries,chileSeries,installSeries,SERIES}=await import('/track-data.js');
  const read=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer());
  const m=await create({wasmBinary:await read('/rnr.wasm')});
  const library=await read('/library'),data=libraryView(library);
  function check(ok,message){if(!ok)throw Error(message);}
  check(local?m._rnr_boot():boot(m,library),'Could not start race engine');
  m._rnr_native_race(1);
  check(m._rnr_independent(1) && m._rnr_native_flow(1) && m._rnr_native_opening(1) &&
    m._rnr_native_menu(1) && m._rnr_native_shop(1) && m._rnr_native_results(1) && m._rnr_native_review(1),
    'Missing native race flow');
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
  // Snapshot the last confirmation in the garage, then ask the native map
  // loader to start each course with its own planet, route and scenery.
  for(let i=0;i<1044;i++)tick();
  tick(0x1000);
  wait(()=>m._rnr_shop_active() && ram[0x355]===10,'garage',true);
  tick();
  const size=m._rnr_state_size(),garage=m._malloc(size);
  check(garage && m._rnr_state_write(garage,size),'Cannot save the garage');
  const courses=[];
  for(let planet=0;planet<6;planet++){
    for(let race=0;race<data[0x29e+planet];race++){
      const track=data[0x2aa+data[0x2a4+planet]+race];
      if(!courses.some(c=>c.track===track))courses.push({planet,race,track,name:'track-'+track});
    }
  }
  check(courses.length===36,'Wrong track count');
  courses.push({planet:3,race:0,track:37,name:'switchback'});
  for(const cup of [firstSeries(),exampleSeries(),chileSeries()]){
    for(const [i,round] of cup.rounds.entries()){
      const {track,world}=round,planet=[2,3,4,3][world-7];
      courses.push({planet,race:0,track,name:cup.name.split(' ')[0]+'-'+(i+1),cup:{...cup,rounds:[round]}});
    }
  }

  const source=document.createElement('canvas'),canvas=document.createElement('canvas');
  // Simulate a single, late-loading private master without touching a save.
  const overrides=new Map();
  const plugin=remaster({get:id=>overrides.get(id),entry:id=>overrides.has(id),get count(){return overrides.size;}});
  // Toggle just the dedicated material layer *after* the real compositor
  // has uploaded its state. Cars, decals, UI and camera stay identical.
  const materials=128;
  let enabled;
  const draw=pipeline(canvas,{...plugin,init(gl,uniform,program){
    const update=plugin.init(gl,uniform,program),layers=uniform('layers');
    return (...args)=>{
      update(...args);
      const bits=gl.getUniform(program,layers);
      check(bits & materials,'Missing terrain layer');
      if(!enabled)gl.uniform1i(layers,bits & ~materials);
    };
  }});
  const gl=canvas.getContext('webgl2');
  const prefs=preferences({mode:'remastered',effects:'off',smooth:0,sharp:0,crt:0});
  const rows=[];
  function inspect(name,scale,wide,track,planet,save){
    const before=m._rnr_state_hash();
    const {views:[view],cameras:[pixels]}=views.render(1,{wide,hd:true,light:0,effectMap:local},[]);
    check(view.planet===planet && view.track===track,name+' wrong track or planet '+view.track+'/'+view.planet);
    check(view.finishLine?.sign,name+' missing start cell');
    check(!!view.packed!==local && view.cars.some(c=>c.bodywork),name+' missing camera maps or vehicle');
    source.width=view.width;source.height=view.height;
    const shot=save && shots && document.createElement('canvas').getContext('2d');
    function render(active,frame=m._rnr_frame(),options=prefs,camera={pixels,view}){
      enabled=active;
      check(draw(source,options,scale,{...camera,frame}),name+' lost WebGL');
      const {width,height}=canvas;
      const rgba=new Uint8Array(width*height*4);
      gl.readPixels(0,0,width,height,gl.RGBA,gl.UNSIGNED_BYTE,rgba);
      check(gl.getError()===gl.NO_ERROR,name+' WebGL error');
      return new Uint32Array(rgba.buffer);
    }
    const base=render(false);
    if(shot){
      shot.canvas.width=canvas.width*2;shot.canvas.height=canvas.height;
      shot.drawImage(canvas,0,0);
    }
    const hd=render(true);
    if(shot)shot.drawImage(canvas,canvas.width,0);
    const {width,height}=canvas,first=new Uint32Array(view.tiles.length);
    const steel=planet===0 || planet===3 || planet===5;
    const kinds=materialTable(planet);
    let changed=0,detail=0,outside=0,restored=0;
    const bodies=new Map(view.cars.filter(c=>c.bodywork).map(c=>[c.car,c]));
    const sentinel=local?65535:65531;
    for(let j=0;j<height;j++)for(let i=0;i<width;i++){
      const k=(height-1-j)*width+i;
      if(base[k]===hd[k])continue;
      const x=(i+.5)*view.width/width,y=Math.floor(j/scale);
      const n=y*view.width+Math.floor(x);
      if(view.tiles[n]>=sentinel){
        // Fragment centers can round to either side of an exact pixel edge.
        if(x===Math.floor(x) && view.tiles[n-1]<sentinel)continue;
        // A narrower remastered car exposes some formerly covered road.
        // With lighting off, those fragments must match the native patch
        // exactly in the reference. The patch's alpha is a priority mask.
        const owner=local?view.owners[n]-1:65534-view.tiles[n];
        const car=bodies.get(owner);
        if(car && view.road){
          const u=Math.floor(x)-car.x,v=y-car.y;
          if(u>=0 && u<48 && v>=0 && v<48){
            const road=view.road[owner*48*48+v*48+u];
            if(base[k]===((road|0xff000000)>>>0)){restored++;continue;}
          }
        }
        outside++;
        continue;
      }
      // Bright dots on dark metal read like pickups or route markers at
      // phone scale. Check plain road, excluding the ice and finish stripe.
      if(steel && kinds[view.tiles[n]&1023]===kind.road && !Number.isInteger(x) &&
          (hd[k]&0x808080)===0x808080 && (base[k]&0x808080)===0)
        throw Error(name+' added a white marker on dark road at '+Math.floor(x)+','+y);
      changed++;
      if(first[n]===0)first[n]=hd[k];
      else if(first[n]!==1 && first[n]!==hd[k]){detail++;first[n]=1;}
    }
    if(!wide && scale===4){
      // Pan a frozen scene by one logical pixel in both axes. Native
      // pixels and winning tiles move together. Compare the interior
      // below the HUD, outside car rectangles, at an integer 4× scale.
      const shift=view.width+1;
      const move=map=>map.slice().copyWithin(0,shift);
      const pan={...view,left:view.left+1,top:view.top+1,tiles:move(view.tiles),
        cars:view.cars.map(car=>({...car,x:car.x-1,y:car.y-1}))};
      if(view.owners)pan.owners=move(view.owners);
      if(view.effects)pan.effects=move(view.effects);
      const moved=render(true,undefined,prefs,{pixels:move(new Uint32Array(pixels)).buffer,view:pan});
      let samples=0,drift=0;
      for(let y=90;y<view.height-6;y++)for(let x=6;x<view.width-6;x++){
        if(view.tiles[y*view.width+x]>=sentinel)continue;
        if(view.cars.some(c=>x>=c.x && y>=c.y && x<c.x+48 && y<c.y+48))continue;
        for(let v=0;v<scale;v++)for(let u=0;u<scale;u++){
          const k=(height-1-y*scale-v)*width+x*scale+u;
          if(hd[k]!==moved[k+scale*(width-1)])drift++;
          samples++;
        }
      }
      check(samples>10000 && drift<samples*.001,name+' terrain drift '+drift+'/'+samples);
    }
    if(name==='track-1'){
      // A motionless camera and immutable race pixels make any changes
      // attributable to the material clock alone. No lighting commands.
      const still=(a,b)=>a.every((v,i)=>v===b[i]);
      // A driver may reject the full fragment shader on a phone. The
      // fallback must be pixel-identical to just disabling materials,
      // including the cars, HUD and artwork under the old silhouettes.
      const backup=document.createElement('canvas');
      const fallback=pipeline(backup,{...plugin,code:'#error simulated track shader rejection'});
      const context=backup.getContext('webgl2');
      function samplerCount(g){
        const p=g.getParameter(g.CURRENT_PROGRAM);
        let count=0;
        for(let i=0;i<g.getProgramParameter(p,g.ACTIVE_UNIFORMS);i++){
          const {type,size}=g.getActiveUniform(p,i);
          if(type===g.SAMPLER_2D || type===g.UNSIGNED_INT_SAMPLER_2D)count+=size;
        }
        return count;
      }
      check(samplerCount(gl)<=13,'Race shader still includes menu textures');
      for(let i=0;i<2;i++){
        check(fallback(source,prefs,scale,{scene:{art:[]}}),'Menu lost WebGL');
        check(samplerCount(context)===4,'Menu still depends on the track shader');
        check(fallback(source,prefs,scale,{pixels,view}),'Fallback lost WebGL');
        check(samplerCount(context)<=10,'Fallback still requires procedural textures');
        const result=new Uint8Array(base.byteLength);
        context.readPixels(0,0,width,height,context.RGBA,context.UNSIGNED_BYTE,result);
        check(!context.getError() && still(base,new Uint32Array(result.buffer)),'Fallback lost remastered artwork');
      }
      for(const settings of [{},{effects:'off'},{reducedMotion:true},{performance:'speed'}]){
        const opt={...prefs,effects:'medium',...settings};
        const a=render(true,0,opt),b=render(true,43,opt);
        if(Object.keys(settings).length)check(still(a,b),'Terrain motion should pause with '+JSON.stringify(settings));
        else {
          // Check visible Chem VI chemical pools, rather than counting
          // unrelated blended edges elsewhere on the track.
          let glints=0;
          for(let i=0;i<a.length;i++){
            if(a[i]===b[i])continue;
            const x=Math.floor((i%width+.5)*view.width/width),y=Math.floor((height-1-Math.floor(i/width))/scale);
            if([344,526,567].includes(view.tiles[y*view.width+x]&1023))glints++;
          }
          check(glints>10,'Chem VI surface animation missing');
          check(still(a,render(true,0,opt)),'Replaying a frame changed its artwork');
        }
      }
      if(local){
        const tile=document.createElement('canvas');
        tile.width=tile.height=8*scale;
        const ctx=tile.getContext('2d');
        ctx.fillStyle='#ff00ff';
        ctx.fillRect(0,0,tile.width,tile.height);
        overrides.set('terrain-0-13',tile);
        const plain=render(false,0),custom=render(true,0);
        let hits=0;
        for(let i=0;i<plain.length;i++){
          if(plain[i]!==0xffff00ff || plain[i]===base[i])continue;
          hits++;
          check(custom[i]===plain[i],'Terrain overwrote the private master');
        }
        check(hits>100,'Private terrain replacement was never visible');
        overrides.clear();
        check(still(hd,render(true)),'Stale private replacement after removal');
      }
    }
    check(m._rnr_state_hash()===before,name+' presentation changed simulation hash');
    check(!outside,name+' painted over '+outside+' foreground pixels');
    rows.push({name,scale,changed,detail,restored});
    if(shot)return shot.canvas.toDataURL().split(',')[1];
  }
  const seen=new Set();
  for(const {name,planet,race,track,cup} of courses){
    installSeries(m,null);
    check(m._rnr_state_read(garage,size),name+' restore failed');
    if(cup)installSeries(m,cup);
    check(m._rnr_mods(cup?SERIES:track===37?37:0,100,0),name+' invalid race');
    ram.set([planet,1,race],0x299);
    ram[0x336]=2;
    ram[0x2ab]=data[0xaf0c+planet];
    tick(confirm);
    wait(()=>m._rnr_race_active(),name+' grid');
    views.reset();
    const first=!seen.has(planet);
    seen.add(planet);
    const shot=inspect(name,first?6:2,true,track,planet,first || !!cup || track===37);
    if(shot)await window.saveFrame(name,shot);
    const live=()=>m.HEAPU8.subarray(m._rnr_race_ram());
    wait(()=>live()[0xbeb],name+' start');
    const start=live().slice(0xdc,0xf1);
    for(let i=0;i<96;i++)tick(confirm);
    const moved=live();
    check(start[1]!==moved[0xdd] || start[0x13]!==moved[0xef],name+' player did not advance');
    const next=inspect(name+'-moving',first?4:2,false,track,planet,first);
    if(next)await window.saveFrame(name+'-moving',next);
    if(name==='Skyline-1'){
      // Through the first right bend onto Skyline's first raised road.
      // Take the shot while the wheels are still in contact with the ramp.
      for(let t=96;t<360 && !live()[0xa4b];t++){
        const turn=t-108;
        tick(confirm | (turn<0 || turn>=24?0:0x100 | (turn<9?0x10:0)));
      }
      check(live()[0xa4b] && !live()[0xc7e],'Did not reach Skyline ramp');
      const ramp=inspect('ramp',6,true,track,planet,true);
      if(ramp)await window.saveFrame('ramp',ramp);
    }
  }
  m._free(garage);
  check(seen.size===6,'Missing terrain set');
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
    if(pathname==='/')return route.fulfill({body:'<!doctype html><title>Terrain test</title>',contentType:'text/html'});
    const path=files[pathname]??(/^\/(?:[\w-]+\/)*[\w-]+\.js$/.test(pathname)?'web'+pathname:null);
    if(!path)return route.abort();
    return route.fulfill({path:fileURLToPath(new URL(path,root))});
  });
  await page.goto(origin);
  const rows=await page.evaluate(exercise,{local,shots});
  await page.close();
  assert.deepEqual(errors,[]);
  assert.equal(rows.length,91);
  const restored=rows.filter(r=>r.scale===6 && r.name.startsWith('track-')).reduce((sum,r)=>sum+r.restored,0);
  assert.ok(restored>100,build+' missing restored terrain under the new cars');
  for(const {name,changed,detail} of rows)
    assert.ok(changed>1000 && detail>100,build+' '+name+' lacks material detail '+JSON.stringify({changed,detail}));
  console.log('PASS',build,rows.length,'frames. Minimum changes:',Math.min(...rows.map(r=>r.changed)),
    'pixels. Minimum subpixel detail:',Math.min(...rows.map(r=>r.detail)),'Restored under cars:',restored);
}
const browser=process.argv.includes('--webkit') ?
  await webkit.launch({executablePath:process.env.RNR_WEBKIT}) :
  await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,channel:process.env.CHROME_CHANNEL,
    args:process.env.CHROME_CHANNEL?['--enable-gpu']:['--enable-unsafe-swiftshader']});
try{
  await run(browser,false);
  if(!process.argv.includes('--family'))await run(browser,true);
}finally{await browser.close();}
