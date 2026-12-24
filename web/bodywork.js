// The mesh is built once per design. Only the projection and depth change
// between headings. Paint is applied after the 6x indexed render.
import {fanModel} from './fan-models.js';
import {roadModel} from './road-models.js';
import {fleetModel} from './fleet-models.js';

const tau=2*Math.PI,meshes=[];
export const detail=6;
const rgb=n=>(0xff000000|(n&255)<<16|(n&65280)|(n>>16))>>>0;
const trim=[0xdd3138,0x363641,0x21212a,0x0a0a12,0xffffff,0xe8ecef,
  0xabb2bd,0x60636c,0x101725,0x405a77].map(rgb);
// The lifted cars use neutral, nearly black running gear and smoked glass.
const roadTrim=[0xd62b2e,0x353435,0x202022,0x0c0b0d,0xffffff,0xe8e7e8,
  0xa9a7ac,0x605e62,0x161417,0x454246].map(rgb);
const fleetRamps=[
  [0xc6fbff,0x34efff,0x089bda,0x07509a,0x072753],
  [0xffed95,0xffc52f,0xe8830c,0xa04411,0x612507],
  [0xffb68a,0xfe5446,0xd5203c,0x881436,0x4c0d20],
  [0xc5ff9d,0x42eb9d,0x10aa80,0x085967,0x062f39],
  [0xffd8fe,0xd592fa,0x8f45d8,0x53238a,0x311648],
  [0xffffff,0xdde4ea,0x93a6be,0x485878,0x282f46]
];
export function modelColors(ramp,custom,model){
  const enamel=custom==null?(ramp.length===5?ramp:ramp.slice(1,6)):fleetRamps[custom].map(rgb);
  return new Uint32Array([0,...enamel,...(model===2||model===3?roadTrim:trim)]);
}

