import {program} from './display.js';

// The race worker prepares one command list per camera in rnr_light.c.
// Keep the flags and drawing order aligned with that presentation-only data.
const on=1, low=2, high=4, reduceMotion=8, reduceFlash=16;
const colors=['#070918','#ff452d','#51cdff','#ffc565','#ffd989','#bc8860','#77788b','#63e7ff',
  '#dad4ac','#f9bd87','#b3cda1','#ffc17a','#bbd7ff','#ff8553',
  '#06081a','#fff0be','#d1f4ff','#ff772a','#76ff40','#ff3437','#ffbd38'];
// Kinds 0..13 come from the worker. All further kinds use a soft footprint.
const shade=14,warm=15,cool=16,fire=17,plasma=18,red=19,gold=20;
const capacity=(112+4*4+24)*6; // native list, four extra lights per car, one per sprite
const sun=[.27,-.42,.16,.54,-.24,-.48];
const headings=Array.from({length:32},(_,i)=>[Math.cos(i*Math.PI/16),Math.sin(i*Math.PI/16)]);

export function lightFlags(opt){
  if(opt.effects==='off')return 0;
  const detail=opt.performance==='speed'?'low':opt.effects;
  return on | (detail==='low'?low:detail==='high'?high:0) |
    (opt.reducedMotion?reduceMotion:0) | (opt.reducedFlash?reduceFlash:0);
}

// A car can be inside the camera but completely under an overpass.
// The roof usually wins, so the normal case costs a single lookup.
function visibleCar({width,height,packed,tiles,owners},{car,x,y}){
  const map=packed?tiles:owners;
  if(!map)return true;
  const id=packed?65534-car:car+1;
  if(x+24>=0 && x+24<width && y+24>=0 && y+24<height && map[(y+24)*width+x+24]===id)return true;
  const left=Math.max(0,x),top=Math.max(0,y);
  const right=Math.min(width,x+48),bottom=Math.min(height,y+48);
  for(let j=top;j<bottom;j++)for(let i=left,k=j*width+left;i<right;i++,k++)
    if(map[k]===id)return true;
  return false;
}

// Match a winning texel in the same atlas used to paint the weapon. A live
// projectile can still be completely obscured by the deck of a bridge.
function visibleEffect({width,height,packed,tiles,effects},{x,y,size,tile,attr},special){
  const custom=tile>=250;
  const map=custom?special:packed?tiles:effects;
  if(!map)return false;
  const ox=(tile&15)*8,oy=(tile>=192?64:0)+((tile&63)>>4)*8;
  const left=Math.max(0,x),top=Math.max(0,y);
  const right=Math.min(width,x+size),bottom=Math.min(height,y+size);
  for(let j=top;j<bottom;j++)for(let i=left,k=j*width+left;i<right;i++,k++){
    const word=map[k];
    if(word===65535)continue;
    const addr=(word&16383)-(packed&&!custom?1024:0);
    const u=addr&127,v=addr>>7;
    if(custom){
      if(v<112)continue;
      // Fuse, blast and tracer swatches in race-effects.js.
      if(tile===250?u<16:tile===251?u>=40 && u<88 && v<120:u>=16 && u<40 && v<120)return true;
    }else if(u===ox+((attr&64)?size-1-i+x:i-x) &&
             v===oy+((attr&128)?size-1-j+y:j-y))return true;
  }
  return false;
}

