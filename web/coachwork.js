// Original pixel bodies. Build isometric poses once, never in a race
// tick. The native compositor selects heading, pitch and jump height.
import {assigned,fleetBytes} from './motorsport.js';

const colors=[
  [0x07509a,0x089bda,0x34efff,0xc6fbff],[0xa04411,0xe8830c,0xffc52f,0xffed95],
  [0x881436,0xd5203c,0xfe5446,0xffb68a],[0x085967,0x10aa80,0x42eb9d,0xc5ff9d],
  [0x53238a,0x8f45d8,0xd592fa,0xffd8fe],[0x485878,0x93a6be,0xdde4ea,0xffffff]
];
const ink=0x080c1e,tread=0x222539,iron=0x505370,chrome=0xa9bedb,glass=0x152845;
const rgba=c=>(0xff000000|(c&255)<<16|(c&0xff00)|(c>>16))>>>0;

// Use the same palette indices as the other cars in the current showroom.
const fleetPaint=[0,3,4,5,8,7];

// The original frame number cannot describe a custom body. Copy only the
// poses the compositor actually painted, before another camera reuses them.
// Older engines have no draw list and keep using their native pixels.
export function hatchDraws(m){
  const p=m._rnr_hatch_draws?.();
  if(!p)return;
  const w=new Int32Array(m.HEAPU8.buffer,p,29);
  if(!w[0])return;
  const poses=[];
  for(let i=0,j=1;i<w[0];i++,j+=7){
    poses.push({car:w[j],x:w[j+1],y:w[j+2],heading:w[j+3],pitch:w[j+4],paint:w[j+5],flip:!!w[j+6]});
  }
  return poses;
}

