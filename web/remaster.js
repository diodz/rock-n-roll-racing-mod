import {texture} from './display.js';
import {createPortraits} from './portraits.js';
import {drawHud} from './hd-hud.js';
import {drawLabels} from './hd-labels.js';
import {drawGarage} from './garage-art.js';
import {drawMenu} from './menu-art.js';
import {drawPrizeWheel} from './prize-wheel.js';
import {effectSheet,markSpecial} from './race-effects.js';
import {decalArt} from './decal-art.js';
import {drawHDPit} from './pit.js';
import {createGpuLighting,createLighting} from './race-light.js';
import {surfaceArt,surfaces} from './surface-art.js';
import {landmarkPixels} from './landmark-art.js';
import {materials,materialTable,trackShader,wearSheet} from './track-materials.js';
import {crashArt} from './crash-art.js';
import {rocketMaster,rocketScale} from './coachwork.js';
import {modelMaster} from './bodywork.js';

const shared=`
uniform vec2 scroll;
uniform int layers;
vec4 over(vec4 c,vec4 art){return vec4(mix(c.rgb,art.rgb,art.a),c.a);}
`;
const menuCode=shared+`
uniform sampler2D menu;
uniform sampler2D backdrop;
uniform sampler2D reference;
vec4 compose(vec4 c,vec2 p){
  if((layers&2)!=0){
    vec2 q=mod(p+scroll,vec2(textureSize(reference,0)));
    vec4 original=texelFetch(reference,ivec2(q),0);
    if(original.a>.99 && delta(pixel(ivec2(p)),original)<.014)
      c=over(c,texture(backdrop,q/vec2(textureSize(reference,0))));
  }
  if((layers&4)!=0)c=over(c,texture(menu,p/sourceSize));
  return c;
}`;

