// Real pad inputs and native frames, then the production WebGL compositor.
// All browser requests terminate inside this process. --screenshots keeps
// local comparisons under .cache without publishing any private game data.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium}=createRequire(import.meta.url)('playwright');
const root=new URL('../../',import.meta.url),origin='https://cars.invalid';
const shots=process.argv.includes('--screenshots');
async function run(browser,local,rocket,output){
  const page=await browser.newPage(),errors=[],build=local?'local':'family';
  page.on('pageerror',e=>errors.push(e.message));
  const files={
    '/rnr.js':local?'web/build/native/rnr.js':'.local/family/rnr.js',
    '/rnr.wasm':local?'.local/build/native/rnr.wasm':'.local/family/rnr.wasm',
    '/library':'.local/build/game.rnrlib'
  };
  await page.route('**/*',route=>{
    const {origin:site,pathname}=new URL(route.request().url());
    if(site!==origin)return route.abort();
    if(pathname==='/')return route.fulfill({body:'<!doctype html><title>Vehicle test</title>',contentType:'text/html'});
    const path=files[pathname]??(/^\/(?:[\w-]+\/)*[\w-]+\.js$/.test(pathname)?'web'+pathname:null);
    if(!path)return route.abort();
    return route.fulfill({path:fileURLToPath(new URL(path,root))});
  });
  await page.goto(origin);
  const {results,comparison}=await page.evaluate(async({local,shots,rocket})=>{
    const {default:create}=await import('/rnr.js');
    const {atCount,prepare}=await import('/family/game.js');
    const {familyEngine}=await import('/engine.js');
    const {original}=await import('/family/rules.js');
    const {firstSeries,SERIES}=await import('/track-data.js');
    const {familyVehicles,designs}=await import('/motorsport.js');
    const {dealerPalettes,createShowroom}=await import('/showroom.js');
    const {rocketMaster,takeRocketMasters,useRocketMasters}=await import('/coachwork.js');
    const {modelMaster}=await import('/bodywork.js');
    const {libraryView}=await import('/library.js');
    const {createRaceViews}=await import('/race-views.js');
    const {pipeline,preferences}=await import('/display.js');
    const {remaster}=await import('/remaster.js');
    const read=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer());
    const m=await create({wasmBinary:await read('/rnr.wasm')});
    const library=await read('/library'),paints=dealerPalettes(libraryView(library));
    const rules={...original(),vehicles:familyVehicles(),circuit:SERIES,series:firstSeries(),
      fleet:{cars:[{...designs[rocket?3:2],color:3}],seats:[0,1,0,0]}};
    function start(settings){
      if(!local)return prepare(m,library,settings);
      const engine=familyEngine(m,m._rnr_boot(),settings);
      engine.bootTitle();
      return engine;
    }
    let game=start(rules);
    if(rocket){
      const packed=takeRocketMasters();
      check(packed?.length===17*9*288*144,'Missing packed masters');
      useRocketMasters(structuredClone(packed,{transfer:[packed.buffer]}));
    }
    if(local && rocket){
      // The extra laptop seats can see a pit lane and its HD overlay together.
      const pit=createShowroom({dealer:paints,paints});
      let bounds;
      for(const scale of [1,6,2,4,1]){
        const ctx={save(){},restore(){},drawImage(img,...args){
          check(img.width===224*scale && img.height===120*scale,'Wrong pit image scale');
          const rect=args.slice(-4).join(',');
          bounds??=rect;
          check(rect===bounds,'Pit framing changed at '+scale);
        }};
        pit.car(ctx,5,34,35,188,109,4,scale);
      }
    }
    let frame;
    window.postMessage=(data,transfer)=>{frame=structuredClone(data,{transfer});game.ack();};
    const canvas=document.createElement('canvas'),source=document.createElement('canvas');
    const draw=pipeline(canvas,remaster({get:()=>null,entry:()=>null,count:0}));
    const gl=canvas.getContext('webgl2');
    const prefs=preferences({mode:'remastered',effects:'off',smooth:0,sharp:0,crt:0});
    const results=[];
    const rows=rocket?['parked','fleet','climb','ramp']:['parked','fleet','climb','grid'];
    const sheet=shots && document.createElement('canvas').getContext('2d');
    if(sheet){
      sheet.canvas.width=720;sheet.canvas.height=52+rows.length*304;
      sheet.fillStyle='#080b16';sheet.fillRect(0,0,720,sheet.canvas.height);
      sheet.fillStyle='#fff';sheet.font='bold 18px monospace';sheet.textAlign='center';
      sheet.fillText('BASE ART',184,32);
      sheet.fillStyle='#dbff63';sheet.fillText('REMASTERED · 6×',536,32);
    }
    function check(ok,reason){if(!ok)throw Error(reason);}

    // Render twice with the same lights, track, labels and native RGBA.
    // Withhold one car's HD art for the reference. A plain upscale would
    // leave each of its native pixels a solid block, even at 6×.
    const key=rocket?'hatch':'bodywork';
    function inspect(name,index=0,pitch=0,scale=6,model=index?7:3){
      const view=frame.views?.[index],scene=frame.scene,menu=!!scene;
      const item=menu?scene.art.find(a=>rocket?a.hatch:a.bodywork?.model===model && a.paint===4):
        view.cars.find(c=>c.car===index);
      const body=item?.[key];
      check(body,name+' missing '+key);
      const {x,y,width=48,height=48}=item;
      if(!menu)check(body.pitch===pitch && body.heading===item.heading,name+' wrong tilt or heading');
      if(rocket){
        if(!menu)check(item.model===(index?3:5) && item.frame===-1,name+' wrong chassis');
        check(body.paint===(index?5:4),name+' wrong paint');
      }else{
        // P2 buys a stock car but races Firefly in Jade. A seat number
        // used as a body index would incorrectly pick Atlas in this case.
        check(body.model===model,name+' wrong design');
        check(model>=5?body.custom===(index?3:2):body.paint===4,name+' wrong paint');
        check(body.colors.length===5,name+' missing enamel colors');
        if(menu){
          check(item.under?.length===width*height && item.mask.length===width*height,name+' missing backdrop');
          check(item.under.every((c,i)=>!!c===!!item.mask[i]),name+' inconsistent foreground mask');
        }else check(view.road?.length===4*48*48,name+' missing road');
      }
      source.width=view?.width??256;source.height=224;
      if(menu)source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.pixels),256,224),0,0);
      const pixels=frame.cameras?.[index];
      function render(enabled){
        const data=menu?{scene:enabled?scene:{...scene,art:scene.art.filter(a=>a!==item)}}:
          {pixels,view:enabled?view:{...view,cars:view.cars.map(c=>c===item?{...c,[key]:undefined}:c)}};
        check(draw(source,prefs,scale,data),'Lost WebGL context');
        if(sheet && rows.includes(name)){
          const left=Math.round((x+24)*canvas.width/source.width)-168;
          sheet.drawImage(canvas,left,y*scale,336,288,enabled?368:16,52+rows.indexOf(name)*304,336,288);
        }
        const out=new Uint8Array(canvas.width*canvas.height*4);
        gl.readPixels(0,0,canvas.width,canvas.height,gl.RGBA,gl.UNSIGNED_BYTE,out);
        check(gl.getError()===gl.NO_ERROR,name+' WebGL error');
        return new Uint32Array(out.buffer);
      }
      const base=render(false),hd=render(true);
      let detail=0,changed=0,outside=0,color=0,matched=0,extended=0;
      const master=rocket && !menu && scale===6?rocketMaster(body):null;
      // A foreground car with a narrower replacement can expose a
      // sliver of a previously hidden hatch. Only accept pixels in a
      // transparent part of the actual replacement, in native z order.
      const front=new Map();
      if(rocket && !menu)for(const car of view.cars.slice(view.cars.indexOf(item)+1)){
        if(car.bodywork)front.set(car.car,{...car,master:modelMaster(car.bodywork)});
      }
      const samples=new Map();
      // Widescreen maps 342 source pixels onto 1024/3 pixels per scale.
      // Sample at fragment centers, as in display.js.
      for(let j=0;j<canvas.height;j++)for(let i=0;i<canvas.width;i++){
        const k=(canvas.height-1-j)*canvas.width+i;
        if(base[k]===hd[k])continue;
        const u=Math.floor((i+.5)*source.width/canvas.width),v=Math.floor(j/scale);
        const pos=(v-y)*width+u-x,n=v*source.width+u;
        const owner=menu?null:view.packed?65534-view.tiles[n]:view.owners[n]-1;
        const owned=menu?item.mask[pos]:owner===index;
        if(u<x || u>=x+width || v<y || v>=y+height || (menu && !owned)){outside++;continue;}
        if(!menu && !owned && rocket){
          const car=front.get(owner);
          if(!car){outside++;continue;}
          const col=Math.floor(((i+.5)*source.width/canvas.width-car.x)*6);
          const row=Math.floor(((j+.5)/scale-car.y)*6);
          if(col<0||col>=288||row<0||row>=288||car.master.pixels[row*288+col]){outside++;continue;}
        }
        if(!menu && !rocket && owner===-1 && !(view.road[index*48*48+pos]>>>24)){outside++;continue;}
        changed++;
        if(!owned)extended++;
        if(master){
          const col=Math.floor(((i+.5)*source.width/canvas.width-x)*scale);
          if(hd[k]===master.pixels[(j-y*scale)*master.width+col])matched++;
        }
        // At phone scales the compositor resamples the master. Check
        // red/green dominance rather than exact palette matches.
        const r=hd[k]&255,g=hd[k]>>8&255,b=hd[k]>>16&255;
        if(index?g>Math.max(r,b)+45:r>Math.max(g,b)+45)color++;
        if(!samples.has(pos))samples.set(pos,hd[k]);
        else if(samples.get(pos)!==hd[k] && samples.get(pos)!==-1){detail++;samples.set(pos,-1);}
      }
      // Allow for WebGL's texture-coordinate rounding along thin edges.
      if(master)check(matched>=changed*.95,name+' wrong HD pose or stale texture');
      const evidence=shots?canvas.toDataURL().split(',')[1]:undefined;
      results.push({name,changed,detail,outside,color,extended,evidence});
    }

    // Purchase a red dealer car, visit the parts shop and launch both cars.
    const idle=[0,0,0,0],ok=0x8000,right=0x100,left=0x200,jets=[0x40,0x40,0,0];
    const step=pads=>game.advance(pads,pads,true,-1,true);
    atCount(game,2);game.display(3,true,0);
    let previous,age,visited=false;
    for(let t=0;t<5000 && !game.racing();t++){
      const {mode,turn,phase,choice}=game.status,key=[mode,turn,phase,choice].join('/');
      if(previous!==key){previous=key;age=0;}
      const pads=idle.slice();
      if(mode===12 && age%100===70)pads[0]=ok;
      if(!turn && mode===6){
        if(age===68 || age===110){game.show();inspect(age===68?'parked':'turning');}
        if(!rocket && age===68){inspect('air-blade',0,0,6,4);inspect('dirt-devil',0,0,6,2);}
        if(rocket && [70,75,80].includes(age))pads[0]=right;
      }
      if(!turn && mode===10 && age===72){
        if(!visited){game.show();inspect('garage');}
        pads[0]=visited?left:right;
      }
      if(!turn && mode===4 && age===80){game.show();inspect('parts');visited=true;pads[0]=ok;}
      if([6,10,24].includes(mode) && age===140)pads[turn]=ok;
      step(pads);age++;
    }
    check(visited && game.racing(),'Could not reach the grid');
    const race=()=>m.HEAPU8.subarray(m._rnr_race_ram());
    for(let i=0;i<240 && !race()[0xbeb];i++)step(idle);
    check(race()[0xbeb],'Race did not start');
    let cameras=local && createRaceViews(m,paints,rules.fleet);
    function show(){
      if(local)frame=cameras.render(3,{wide:true,hd:true,effectMap:true,light:0},[]);
      else game.show();
      check(!!frame.views[0].packed!==local,'Expected desktop and packed Family layouts');
    }
    show();inspect('grid');inspect('fleet',1);inspect('medium',0,0,4);
    step(jets);
    for(let i=1;i<90;i++){
      step(idle);
      if(i===10){show();inspect('climb',0,4);inspect('phone',1,4,2);}
      if(i===40){show();inspect('descent',0,-4);}
    }
    // Steer both cars through Skyline's first right turn. Confirm that
    // the grounded ramp pose differs from both a jump and level driving.
    const steer=t=>ok|(t<0||t>=24?0:right|(t<9?0x10:0));
    for(let t=0;t<250;t++){
      game.advance([steer(t-108),steer(t-105),0,0],idle,true,-1,true);
      const r=race();
      if(r[0xb37]===22 && r[0xa4b]>0 && !r[0xc7e]){
        show();inspect('ramp',0,2);break;
      }
    }
    game.dispose();
    if(!rocket){
      // Versus lets us change planets without simulating a full career.
      // The final two dealer models are sold on the fifth planet. Use
      // the same race to cover the remaining Fleet bodies on both seats.
      const fleet={cars:[{...designs[0],color:2},{...designs[1],color:3}],seats:[1,2,0,0]};
      game=start({...original(),vehicles:familyVehicles(),fleet});
      game.display(3,true,0);
      if(local)cameras=createRaceViews(m,paints,fleet);
      const ram=m.HEAPU8.subarray(m._rnr_career_ram());
      function wait(ready){
        for(let t=0;t<700 && !ready();t++)step(idle);
        check(ready(),'Versus stalled at '+JSON.stringify(game.status));
      }
      function menu(mode,seat=0){
        wait(()=>ram[0x355]===mode && ram[0x35f]===15 && ram[0x33c]===seat);
        step(idle);
      }
      function tap(key,seat=0){
        const buttons=idle.slice();
        buttons[seat]=key;
        game.advance(buttons,idle,true,-1,true);step(idle);
      }
      game.restore(16);tap(0x1000);
      wait(()=>m._rnr_opening_active()===2);
      tap(0x800);tap(ok);tap(0x400);tap(ok);
      wait(()=>m._rnr_opening_active()===4);tap(ok);
      for(const mode of [24,6])for(const seat of [0,1]){menu(mode,seat);tap(ok,seat);}
      menu(10);tap(right);tap(right);tap(ok);
      menu(24);
      for(let i=0;i<4;i++)tap(right);
      tap(ok);
      for(const seat of [0,1]){
        menu(10);tap(left,seat);tap(left,seat);tap(ok,seat);
        menu(6,seat);
        if(!seat){
          game.show();inspect('battle-trak',0,0,6,0);inspect('havac',0,0,6,1);
        }else tap(right,seat);
        tap(ok,seat);
      }
      menu(10);tap(ok);tap(ok,1);
      wait(game.racing);
      wait(()=>race()[0xbeb]);
      show();inspect('kestrel',0,0,6,5);inspect('atlas',1,0,6,6);
      game.dispose();
    }
    return {results,comparison:shots?sheet.canvas.toDataURL().split(',')[1]:undefined};
  },{local,shots,rocket});
  await page.close();
  assert.deepEqual(errors,[]);
  assert.equal(results.length,rocket?11:17,'Did not reach Skyline ramp');
  if(!rocket)assert.ok(results.some(r=>r.extended>100),'Custom silhouettes clipped to original car outlines');
  if(comparison)await writeFile(new URL(build+'-comparison.png',output),Buffer.from(comparison,'base64'));
  for(const {name,changed,detail,outside,color,evidence} of results){
    if(evidence)await writeFile(new URL(build+'-'+name+'.png',output),Buffer.from(evidence,'base64'));
    assert.equal(outside,0,name+' drew over another object');
    assert.ok(changed>100 && detail>25,name+' lacks fine detail: '+JSON.stringify({changed,detail}));
    assert.ok(color>10,name+' lost its paint');
  }
  console.log('PASS',build,rocket?'Rocket':'Vehicles','WebGL detail and coverage',results.map(r=>r.name+'='+r.detail).join(' '));
}

export async function testModels(rocket){
  const output=new URL(rocket?'.cache/rocket-remaster/':'.cache/model-remaster/',root);
  if(shots)await mkdir(output,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,channel:process.env.CHROME_CHANNEL,
    args:process.env.CHROME_CHANNEL?['--enable-gpu']:['--enable-unsafe-swiftshader']});
  try{
    await run(browser,false,rocket,output);
    if(!process.argv.includes('--family'))await run(browser,true,rocket,output);
  }finally{await browser.close();}
}