// Pocket Rocket. X runs from the hatch to the grille, Z from ground to roof.
// Separate glass, fenders, trim and tires keep the silhouette at every angle.
function rally(face,box,parts) {
  const gleam=1,highlight=2,bright=3,paint=4,shade=5,red=6,steel=7,rubber=8,black=9,
    glint=10,white=11,alloy=12,gray=13;
  function disc(color,origin,radius,side=false) {
    const [x,y,z]=origin;
    const ring=t=>side ? [x+radius*Math.cos(t),y,z+radius*Math.sin(t)] :
      [x,y+radius*Math.cos(t),z+radius*Math.sin(t)];
    const n=24;
    const points=Array.from({length:n},(_,i)=>ring(i*2*Math.PI/n));
    face(color,...points);
  }
  // Rounded corners on the lower body, belt and enamel roof.
  const shape=(back,front,b,z,k=1)=>[[back+k,-b,z],[front-k,-b,z],[front,-b+k,z],
    [front,b-k,z],[front-k,b,z],[back+k,b,z],[back,b-k,z],[back,-b+k,z]];
  function band(low,high,side,end,edge=side) {
    for(let i=0;i<8;i++){
      const j=(i+1)%8;
      face(i%2?edge:i%4?end:side,low[i],low[j],high[j],high[i]);
    }
  }
  const skirt=shape(-14.6,14.6,9,3.2,2),sill=shape(-14.6,14.6,9,5.7,2),
    belt=shape(-14.6,14.6,9,8.8,2),hood=shape(-14,14.2,8.4,9.6,1.6);
  box(-13,-8,26,16,1.8,3.3,steel,black);
  band(skirt,sill,shade,shade,black);
  band(sill,belt,paint,bright,shade);
  band(belt,hood,bright,bright,highlight);
  face(bright,...hood);

  const lower=shape(-13.7,6.5,8.5,9.4), upper=shape(-12.4,3.6,7.9,16.1);
  band(lower,upper,black,black,paint);
  const lip=shape(-13.1,4.4,8.5,16.1);
  band(shape(-13.1,4.4,8.5,15.6),lip,black,black);
  const roof=shape(-12.3,3.7,7.8,17.3,1.5);
  // Carry the paint over the roof so the player color reads from above.
  band(lip,roof,paint,bright,shade);
  face(bright,...roof);
  face(paint,[-12.2,-6,17.35],[-10.9,-7.7,17.35],[-7,-7.7,17.35],[-10,7.7,17.35],[-12,6,17.35]);
  face(highlight,[2,-7,17.35],[3.6,-5,17.35],[3.6,5,17.35],[2.6,6,17.35]);
  // A rolled roof edge and a narrow specular line over the door.
  face(gleam,[3.25,-5.6,17.36],[3.6,-5,17.36],[3.6,2.5,17.36],[3.28,1,17.36]);
  // Dark glass with a short diagonal reflection under the roof.
  face(steel,[3.7,-6.8,16],[3.7,6.8,16],[4.6,7,14],[4.6,-7,14]);
  face(alloy,[3.9,-5.6,15.7],[3.9,-3.7,15.7],[6.3,1,10.4],[6.3,-.9,10.4]);
  face(white,[4.1,-5.6,15.7],[4.1,-4.4,15.7],[5.3,-2,13],[5.3,-3.2,13]);
  face(glint,[4.1,-5.6,15.7],[4.1,-4.4,15.7],[4.6,-3.4,14.6],[4.6,-4.6,14.6]);
  face(black,[6.2,-7.3,10.3],[6.2,7.3,10.3],[6.7,7.3,9.5],[6.7,-7.3,9.5]);
  face(steel,[-12.5,6,16],[-12.5,-6,16],[-12.95,-6,14],[-12.95,6,14]);
  box(-13.7,-7,1,14,9.4,10.5,bright,paint,shade);
  for(const side of [-1,1]){
    const y=side*9, panel=(x,z,w,h,color,d=.15)=>{
      const b=y+side*d;
      face(color,[x,b,z],[x+w,b,z],[x+w,b,z+h],[x,b,z+h]);
    };
    // Windshield pillars and quarter glass.
    const glassPane=(x,w,z,h,color)=>{
      const p=(a,t)=>[a,side*(8.65-(t-9.4)*.09),t];
      face(color,p(x,z),p(x+w,z),p(x+w-.5,z+h),p(x-.5,z+h));
    };
    glassPane(-11.6,12.9,13.7,1.9,steel);
    glassPane(-4.4,1.3,12.6,2.8,gray);
    glassPane(-6.8,1.3,9.6,6,black);
    glassPane(-12,1.4,9.6,6,paint);
    face(paint,[5.1,side*8.62,9.5],[6.4,side*8.62,9.5],[3.4,side*8.1,15.8],[2.3,side*8.1,15.8]);
    panel(-12.4,8.7,24.8,.6,highlight);
    panel(-7.2,3.1,14.4,.8,black);
    panel(-5.4,3.8,.45,5,shade);
    panel(-4.7,7.7,1.7,.5,alloy);
    panel(4.9,4.3,1.6,.7,red);
    box(4,y-.85,1.6,1.7,9.3,10,steel,black);
    box(4,10.1*side-1.15,1.6,2.3,9.6,11.2,highlight,paint,shade);
    // Rally roundel and number on each door.
    disc(shade,[0,y+side*.21,6.3],2.97,true);
    disc(white,[0,y+side*.27,6.3],2.4,true);
    panel(-1.25,7.3,2.5,.7,black,.33);
    const b=y+side*.34;
    // Two unused indices carry opposite strokes of the 7. Choose the
    // visible one after mirroring, so the decal is readable on both doors.
    const stroke=(s,k)=>face(k,[s*1.25,b,7.3],[s*.35,b,7.3],[-s*1,b,4.6],[-s*.1,b,4.6]);
    stroke(side,parts?black:14);
    if(!parts){
      stroke(-side,15);
      // Their diamond-shaped intersection is ink in either orientation.
      face(black,[0,b,6.6],[.45,b,5.7],[0,b,4.8],[-.45,b,5.7]);
    }
    // Two satin stripes over the roof and down the bonnet to the grille.
    const stripe=side*2.9;
    box(-12.3,stripe-.88,16,1.76,17.29,17.4,steel,gray);
    box(-4,stripe-.88,6.7,1.76,17.4,17.41,alloy,steel);
    box(6.55,stripe-.7,7,1.4,9.55,9.68,alloy,steel);
    face(alloy,[13.45,stripe-.7,9.68],[13.45,stripe+.7,9.68],
      [14.67,stripe+.7,8.7],[14.67,stripe-.7,8.7]);
    // Wide arches and deep-dish wheels tucked into the corners.
    for(const x of [-9.2,9.2]){
      const hub=(d,r,color)=>disc(color,[x,side*d,3],r,true);
      const steps=32;
      for(let k=0;k<steps;k++){
        const a=2*Math.PI*k/steps,b=2*Math.PI*(k+1)/steps;
        const p=(t,r,d)=>[x+r*Math.cos(t),side*d,3+r*Math.sin(t)];
        // Alternating lugs stay visible even when the tires face the camera.
        const lug=k%2 ? black : rubber;
        face(lug,p(a,5.4,5.4),p(a,5.4,11.5),p(b,5.4,11.5),p(b,5.4,5.4));
        if(k%2===0)face(steel,p(a,5.42,9.2),p(a,5.42,11.5),p(b,5.42,11.5),p(b,5.42,9.2));
        if(k<steps/2){
          const arch=k<4||k>=12 ? paint : k>=7&&k<=10 ? highlight : bright;
          face(arch,p(a,6.3,8.6),p(a,6,10.8),p(b,6,10.8),p(b,6.3,8.6));
          face(shade,p(a,6,10.8),p(a,5.4,10.8),p(b,5.4,10.8),p(b,6,10.8));
        }
      }
      hub(11.51,5.4,black);hub(11.56,4.6,rubber);
      hub(11.6,3.65,black);hub(11.63,3.17,white);hub(11.65,2.75,alloy);
      for(let spoke=0;spoke<5;spoke++){
        const k=spoke*2*Math.PI/5;
        disc(black,[x+1.92*Math.cos(k),side*11.7,3+1.92*Math.sin(k)],.87,true);
      }
      hub(11.72,1.1,gray);hub(11.75,.9,white);
      disc(glint,[x-.6,side*11.75,5.3],.77,true);
    }
    // Round headlamps, turn signals and vertical tail lamps.
    const lamp=(d,r,color,h=7)=>disc(color,[d,side*6.2,h],r);
    lamp(14.82,2.62,shade);lamp(14.94,2.24,black);lamp(15,1.65,alloy);
    lamp(14.97,.65,gleam,8.9);
    lamp(15.08,1.2,white);lamp(15.17,.8,glint,7.31);
    lamp(15,.6,red,4.1);
    box(-14.95,side*6.3-1.05,.65,2.1,4.2,8.8,white,shade,black);
    box(-15,side*6.3-.75,.24,1.5,4.5,7,white,red,red);
    box(-15,side*6.3-.75,.24,1.5,7,8.3,white,white,white);
    box(-15.75,side*5.7-1,2,2,1.4,2.65,alloy,steel,black);
  }
  for(const x of [-15.55,14.4]){
    box(x,-7.85,1.15,15.7,2.7,4,alloy,steel,gray);
    box(x-.1,-7.5,1.35,15,2.65,3.2,steel,black);
  }
  box(-14.9,-3.4,.5,6.8,5,7.1,white,steel,black);
  box(-15,-2.3,.3,4.6,5.6,6.45,white,alloy);
  box(-15,-1.7,.4,3.4,8,8.6,white,alloy);
  box(14.4,-4.3,.5,8.6,4,8.3,glint,alloy);
  box(14.9,-3.8,.28,7.6,4.5,7.8,gray,black);
  for(const z of [5.1,6.15,7.2])box(15.2,-3.65,.14,7.3,z,z+.36,gray,alloy);
  // Three barrels protrude from a common armored hood mount.
  box(8,-1.45,3.3,2.9,9.55,10.6,gray,steel,black);
  for(const [y,z] of [[-.69,10.3],[.69,10.3],[0,11.3]]){
    box(9.7,y-.47,6.6,.94,z-.45,z+.45,alloy,steel,black);
    disc(gray,[16.36,y,z],.54);
    disc(black,[16.46,y,z],.32);
  }
  box(14.4,-1.36,.8,2.72,9.67,11.95,gray,black);
}

