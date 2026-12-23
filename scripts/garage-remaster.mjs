// Exercise the exact sprite records sent by the WebAssembly game. All HTTP
// requests terminate locally. Pass --screenshots to keep the three menus.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const browser=process.argv.includes('--webkit')?await webkit.launch({executablePath:process.env.RNR_WEBKIT}):
  await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,
  channel:process.env.CHROME_CHANNEL,args:['--enable-unsafe-swiftshader']});
const root=new URL('../',import.meta.url),origin='https://garage.invalid';
const shots=process.argv.includes('--screenshots');
async function run(local){
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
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
  const result=await page.evaluate(async ({local,shots})=>{
    const {default:create}=await import('/rnr.js');
    const {atCount,prepare}=await import('/family/game.js');
    const {familyEngine}=await import('/engine.js');
    const {original}=await import('/family/rules.js');
    const {familyVehicles}=await import('/motorsport.js');
    const {pipeline,preferences}=await import('/display.js');
    const {remaster}=await import('/remaster.js');
    const {drawGarage}=await import('/garage-art.js');
    const read=async path=>new Uint8Array(await (await fetch(path)).arrayBuffer());
    const m=await create({wasmBinary:await read('/rnr.wasm')}),library=await read('/library');
    const canvas=document.createElement('canvas'),source=document.createElement('canvas');
    const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
    const pack={get:()=>null,entry:()=>null,count:0};
    const draw=pipeline(canvas,remaster(pack));
    const prefs=preferences({mode:'remastered',effects:'off',smooth:0,sharp:0,crt:0});
    const previews={},covered=[];
    function check(ok,reason){if(!ok)throw Error(reason);}
    // The career opens with one set of parts. Also exercise every sprite
    // record used by upgrades, the gameplay editor and custom weapons.
    function catalogue(scene,data){
      const s=scene.sprites.slice();
      const sheet=document.createElement('canvas').getContext('2d');
      sheet.canvas.width=7*192;sheet.canvas.height=4*156;
      const icons=new Set();
      for(let row=0;row<4;row++){
        for(let i=0;i<4;i++)s[58+i*4]=i*64+row*4;
        const tiles=[0,4,8,12,64,68,72,76,255,254,253];
        for(let i=0;i<3;i++)s[74+i*4]=tiles[row*3+i]??255;
        c.clearRect(0,0,c.canvas.width,c.canvas.height);
        drawGarage(c,{...scene,sprites:s},6,pack,data);
        for(let i=0;i<7;i++){
          if(row===3&&i===6)continue;
          const x=(s[56+4*i]+1)*6,y=(s[57+4*i]+1)*6;
          const pixels=c.getImageData(x,y,180,144).data;
          let hash=0,lit=0;
          for(let k=0;k<pixels.length;k+=4){
            if(Math.max(pixels[k],pixels[k+1],pixels[k+2])>120)lit++;
            hash=Math.imul(hash,31)+pixels[k];
          }
          check(lit>300,'Missing socket '+i+' row '+row);
          icons.add(hash);
          if(shots)sheet.drawImage(c.canvas,x,y,180,144,i*192+6,row*156+6,180,144);
        }
      }
      check(icons.size===27,'Duplicated or absent equipment art');
      if(shots)previews.catalogue=sheet.canvas.toDataURL().split(',')[1];
      c.clearRect(0,0,c.canvas.width,c.canvas.height);
    }
    function inspect(name,frame,scale){
      const {scene}=frame,{mode,sprites:s}=scene,menuPixels=new Uint32Array(frame.pixels);
      const before=menuPixels.slice();
      const data={scene,menuPixels};
      c.canvas.width=256*scale;c.canvas.height=224*scale;
      check(!drawGarage(c,scene,scale,pack,{}),'Missing source');
      check(!drawGarage(c,{...scene,brightness:0},scale,pack,data),'Fade');
      if(scene.background)check(!drawGarage(c,scene,scale,{entry:()=>true},data),'Private background');
      if(name==='family-parts'&&scale===6)catalogue(scene,data);
      if(mode===4){
        drawGarage(c,scene,scale,{entry:id=>id==='part-23'},data);
        check(!c.getImageData((s[56]+12)*scale,(s[57]+12)*scale,1,1).data[3],'Private engine override');
        c.clearRect(0,0,c.canvas.width,c.canvas.height);
      }
      check(drawGarage(c,scene,scale,pack,data),name+' missing garage art');
      const pixels=c.getImageData(0,0,c.canvas.width,c.canvas.height).data;
      function transparent(x,y,w,h,label){
        for(let j=y*scale;j<(y+h)*scale;j++)for(let i=x*scale;i<(x+w)*scale;i++)
          if(pixels[(j*c.canvas.width+i)*4+3])throw Error(name+' covered '+label+' at '+i/scale+','+j/scale);
      }
      function detailed(x,y,w,h){
        let changed=0;
        for(let j=y;j<y+h;j++)for(let i=x;i<x+w;i++){
          const k=(j*c.canvas.width+i)*scale*4;
          if(pixels[k+3] && pixels[k]!==pixels[k+4*(scale-1)])changed++;
        }
        check(changed>w*h*.04,name+' lacks '+scale+'x detail at '+x+','+y);
      }
      if(mode===10){
        transparent(s[8],s[9],64,64,'driver');transparent(s[4],s[5],64,64,'rival');
        for(let i=0;i<5;i++){
          const x=16+i*32,ink=menuPixels[161*256+x];
          for(const y of [161,182])for(let k=x;k<x+31;k++){
            const q=(y*c.canvas.width+k)*scale*4;
            for(let j=0;j<3;j++)check(pixels[q+j]===(ink>>8*j&255),'Changed selection border');
          }
          detailed(17+i*32,162,30,20);
        }
        for(let i=0;i<3;i++){
          transparent(212,160+20*i,30,8,'gauges');
          detailed(190,156+i*20,16,16);
        }
      }else{
        const merchant=mode===6?16:24;
        transparent(merchant,merchant-8,64,64,'merchant');
        for(let y=16;y<72;y++)for(let x=104;x<239;x++){
          const rgb=menuPixels[256*y+x]&0xffffff;
          if(!rgb||rgb===0xffffff)transparent(x,y,1,1,'label');
        }
        if(mode===4){
          for(let i=56;i<84;i+=4){
            const x=s[i],y=s[i+1];
            if(y===224)continue;
            transparent(x,y,32,1,'cursor');transparent(x,y+25,i<72?14:32,6,'level');
            detailed(x+1,y+1,30,24);
          }
        }else{
          for(let y=198;y<204;y++)for(let x=56;x<248;x++)
            if(menuPixels[y*256+x]===0xffffffff)transparent(x,y,1,1,'selection pointer');
          transparent(20,104,32,1,'buy cursor');
          for(const {x,y,under} of scene.art)if(under){
            for(let k=0;k<under.length;k++)if(!under[k]&&x+k%48<256)
              transparent(x+k%48,y+Math.floor(k/48),1,1,'crane');
          }
          detailed(72,176,44,20);
        }
      }
      check(before.every((p,i)=>menuPixels[i]===p),'Mutated frame');
      if(shots && scale===6){
        source.width=256;source.height=224;
        source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(frame.pixels),256,224),0,0);
        check(draw(source,prefs,scale,data),'Lost WebGL context');
        previews[name]=canvas.toDataURL().split(',')[1];
      }
      covered.push(name+'-'+scale);
    }
    for(const variant of ['original','family','rocket']){
      const rules=variant==='original'?original():{...original(),vehicles:familyVehicles()};
      const game=local?familyEngine(m,m._rnr_boot(),rules):prepare(m,library,rules);
      if(local)game.bootTitle();
      let frame;
      window.postMessage=(data,transfer)=>{frame=structuredClone(data,{transfer});game.ack();};
      atCount(game,2);game.display(3,true,0);
      let previous,age;
      for(let t=0;t<3000&&!game.racing();t++){
        const {mode,turn,phase,choice}=game.status,key=[mode,turn,phase,choice].join('/');
        if(previous!==key){previous=key;age=0;}
        const pads=[0,0,0,0];
        if(mode===12 && age%100===70)pads[0]=0x8000;
        if(!turn && (mode===6 && [68,200].includes(age)||mode===10 && age===72||mode===4 && age===80)){
          game.show();
          const title=mode===4?'parts':mode===10?'garage':age===68?'dealer':'crane';
          for(const scale of [2,4,6])inspect(variant+'-'+title,frame,scale);
          if(mode===4)break;
        }
        if(!turn&&mode===6&&variant==='rocket'&&[70,75,80].includes(age))pads[0]=0x100;
        if(!turn&&mode===10&&age===72)pads[0]=0x100;
        if([6,10,24].includes(mode)&&age===140)pads[turn]=0x8000;
        game.advance(pads,pads,true,-1,true);age++;
      }
      game.dispose();
    }
    return {covered,previews};
  },{local,shots});
  await page.close();
  assert.deepEqual(errors,[]);
  assert.equal(new Set(result.covered).size,36,'Missing scene or scale');
  if(shots){
    const out=new URL('.cache/garage-remaster/',root);
    await mkdir(out,{recursive:true});
    for(const [name,png] of Object.entries(result.previews))
      await writeFile(new URL((local?'local-':'')+name+'.png',out),Buffer.from(png,'base64'));
  }
  console.log('PASS',local?'Local':'Family','garage, dealer, delivery and parts',result.covered.length,'scene/scale checks and 27 sockets');
}
try{
  await run(false);
  if(!process.argv.includes('--family'))await run(true);
}finally{await browser.close();}
