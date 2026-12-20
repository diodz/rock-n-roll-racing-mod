import {texture} from './display.js';
import {createPortraits} from './portraits.js';
import {drawHud} from './hd-hud.js';
import {drawLabels} from './hd-labels.js';
import {decalArt} from './decal-art.js';
import {drawHDPit} from './pit.js';
import {createGpuLighting,createLighting} from './race-light.js';
import {surfaceArt,surfaces} from './surface-art.js';
import {crashArt} from './crash-art.js';
import {rocketMaster,rocketScale} from './coachwork.js';

// Resolve only the winning opaque source. A vehicle cannot paint over a
// higher-priority sprite, bridge or dashboard.
const code=`
uniform highp usampler2D cells;
uniform highp usampler2D owners;
uniform highp usampler2D effectMap;
uniform sampler2D effects;
uniform sampler2D terrain;
uniform sampler2D racers;
uniform sampler2D panels;
uniform sampler2D menu;
uniform sampler2D backdrop;
uniform sampler2D reference;
uniform sampler2D lighting;
uniform vec3 tint;
uniform vec2 scroll;
uniform vec4 positions[4];
uniform int layers;
vec4 over(vec4 c,vec4 art){return vec4(mix(c.rgb,art.rgb,art.a),c.a);}
vec4 compose(vec4 c,vec2 p){
  if((layers&1)==0){
    if((layers&2)!=0){
      vec2 q=mod(p+scroll,vec2(textureSize(reference,0)));
      vec4 original=texelFetch(reference,ivec2(q),0);
      if(original.a>.99 && delta(pixel(ivec2(p)),original)<.014)
        c=over(c,texture(backdrop,q/vec2(textureSize(reference,0))));
    }
    if((layers&4)!=0)c=over(c,texture(menu,p/sourceSize));
    return c;
  }
  int word=int(texelFetch(cells,ivec2(p),0).r);
  // Family needs only the terrain ID and flips. The top five reserved
  // words encode the four car numbers and the non-vehicle sentinel.
  bool compact=(layers&32)!=0;
  int owner=65535-word;
  if(compact&&owner<=4)word=65535;
  if(word!=65535){
    int id=word&1023;
    vec2 local=mod(p+scroll,8.);
    if((word&16384)!=0)local.x=8.-local.x;
    if((word&32768)!=0)local.y=8.-local.y;
    vec2 tile=vec2(id&31,id>>5);
    c=over(c,texture(terrain,(tile+clamp(local/8.,0.,.99999))/32.));
    if((layers&8)!=0){
      c.rgb*=tint;
      vec4 light=texture(lighting,p/sourceSize);
      c.rgb=c.rgb*(1.-light.a)+light.rgb;
    }
  }else{
    int car=(compact?owner:int(texelFetch(owners,ivec2(p),0).r))-1;
    if(car>=0 && car<4 && positions[car].w>.5){
      vec2 q=clamp((p-positions[car].xy)/48.,0.,.99999);
      if(positions[car].z>.5)q.x=1.-q.x;
      c=over(c,texture(racers,vec2((float(car)+q.x)*.25,q.y)));
    }
    if(car>=0 && car<4 && (layers&8)!=0){
      float highlight=clamp((positions[car].y+26.-p.y)*.004,-.052,.07);
      c.rgb*=mix(vec3(1.),tint,.4)+vec3(highlight);
    }
    if(car<0 && (layers&16)!=0){
      int addr=int(texelFetch(effectMap,ivec2(p),0).r);
      if(addr!=65535){
        vec2 sub=fract(p);
        if((addr&16384)!=0)sub.x=1.-sub.x;
        if((addr&32768)!=0)sub.y=1.-sub.y;
        vec2 pos=vec2(addr&127,(addr>>7)&127);
        c=over(c,texture(effects,(pos+clamp(sub,0.,.99999))/128.));
      }
    }
  }
  if(p.y<84.)c=over(c,texture(panels,p/vec2(sourceSize.x,84.)));
  return c;
}`;
function surface(w,h){
  const canvas=document.createElement('canvas');
  canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=false;return ctx;
}
const paints=['#4252c6','#bd5200','#464749','#efef00','#d51711','#008400','#fa8100','#bebebe','#8f228c','#fafcff'];
function applyPaint(image,mask,paint){
  if(!mask||!paints[paint])return image;
  const w=image.width,h=image.height;
  const fill=surface(w,h),ctx=surface(w,h);
  fill.drawImage(mask,0,0);fill.globalCompositeOperation='source-in';
  fill.fillStyle=paints[paint];fill.fillRect(0,0,w,h);
  ctx.drawImage(image,0,0);ctx.globalCompositeOperation='source-atop';ctx.globalAlpha=.61;
  ctx.drawImage(fill.canvas,0,0);return ctx.canvas;
}
// Cache the final sized sprites across cameras. Render at 6× even on a
// low-resolution screen, then reduce only once for that display setting.
// Frames arrive as new structured clones, even while a car is driving
// straight. Avoid cache lookups and texture uploads until a pose changes.
function sameRocket(a,b){
  if(a===b)return true;
  if(!a||!b||a.heading!==b.heading||a.pitch!==b.pitch||a.paint!==b.paint)return false;
  for(let i=0;i<a.colors.length;i++)if(a.colors[i]!==b.colors[i])return false;
  return true;
}
// Keep the large upgrades portrait separate so it cannot evict race poses.
function rocketArtwork(){
  const sprites=new Map();
  let portrait;
  return (hatch,scale)=>{
    const {heading,pitch,colors}=hatch;
    const big=heading===-1;
    const key=scale+'/'+heading+'/'+pitch+'/'+colors.join(',');
    if(big && portrait?.key===key)return portrait.canvas;
    if(!big && sprites.has(key)){
      const image=sprites.get(key);
      sprites.delete(key);sprites.set(key,image);
      return image;
    }
    const {pixels,width,height}=rocketMaster(hatch);
    const src=surface(width,height);
    src.putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer),width,height),0,0);
    let image=src.canvas;
    if(scale!==rocketScale){
      const target=surface(width/rocketScale*scale,height/rocketScale*scale);
      target.imageSmoothingEnabled=true;
      target.imageSmoothingQuality='high';
      target.drawImage(image,0,0,target.canvas.width,target.canvas.height);
      image=target.canvas;
    }
    if(big)portrait={key,canvas:image};
    else{
      sprites.set(key,image);
      if(sprites.size>48)sprites.delete(sprites.keys().next().value);
    }
    return image;
  };
}
function menuArt(ctx,pack,scale,frame,rocket){
  const {pit,scene}=frame;
  if(pit){
    function draw(kind){
      return (c,id,x,y,w,h,paint)=>{
        const name=(kind==='hero'?'hero-':'car-')+id;
        const image=pack.get(name,scale);
        if(!image)return pit.art[kind](c,id,x,y,w,h,paint,scale);
        const ratio=Math.min(w/image.width,h/image.height);
        const dx=image.width*ratio,dy=image.height*ratio;
        c.drawImage(applyPaint(image,pack.get(name,scale,'masks'),paint),x+(w-dx)/2,y+(h-dy)/2,dx,dy);
      };
    }
    drawHDPit(ctx,{hero:draw('hero'),car:draw('car')},pit.career,pit.index,pit.local,scale);
    return true;
  }
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  let used=drawLabels(ctx,scene,scale,pack);
  for(const art of scene.art){
    const {id,x,y,width,height,mask,paint}=art;
    const image=art.hatch?rocket(art.hatch,scale):pack.get(id,scale);
    if(!image||!mask||image.width!==width*scale||image.height!==height*scale)continue;
    const clip=surface(width,height),alpha=clip.createImageData(width,height);
    for(let i=0;i<mask.length;i++)alpha.data[i*4+3]=mask[i]?255:0;
    clip.putImageData(alpha,0,0);
    const part=surface(image.width,image.height);
    if(art.flip&&!art.hatch){part.translate(image.width,0);part.scale(-1,1);}
    part.drawImage(applyPaint(image,pack.get(id,scale,'masks'),paint),0,0);
    part.resetTransform();
    if(art.brightness<1){
      part.globalCompositeOperation='source-atop';
      part.fillStyle='rgba(0,0,0,'+(1-art.brightness)+')';
      part.fillRect(0,0,image.width,image.height);
    }
    part.globalCompositeOperation='destination-in';
    part.drawImage(clip.canvas,0,0,image.width,image.height);
    ctx.drawImage(part.canvas,x*scale,y*scale);used=true;
  }
  return used;
}
function sameArt(last,scene,scale,pack){
  if(!last || last.scale!==scale || last.art.length!==scene.art.length)return false;
  if(last.count?.choice!==scene.count?.choice||last.count?.locked!==scene.count?.locked||
     last.total!==pack.count)return false;
  for(let i=0;i<last.art.length;i++){
    const a=last.art[i],b=scene.art[i];
    if(a.id!==b.id || a.x!==b.x || a.y!==b.y || a.paint!==b.paint || a.flip!==b.flip || a.brightness!==b.brightness ||
        last.images[i]!==pack.get(b.id,scale) || last.masks[i]!==pack.get(b.id,scale,'masks'))return false;
    if(!sameRocket(a.hatch,b.hatch))return false;
    if(last.images[i]||a.hatch)for(let p=0;p<a.mask.length;p++)if(a.mask[p]!==b.mask[p])return false;
  }
  return true;
}