// Resolve only the winning opaque source. A vehicle cannot paint over a
// higher-priority sprite, bridge or dashboard.
const raceCode=detailed=>shared+`
uniform highp usampler2D cells;
uniform highp usampler2D owners;
uniform highp usampler2D effectMap;
uniform sampler2D effects;
uniform sampler2D terrain;
uniform sampler2D racers;
uniform sampler2D road;
uniform ivec4 drawOrder;
uniform sampler2D panels;
uniform sampler2D lighting;
uniform vec3 tint;
uniform vec4 positions[4];
${detailed?'#define TRACK_MATERIALS\n'+trackShader:''}
#ifdef TRACK_MATERIALS
uniform highp usampler2D roadCells;
#endif
vec2 tilePoint(vec2 p,int word){
  vec2 q=mod(p+mod(scroll,8.),8.);
  if((word&16384)!=0)q.x=8.-q.x;
  if((word&32768)!=0)q.y=8.-q.y;
  return q;
}
vec4 compose(vec4 c,vec2 p){
  int word=int(texelFetch(cells,ivec2(p),0).r);
  // Family shares the flip bits between terrain and sprite addresses.
  bool compact=(layers&32)!=0;
  int owner=65535-word;
  int fx=65535;
  if(compact && owner>4 && (word&16383)>=1024){
    fx=word-1024;
    owner=0;
  }
  if(compact&&owner<=4)word=65535;
  int car=word==65535?(compact?owner:int(texelFetch(owners,ivec2(p),0).r))-1:-1;
  bool replaced=car>=0 && car<4 && positions[car].w>1.5;
  if(word!=65535){
    int id=word&1023;
    vec2 local=tilePoint(p,word);
    vec2 tile=vec2(id&31,id>>5);
#ifdef TRACK_MATERIALS
    if((layers&128)!=0 && id<1014)c.rgb=trackColor(c.rgb,p,local,id);
#endif
    c=over(c,texture(terrain,(tile+clamp(local/8.,0.,.99999))/32.));
    if((layers&8)!=0){
      c.rgb*=tint;
      vec4 light=texture(lighting,p/sourceSize);
      c.rgb=c.rgb*(1.-light.a)+light.rgb;
    }
  }else if(replaced){
    // Erase the old silhouette with the actual road underneath that car.
    c=texelFetch(road,ivec2(p-positions[car].xy)+ivec2(0,48*car),0);
    c.a=1.;
  }else{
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
      int addr=fx;
      if(addr==65535 && (layers&512)!=0)addr=int(texelFetch(effectMap,ivec2(p),0).r);
      if(addr!=65535){
        vec2 sub=fract(p);
        if((addr&16384)!=0)sub.x=1.-sub.x;
        if((addr&32768)!=0)sub.y=1.-sub.y;
        vec2 pos=vec2(addr&127,(addr>>7)&127);
        c=over(c,texture(effects,(pos+clamp(sub,0.,.99999))/128.));
      }
    }
  }
  // A Chile landscape, a shadow and a weapon can all have no tile or
  // owner. The backdrop's alpha records which pixels a car can cover.
  if((layers&64)!=0){
    bool behind=false;
    vec4 body=vec4(0.);
    for(int i=3;i>=0;i--){
      int id=drawOrder[i];
      if(id<0)continue;
      if(positions[id].w<1.5){
        if(id==car)break;
        // A narrower foreground replacement can reveal another car
        // that the original sprite covered, including a Pocket Rocket.
        if(!behind || positions[id].w<.5)continue;
      }
      if(id==car)behind=true;
      vec2 q=(p-positions[id].xy)/48.;
      if(q.x<0. || q.y<0. || q.x>=1. || q.y>=1.)continue;
      if(word==65535 && car<0 &&
          texelFetch(road,ivec2(p-positions[id].xy)+ivec2(0,48*id),0).a<.5)break;
      if(positions[id].z>.5)q.x=1.-q.x;
      vec4 art=texture(racers,vec2((float(id)+q.x)*.25,q.y));
      if(art.a==0.)continue;
      if((layers&8)!=0){
        float highlight=clamp((positions[id].y+26.-p.y)*.004,-.052,.07);
        art.rgb*=mix(vec3(1.),tint,.4)+vec3(highlight);
      }
      body=art;
      break;
    }
    if(replaced && body.a<1.){
#ifdef TRACK_MATERIALS
      // Only plain road and the finish stripe are solid single surfaces.
      // Keep actual backdrop RGB for decals, cables and mixed layers.
      if(body.a==0. && (layers&128)!=0 && (layers&256)!=0){
        vec2 offset=mod(positions[car].xy+scroll,8.);
        ivec2 index=ivec2((p-positions[car].xy+offset)/8.)+ivec2(0,car*7);
        int under=int(texelFetch(roadCells,index,0).r);
        int id=under&1023;
        int kind=int(texelFetch(tileKinds,ivec2(id&31,id>>5),0).r);
        if(kind==${materials.road} || kind==${materials.finish})c.rgb=trackColor(c.rgb,p,tilePoint(p,under),id);
      }
#endif
      if((layers&8)!=0){
        vec4 light=texture(lighting,p/sourceSize);
        c.rgb=c.rgb*tint*(1.-light.a)+light.rgb;
      }
    }
    c=over(c,body);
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
// Build a planet's hand-drawn accents once for all local cameras. Keep just
// the current sheet and shrink from 6x when the adaptive display changes.
let terrainMaster;
function terrainArt(planet){
  if(terrainMaster?.planet===planet)return terrainMaster.canvas;
  const ctx=surface(32*48,32*48);
  for(const [id,pixels] of landmarkPixels(planet)){
    const image=new ImageData(new Uint8ClampedArray(pixels.buffer),48,48);
    ctx.putImageData(image,(id&31)*48,(id>>5)*48);
  }
  for(const id of surfaces[planet]??[])ctx.drawImage(surfaceArt(planet,id),(id&31)*48,(id>>5)*48);
  for(let id=1014;id<1024;id++)ctx.drawImage(decalArt(id,planet),(id&31)*48,(id>>5)*48);
  terrainMaster={planet,canvas:ctx.canvas};
  return ctx.canvas;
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
function sameBody(a,b){
  if(a===b)return true;
  if(!a||!b||a.model!==b.model||a.custom!==b.custom||a.heading!==b.heading||a.pitch!==b.pitch||a.paint!==b.paint)return false;
  for(let i=0;i<a.colors.length;i++)if(a.colors[i]!==b.colors[i])return false;
  return true;
}
// Keep the large upgrades portrait separate so it cannot evict race poses.
function carArtwork(){
  const sprites=new Map();
  const portraits=new Map();
  return (body,scale)=>{
    const {heading,pitch,colors,model,custom}=body;
    const big=heading===-1;
    const key=[model,custom,scale,heading,pitch,custom==null?colors.join(','):''].join('/');
    const cache=big?portraits:sprites;
    if(cache.has(key)){
      const image=cache.get(key);
      cache.delete(key);cache.set(key,image);
      return image;
    }
    const {pixels,width,height}=model===undefined?rocketMaster(body):modelMaster(body);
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
    cache.set(key,image);
    if(cache.size>(big?2:48))cache.delete(cache.keys().next().value);
    return image;
  };
}
function menuArt(ctx,pack,scale,frame,renderCar){
  const {pit,scene}=frame;
  if(pit){
    function draw(kind){
      return (c,id,x,y,w,h,paint)=>{
        const name=(kind==='hero'?'hero-':'car-')+id;
        const image=pack.get(name,scale) || (kind==='car'&&id<5&&pit.art.bodywork &&
          renderCar(pit.art.bodywork(id,paint),scale));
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
  // The lifted car crosses neighboring bays during delivery. Restore
  // all the turntables before painting any of the moving cars.
  for(const {x,y,width,height,under} of scene.art){
    if(!under)continue;
    const base=surface(width,height);
    base.putImageData(new ImageData(new Uint8ClampedArray(under.buffer),width,height),0,0);
    ctx.drawImage(base.canvas,x*scale,y*scale,width*scale,height*scale);
  }
  const garage=drawGarage(ctx,scene,scale,pack,frame);
  const lettering=drawMenu(ctx,scene,scale,pack,frame,renderCar);
  let used=drawLabels(ctx,scene,scale,pack) || garage || lettering;
  for(const art of scene.art){
    const {id,x,y,width,height,mask,paint}=art;
    const override=pack.get(id,scale);
    const body=art.hatch||(!override&&art.bodywork);
    const image=body?renderCar(body,scale):override;
    if(!image||!mask||image.width!==width*scale||image.height!==height*scale)continue;
    const clip=surface(width,height),alpha=clip.createImageData(width,height);
    for(let i=0;i<mask.length;i++)alpha.data[i*4+3]=mask[i]?255:0;
    clip.putImageData(alpha,0,0);
    const part=surface(image.width,image.height);
    if(art.flip&&!body){part.translate(image.width,0);part.scale(-1,1);}
    part.drawImage(body?image:applyPaint(image,pack.get(id,scale,'masks'),paint),0,0);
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
  if(!last || last.scale!==scale || last.art.length!==scene.art.length ||
     last.mode!==scene.mode || last.revision!==scene.revision || last.brightness!==scene.brightness ||
     last.selector!==scene.selector)return false;
  if(last.count?.choice!==scene.count?.choice||last.count?.locked!==scene.count?.locked||
     last.total!==pack.count)return false;
  for(let i=0;i<last.art.length;i++){
    const a=last.art[i],b=scene.art[i];
    if(a.id!==b.id || a.x!==b.x || a.y!==b.y || a.paint!==b.paint || a.flip!==b.flip || a.brightness!==b.brightness ||
        last.images[i]!==pack.get(b.id,scale) || last.masks[i]!==pack.get(b.id,scale,'masks'))return false;
    if(!sameBody(a.hatch,b.hatch)||!sameBody(a.bodywork,b.bodywork))return false;
    if(a.under){
      for(let p=0;p<a.under.length;p++)if(a.under[p]!==b.under[p])return false;
    }else if(last.images[i]||a.hatch)for(let p=0;p<a.mask.length;p++)if(a.mask[p]!==b.mask[p])return false;
  }
  return true;
}

// Build one shared sheet at a time during idle menu frames. Direct race
// loads and browsers without idle callbacks can still build on demand.
let warming=false;
function warmEffects(){
  if(warming || !globalThis.requestIdleCallback)return;
  warming=true;
  const ids=['tiles-80','tiles-82','special'];
  function next(){
    effectSheet(ids.shift(),6);
    if(ids.length)requestIdleCallback(next);
  }
  requestIdleCallback(next);
}

export function remaster(base,portraitOptions){
  const faces=createPortraits(surface,portraitOptions);
  const renderCar=carArtwork();
  const pack={
    get count(){return base.count;},
    entry:id=>base.entry(id),
    get(id,scale,kind){
      return (!kind && faces.get(id,scale)) || base.get(id,scale,kind);
    }
  };
  return {code:raceCode(true),setPortraits:faces.set,init,
    menu:{code:menuCode,init:(gl,u,p)=>init(gl,u,p,'menu')},
    fallback:{code:raceCode(false),init:(gl,u,p)=>init(gl,u,p,'simple')}};
  function init(gl,uniform,mainProgram,pass='race'){
    const detailed=pass==='race';
    const target=gl.TEXTURE_2D;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT,1);
    const scroll=uniform('scroll'),layers=uniform('layers'),positions=uniform('positions[0]');
    const carData=new Float32Array(16);
    const drawOrder=uniform('drawOrder'),order=new Int32Array(4);
    const tint=uniform('tint'),planet=uniform('planet'),clock=uniform('liquidClock');
    const stripe=uniform('stripe'),air=uniform('airClock');
    let lighting,lightTexture,canvasLighting;
    const slots=new Map();
    // The two passes share a context. Reserve distinct units so switching
    // screens preserves cached textures without re-uploading the sheets.
    for(const [i,name] of ['cells','owners','terrain','racers','panels','lighting','effectMap','effects','road','tileKinds','wear','roadCells','menu','backdrop','reference'].entries()){
      const location=uniform(name);
      if(location===null)continue;
      const unit=i+1;
      const tex=texture(gl,unit);
      if(name==='lighting')lightTexture=tex;
      slots.set(name,unit);gl.uniform1i(location,unit);
      // All samplers must be complete even if their branches aren't active.
      if(name==='tileKinds')gl.texImage2D(target,0,gl.R8UI,32,32,0,gl.RED_INTEGER,gl.UNSIGNED_BYTE,null);
      else if(name==='roadCells')gl.texImage2D(target,0,gl.R16UI,7,28,0,gl.RED_INTEGER,gl.UNSIGNED_SHORT,null);
      else if(i<2||name==='effectMap')gl.texImage2D(target,0,i===1?gl.R8UI:gl.R16UI,1,1,0,gl.RED_INTEGER,i===1?gl.UNSIGNED_BYTE:gl.UNSIGNED_SHORT,null);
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
          const fx=lighting(view,opt,mainProgram,visibleSpecial);
          if(fx?.tint)gl.uniform3fv(tint,fx.tint);
          return !!fx;
        }catch(error){
          if(gl.isContextLost())return false;
          // A failed offscreen pass needn't disable the rest of the artwork.
          console.warn('Using canvas lighting',error.message);
          canvasLighting=createLighting();
        }
      }
      const fx=canvasLighting(view,opt,visibleSpecial);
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
    let specialMap,visibleSpecial;
    function effectArt(view,scale,pixels){
      visibleSpecial=undefined;
      if(!view.offscreenHook && !view.sprites?.length && (view.packed || !view.effects || !pack.count))return 0;
      let map=view.effects;
      if(pixels && (view.offscreenHook || view.sprites?.some(s=>s.tile>=249 && s.tile<=253))){
        const n=view.width*view.height;
        if(specialMap?.length!==n)specialMap=new Uint16Array(n);
        if(map)specialMap.set(map);
        else specialMap.fill(65535);
        if(markSpecial(view,new Uint32Array(pixels),specialMap))map=visibleSpecial=specialMap;
      }
      const parts=['tiles-80','tiles-82','tiles-68'].map(id=>pack.get(id,scale)||effectSheet(id,scale));
      parts.push(effectSheet('special',scale));
      if(parts.some((part,i)=>part!==lastEffects[i])){
        lastEffects=parts;
        use('effects');
        gl.texImage2D(target,0,gl.RGBA,128*scale,128*scale,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        parts.forEach((part,i)=>{if(part)upload(0,[0,64,96,112][i]*scale,part);});
      }
      if(map)plane('effectMap',view,map);
      return 16|(map?512:0);
    }
    let remaining=[],tileCount=0,kinds;
    function terrain(view,scale,frame,opt){
      const size=8*scale;
      const line=view.finishLine;
      gl.uniform3f(stripe,line?.x??0,line?.y??0,line?.sign??0);
      const moving=!opt.reducedMotion && opt.performance!=='speed' &&
        (opt.effects==='medium'||opt.effects==='high');
      gl.uniform1f(clock,moving?(frame>>2)&31:0);
      // Time is the simulation frame, even for split views and replay.
      if(detailed)gl.uniform2f(air,moving?frame&2047:0,moving?(opt.effects==='high'?2:1):0);
      if(detailed && view.planet!==lastPlanet){
        gl.uniform1i(planet,view.planet);
        image('wear',wearSheet(view.planet));
      }
      let dirty=false;
      if(scale!==lastScale||view.planet!==lastPlanet||tileCount!==pack.count){
        lastPlanet=view.planet;tileCount=pack.count;
        const master=terrainArt(view.planet);
        if(scale===6)image('terrain',master);
        else{
          const sheet=surface(32*size,32*size);
          sheet.imageSmoothingEnabled=true;
          sheet.drawImage(master,0,0,32*size,32*size);
          image('terrain',sheet.canvas);
        }
        kinds=materialTable(view.planet);
        dirty=true;
        remaining=[];
        if(tileCount)for(let n=0;n<1024;n++){
          const id='terrain-'+view.planet+'-'+n;
          if(pack.entry(id))remaining.push([n,id]);
        }
      }
      // Prefer visible terrain, leave the rest of the planet demand-loaded.
      const visible=view.visible;
      if(remaining.length)remaining=remaining.filter(([n,id])=>{
        if(visible && !visible[n])return true;
        const pic=pack.get(id,scale);
        if(!pic)return true;
        use('terrain');
        upload((n%32)*size,(n>>5)*size,pic);
        kinds[n]=0;
        dirty=true;
        return false;
      });
      if(detailed && dirty){
        use('tileKinds');
        gl.texSubImage2D(target,0,0,0,32,32,gl.RED_INTEGER,gl.UNSIGNED_BYTE,kinds);
      }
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
      order.fill(-1);
      let index=0,replace=false;
      for(const {car,x,y,flip,frame,paint,hatch,bodywork} of view.cars){
        order[index++]=car;
        const id=frame<0?null:'frame-'+String(frame).padStart(3,'0');
        const override=id&&pack.get(id,scale);
        const body=hatch||(!override&&view.road&&bodywork);
        if(body){
          if(!sameBody(lastCar[car]?.body,body)){
            upload(car*size,0,renderCar(body,scale));
            lastCar[car]={body};
          }
          // Heading, pitch and paint are already baked in. Never apply the
          // underlying chassis's flip to the custom body a second time.
          carData.set([x,y,0,hatch?1:2],car*4);
          if(!hatch)replace=true;
          continue;
        }
        carData.set([x,y,Number(flip),0],car*4);
        if(frame<0)continue;
        const pic=override||(frame>=225&&frame<=229?wreck(frame,size):null);
        if(!pic)continue;
        const mask=pack.get(id,scale,'masks'),old=lastCar[car];
        if(old?.pic!==pic||old.mask!==mask||old.paint!==paint){
          upload(car*size,0,applyPaint(pic,mask,paint));
          lastCar[car]={pic,mask,paint};
        }
        carData.set([x,y,Number(flip),1],car*4);
      }
      gl.uniform4fv(positions,carData);
      if(replace){
        gl.uniform4iv(drawOrder,order);
        use('road');
        gl.texImage2D(target,0,gl.RGBA,48,192,0,gl.RGBA,gl.UNSIGNED_BYTE,
          new Uint8Array(view.road.buffer,view.road.byteOffset,view.road.byteLength));
      }
      return replace;
    }
    return (source,frame,opt,scale)=>{
      const {view,scene,pit}=frame??{};
      let bits=0;
      if(view?.tiles && (view.owners || view.packed)){
        bits=(detailed && !opt.simpleTerrain?128:0)|(view.packed?33:1);
        const {width,left,top}=view;
        gl.uniform2f(scroll,left,top);
        plane('cells',view,view.tiles);
        if(!view.packed)plane('owners',view,view.owners);
        if(vehicles(view,scale)){
          bits|=64;
          if(view.roadCells && (bits&128)){
            use('roadCells');
            gl.texSubImage2D(target,0,0,0,7,28,gl.RED_INTEGER,gl.UNSIGNED_SHORT,view.roadCells);
            bits|=256;
          }
        }
        terrain(view,scale,frame.frame,opt);lastScale=scale;
        bits|=effectArt(view,scale,frame.pixels);
        if(illuminate(view,opt))bits|=8;
        if(panels?.canvas.width!==width*scale||panels.canvas.height!==84*scale)
          panels=surface(width*scale,84*scale);
        if(drawHud(panels,view,scale,opt,pack.get('tiles-79',scale),frame.pixels))image('panels',panels.canvas);
      }else if(frame?.spin){
        if(menu?.canvas.width!==256*scale)menu=surface(256*scale,224*scale);
        menu.save();
        menu.setTransform(scale,0,0,scale,0,0);
        drawPrizeWheel(menu,frame.spin,opt);
        menu.restore();
        image('menu',menu.canvas);
        lastMenu=undefined;
        bits|=4;
      }else if(scene||pit){
        warmEffects();
        const id=scene?.background;
        if(id && pack.entry(id)){
          const bg=pack.get(id,scale),ref=pack.get(id,1,'original');
          if(ref&&bg){
            bits|=2;
            gl.uniform2f(scroll,scene.scrollX||0,scene.scrollY||0);
            if(bg!==lastBg){image('backdrop',bg);image('reference',ref);lastBg=bg;}
          }
        }
        if(pit||scene.count||scene.art.length||scene.revision){
          if(pit||!sameArt(lastMenu,scene,scale,pack)){
            if(menu?.canvas.width!==256*scale)menu=surface(256*scale,224*scale);
            const used=menuArt(menu,pack,scale,frame,renderCar);
            if(used)image('menu',menu.canvas);
            lastMenu=pit?undefined:{used,scale,art:scene.art,count:scene.count,total:pack.count,
              mode:scene.mode,revision:scene.revision,brightness:scene.brightness,selector:scene.selector,
              images:scene.art.map(a=>pack.get(a.id,scale)),masks:scene.art.map(a=>pack.get(a.id,scale,'masks'))};
            if(used)bits|=4;
          }else if(lastMenu.used)bits|=4;
        }
      }
      gl.uniform1i(layers,bits);
    };
  }
}
