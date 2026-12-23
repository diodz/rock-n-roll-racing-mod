import {dynamiteIcon} from './dynamite.js';

// The race rasterizer owns visibility, trajectory and animation. These
// independent drawings fit its 16px/32px sockets. Store in RGBA byte order
// for ImageData, and rasterize once on the 6x master grid.
const density=6;
const ink=0x130f21,slate=0x29253a,iron=0x4d5066,steel=0x858ca1,chrome=0xb6c9d9;
const pearl=0xe8f8ff,white=0xfffcec,wine=0x750d28,red=0xcd1730,scarlet=0xff3829;
const orange=0xff6c19,amber=0xffaa20,gold=0xffdb39,lemon=0xfff889;
function color(rgb){
  return (0xff000000 | (rgb&255)<<16 | (rgb&0xff00) | rgb>>16)>>>0;
}
function drawCell(sheet,x,y,size,paint){
  const ox=x*density,oy=y*density,side=size*density;
  for(let j=0;j<side;j++)for(let i=0;i<side;i++){
    const rgb=paint((i+.5)/density,(j+.5)/density);
    if(rgb!==undefined)sheet.pixels[(oy+j)*sheet.width+ox+i]=color(rgb);
  }
}

// A separate centerline for each projected pitch. The long, head-on rocket
// narrows as it turns across the track. The game handles the two mirror axes.
const axes=[[8.45,.1,8.45,16],[12.9,.3,5.8,15.5],[14.95,1.6,1.8,13.5],
  [15.9,6.3,.1,10],[15.85,8.75,0,7.65]];
function oriented([x,y,a,b],stamp){
  const length=Math.hypot(a-x,b-y),cx=(a-x)/length,cy=(b-y)/length;
  return (u,v)=>{
    const i=u-x,j=v-y;
    return stamp((i*cx+j*cy)*16/length,-i*cy+j*cx);
  };
}
function rogue(t,s){
  if(t<0 || t>16)return;
  const d=Math.abs(s);
  if(t>12.35 && d<2.42 && d<.95+(t-12.35)*.78){
    if(d>2.1 || t>15.6)return ink;
    if(d>1.12)return s>0?(d<1.47?0xff8b64:scarlet):wine;
  }
  if(d>Math.min(1.57,.23+t*.52))return;
  if(d>1.33 || t>15.76)return ink;
  if(t>15.23)return s>.22?gold:orange;
  if(t>14.42)return d<.93?iron:ink;
  if(t<6.9){
    if(t>6.26 || d>1.1)return wine;
    if(t>2.3 && t<3.5 && s>.42 && s<.87)return white;
    if(s>.48 && s<.92)return 0xff9470;
    return s<-.45?0xb50e28:s<0?red:scarlet;
  }
  if(t<7.24 || t>12.78 && t<13.18)return d<.8?0x62324a:ink;
  if(t>7.75 && t<8.63)return s>0?scarlet:wine;
  if(t>13.12 && s>.2 && s<.8)return scarlet;
  return s<-.9?iron:s<-.3?steel:s<.25?chrome:s<.94?pearl:steel;
}

// Split the forked bolt into two independent green coronas. The stagger
// in the diagonal frames follows the two barrels through the turn.
const bolts=[
  [[4.5,2.65,4.5,14.5],[11.5,2.65,11.5,15.5]],
  [[6.1,3.1,.5,13.5],[14.2,3.1,8.2,13.5]],
  [[8.9,2.4,.3,11.4],[13.9,6.6,5,15.7]],
  [[9,4.2,-.2,6.8],[13.8,10,.9,13.9]],
  [[11.9,4.5,.2,4.5],[11.9,11.55,.2,11.5]]
];
function plasma([x,y,a,b]){
  const length=Math.hypot(a-x,b-y),cx=(a-x)/length,cy=(b-y)/length;
  return (u,v)=>{
    const i=u-x,j=v-y,t=i*cx+j*cy,s=-i*cy+j*cx;
    const r=Math.hypot(t,s);
    if(r<.95)return white;
    if(r<1.63 && t<1.25)return 0xe7ff40;
    if(r<2.45 && t<-.5)return r>2.12?0x04b847:0x77ff34;
    if(t<0 || t>length)return;
    const w=2.35*(1-t/length),d=Math.abs(s);
    if(d>w && d>.28)return;
    if(t>length*.82)return t>length*.91?0x08ad48:undefined;
    if(d<w*.2)return t<3.2?lemon:0x70ff39;
    if(d<w*.74 || (s<0 && d<w*.95 && t<4.4))return 0x13f447;
    return 0x069641;
  };
}