export function pose({body,color},angle,scale=1,dealer){
  return body===3 ? hatchbackPose(dealer,fleetPaint[color],angle,scale) : render(body,color,angle,scale);
}

function render(body,color,angle,scale,parts=false,pitch=0){
  const w=(parts?224:48)*scale,height=(parts?120:48)*scale,a=angle*Math.PI/16,s=Math.sin(a),c=Math.cos(a);
  const image=body===3?new Uint8Array(w*height):new Uint32Array(w*height);
  // The parked hatch fills 42×31 pixels at heading 27. Project each angle
  // about the same ground line and keep the parts portrait at its own scale.
  const hatch=body===3&&!parts;
  const span=(parts?3.86:hatch?1.15:1)*scale, rise=(parts?3.86:hatch?0.94:1)*scale;
  const z=new Float32Array(w*height).fill(-1000),slope=parts ? .25 : hatch ? .4 : .53;
  // Rotate the whole mesh around the line between the axles before
  // projection. The two ramp grades rise 1/4 and 1/2 pixel per pixel.
  const tilt=pitch*7*Math.PI/180,up=Math.sin(tilt),forward=Math.cos(tilt);
  const point=([x,y,h])=>{
    if(pitch){
      const dx=x*forward-(h-3)*up;
      h=3+(h-3)*forward+x*up;
      x=dx;
    }
    const depth=y*c-x*s;
    return [w/2+(x*c+y*s)*span,(parts?84:30)*scale+(depth*slope-h)*rise,depth+h*slope];
  };
  function face(col,...vertices){
    const pts=vertices.map(point),pixel=body===3?col:rgba(col);
    for(let k=2;k<pts.length;k++){
      const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]]=[pts[0],pts[k-1],pts[k]];
      const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(Math.abs(det)<.001)continue;
      const right=Math.min(w,Math.ceil(Math.max(ax,bx,cx))),bottom=Math.min(height,Math.ceil(Math.max(ay,by,cy)));
      for(let y=Math.max(0,Math.floor(Math.min(ay,by,cy)));y<bottom;y++)
        for(let x=Math.max(0,Math.floor(Math.min(ax,bx,cx)));x<right;x++){
          const u=((by-cy)*(x+.5-cx)+(cx-bx)*(y+.5-cy))/det;
          const v=((cy-ay)*(x+.5-cx)+(ax-cx)*(y+.5-cy))/det;
          if(u<-.00001||v<-.00001||u+v>1.00001)continue;
          const d=u*az+v*bz+(1-u-v)*cz,j=y*w+x;
          if(d>=z[j]-.0001){z[j]=d;image[j]=pixel;}
        }
    }
  }
  function box(x,y,l,b,h,t,top,side,end=side){
    const X=x+l,Y=y+b;
    if(s*up+slope*forward<0)face(9,[x,y,h],[X,y,h],[X,Y,h],[x,Y,h]);
    else face(top,[x,y,t],[X,y,t],[X,Y,t],[x,Y,t]);
    const v=c>=0?Y:y, u=s*forward>slope*up?x:X;
    face(side,[x,v,h],[X,v,h],[X,v,t],[x,v,t]);
    face(end,[u,y,h],[u,Y,h],[u,Y,t],[u,y,t]);
  }
  if(body===3){
    rally(face,box,parts);
    // Ink the outside only. At six samples per pixel a one-sample line
    // disappears at phone scale, especially against the white track edges.
    const rim=parts?scale:Math.max(1,Math.round(scale*2/3));
    for(let i=w*rim;i<image.length-w*rim;i++){
      if(image[i])continue;
      if(z[i-rim]>-999||z[i+rim]>-999||z[i-w*rim]>-999||z[i+w*rim]>-999)image[i]=9;
    }
    return image;
  }
  const [dark,mid,light,shine]=colors[color],truck=body===1,buggy=body===2;
  const width=buggy?6:9,length=truck?17:16,hood=truck?10:buggy?7:6;
  box(-length,-width,2*length,2*width,2,5,iron,ink);
  box(-length+1,-width,2*length-1,width*2,4,hood,light,mid,dark);
  box(-length-1,-width+1,2*length+2,2*width-2,2,4,chrome,iron,iron);
  for(const side of [-1,1]){
    const b=buggy?10:9,r=truck?6:buggy?5.5:4.5;
    for(const x of [-10,10]){
      const y=side*b;
      for(let n=0;n<12;n++){
        const p=n*Math.PI/6,q=p+Math.PI/6;
        const ring=(t,o,k=1)=>[x+r*k*Math.cos(t),y+side*o,r+r*k*Math.sin(t)];
        face(n===2||n===3?iron:n<6?tread:ink,ring(p,-2.6),ring(q,-2.6),ring(q,2.6),ring(p,2.6));
        face(ink,ring(p,2.6),ring(q,2.6),[x,y+side*2.6,r]);
        face(n%3?iron:chrome,ring(p,2.65,.58),ring(q,2.65,.58),[x,y+side*2.65,r]);
        face(light,ring(p,2.7,.28),ring(q,2.7,.28),[x,y+side*2.7,r]);
      }
      if(!buggy)box(x-5.5,y-2,11,4,hood-1,hood+1,light,mid);
    }
    const y=side*(width-2.5);
    box(length-.6,y-1.6,1.2,3.2,hood-2,hood,shine,0xfffac4,0xffffff);
    box(-length-.5,y-1.7,1.4,3.4,hood-2,hood,0xff683d,0xd3023d,0xff3027);
    box(-5,side*width-.6,9,1.2,4,hood,shine,dark);
  }
  const front=truck?6:3,back=truck?-2:-6,high=truck?16:buggy?13:11;
  const b=width-2;
  box(back,-b,front-back,2*b,hood,high,light,glass);
  face(0x305a83,[front,-b,high],[front,b,high],[front+5,b,hood],[front+5,-b,hood]);
  face(0x81dbe9,[front,-b,high+.04],[front,b,high+.04],[front+1,b,high-(high-hood)/5+.04],[front+1,-b,high-(high-hood)/5+.04]);
  face(glass,[back,-b,high],[back,b,high],[back-4,b,hood],[back-4,-b,hood]);
  for(const side of [-1,1]){
    const y=b*side;
    face(glass,[back-4,y,hood],[back,y,high],[front,y,high],[front+5,y,hood]);
    box(back-1,y-.6,2,1.2,hood,high,shine,mid);
    box(front-.8,y-.6,1.6,1.2,hood,high,shine,dark);
    box(back,y-.7,front-back,1.4,high-.8,high+.25,shine,mid);
  }
  box(back,-1.4,front-back,2.8,high,high+.12,ink,dark);
  box(front+5,-1.5,length-front-5,3,hood,hood+.15,dark,ink);
  if(truck){
    box(-16,-6,10,12,hood,hood+1,tread,iron);
    for(let j=-15;j<-5;j+=3)box(j,-6,1,12,hood+1,hood+1.3,iron,tread);
    box(1,-6,2,12,high,high+2,iron,ink);
    for(let j=-5;j<6;j+=3)box(2,j-1,2,2,high,high+2,0xffed82,0xffffff);
  }else{
    for(const y of [-4,3])box(-14,y,2,1.3,hood,high,iron,ink);
    box(-16,-10,4,20,high-1,high+.5,buggy?chrome:light,mid,dark);
    for(const y of [-10,9])box(-17,y,6,1,high-2,high+2,shine,mid);
  }
  // A one-pixel ink silhouette keeps the body legible on bright terrain.
  for(let i=w;i<w*w-w;i++)if(!image[i]&&(z[i+1]>-999||z[i-1]>-999||z[i+w]>-999||z[i-w]>-999))image[i]=rgba(ink);
  return image;
}

