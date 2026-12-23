// Compare the race lighting texture with the Canvas 2D reference. No game
// build, server, cartridge or persistent browser profile is needed.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch(process.env.CHROME_CHANNEL?
  {channel:process.env.CHROME_CHANNEL,args:['--enable-gpu']}:{args:['--enable-unsafe-swiftshader']});
try{
  const page=await browser.newPage();
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html><canvas width="681" height="413"></canvas>'});
    if(!['/race-light.js','/display.js'].includes(path))return route.abort();
    return route.fulfill({contentType:'text/javascript',path:fileURLToPath(new URL('../web'+path,import.meta.url))});
  });
  await page.goto('http://lighting.test/');
  const results=await page.evaluate(async()=>{
    const {createGpuLighting,createLighting}=await import('./race-light.js');
    const {program,texture}=await import('./display.js');
    const canvas=document.querySelector('canvas');
    const gl=canvas.getContext('webgl2',{antialias:false,depth:false,stencil:false,premultipliedAlpha:false});
    if(!gl)throw Error('WebGL 2 unavailable');
    const unit=9,results=[];
    let cpu,tex,readback,paint,probe;
    function init(){
      cpu=createLighting();
      tex=texture(gl,unit);
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      readback=gl.createFramebuffer();
      paint=createGpuLighting(gl,unit,tex);
      // A one-pixel stand-in for the compositor checks that lighting restored
      // the program and left a correctly sized texture bound to its sampler.
      probe=program(gl,`#version 300 es
        void main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}`,`#version 300 es
        precision highp float;
        uniform sampler2D light;
        out vec4 color;
        void main(){
          ivec2 size=textureSize(light,0);
          color=vec4(size%256,size/256)/255.;
        }`);
      gl.useProgram(probe);
      gl.uniform1i(gl.getUniformLocation(probe,'light'),unit);
    }
    init();
    const high={effects:'high'};
    const view={width:342,height:224,light:new Float32Array([
      1.025,1.025,.98,5,
      0,44.5,31,16,6.5,.32, 0,1.5,137,17.7,7.18,.235,
      1,185.6,111.25,8,8,.4, 2,132.3,63.2,12,12,.46,
      3,203,167,24,24,.35,
      // Overlap a shadow, brake, boost and spark in that order.
      0,85.5,135,16,6.5,.32, 1,84,135,8,8,.4, 2,85,135,12,12,.46,
      4,83.5,135,1,1,.87, 4,20.5,6,1,1,.87,
      ...Array.from({length:9},(_,i)=>[5+i,60+i*9,201.5,1.5,1.5,.48]).flat()
    ])};
    function check(name,opt=high,scale=2){
      const expect=(ok,what)=>{if(!ok)throw Error(name+' failed '+what);};
      const ref=cpu(view,opt),fx=paint(view,opt,probe);
      expect(!!fx===!!ref&&!!fx===(opt.effects!=='off'&&!!view.light),'enabled state');
      expect(gl.getError()===gl.NO_ERROR,'WebGL call');
      expect(!gl.getParameter(gl.FRAMEBUFFER_BINDING)&&!gl.isEnabled(gl.BLEND),'state restore');
      expect(gl.getParameter(gl.CURRENT_PROGRAM)===probe,'program restore');
      expect(gl.getParameter(gl.VIEWPORT).join()===[0,0,canvas.width,canvas.height].join(),'viewport');
      if(!ref)return;
      expect(!!fx.unchanged===!!ref.unchanged,'cache status');
      if(!fx.unchanged)expect(fx.tint?.length===3&&fx.tint.every((value,i)=>value===view.light[i]),'tint');
      const {width:w,height:h}=ref.canvas;
      expect(w===view.width*scale&&h===view.height*scale,'reference scale');
      const size=new Uint8Array(4);
      gl.drawArrays(gl.POINTS,0,1);
      gl.readPixels(canvas.width>>1,canvas.height>>1,1,1,gl.RGBA,gl.UNSIGNED_BYTE,size);
      expect(size[0]+256*size[2]===w&&size[1]+256*size[3]===h,'texture size '+size);
      const a=ref.canvas.getContext('2d').getImageData(0,0,w,h).data,b=new Uint8Array(a.length);
      gl.bindFramebuffer(gl.FRAMEBUFFER,readback);
      gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,tex,0);
      expect(gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE,'readback attachment');
      // Texture row zero is game row zero. The final display shader flips Y.
      gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,b);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      expect(gl.getError()===gl.NO_ERROR,'readback');
      // Do not dilute errors by averaging over untouched transparent pixels.
      // Allow one extra rounding level under overlapping soft gradients.
      // Keep the original checks for native ellipses and single sparks.
      const edge=i=>{
        const x=(i/4%w+.5)/scale,y=(Math.floor(i/4/w)+.5)/scale;
        const p=view.light;
        for(let j=4;j<p.length;j+=6){
          if(p[j]!==0)continue;
          const r=Math.hypot((x-p[j+1])/p[j+3],(y-p[j+2])/p[j+4]);
          if(Math.abs(r-1)*Math.min(p[j+3],p[j+4])*scale<=1.5)return true;
        }
        return false;
      };
      let active=0,sum=0,peak=0,over4=0;
      for(let i=0;i<a.length;i+=4){
        if(!(a[i+3]||b[i+3]||b[i]||b[i+1]||b[i+2]))continue;
        ++active;
        let delta=0;
        for(let k=0;k<4;k++){
          const premul=k===3?a[i+3]:Math.round(a[i+k]*a[i+3]/255);
          const error=Math.abs(premul-b[i+k]);
          sum+=error;
          delta=Math.max(delta,error);
        }
        peak=Math.max(peak,delta);
        if(delta>4){
          expect(view.cars?delta<=5:edge(i),'interior error '+delta+' at '+(i/4%w)+','+Math.floor(i/4/w));
          over4++;
        }
      }
      if(view.cars)expect(over4<=.001*active,'accumulated gradient rounding');
      results.push({name,scale,active,mean:sum/(4*Math.max(1,active)),peak,over4});
    }
    check('high');
    view.light=view.light.slice();
    check('paused copy');
    view.light[5]+=50;
    check('mutated in place');
    view.light[0]=.97;
    check('tint change');
    check('reduced flash',{...high,reducedFlash:true});
    check('reduced motion',{...high,reducedMotion:true},1);
    check('low',{effects:'low'},1);
    check('speed',{...high,performance:'speed'},1);
    check('off',{effects:'off'});
    view.light[3]=13;
    check('worker reduced motion',high,1);
    view.width=256;
    check('narrow',high,1);
    view.light[3]=5;
    check('narrow high');
    view.light=view.light.subarray(0,4);
    check('tint only');
    view.light=new Float32Array([1,1,1,5,4,.5,1,1,1,.87,7,255.5,223.5,.5,.5,.5]);
    check('corner particles');
    // Native maximum is four lights for each of four cars plus 96 particles.
    const commands=[];
    for(let i=0;i<4;i++){
      const x=43+i*53,y=30+i*40;
      commands.push(0,x+1.5,y+6,16,6.5,.32,1,x-12,y,8,8,.4,
        2,x-12,y,12,12,.46,3,x,y,24,24,.35);
    }
    for(let i=0;i<96;i++)commands.push(4+i%10,2.5+i*2,214,.5,.5,.48);
    view.light=new Float32Array([1.055,.99,.966,5,...commands]);
    check('full list');
    const loss=gl.getExtension('WEBGL_lose_context');
    if(loss){
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('WebGL restoration timeout')),5000);
        canvas.addEventListener('webglcontextlost',e=>{
          e.preventDefault();
          setTimeout(()=>loss.restoreContext(),0);
        },{once:true});
        canvas.addEventListener('webglcontextrestored',()=>{clearTimeout(timer);resolve();},{once:true});
        loss.loseContext();
      });
      init();
      check('restored');
    }
    view.planet=2;
    view.cars=Array.from({length:4},(_,i)=>({
      car:i,x:19+i*53,y:4+i*40,hp:4,heading:i*7,clearance:i*5
    }));
    view.effects=new Uint16Array(view.width*view.height).fill(65535);
    view.sprites=Array.from({length:24},(_,i)=>{
      const x=4+29*(i%8),y=110+31*Math.floor(i/8);
      view.effects[(y+8)*view.width+x+8]=8*128+88;
      return {tile:74,size:16,attr:1,x,y};
    });
    check('four cars and 24 bolts');
    check('frozen lights');
    view.cars[1].heading=22;
    check('turn in place');
    check('soft shadows',{effects:'low'},1);
    check('steady lamps',{...high,reducedMotion:true,reducedFlash:true},1);
    view.light=undefined;
    check('missing commands');
    return results;
  });
  console.table(results.map(r=>({...r,mean:+r.mean.toFixed(3)})));
  for(const {name,mean,peak,over4,active} of results){
    // Canvas and the shader differ at antialiased ellipse boundaries.
    assert.ok(mean<=1&&peak<=32&&over4<=.25*active,name+' differs from Canvas 2D');
  }
  if(!results.some(r=>r.name==='restored'))console.log('SKIP: WEBGL_lose_context unavailable.');
  console.log('PASS: GPU lighting agrees with Canvas 2D at 1x and 2x.');
}finally{
  await browser.close();
}