function build(model){
  const vertices=[],faces=[],ids=new Map();
  let elevation=0;
  function vertex(point){
    if(elevation)point=[point[0],point[1],point[2]+elevation];
    const key=point.join('/');
    if(!ids.has(key)){
      ids.set(key,vertices.length);
      vertices.push(...point);
    }
    return ids.get(key);
  }
  function face(color,...points){
    const ids=points.map(vertex);
    for(let i=2;i<ids.length;i++)faces.push(color,ids[0],ids[i-1],ids[i]);
  }
  // All six faces are present so that the underside appears in steep jumps.
  function box(x,y,l,b,z,t,top,side,end=side){
    const X=x+l,Y=y+b;
    face(top,[x,y,t],[X,y,t],[X,Y,t],[x,Y,t]);
    face(9,[x,y,z],[X,y,z],[X,Y,z],[x,Y,z]);
    for(const v of [y,Y])face(side,[x,v,z],[X,v,z],[X,v,t],[x,v,t]);
    for(const u of [x,X])face(end,[u,y,z],[u,Y,z],[u,Y,t],[u,y,t]);
  }
  function disc(color,[x,y,z],r,axis='x',ry=r){
    const n=r>=2?24:12;
    face(color,...Array.from({length:n},(_,i)=>{
      const u=r*Math.cos(tau*i/n),v=ry*Math.sin(tau*i/n);
      return axis==='x'?[x,y+u,z+v]:axis==='y'?[x+u,y,z+v]:[x+u,y+v,z];
    }));
  }
  function tube(a,b,r,colors,end,n=12){
    const [x,y,z]=b.map((v,i)=>v-a[i]),len=Math.hypot(x,y,z),h=Math.hypot(x,y);
    const u=h?[-y/h,x/h,0]:[1,0,0];
    const v=h?[-x*z/(len*h),-y*z/(len*h),h/len]:[0,1,0];
    const ring=p=>Array.from({length:n},(_,i)=>p.map((t,j)=>
      t+r*(u[j]*Math.cos(tau*i/n)+v[j]*Math.sin(tau*i/n))));
    const left=ring(a),right=ring(b);
    for(let i=0;i<n;i++){
      const j=(i+1)%n,light=Math.sin(tau*(i+.5)/n);
      face(colors[light>.55?0:light<-.35?2:1],left[i],right[i],right[j],left[j]);
    }
    face(end,...left);
    face(end,...right);
  }
  // Join sections with a horizontal deck and a narrow highlight on each
  // shoulder. The crease below the doors stays dark in every paint.
  function loft(rows,[top,bevel,side,skirt,ends]){
    const sections=rows.map(([x,b,z,t])=>{
      const d=Math.min(b*.18,(t-z)*.25);
      return [[x,-b+d,t],[x,b-d,t],[x,b,t-d],[x,b,z+d],
        [x,b-d,z],[x,-b+d,z],[x,-b,z+d],[x,-b,t-d]];
    });
    const shades=[top,bevel,side,skirt,9,skirt,side,bevel];
    for(let n=1;n<sections.length;n++){
      const a=sections[n-1],b=sections[n];
      for(let i=0;i<8;i++){
        const j=(i+1)%8;
        face(shades[i],a[i],a[j],b[j],b[i]);
      }
    }
    face(ends,...sections[0]);
    face(ends,...sections.at(-1));
  }
  function wheel(x,side,offset,r,w,style=0){
    const outer=offset+w/2;
    function point(a,radius,y){return [x+radius*Math.cos(a),side*y,r+radius*Math.sin(a)];}
    const ring=(k,d,c)=>disc(c,[x,side*(outer+d),r],r*k,'y');
    for(let i=0;i<24;i++){
      const a=tau*i/24,b=tau*(i+1)/24,u=outer-w,v=outer-.48;
      face(i%2?9:8,point(a,r,u),point(b,r,u),point(b,r,v),point(a,r,v));
      if(!(i%2)){
        const c=a+(b-a)*.44;
        face(i<12?13:7,point(a,r,u+.5),point(c,r,u+.5),point(c,r,v),point(a,r,v));
      }
      face(i%2?8:7,point(a,r,v),point(b,r,v),point(b,r-.4,outer),point(a,r-.4,outer));
    }
    disc(9,[x,side*(outer-w),r],r,'y');
    ring(1-.4/r,0,9);ring(.83,.025,8);ring(.7,.05,9);
    ring(.61,.08,12);ring(.52,.1,7);ring(.47,.12,9);
    const count=[5,6,3][style]??5;
    for(let i=0;i<count;i++){
      const a=tau*i/count+.3,s=style===2?.35:.21;
      face(12,point(a-s,.54*r,outer+.14),point(a+s,.54*r,outer+.14),
        point(a+s+.18,.12*r,outer+.14),point(a-s+.18,.12*r,outer+.14));
      if(i<count/2)disc(11,point(a,.55*r,outer+.16),.32,'y');
    }
    ring(.24,.17,13);ring(.17,.19,11);ring(.09,.21,style===2?3:7);
  }
  // Lift the body as one assembled piece over the independent running gear.
  const kit={face,box,disc,tube,loft,wheel,lift:height=>{elevation=height;}};
  if(model<2)fanModel(model,kit);
  else if(model<5)roadModel(model,kit);
  else fleetModel(model-5,kit);
  return {points:new Float32Array(vertices),triangles:new Uint16Array(faces)};
}