// Resolve 36 samples per native pixel. Vote in palette indices so white
// accents, black windows and every paint ramp survive the 4-bit sheet.
// The edge band stays inked even where a narrow diagonal crosses a cell.
export const rocketScale=6;
const master=rocketScale, side=48*master, packedSize=side*side/2;
const masterBytes=17*9*packedSize;
const nativePoses=new Map();
let masters;
// The worker already visits every pose to build the native sheet. Keep one
// 4-bit master for each of 17 angles × 9 slopes and transfer ownership once.
// Painting a second car or a split-screen view needs no new model renders.
const masterOffset=(h,pitch)=>((pitch+4)*17+((h+8)&31))*packedSize;
export function takeRocketMasters(){
  const data=masters;
  masters=undefined;
  return data;
}
export function useRocketMasters(data){
  if(data?.byteLength===masterBytes)masters=data;
}
function reducePose(source){
  const out=new Uint8Array(48*48),counts=new Uint8Array(16);
  for(let i=0;i<out.length;i++){
    const first=(i%48+side*(i/48|0))*master;
    counts.fill(0);
    let best=0,score=0;
    for(let row=first;row<first+side*master;row+=side)for(let x=0;x<master;x++){
      // At native size keep the roundel clear instead of a broken digit.
      const sample=source[row+x],k=sample>=14?11:sample,n=++counts[k];
      if(k && n>score){best=k;score=n;}
    }
    if(counts[0]>24)continue;
    if(counts[0]>=10)out[i]=9;
    else if(counts[10]>=7)out[i]=10;
    else if(counts[11]>=10)out[i]=11;
    else out[i]=best;
  }
  return out;
}
function nativePose(h,pitch=0,output){
  const key=masterOffset(h,pitch);
  if(!nativePoses.has(key)){
    const pose=render(3,0,h,master,false,pitch);
    if(output){
      for(let i=0;i<pose.length;i+=2)output[key+(i>>1)]=pose[i]|pose[i+1]<<4;
    }
    nativePoses.set(key,reducePose(pose));
  }
  return nativePoses.get(key);
}

