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