// Three smoke curls, eroding from the outside in. Each lobe has a cold
// rolled lip on the sunward side and a hot recessed side.
const puffs=[
  [[4.7,6.3,3.8],[8.4,9.8,5.1],[11.2,5.2,3.5],[4.6,10,3.3],[7,6.3,4.5],[10,8.5,3]],
  [[6.4,6.5,2.8],[9.4,9.2,3.5],[10.3,6,2.3],[7.4,8.1,3.4]],
  [[6.6,7,1.8],[9.4,7.7,1.7],[8.4,9.8,1.6],[7.7,8.2,1.95]]
];
function smoke(shapes,stage){
  const ramp=stage===0?[slate,iron,0x686779,0xa5a4b1,0xcbced8,pearl]:
    stage===1?[slate,0x434352,0x606070,0x85878e,0x93969e,chrome]:
    [0x281e31,0x363348,0x403b4b,0x635d67,0x7e7375,steel];
  return (x,y)=>{
    let c;
    for(const [u,v,r] of shapes){
      const a=(x-u)/r,b=(y-v)/r;
      const d=a*a+b*b,lit=(a+.26)**2+(b+.36)**2;
      if(d>1)continue;
      if(d>.81 && b>.2 && c)continue;
      c=ramp[d>.93?0:lit<.048?5:lit<.18?4:lit<.38?3:d<.8?2:1];
      if(a<-.3 && b<.25 && d>.69 && d<.9)c=ramp[4];
    }
    return c;
  };
}

function orb(x,y,spikes){
  const a=x-7.6,b=y-8.46,r=Math.hypot(a,b);
  if(r>4.62){
    if(!spikes)return;
    const t=Math.max(Math.abs(a),Math.abs(b)),d=Math.min(Math.abs(a),Math.abs(b));
    if(d>1.4-(t-4.62)*.41 || t>7.4)return;
    return d<.25?pearl:d<.54?chrome:d<.9?iron:ink;
  }
  if(r>3.9)return a+b<1.2?iron:ink;
  if(r>3.31)return a+b<-.5?chrome:slate;
  if(spikes && Math.abs(a)<.64 && b>-.8)return b<1?chrome:iron;
  if(spikes && Math.abs(b-1.2)<.46 && Math.abs(a)<2)return steel;
  const l=Math.hypot(a+1.1,b+1.2);
  return l<.59?white:l<.99?0xff9f6c:l<2.29?scarlet:l<3.08?red:l<4.1?0x9c1630:wine;
}