// A single depth buffer is reused by all paint colors and cameras. Depth
// is measured along the camera axis after pitching about the axles.
let depth=new Float32Array(0),coords=new Float32Array(0);
// Each showroom chassis has its own camera framing. Keep the axles
// anchored to the ground through the turn and the full jump arc.
const profiles=[
  [1.19,.84,33],[1.15,.84,33],[1.115,1.035,33.7],[1.13,1,31.8],[1.21,1.1,30]
];
const portraits=[[5,11,214,95],[27,8,161,99],[44,1,142,112],[29,1,165,111],[34,3,150,109]];
export function renderModel(model,heading,pitch=0,parts=false){
  const {points,triangles}=meshes[model]??=build(model);
  const width=(parts?224:48)*detail,height=(parts?120:48)*detail;
  const pixels=new Uint8Array(width*height);
  if(depth.length<pixels.length)depth=new Float32Array(pixels.length);
  depth.fill(-1000,0,pixels.length);
  if(coords.length<points.length)coords=new Float32Array(points.length);
  const angle=heading*tau/32,s=Math.sin(angle),c=Math.cos(angle);
  const t=pitch*7*Math.PI/180,up=Math.sin(t),forward=Math.cos(t);
  const lifted=model===2||model===3;
  const slope=parts ? (lifted ? .29 : .23) : model>=5 ? .53 : lifted ? .37 : .43;
  let minX=Infinity,maxX=-Infinity,minY=Infinity,maxY=-Infinity;
  for(let i=0;i<points.length;i+=3){
    const x=points[i]*forward-(points[i+2]-3)*up,y=points[i+1];
    const z=points[i]*up+(points[i+2]-3)*forward+3,d=y*c-x*s;
    const px=x*c+y*s,py=d*slope-z;
    minX=Math.min(minX,px);maxX=Math.max(maxX,px);
    minY=Math.min(minY,py);maxY=Math.max(maxY,py);
    coords[i]=px;coords[i+1]=py;
    coords[i+2]=d+z*slope;
  }
  let [sx,sy,oy]=profiles[model]??[1,1,30],ox=24;
  if(parts){
    const [x,y,w,h]=portraits[model]??[18,3,188,114];
    sx=(w-2)/(maxX-minX);sy=(h-2)/(maxY-minY);
    ox=x+1-sx*minX;oy=y+1-sy*minY;
  }else if(model<5){
    sx=Math.min(sx+(lifted ? .12 : .19)*Math.abs(s)**5,45.8/(maxX-minX));
    sy=Math.min(sy,45.8/(maxY-minY));
    ox=Math.max(1-sx*minX,Math.min(ox,47-sx*maxX));
    oy=Math.max(1-sy*minY,Math.min(oy,47-sy*maxY));
  }
  for(let i=0;i<points.length;i+=3){
    coords[i]=(ox+coords[i]*sx)*detail;
    coords[i+1]=(oy+coords[i+1]*sy)*detail;
  }
  for(let n=0;n<triangles.length;n+=4){
    const color=triangles[n],a=triangles[n+1],b=triangles[n+2],c=triangles[n+3];
    const ax=coords[a],ay=coords[a+1],bx=coords[b],by=coords[b+1],cx=coords[c],cy=coords[c+1];
    const det=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy);
    if(Math.abs(det)<.00001)continue;
    const left=Math.max(0,Math.floor(Math.min(ax,bx,cx))),right=Math.min(width,Math.ceil(Math.max(ax,bx,cx)));
    const top=Math.max(0,Math.floor(Math.min(ay,by,cy))),bottom=Math.min(height,Math.ceil(Math.max(ay,by,cy)));
    const du=(by-cy)/det,dv=(cy-ay)/det,duy=(cx-bx)/det,dvy=(ax-cx)/det;
    const z=coords[c+2],za=coords[a+2]-z,zb=coords[b+2]-z;
    for(let y=top;y<bottom;y++){
      let u=du*(left+.5-cx)+duy*(y+.5-cy),v=dv*(left+.5-cx)+dvy*(y+.5-cy);
      for(let i=y*width+left,end=y*width+right;i<end;i++,u+=du,v+=dv){
        if(u<-.00001||v<-.00001||u+v>1.00001)continue;
        const d=z+u*za+v*zb;
        if(d>=depth[i]-.0001){depth[i]=d;pixels[i]=color;}
      }
    }
  }
  const rim=parts?6:4,dy=width*rim;
  for(let i=dy;i<pixels.length-dy;i++){
    if(!pixels[i]&&(depth[i-rim]>-999||depth[i+rim]>-999||depth[i-dy]>-999||depth[i+dy]>-999))pixels[i]=9;
  }
  return {pixels,width,height};
}

// Reuse the indexed result when another driver picks the same chassis
// or the dealership changes paint. Portraits are cached by the display.
const poses=new Map();
export function modelMaster({model,heading,pitch,colors,custom}){
  const big=heading<0,key=(model*32+heading)*9+pitch;
  let art=big?null:poses.get(key);
  if(!art){
    const angle=model===2?20.55:model===3?20.6:19.8;
    art=renderModel(model,big?angle:heading,pitch,big);
    if(!big){
      poses.set(key,art);
      if(poses.size>80)poses.delete(poses.keys().next().value);
    }
  }
  const palette=modelColors(colors,custom,model),pixels=new Uint32Array(art.pixels.length);
  for(let i=0;i<pixels.length;i++)pixels[i]=palette[art.pixels[i]];
  return {pixels,width:art.width,height:art.height};
}