function paintPose(data,colors,width,flip){
  const pixels=new Uint32Array(data.length);
  for(let i=0;i<pixels.length;i++)pixels[i]=colors[data[flip?i+width-1-2*(i%width):i]];
  return pixels;
}
export function hatchbackPose(dealer,paint,angle,scale=1,pitch=0) {
  const mirror=angle>8 && angle<24;
  const h=mirror?(16-angle)&31:angle;
  if(scale===1)return paintPose(nativePose(h,pitch),dealer[paint],48,mirror);
  const colors=dealer[paint].slice();
  colors[14]=colors[mirror?11:9];
  colors[15]=colors[mirror?9:11];
  if(scale===master && masters){
    const offset=masterOffset(h,pitch);
    const pixels=new Uint32Array(side*side);
    for(let y=0,k=offset;y<side*side;y+=side){
      for(let x=0;x<side;x+=2){
        const pair=masters[k++],i=y+(mirror?side-1-x:x);
        pixels[i]=colors[pair&15];
        pixels[i+(mirror?-1:1)]=colors[pair>>4];
      }
    }
    return pixels;
  }
  return paintPose(render(3,0,h,scale,false,pitch),colors,48*scale,mirror);
}

// The HD layer receives the paint of the displayed body. For a Fleet
// override this can differ from the paint of the underlying dealer car.
export function rocketMaster({colors,heading,pitch}){
  if(heading===-1)return hatchbackPicture([colors],0,master);
  return {pixels:hatchbackPose([colors],0,heading,master,pitch),width:side,height:side};
}