// Wreckage, clockwise from the detached wheel and fan. The native frames
// flip each fragment as it tumbles. Leave the unused eighth socket clear.
function debris(x,y,id){
  const a=x-8.1,b=y-8.4,r=Math.hypot(a,b);
  if(id===0){
    const dx=x-9.5,dy=y-8,face=Math.hypot(dx*1.18,dy);
    if(face<1.24)return dx+dy<.05?steel:slate;
    if(face<3.7){
      const spoke=Math.abs(Math.sin(3*Math.atan2(dy,dx)));
      return face>3.1?steel:spoke<.24?chrome:spoke<.58?iron:ink;
    }
    if(r>6.54)return;
    if(face<4.48 || r>6.1)return ink;
    return Math.floor((x-y*2.3)*.43)&1?0x363445:0x1d1c2b;
  }
  if(id===1){
    if(r<1.77)return r>1.32?ink:a+b<-.4?pearl:steel;
    if(r>6.8)return;
    const k=Math.abs(Math.sin(4*Math.atan2(a,b)));
    if(k*r>2.1 && (r<3.6 || r>4.8))return;
    return k*r<.61?chrome:k*r<1.55?iron:r>3.6 && r<4.15?steel:slate;
  }
  if(id===2){
    const h=b+.33*a;
    if(Math.abs(a)>5.24 || Math.abs(h)>4.95)return;
    if(h< -3.9 || a< -4.3)return chrome;
    if(a>1.7 && h<1.8)return ink;
    if(h>4.12 || a>4.28)return slate;
    if(h>1.4)return Math.floor(2*a+h)&2?iron:steel;
    return a+h< -2?pearl:steel;
  }
  if(id===3){
    const t=.71*(x-y)+.5,w=.71*(x+y)-12.5;
    if(t>-.2 && t<8.3 && Math.abs(w)<4.88){
      if(t>7.5 || w>3.5)return iron;
      if(t<.85 || w< -3.72)return chrome;
      return Math.floor(w*1.5+t)&1?slate:steel;
    }
    if(t< -8 || Math.abs(w)>2.24)return;
    return w<-.9?chrome:w<.4?steel:slate;
  }
  if(id===4){
    const u=x-7.3,v=y-5.75,hub=Math.hypot(u,v);
    if(Math.hypot(u-3.6,v+2.9)<2.05)return v< -3?scarlet:wine;
    if(hub<2.63)return hub<1?chrome:hub<1.94?steel:slate;
    if(Math.abs(u+.32)<.95 && v>0)return u<-.44?steel:iron;
    if(Math.abs(u-v*1.05)<1.42 || Math.abs(u+v*.96)<1.39)
      return Math.floor(x+y*1.4)&3?slate:steel;
    return;
  }
  if(id===5){
    const w=(x-y)*.71+.25,t=(x+y)*.71-11;
    if(Math.abs(w)>2.22 || Math.abs(t)>9.24)return;
    if(Math.abs(t)>6.26)return Math.hypot(w,Math.abs(t)-7.84)<1.29?ink:chrome;
    if(Math.abs(t)>5.6)return iron;
    return w>1.4?iron:w>.6?steel:w>-.24?pearl:w>-.71?chrome:slate;
  }
  const w=y-11.68+Math.abs(a)*1.08;
  if(Math.abs(w)>1.75 || Math.abs(a)>5.8)return;
  return w>1.23?ink:w>0?iron:w>-.79?pearl:steel;
}

function projectiles(sheet){
  axes.forEach((axis,i)=>{
    drawCell(sheet,16*i,0,16,oriented(axis,rogue));
    const [first,second]=bolts[i].map(plasma);
    drawCell(sheet,16*((i+5)%8),i<3?0:16,16,(x,y)=>first(x,y)??second(x,y));
  });
  puffs.forEach((shape,i)=>drawCell(sheet,32+16*i,16,16,smoke(shape,i)));
  drawCell(sheet,80,16,16,(x,y)=>Math.abs(x-8.4)+Math.abs(y-8.4)<4.3?
    (x+y<15?chrome:x+y<17?pearl:iron):undefined);
  drawCell(sheet,96,16,16,(x,y)=>orb(x,y,false));
  drawCell(sheet,112,16,16,(x,y)=>orb(x,y,true));
  for(let i=0;i<7;i++)drawCell(sheet,i*16,32,16,(x,y)=>debris(x,y,i));
}

// The flash grows through three distinct 32px sockets, then plays in
// reverse. Use the same palette for the pair of smaller boost plumes.
const fire=[0x55122b,0x98192d,0xd32820,scarlet,orange,amber,gold,lemon,white];
function flare(x,y,stage){
  const radius=[2.55,8.3,11.6,3.7,5.82][stage];
  const a=(x-.1)/radius,b=(y+.15)/radius;
  const theta=Math.atan2(b,a)+stage*.39;
  const wave=Math.sin(theta*7),flicker=Math.sin(theta*11+.6);
  const d=Math.hypot(a,b);
  // Three hot, staggered lobes separated by folded amber edges.
  const edge=d*(1+.15*wave+.09*flicker)+.065*Math.sin(4*x/3+y*.81);
  const bloom=Math.min(Math.hypot(a+.21,b+.31),Math.hypot(a-.33,b-.1),
    Math.hypot(a+.27,b-.34))+.08*flicker;
  const spoke=Math.max(Math.abs(Math.cos(4*theta)),Math.abs(Math.sin(theta*3+.53)));
  const ray=d*(1.02-spoke**16*.65);
  if(edge<.92){
    if(bloom<.136 && stage!==3)return white;
    if(edge<.63 && (bloom<.24 || ray<.163))return lemon;
    if(bloom<.37 && edge>.53 && edge<.79)return amber;
    return fire[Math.min(7,Math.floor(7.9-5*edge))];
  }
  if(ray<.73)return fire[Math.max(1,Math.min(6,Math.floor(8-8*ray)))];
  if(edge<1.14)return edge<1.01?red:wine;
  // Separate cinders dusting the outer arc, anchored to the sprite.
  if(d<1.6 && Math.sin(x*1.6+y*.47)+Math.cos(y*2.6-x*.23)>1.58)
    return flicker>0?orange:red;
}
function explosions(sheet){
  for(let i=0;i<3;i++)drawCell(sheet,i*32,0,32,(x,y)=>flare(x-15.7,y-15.6,i));
  for(let i=0;i<2;i++)drawCell(sheet,96+i*16,0,16,(x,y)=>flare(x-8.1,y-7.6,i+3));
}

