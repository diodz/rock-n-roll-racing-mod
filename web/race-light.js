// World-space trails share the simulation's frame number, never wall time.
// Each seat has independent history even on the shared stream compositor.
const daylight=[
  [1.025,1.025,.98], [1.055,.99,.966], [.97,1.045,1.007],
  [1.04,1.015,.963], [.967,1.018,1.057], [1.064,.978,.965]
];
const dust=['#dad4ac','#f9bd87','#b3cda1','#ffc17a','#bbd7ff','#ff8553'];
export function createLighting(){
  const seats=new Map();
  const canvas=document.createElement('canvas');
  const c=canvas.getContext('2d');
  const dots=(x,y,w,h,color,alpha)=>{
    c.fillStyle=color;c.globalAlpha=alpha;
    c.fillRect(Math.round(x*2)/2,Math.round(y*2)/2,w,h);
  };
  function glow(x,y,r,color,alpha){
    const light=c.createRadialGradient(x,y,.1,x,y,r);
    light.addColorStop(0,color);light.addColorStop(1,color+'00');
    dots(x-r,y-r,2*r,2*r,light,alpha);
  }
  return (view,frame,opt)=>{
    if(opt.effects==='off'){seats.clear();return;}
    const {width,height,left,top,planet,track}=view;
    const detail=opt.performance==='speed'?'low':opt.effects;
    const motion=detail!=='low'&&!opt.reducedMotion;
    const scale=motion?2:1;
    if(canvas.width!==width*scale||canvas.height!==height*scale){
      canvas.width=width*scale;canvas.height=height*scale;
      c.setTransform(scale,0,0,scale,0,0);
    }else c.clearRect(0,0,width,height);
    let state=seats.get(view.car);
    if(!state||state.planet!==planet||state.track!==track||state.frame>frame||frame-state.frame>24){
      state={frame,planet,track,cars:[],particles:[]};seats.set(view.car,state);
    }
    const tick=frame-state.frame;
    state.frame=frame;
    for(const car of view.cars){
      const {hp,jump,car:id}=car;
      const x=car.x+24,y=car.y+26;
      const wx=x+left,wy=y+top+jump;
      const old=state.cars[id];
      const previous=old && frame-old.frame<=24 && Math.hypot(wx-old.x,wy-old.y)<80;
      const dt=previous?frame-old.frame:0;
      const dx=dt?(wx-old.x)/dt:old?.dx||0,dy=dt?(wy-old.y)/dt:old?.dy||0;
      const speed=Math.hypot(dx,dy);
      const braking=previous && old.speed-speed>1 && speed>.35;
      const hit=previous && hp<old.hp;
      const boosted=car.boost && speed>1.5;
      const rearX=x-12*dx/(speed||1),rearY=y-7*dy/(speed||1)+4;
      if(tick || !old)state.cars[id]={x:wx,y:wy,hp,speed,frame,dx,dy,
        brake:braking?frame+6:old?.brake??-1,hit:hit?frame+8:old?.hit??-1};
      // Only the terrain receives a contact shadow. Lift separates it from
      // the car during jumps. A bridge, a minimap pixel or another racer wins.
      c.globalAlpha=Math.max(.09,.32-jump*.005);c.fillStyle='#070918';c.beginPath();
      c.ellipse(x+1.5,y+6+jump,16+jump*.1,6.5+jump*.04,0,0,Math.PI*2);c.fill();
      if(detail==='low')continue;
      const carState=state.cars[id];
      if(braking||frame<carState.brake)glow(rearX,rearY,8,'#ff452d',.4);
      if(boosted)glow(rearX,rearY,12,'#51cdff',.46);
      if(!opt.reducedFlash && frame<carState.hit)glow(x,y,24,'#ffc565',.35*(carState.hit-frame)/8);
      if(!motion||!dt)continue;
      const push=(px,py,vx,vy,color,life,fall=0)=>{
        state.particles.push({frame,x:px+left,y:py+top,vx,vy,color,life,fall});
      };
      if(hit){
        const count=detail==='high'?11:5;
        for(let i=0;i<count;i++){
          const angle=2*Math.PI*i/count+.3*id;
          push(x+13*Math.cos(angle),y+8*Math.sin(angle),1.3*Math.cos(angle),
            Math.sin(angle)-.7,opt.reducedFlash?'#bc8860':'#ffd989',9+i%5,.06);
        }
      }
      const wobble=((frame*17+id*31)%19-9)/22;
      if(hp>0&&hp<=2&&frame%3<tick)push(x+4,y-8,wobble,-.84,'#77788b',21);
      if(!jump&&speed>1&&frame%(detail==='high'?2:4)<tick){
        push(rearX,rearY,wobble-dx*.18,-.2-dy*.12,boosted?'#63e7ff':dust[planet],boosted?10:7);
      }
    }
    if(!motion)state.particles=[];
    else{
      state.particles=state.particles.filter(p=>frame-p.frame<p.life).slice(-96);
      for(const p of state.particles){
        const age=frame-p.frame,fade=1-age/p.life;
        const size=p.fall?1:.5+Math.floor(age/4)*.5;
        dots(p.x+p.vx*age-left,p.y+p.vy*age+p.fall*age*age-top,size,size,p.color,fade*(p.fall ? .87 : .5));
      }
    }
    return {canvas,tint:daylight[planet]||[1,1,1]};
  };
}