// Per presenter, never per tick. Compose into scratch because the incoming
// frame also belongs to other displays and may be reused while paused.
export function createLightCommands(){
  const data=new Float32Array(4+capacity);
  let n;
  function pool(kind,x,y,w,h,alpha){
    data[n++]=kind;data[n++]=x;data[n++]=y;data[n++]=w;data[n++]=h;data[n++]=alpha;
  }
  return (view,opt,special)=>{
    const {light,cars,sprites,planet}=view;
    if(!light?.length || (!cars?.length && !sprites?.length))return light;
    if(light.length<4 || light.length>4+112*6 || (light.length-4)%6 ||
        cars?.length>4 || sprites?.length>24)throw Error('Invalid lighting commands');
    const flags=lightFlags(opt)|light[3],cheap=flags&low;
    const full=!!(flags&high) && opt.effects==='high';
    n=4;
    data.set(light.subarray(0,4));
    let index=0,hidden=false;
    for(let i=4;i<light.length;i+=6){
      if(light[i]!==0 || !cars?.[index]){
        // Brake, boost and damage follow their car. The final particles
        // are independent of the last car's visibility.
        if(hidden && light[i]>=1 && light[i]<=3)continue;
        pool(light[i],light[i+1],light[i+2],light[i+3],light[i+4],light[i+5]);
        continue;
      }
      const car=cars[index++],lift=car.clearance??car.jump;
      hidden=lift<0 || !visibleCar(view,car);
      if(hidden)continue;
      const [dx,dy]=headings[car.heading&31];
      const cx=car.x+24,cy=car.y+32+lift;
      const drift=sun[planet]??.25;
      const x=cx+(5+lift)*drift,y=cy+1+lift*.12;
      const blur=Math.min(lift*.18,9),density=1/(1+lift*.045);
      if(cheap){
        pool(shade,x,y,18+5*Math.abs(dx)+blur,9+3*Math.abs(dy)+blur*.5,.68*density);
        continue;
      }
      // Project the two axles separately. The contact patch softens and
      // drifts away from the chassis as the suspension leaves the ground.
      for(let side=-1;side<=1;side+=2)
        pool(shade,x+side*dx*7,y-side*dy*3.5,17+blur,9+blur*.5,.65*density);
      if(!car.hp || (car.frame>=225 && car.frame<=229) || lift>=28)continue;
      const pitch=car.bodywork?.pitch??car.hatch?.pitch??0;
      const reach=22+pitch*1.4+lift*.35;
      const strength=(1-lift/28)*(1-Math.max(0,pitch)*.1);
      const lamp=planet===0 || planet===3 || planet===5?cool:warm;
      for(let side=-1;side<=1;side+=2){
        const d=side*6;
        pool(lamp,cx+dx*reach+dy*d,cy+(dx*d-dy*reach)*.5,15,8,.19*strength);
      }
      if(full)pool(lamp,cx+dx*(reach+12),cy-dy*(reach+12)*.5,24,12,.12*strength);
    }
    if(!cheap && !(flags&reduceFlash) && sprites)for(const sprite of sprites){
      const {tile,size}=sprite;
      const half=tile>=250?8:size/2;
      const x=sprite.x+half,y=sprite.y+half;
      let kind,radius,alpha;
      if(tile>=64 && tile<=72 && !(tile&1)){kind=fire;radius=16;alpha=.29;}
      else if(tile===74 || tile===76 || tile===78 || tile===96 || tile===98){
        kind=plasma;radius=19;alpha=.36;
      }else if(tile===108 || tile===110){kind=red;radius=13;alpha=.22;}
      else if(tile===192 || tile===196 || tile===200){
        kind=fire;radius=tile===196?36:30;alpha=tile===200?.26:.44;
      }else if(tile===204 || tile===206){kind=gold;radius=18;alpha=.32;}
      else if(tile===250){kind=fire;radius=18;alpha=.28;}
      else if(tile===251){kind=fire;radius=54;alpha=.46;}
      else if(full && (tile===252 || tile===253)){kind=gold;radius=12;alpha=.24;}
      else continue;
      if(visibleEffect(view,sprite,special))pool(kind,x,y,radius,radius*.64,alpha);
    }
    return data.subarray(0,n);
  };
}