// The extra weapons are drawn directly into the native picture, not into
// the 4bpp sheets. Use exact colors from the renderer as visibility keys.
// No palette search on terrain or vehicles. The HUD has identical icons.
const swatches=new Map();
function group(values){
  const entries=new Map();
  for(const [native,ramp] of values){
    const n=swatches.size,x=16+8*(n%14),y=8*Math.floor(n/14);
    swatches.set(native,{x,y,ramp});
    entries.set(native,x+((112+y)<<7));
  }
  return entries;
}
const tracer=group([
  [0xff1956fe,[wine,scarlet,orange,amber]],
  [0xff29d5ff,[orange,amber,gold,lemon]],
  [0xffe9ffff,[gold,lemon,white,white]]
]);
const heat=group([
  [0xff26152e,[ink,slate,0x462033,0x502037]],
  [0xff32237e,[0x471528,wine,0x921a2c,0xb12832]],
  [0xff2335fa,[0xad1925,red,scarlet,0xff5942]],
  [0xff126cff,[scarlet,orange,0xff8424,amber]],
  [0xff27caff,[0xffaa21,0xffc434,gold,lemon]],
  [0xffc1ffff,[0xffec74,0xfff598,0xffffc1,white]]
]);
const metal=group([
  [0xff2b1611,[0x0b1024,0x11162b,0x18213a,0x222e43]],
  [0xff674323,[0x18213a,0x234367,0x306186,0x447aa2]],
  [0xffa77c39,[0x253858,0x397ca7,0x4791cc,0x62ccff]],
  [0xffdcc268,[0x396a94,0x68c2dc,0x74dbf7,0xa7edff]],
  [0xfffff0b2,[0x7192c7,0xb2f0ff,pearl,white]],
  [0xff1d44b7,[wine,0xb7441d,0xd05224,orange]],
  [0xff2098ff,[red,orange,amber,gold]],
  [0xff72f2ff,[amber,gold,lemon,white]]
]);

function dynamite(x,y){
  if(y<5.3){
    const a=x-12.45,b=y-2.55;
    if(Math.abs(a)+Math.abs(b)*1.65<2.27)return white;
    if(Math.abs(a)<.52 || Math.abs(b)<.44 || Math.abs(Math.abs(a)-Math.abs(b))<.49)return gold;
    if(x>9)return orange;
    if(x<7 && y<3.25)return;
    return y<3.46?pearl:Math.floor(x+y*2)&1?iron:chrome;
  }
  if(y>9.1 && y<11.16){
    if(y<9.43)return pearl;
    if(y>10.83)return slate;
    if(x>6.32 && x<9.2)return y>9.93?iron:pearl;
    return y<9.97?chrome:steel;
  }
  const v=x<5?x-3.35:x<9.7?x-7.19:x-11.25;
  if(Math.abs(v)>1.75 || y>14.67)return ink;
  if(y<6.72 || y>13.51)return v<0?red:wine;
  if(v<-.91)return red;
  if(v<-.43)return 0xff9791;
  return v<.47?scarlet:v<.96?red:wine;
}
function special(sheet){
  drawCell(sheet,0,0,16,dynamite);
  for(const [native,{x,y,ramp}] of swatches){
    drawCell(sheet,x,y,8,(u,v)=>{
      // Rolling lobes and fine embers carry across the shockwave's broad
      // color bands. Keep the sharp diagonals for the metal braid.
      if(heat.has(native)){
        const a=u*Math.PI/4,b=v*Math.PI/4;
        const curl=Math.sin(a+Math.cos(b))+Math.cos(b*2-Math.sin(2*a))+.48*Math.sin(a-b*3);
        return ramp[curl< -1.88?0:curl<0?1:curl<1.64?2:3];
      }
      const band=(Math.floor(u*2+v*3)&7),t=Math.sin((u+v)*Math.PI*.5);
      return ramp[band===0?0:band===2 && t>0?3:band<4?2:1];
    });
  }
}