export function remaster(base,portraitOptions){
  const faces=createPortraits(surface,portraitOptions);
  const rocket=rocketArtwork();
  const pack={
    get count(){return base.count;},
    entry:id=>base.entry(id),
    get(id,scale,kind){
      return (!kind && faces.get(id,scale)) || base.get(id,scale,kind);
    }
  };
  return {code,setPortraits:faces.set,init(gl,uniform,mainProgram){
    const target=gl.TEXTURE_2D;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    const scroll=uniform('scroll'),layers=uniform('layers'),positions=uniform('positions[0]');
    const carData=new Float32Array(16);
    const tint=uniform('tint');
    let lighting,lightTexture,canvasLighting;
    const slots=new Map();
    for(const [i,name] of ['cells','owners','terrain','racers','panels','menu','backdrop','reference','lighting','effectMap','effects'].entries()){
      const unit=i+1;
      const tex=texture(gl,unit);
      if(name==='lighting')lightTexture=tex;
      slots.set(name,unit);gl.uniform1i(uniform(name),unit);
      // All samplers must be complete even if their branches aren't active.
      if(i<2||name==='effectMap')gl.texImage2D(target,0,i===1?gl.R8UI:gl.R16UI,1,1,0,gl.RED_INTEGER,i===1?gl.UNSIGNED_BYTE:gl.UNSIGNED_SHORT,null);
      else gl.texImage2D(target,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    function use(name){gl.activeTexture(gl.TEXTURE0+slots.get(name));}
    function image(name,source){
      use(name);gl.texImage2D(target,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    }
    function illuminate(view,opt){
      if(!view.light?.length || opt.effects==='off')return false;
      if(!canvasLighting){
        try{
          lighting??=createGpuLighting(gl,slots.get('lighting'),lightTexture);
          const fx=lighting(view,opt,mainProgram);
          if(fx?.tint)gl.uniform3fv(tint,fx.tint);
          return !!fx;
        }catch(error){
          if(gl.isContextLost())return false;
          // A failed offscreen pass needn't disable the rest of the artwork.
          console.warn('Using canvas lighting',error.message);
          canvasLighting=createLighting();
        }
      }
      const fx=canvasLighting(view,opt);
      if(fx && !fx.unchanged){
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
        try{image('lighting',fx.canvas);}
        finally{gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);}
        gl.uniform3fv(tint,fx.tint);
      }
      return !!fx;
    }
    function upload(x,y,picture){
      gl.texSubImage2D(target,0,x,y,gl.RGBA,gl.UNSIGNED_BYTE,picture);
    }
    // Allocate a new integer texture only when the camera size changes.
    const widths=new Map();
    function plane(name,view,data){
      use(name);
      const {width,height}=view,byte=data.BYTES_PER_ELEMENT===1;
      const type=byte?gl.UNSIGNED_BYTE:gl.UNSIGNED_SHORT;
      if(widths.get(name)!==width){
        gl.texImage2D(target,0,byte?gl.R8UI:gl.R16UI,width,height,0,gl.RED_INTEGER,type,null);
        widths.set(name,width);
      }
      gl.texSubImage2D(target,0,0,0,width,height,gl.RED_INTEGER,type,data);
    }
    let lastScale,lastPlanet,lastCar=[],lastMenu,lastBg,panels,menu,lastEffects=[];
    function effectArt(view,scale){
      if(!view.effects)return false;
      const parts=['tiles-80','tiles-82','tiles-68'].map(id=>pack.get(id,scale));
      if(!parts.some(Boolean))return false;
      if(parts.some((part,i)=>part!==lastEffects[i])){
        lastEffects=parts;
        use('effects');
        gl.texImage2D(target,0,gl.RGBA,128*scale,128*scale,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        parts.forEach((part,i)=>{if(part)upload(0,[0,64,96][i]*scale,part);});
      }
      plane('effectMap',view,view.effects);
      return true;
    }
    let remaining=[],tileCount=0;
    function terrain(view,scale){
      const size=8*scale;
      use('terrain');
      if(scale!==lastScale||view.planet!==lastPlanet||tileCount!==pack.count){
        lastPlanet=view.planet;tileCount=pack.count;
        gl.texImage2D(target,0,gl.RGBA,32*size,32*size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        remaining=[];
        const scratch=surface(size,size);
        for(let n=0;n<1024;n++){
          const id='terrain-'+view.planet+'-'+n;
          if(pack.entry(id))remaining.push([n,id]);
          if(n>=1014||surfaces[view.planet]?.includes(n)){
            scratch.clearRect(0,0,size,size);
            const art=n>=1014?decalArt(n,view.planet):surfaceArt(view.planet,n);
            scratch.drawImage(art,0,0,size,size);
            upload((n%32)*size,(n>>5)*size,scratch.canvas);
          }
        }
      }
      if(!remaining.length)return;
      // Prefer visible terrain, leave the rest of the planet demand-loaded.
      const visible=view.visible;
      remaining=remaining.filter(([n,id])=>{
        if(visible && !visible[n])return true;
        const pic=pack.get(id,scale);
        if(!pic)return true;
        upload((n%32)*size,(n>>5)*size,pic);
        return false;
      });
    }
    const crashes=new Map();
    function wreck(frame,size){
      const key=frame+'/'+size;
      if(!crashes.has(key)){
        const ctx=surface(size,size);
        ctx.drawImage(crashArt(frame),0,0,size,size);
        crashes.set(key,ctx.canvas);
      }
      return crashes.get(key);
    }
    function vehicles(view,scale){
      use('racers');
      const size=48*scale;
      if(lastScale!==scale){
        lastCar=[];
        gl.texImage2D(target,0,gl.RGBA,size*4,size,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      }
      carData.fill(0);
      for(const {car,x,y,flip,frame,paint,hatch} of view.cars){
        if(hatch){
          if(!sameRocket(lastCar[car]?.hatch,hatch)){
            upload(car*size,0,rocket(hatch,scale));
            lastCar[car]={hatch};
          }
          // Heading, pitch and paint are already baked in. Never apply the
          // underlying chassis's flip to the custom body a second time.
          carData.set([x,y,0,1],car*4);
          continue;
        }
        carData.set([x,y,Number(flip),0],car*4);
        if(frame<0)continue;
        const id='frame-'+String(frame).padStart(3,'0');
        const pic=pack.get(id,scale)||(frame>=225&&frame<=229?wreck(frame,size):null);
        if(!pic)continue;
        const mask=pack.get(id,scale,'masks'),old=lastCar[car];
        if(old?.pic!==pic||old.mask!==mask||old.paint!==paint){
          upload(car*size,0,applyPaint(pic,mask,paint));
          lastCar[car]={pic,mask,paint};
        }
        carData.set([x,y,Number(flip),1],car*4);
      }
      gl.uniform4fv(positions,carData);
    }
    return (source,frame,opt,scale)=>{
      const {view,scene,pit}=frame??{};
      let bits=0;
      if(view?.tiles && (view.owners || view.packed)){
        bits=view.packed?33:1;
        const {width,left,top}=view;
        gl.uniform2f(scroll,left&7,top&7);
        plane('cells',view,view.tiles);
        if(!view.packed)plane('owners',view,view.owners);
        vehicles(view,scale);terrain(view,scale);lastScale=scale;
        if(illuminate(view,opt))bits|=8;
        if(effectArt(view,scale))bits|=16;
        if(panels?.canvas.width!==width*scale||panels.canvas.height!==84*scale)
          panels=surface(width*scale,84*scale);
        if(drawHud(panels,view,scale,opt,pack.get('tiles-79',scale)))image('panels',panels.canvas);
      }else if(scene||pit){
        const id=scene?.background;
        if(id && pack.entry(id)){
          const bg=pack.get(id,scale),ref=pack.get(id,1,'original');
          if(ref&&bg){
            bits|=2;
            gl.uniform2f(scroll,scene.scrollX||0,scene.scrollY||0);
            if(bg!==lastBg){image('backdrop',bg);image('reference',ref);lastBg=bg;}
          }
        }
        if(pit||scene.count||scene.art.length){
          if(pit||!sameArt(lastMenu,scene,scale,pack)){
            if(menu?.canvas.width!==256*scale)menu=surface(256*scale,224*scale);
            const used=menuArt(menu,pack,scale,frame,rocket);
            if(used)image('menu',menu.canvas);
            lastMenu=pit?undefined:{used,scale,art:scene.art,count:scene.count,total:pack.count,
              images:scene.art.map(a=>pack.get(a.id,scale)),masks:scene.art.map(a=>pack.get(a.id,scale,'masks'))};
            if(used)bits|=4;
          }else if(lastMenu.used)bits|=4;
        }
      }
      gl.uniform1i(layers,bits);
    };
  }};
}