// Each instance is one six-float command.
// Keep row 0 at the bottom of the texture, as with the other WebGL uploads.
// Only the final display shader flips it for the screen.
const lightVertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 kindXY;
layout(location=1) in vec3 sizeAlpha;
uniform vec2 extent;
uniform float density;
uniform int flags;
uniform vec3 palette[${colors.length}];
flat out vec4 ink;
flat out vec4 shape;
flat out int kind;
void main(){
  kind=int(kindXY.x);
  if(((flags&2)!=0 && kind!=0 && kind!=14) || (kind==3 && (flags&16)!=0) ||
      (kind>=4 && kind<14 && density<2.)){
    gl_Position=vec4(2.,2.,0.,1.);
    return;
  }
  int color=kind==4 && (flags&16)!=0 ? 5 : kind;
  ink=vec4(palette[color],sizeAlpha.z);
  vec2 origin=kindXY.yz, size=sizeAlpha.xy;
  shape=vec4(origin,size);
  if(kind==0){
    // Cover the outer half of the antialiased shadow edge.
    size+=vec2(.5/density);
    origin-=size;
    size*=2.;
  }else if(kind<=3){
    origin=floor((origin-size)*2.+.5)*.5;
    size*=2.;
  }else if(kind>=14){
    origin-=size;
    size*=2.;
  }
  vec2 corner=vec2(gl_VertexID&1,gl_VertexID>>1);
  gl_Position=vec4((origin+corner*size)*2./extent-1.,0.,1.);
}`;

const lightFragment=`#version 300 es
precision highp float;
precision highp int;
uniform float density;
flat in vec4 ink;
flat in vec4 shape;
flat in int kind;
out vec4 color;
void main(){
  float alpha=ink.a;
  vec2 delta=gl_FragCoord.xy/density-shape.xy;
  if(kind==0){
    vec2 q=delta/shape.zw;
    float d=length(q);
    float edge=length(q/shape.zw)/max(d,.0001);
    alpha*=clamp(.5+(1.-d)*density/max(edge,.0001),0.,1.);
  }else if(kind<=3){
    alpha*=clamp((shape.z-length(delta))/(shape.z-.1),0.,1.);
  }else if(kind>=14){
    alpha*=max(0.,1.-length(delta/shape.zw));
  }
  color=vec4(ink.rgb*alpha,alpha);
}`;

// One reusable render target per presenter, including the guest stream.
// Keep the default framebuffer and vertex array available for the main pass.
export function createGpuLighting(gl,unit,texture){
  const p=program(gl,lightVertex,lightFragment);
  const uniform=name=>gl.getUniformLocation(p,name);
  const extent=uniform('extent'),density=uniform('density'),flags=uniform('flags');
  const palette=uniform('palette[0]');
  const rgb=new Float32Array(colors.flatMap(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255)));
  const target=gl.createFramebuffer(),vao=gl.createVertexArray(),commands=gl.createBuffer();
  if(!target || !vao || !commands)throw Error('Lighting resources unavailable');
  const compose=createLightCommands();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,commands);
  gl.bufferData(gl.ARRAY_BUFFER,capacity*4,gl.DYNAMIC_DRAW);
  for(const i of [0,1]){
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i,3,gl.FLOAT,false,24,12*i);
    gl.vertexAttribDivisor(i,1);
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER,null);
  let last,previousFlags,w=0,h=0,hasPalette=false;
  return (view,opt,mainProgram,special)=>{
    const bits=lightFlags(opt);
    if(!bits || !view.light?.length)return;
    const {width,height}=view,light=compose(view,opt,special);
    const n=light.length-4;
    if(n<0 || n>capacity || n%6)throw Error('Invalid lighting commands');
    const scale=((bits|light[3]) & (low|reduceMotion))?1:2;
    const resized=w!==width*scale || h!==height*scale;
    if(!resized && bits===previousFlags && last?.length===light.length &&
        light.every((v,i)=>v===last[i]))return {unchanged:true};
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    try{
      if(resized){
        w=width*scale;h=height*scale;
        gl.activeTexture(gl.TEXTURE0+unit);
        gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
        if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
          throw Error('Lighting framebuffer unavailable');
      }
      gl.viewport(0,0,w,h);
      gl.clearColor(0,0,0,0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if(n){
        gl.useProgram(p);
        if(!hasPalette){gl.uniform3fv(palette,rgb);hasPalette=true;}
        gl.uniform2f(extent,width,height);
        gl.uniform1f(density,scale);
        gl.uniform1i(flags,bits);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER,commands);
        gl.bufferSubData(gl.ARRAY_BUFFER,0,light,4,n);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n/6);
      }
    }finally{
      gl.disable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ZERO);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER,null);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
      gl.viewport(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight);
      gl.useProgram(mainProgram);
      gl.activeTexture(gl.TEXTURE0);
    }
    if(last?.length!==light.length)last=new Float32Array(light.length);
    last.set(light);
    previousFlags=bits;
    return {tint:light.subarray(0,3)};
  };
}

// Reference implementation and fallback for unavailable GPU lighting.
export function createLighting(){
  const canvas=document.createElement('canvas');
  const c=canvas.getContext('2d');
  const compose=createLightCommands();
  // Keep the last command list per GL context. Compare all values because
  // a stream can switch seats or change accessibility options on pause.
  let last,previousFlags;
  return (view,opt,special)=>{
    // A settings change can repaint the last picture before an updated
    // worker frame arrives. Honor accessibility preferences immediately.
    const flags=lightFlags(opt);
    if(!flags || !view.light?.length)return;
    const {width,height}=view,light=compose(view,opt,special);
    const motion=!(flags & (low|reduceMotion)) && !(light[3] & (low|reduceMotion));
    const scale=motion?2:1;
    const resized=canvas.width!==width*scale||canvas.height!==height*scale;
    if(!resized && flags===previousFlags && last?.length===light.length &&
       light.every((value,i)=>value===last[i]))return {canvas,unchanged:true};
    if(resized){
      canvas.width=width*scale;canvas.height=height*scale;
      c.setTransform(scale,0,0,scale,0,0);
    }else c.clearRect(0,0,width,height);
    for(let i=4;i<light.length;i+=6){
      const kind=light[i],x=light[i+1],y=light[i+2],w=light[i+3],h=light[i+4];
      if((flags&low) && kind!==0 && kind!==shade || kind===3 && (flags&reduceFlash) ||
         kind>=4 && kind<shade && !motion)continue;
      const color=colors[kind===4 && (flags&reduceFlash)?5:kind];
      c.globalAlpha=light[i+5];
      if(kind===0){
        c.fillStyle=color;c.beginPath();
        c.ellipse(x,y,w,h,0,0,Math.PI*2);c.fill();
      }else if(kind<=3){
        const gradient=c.createRadialGradient(x,y,.1,x,y,w);
        gradient.addColorStop(0,color);gradient.addColorStop(1,color+'00');
        c.fillStyle=gradient;
        c.fillRect(Math.round((x-w)*2)/2,Math.round((y-h)*2)/2,w*2,h*2);
      }else if(kind>=shade){
        c.save();c.translate(x,y);c.scale(w,h);
        const gradient=c.createRadialGradient(0,0,0,0,0,1);
        gradient.addColorStop(0,color);gradient.addColorStop(1,color+'00');
        c.fillStyle=gradient;c.fillRect(-1,-1,2,2);
        c.restore();
      }else{
        c.fillStyle=color;
        c.fillRect(x,y,w,h);
      }
    }
    // A view shares its buffer with the much larger terrain maps.
    if(last?.length!==light.length)last=new Float32Array(light.length);
    last.set(light);
    previousFlags=flags;
    return {canvas,tint:light.subarray(0,3)};
  };
}