const masters=new Map(),sheets=new Map();
export function effectMaster(id){
  if(masters.has(id))return masters.get(id);
  const height=id==='tiles-80'?64:id==='tiles-82'?32:id==='special'?16:0;
  if(!height)return null;
  const sheet={width:128*density,height:height*density,pixels:new Uint32Array(128*height*density*density)};
  if(id==='tiles-80')projectiles(sheet);
  else if(id==='tiles-82')explosions(sheet);
  else special(sheet);
  masters.set(id,sheet);
  return sheet;
}
export function effectSheet(id,scale=6){
  if(scale!==2 && scale!==4 && scale!==6)return null;
  const key=id+'/'+scale;
  if(sheets.has(key))return sheets.get(key);
  const master=effectMaster(id);
  if(!master)return null;
  const canvas=document.createElement('canvas');
  canvas.width=128*scale;canvas.height=master.height/density*scale;
  const ctx=canvas.getContext('2d');
  if(scale===density){
    ctx.putImageData(new ImageData(new Uint8ClampedArray(master.pixels.buffer),canvas.width,canvas.height),0,0);
  }else{
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(effectSheet(id,density),0,0,canvas.width,canvas.height);
  }
  sheets.set(key,canvas);
  return canvas;
}

// The unused lower half of the shadow bank is addressed at y=112..127.
// Only touch pixels still owned by a custom weapon, even if its center is
// outside the camera or a foreground car cuts through a warning ring.
export function markSpecial(view,pixels,map){
  const {width,height,tiles,owners,packed,sprites,offscreenHook}=view;
  if((!sprites?.length && !offscreenHook) || !pixels || !map)return false;
  let marked=false,hookDone=false;
  const center=(width-256)/2+88;
  const count=sprites?.length??0;
  for(let index=offscreenHook?-1:0;index<count;index++){
    const sprite=index<0?null:sprites[index];
    const id=sprite?.tile??249;
    if(id<249 || id>253)continue;
    const hook=id===249,fuse=id===250,round=id>=252;
    // Cable endpoints can be outside the viewport. One scan finds every
    // visible stretch, even with several cars firing at the same time.
    if(hook && hookDone)continue;
    if(hook)hookDone=true;
    const x=hook?-(view.left??0):sprite.x+8,y=hook?-(view.top??0):sprite.y+8;
    const sx=hook?0:Math.max(0,x-(round?9:82)),ex=hook?width:Math.min(width,x+(round?10:83));
    const sy=hook?0:Math.max(0,y-(round?9:45)),ey=hook?height:Math.min(height,y+(round?10:44));
    const palette=round?tracer:hook?metal:heat;
    for(let j=sy;j<ey;j++)for(let i=sx,k=j*width+sx;i<ex;i++,k++){
      if(tiles[k]!==65535 || (!packed && owners[k]) || map[k]!==65535)continue;
      if(j>=8 && j<24 && i>=center && i<center+96)continue;
      const c=pixels[k];
      if(fuse && i>=x-8 && i<x+8 && j>=y-9 && j<y+7){
        const n=i-x+8+(j-y+9)*16;
        if(c && dynamiteIcon.pixels[n]===c){
          map[k]=(112+(n>>4))*128+(n&15);
          marked=true;
          continue;
        }
      }
      // The taut cable uses the same hot colors as the exploding bundle.
      const address=palette.get(c)??(hook?heat.get(c):undefined);
      if(address===undefined)continue;
      map[k]=address+((i-x)&7)+(((j-y)&7)<<7);
      marked=true;
    }
  }
  return marked;
}
