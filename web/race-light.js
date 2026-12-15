import {program} from './display.js';

// The race worker prepares one command list per camera in rnr_light.c.
// Keep the flags and drawing order aligned with that presentation-only data.
const on=1, low=2, high=4, reduceMotion=8, reduceFlash=16;
const colors=['#070918','#ff452d','#51cdff','#ffc565','#ffd989','#bc8860','#77788b','#63e7ff',
  '#dad4ac','#f9bd87','#b3cda1','#ffc17a','#bbd7ff','#ff8553'];

export function lightFlags(opt){
  if(opt.effects==='off')return 0;
  const detail=opt.performance==='speed'?'low':opt.effects;
  return on | (detail==='low'?low:detail==='high'?high:0) |
    (opt.reducedMotion?reduceMotion:0) | (opt.reducedFlash?reduceFlash:0);
}

// Each instance is one six-float command emitted by rnr_light_prepare.
// Keep row 0 at the bottom of the texture, as with the other WebGL uploads.
// Only the final display shader flips it for the screen.
const lightVertex=`#version 300 es
precision highp float;
layout(location=0) in vec3 kindXY;
layout(location=1) in vec3 sizeAlpha;
uniform vec2 extent;
uniform float density;
uniform int flags;
uniform vec3 palette[14];
flat out vec4 ink;
flat out vec4 shape;
flat out int kind;
void main(){
  kind=int(kindXY.x);
  if(((flags&2)!=0 && kind!=0) || (kind==3 && (flags&16)!=0) ||
      (kind>=4 && density<2.)){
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
  const capacity=112*6; // rnr_light.h, four cars and up to 96 trail particles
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
  return ({width,height,light},opt,mainProgram)=>{
    const bits=lightFlags(opt);
    if(!bits || !light?.length)return;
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
  // Keep the last command list per GL context. Compare all values because
  // a stream can switch seats or change accessibility options on pause.
  let last,previousFlags;
  return ({width,height,light},opt)=>{
    // A settings change can repaint the last picture before an updated
    // worker frame arrives. Honor accessibility preferences immediately.
    const flags=lightFlags(opt);
    if(!flags || !light?.length)return;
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
      if((flags&low) && kind!==0 || kind===3 && (flags&reduceFlash) || kind>=4 && !motion)continue;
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