let portrait,atlas;
// Keep both headlamps above the lower row of 32px equipment sockets.
const partsIndices=()=>portrait??=render(3,0,19.8,1,true);
export function hatchbackPicture(dealer,paint=4,scale=1){
  // Use the same crop at every scale in the extra players' pit lanes.
  const indices=partsIndices();
  let left=224,top=120,right=0,bottom=0;
  for(let i=0;i<indices.length;i++)if(indices[i]){
    const x=i%224,y=(i/224)|0;
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
  }
  const width=224*scale,height=120*scale;
  const pixels=paintPose(scale===1?indices:render(3,0,19.8,scale,true),dealer[paint],width,false);
  return {pixels,width,height,left:left*scale,top:top*scale,right:(right+1)*scale-1,bottom:(bottom+1)*scale-1};
}

// Preserve the flat sheet and parts offsets for older engines. Eight
// pitches fit in the spare space by packing two palette indices per byte
// and mirroring the 17 headings from nose-on through right to tail-on.
const hatchInfo=10*16*4+32*48*48+224*120;
function dealerSheet(dealer,fleet){
  if(!atlas){
    masters=new Uint8Array(masterBytes);
    nativePoses.clear();
    atlas=new Uint8Array(32*48*48*4);
    let offset=10*16*4;
    for(let h=0;h<32;h++){
      const mirror=h>8 && h<24;
      const pose=nativePose(mirror?(16-h)&31:h,0,masters);
      if(mirror)for(let i=0;i<pose.length;i++)atlas[offset+i]=pose[i+47-2*(i%48)];
      else atlas.set(pose,offset);
      offset+=48*48;
    }
    atlas.set(partsIndices(),offset);
    atlas[hatchInfo]=1;
    offset=hatchInfo+5;
    for(let pitch=-4;pitch<=4;pitch++){
      if(!pitch)continue;
      for(let h=-8;h<=8;h++){
        const pixels=nativePose(h&31,pitch,masters);
        for(let i=0;i<pixels.length;i+=2)atlas[offset++]=pixels[i]|pixels[i+1]<<4;
      }
    }
  }
  // Only geometry survives a change of library or paint tables.
  const words=new Uint32Array(atlas.buffer);
  dealer.forEach((ramp,id)=>words.set(ramp,id*16));
  for(let i=0;i<4;i++){
    const car=assigned(fleet,i);
    atlas[hatchInfo+1+i]=car?.body===3 ? fleetPaint[car.color]+1 : 0;
  }
  return atlas;
}

