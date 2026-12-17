// Original pixel bodies. Build 32 isometric poses once, never in a race
// tick. The native compositor handles clipping, overlap and jump height.
import {assigned,fleetBytes} from './motorsport.js';

const colors=[
  [0x07509a,0x089bda,0x34efff,0xc6fbff],[0xa04411,0xe8830c,0xffc52f,0xffed95],
  [0x881436,0xd5203c,0xfe5446,0xffb68a],[0x085967,0x10aa80,0x42eb9d,0xc5ff9d],
  [0x53238a,0x8f45d8,0xd592fa,0xffd8fe],[0x485878,0x93a6be,0xdde4ea,0xffffff]
];
const ink=0x080c1e,tread=0x222539,iron=0x505370,chrome=0xa9bedb,glass=0x152845;
const rgba=c=>(0xff000000|(c&255)<<16|(c&0xff00)|(c>>16))>>>0;

export function pose({body,color},angle,scale=1){
  const w=48*scale, a=angle*Math.PI/16, s=Math.sin(a),c=Math.cos(a);
  const image=new Uint32Array(w*w),z=new Float32Array(w*w).fill(-1000);
  const point=([x,y,h])=>[(24+x*c+y*s)*scale,(30+(y*c-x*s)*.53-h)*scale,(y*c-x*s)+h*.53];
  function face(col,...vertices){
    const pts=vertices.map(point),pixel=rgba(col);
    for(let k=2;k<pts.length;k++){
      const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]]=[pts[0],pts[k-1],pts[k]];
      const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
      if(Math.abs(det)<.001)continue;
      const right=Math.min(w,Math.ceil(Math.max(ax,bx,cx))),bottom=Math.min(w,Math.ceil(Math.max(ay,by,cy)));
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
    face(top,[x,y,t],[X,y,t],[X,Y,t],[x,Y,t]);
    const v=c>=0?Y:y, u=s>0?x:X;
    face(side,[x,v,h],[X,v,h],[X,v,t],[x,v,t]);
    face(end,[u,y,h],[u,Y,h],[u,Y,t],[u,y,t]);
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

export function installMotorsport(m,{fleet,tour,vehicles}){
  if(tour && !m._rnr_tour?.(tour.mode,tour.target))throw Error('Rebuild the game to use this race format.');
  if(!fleet&&!vehicles){m._rnr_fleet?.(0,0);return;}
  const bytes=fleetBytes(fleet,vehicles),sheet=fleet?new Uint32Array(32*48*48):null;
  const p=m._malloc(sheet?.byteLength??bytes.length);
  if(!p)throw Error('Insufficient memory for vehicle designs.');
  try{
    m.HEAPU8.set(bytes,p);
    if(!m._rnr_fleet?.(p,bytes.length))throw Error('The game could not install these vehicles.');
    if(!fleet)return;
    for(let i=0;i<4;i++){
      const car=assigned(fleet,i);
      if(!car)continue;
      for(let h=0;h<32;h++)sheet.set(pose(car,h),h*48*48);
      m.HEAPU8.set(new Uint8Array(sheet.buffer),p);
      if(!m._rnr_body(i,p,sheet.byteLength))throw Error('Could not install the vehicle body.');
    }
  }finally{m._free(p);}
}