export function installMotorsport(m,{fleet,tour,vehicles},dealer){
  if(tour && !m._rnr_tour?.(tour.mode,tour.target))throw Error('Rebuild the game to use this race format.');
  if(!fleet&&!vehicles){m._rnr_fleet?.(0,0);return;}
  const bytes=fleetBytes(fleet,vehicles),sheet=fleet?new Uint32Array(32*48*48):null;
  const hatch=vehicles?.length===6 || fleet?.seats.some((_,i)=>assigned(fleet,i)?.body===3);
  const rallyCar=hatch?dealerSheet(dealer,fleet):null;
  const p=m._malloc(sheet?.byteLength??rallyCar?.byteLength??bytes.length);
  if(!p)throw Error('Insufficient memory for vehicle designs.');
  try{
    m.HEAPU8.set(bytes,p);
    if(!m._rnr_fleet?.(p,bytes.length))throw Error('The game could not install these vehicles.');
    if(rallyCar){
      m.HEAPU8.set(rallyCar,p);
      if(!m._rnr_body(4,p,rallyCar.byteLength))throw Error('Could not install the Pocket Rocket body.');
    }
    if(!fleet)return;
    for(let i=0;i<4;i++){
      const car=assigned(fleet,i);
      if(!car)continue;
      for(let h=0;h<32;h++)sheet.set(pose(car,h,1,dealer),h*48*48);
      m.HEAPU8.set(new Uint8Array(sheet.buffer),p);
      if(!m._rnr_body(i,p,sheet.byteLength))throw Error('Could not install the vehicle body.');
    }
  }finally{m._free(p);}
}

// The native renderer reuses this memory on its very next camera.
// Copy only paint entries here and let each caller copy its own backdrop.
export function modelDraws(m){
  const p=m._rnr_model_draws?.();
  if(!p)return;
  const rows=new Int32Array(m.HEAPU8.buffer,p,53);
  if(!rows[0])return;
  const draws=[];
  for(let j=1;j<=rows[0]*13;j+=13){
    const [model,x,y,heading,pitch,paint,flags,pose]=rows.subarray(j,j+8);
    const colors=new Uint32Array(rows.buffer,p+(j+8)*4,5).slice();
    draws.push({model,x,y,heading,pitch,paint,flags,pose,colors});
  }
  return {draws,background:m._rnr_model_background()};
}
