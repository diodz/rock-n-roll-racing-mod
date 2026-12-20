// The heavy racers use their own running gear. Both are built in the
// vehicle's local coordinates so a jump tilts every part around the axle.
const gleam=1,light=2,paint=3,deep=4,shade=5,red=6,steel=7,rubber=8,ink=9,
  glint=10,white=11,silver=12,grey=13,glass=14,sky=15;
const sides=[-1,1],tau=Math.PI*2;

// Keep the angled reflection on the central pane. The edges turn down
// first into tinted quarter lights and then into the rubber window seal.
function canopy({face},rows){
  for(let i=1;i<rows.length;i++){
    const [x,b,h]=rows[i-1],[X,B,H]=rows[i];
    const edge=(s,k,z)=>[x,s*b*k,h-z],next=(s,k,z)=>[X,s*B*k,H-z];
    face(glass,edge(-1,.65,0),edge(1,.65,0),next(1,.65,0),next(-1,.65,0));
    for(const s of sides){
      const corner=(col,k,l,z,Z)=>face(col,edge(s,k,z),edge(s,l,Z),next(s,l,Z),next(s,k,z));
      corner(ink,.65,.95,0,.81);
      corner(shade,.95,1.06,.81,1.08);
      corner(ink,1.06,1.06,1.08,2.4);
    }
    if(i===2){
      const streak=(u,v,width,col)=>{
        const p=(t,d)=>[x+t*(X-x),(.94-t*1.8+d)*b*.61,h+t*(H-h)+.03];
        face(col,p(u,0),p(u,-width),p(v,-width),p(v,0));
      };
      streak(.07,.89,.37,sky);
      streak(.07,.29,.15,white);
      streak(.43,.77,-.12,sky);
    }
  }
}

// A continuous belt follows the idlers. Each shoe has a tread face, a
// chamfer and a dark joint. The pitch stays constant around both ends.
function caterpillar({face,disc},s){
  const length=13.3,z=4.6,inner=s*7.15,outer=s*12.4;
  function at(t,y,r){
    let x,h;
    if(t<14){x=length*(t/7-1);h=r;}
    else if(t<21){
      const a=(t-14)*Math.PI/7;
      x=length+r*Math.sin(a);h=r*Math.cos(a);
    }else if(t<35){x=length*(1-(t-21)/7);h=-r;}
    else{
      const a=(t-35)*Math.PI/7;
      x=-length-r*Math.sin(a);h=-r*Math.cos(a);
    }
    return [x,y,z+h];
  }
  const outline=[0,14,15,16,17,18,19,20,21,35,36,37,38,39,40,41];
  face(ink,...outline.map(t=>at(t,outer,4.25)));
  face(rubber,...outline.map(t=>at(t,inner,4.25)));
  for(let i=0;i<42;i++){
    const point=(t,y,r=4.56)=>at(i+t,y,r);
    const top=i<16 || i>=40, dark=i>=19 && i<37;
    const inset=outer-s*.48;
    face(dark?ink:top?rubber:steel,point(0,inner),point(.79,inner),point(.79,inset),point(0,inset));
    face(ink,point(.79,inner),point(1,inner),point(1,outer),point(.79,outer));
    face(top?grey:rubber,point(0,inset),point(.79,inset),point(.79,outer,4.27),point(0,outer,4.27));
    if(!dark){
      face(top?steel:rubber,point(.11,inner+s*.75,4.6),point(.32,inner+s*.75,4.6),
        point(.32,inset,4.6),point(.11,inset,4.6));
    }
  }
  // Recessed painted drive plate and exposed alloy hubs.
  face(shade,...outline.map(t=>at(t,outer+s*.04,3.42)));
  for(const x of [-12.65,-4.15,4.15,12.65]){
    const hub=(col,r,d)=>disc(col,[x,outer+s*d,z],r,'y');
    hub(ink,3.13,.08);
    hub(steel,2.67,.12);
    hub(deep,2.19,.16);
    hub(ink,1.53,.2);
    hub(silver,1.08,.24);
    hub(steel,.57,.28);
    disc(white,[x-.47,outer+s*.31,z+.64],.36,'y');
  }
}

function battleTrak(kit){
  const {face,box,loft,tube,disc}=kit;
  loft([[-16.8,5.5,3.4,9],[-14,7.5,2,10.8],[-3,7.6,1.6,11.5],
    [5,7.55,1.6,10.8],[13,6.95,2,8.2],[17.9,5.6,2.7,6.4],
    [19.4,3.4,3.7,5.6]],[paint,light,deep,shade,deep]);
  // A low, wraparound racing canopy with a sloping, two-tone reflection.
  canopy(kit,[[-1.6,2.5,11.1],[2.9,5.32,12.62],[11.3,5.65,10.34],
    [15.5,3.9,7.9],[16.7,2.15,6.55]]);
  for(const s of sides){
    caterpillar(kit,s);
    // Rear fins rise from rails on the shoulders of the tank.
    const fin=y=>[[-16.4,y,9.1],[-16.4,y,15],[-13.5,y,15],[-.4,y,10.4],[-.4,y,9.1]];
    const outside=fin(s*7.38),inside=fin(s*6.46);
    face(deep,...outside);
    face(paint,...inside);
    for(let i=0;i<4;i++)face(i===0?shade:i===1?gleam:light,outside[i],outside[i+1],inside[i+1],inside[i]);
    face(paint,[-15.5,s*7.41,14.45],[-13.7,s*7.41,14.45],[-3.2,s*7.41,10.6],[-14.9,s*7.41,11.3]);
    face(gleam,[-15.7,s*7.44,13.4],[-14.7,s*7.44,13.4],[-13.5,s*7.44,11.57],[-14.5,s*7.44,11.57]);
    // Ribbed exhausts, with a concentric nozzle inside each tailpipe.
    const y=s*3.15,z=11.18;
    tube([-17.6,y,z],[-5,y,z],2.5,[silver,steel,ink],steel);
    tube([-11.7,y,z],[-5.25,y,z],2.67,[paint,deep,shade],shade);
    for(const x of [-17.9,-15.6,-12.8])tube([x,y,z],[x+.65,y,z],2.7,[white,silver,rubber],grey);
    for(const x of [-10.4,-9.12,-7.84])tube([x,y,z],[x+.49,y,z],2.74,[light,deep,shade],shade);
    disc(white,[-17.95,y,z],2.25);
    disc(ink,[-18,y,z],1.88);
    disc(red,[-18.08,y,z],1.04);
    disc(shade,[-18.13,y,z],.69);
    // Recessed front lights and the running strip along the nose.
    const lamp=[17,s*5.05,6.65];
    tube([15.5,s*5.05,6.65],lamp,1.04,[light,deep,shade],ink);
    disc(white,[17.04,s*5.05,6.65],.73);
    disc(glint,[17.07,s*5.05,6.89],.47);
    box(-17.33,s*4.2-.86,1.1,1.72,5.2,7.45,shade,ink,red);
    box(-12,s*5.26-.54,24,1.08,1.23,2.6,ink,rubber,steel);
  }
  for(let i=0;i<3;i++)box(-5+i*1.27,-4.55,.76,9.1,11.2,11.65,shade,ink);
  box(-17.2,-2.75,1.25,5.5,4.85,7.6,steel,ink,ink);
  for(let i=0;i<3;i++)box(-17.4,-2.45,.4,4.9,5.05+i*.87,5.4+i*.87,silver,grey,grey);
  box(19.1,-2.25,.48,4.5,4.1,4.85,light,deep,shade);
}

// Rounded hollow fan ducts. Blades and bearing caps are separate from
// the shroud so the rear and intake read differently even at a glance.
function duct({face,tube,disc},s){
  const y=s*5.02,z=12.42,steps=20;
  const point=(a,x,r)=>[x,y+Math.cos(a)*r,z+Math.sin(a)*r];
  for(let i=0;i<steps;i++){
    const a=i*tau/steps,b=(i+1)*tau/steps;
    const band=(col,x,r,X,R)=>face(col,point(a,x,r),point(b,x,r),point(b,X,R),point(a,X,R));
    const sun=Math.sin((a+b)/2);
    const metal=sun>.85?white:sun>.6?silver:sun>.1?grey:sun>-.58?steel:rubber;
    band(metal,-17,4.53,-12,4.53);
    band(sun>.05?steel:rubber,-16,4.56,-15.52,4.56);
    band(sun>.55?light:sun>0?paint:shade,-13.75,4.56,-12.68,4.56);
    band(ink,-17,3.78,-12,3.78);
    for(const edge of [-17,-12]){
      const dx=edge===-17?-.23:.23;
      band(sun>.3?glint:sun>-.65?silver:steel,edge,4.53,edge+dx,4.23);
      band(metal,edge+dx,4.23,edge,3.78);
    }
  }
  for(let i=0;i<7;i++){
    const a=i*tau/7;
    const p=(offset,r,x=-14.6)=>point(a+s*offset,x,r);
    face(steel,p(0,.62),p(.23,3.72),p(.68,3.42),p(.62,.64));
    face(silver,p(0,.62),p(.23,3.72),p(.34,3.61),p(.27,.62));
  }
  tube([-17.23,y,z],[-11.77,y,z],1.3,[silver,steel,rubber],ink);
  for(const x of [-17.3,-11.7]){
    const d=x<-14?-.04:.04;
    disc(silver,[x,y,z],1.1);
    disc(steel,[x+d,y,z],.71);
    disc(glint,[x+2*d,y,z+.22],.36);
  }
}

function havac(kit){
  const {face,tube,box,loft}=kit;
  // Inflated skirt with a moulded perimeter seam and scuff plates. Sample
  // the perimeter in short arcs at the corners and long panels midships.
  const loop=[];
  for(const [x,y,start] of [[11,3.3,0],[-11,3.3,1],[-11,-3.3,2],[11,-3.3,3]]){
    for(let j=0;j<5;j++){
      const a=(start+j/4)*Math.PI/2;
      loop.push([x+8.12*Math.cos(a),y+8.12*Math.sin(a)]);
    }
    if(start===0 || start===2)for(const t of [5.5,0,-5.5])loop.push([start?-t:t,start?-11.42:11.42]);
  }
  const p=(i,r,z)=>[loop[i][0]*(1-r*.06),loop[i][1]*(1-r*.09),z];
  face(ink,...loop.map((_,i)=>p(i,1.25,.45)));
  face(deep,...loop.map((_,i)=>p(i,1.15,5.55)));
  for(let i=0;i<loop.length;i++){
    const j=(i+1)%loop.length;
    const band=(col,r,h,R,H)=>face(col,p(i,r,h),p(j,r,h),p(j,R,H),p(i,R,H));
    band(ink,1.25,.45,.35,1.16);
    band(rubber,.35,1.16,0,2.6);
    band(ink,0,2.6,0,2.98);
    band(steel,0,2.98,.3,4.25);
    band(i%4===1?grey:rubber,.3,4.25,.9,5.31);
    band(i%13<4?silver:grey,.9,5.31,1.15,5.55);
    const seam=(r,h)=>{
      const a=p(i,r-.03,h),b=p(j,r-.03,h);
      return [a[0]*.92+b[0]*.08,a[1]*.92+b[1]*.08,h];
    };
    face(ink,p(i,0,2.98),seam(0,2.98),seam(.3,4.25),p(i,.3,4.25));
    face(ink,p(i,.3,4.25),seam(.3,4.25),seam(1.15,5.55),p(i,1.15,5.55));
  }
  loft([[-16.5,6.3,5.1,6.12],[-9,8.35,5.1,8],[-4,8.58,5.1,10.55],
    [3,8.1,5.1,10.31],[11.7,6.67,5.1,7.66],[15.5,4.85,5.1,6.6],
    [17.7,2.15,5.1,5.96]],[paint,light,deep,shade,deep]);
  // Contrasting roll hoops straddle the inset cooling panel.
  for(const x of [-6.7,-2.45]){
    const arch=[[-8,6.42],[-7.4,9.2],[-5.7,11.15],[5.7,11.15],[7.4,9.2],[8,6.42]];
    for(let j=1;j<arch.length;j++){
      const a=arch[j-1],b=arch[j];
      tube([x,...a],[x,...b],.63,[glint,white,grey],silver,8);
    }
  }
  box(-6.55,-5.62,4.12,11.24,8.61,10.85,ink,rubber);
  for(const x of [-5.65,-4.55,-3.45])box(x,-4.62,.59,9.24,10.85,11.04,grey,steel);
  canopy(kit,[[.2,4.4,10.24],[2.65,6.15,11.82],[8.3,5.18,10.1],[12.2,2.4,7.4]]);
  for(const s of sides){
    duct(kit,s);
    tube([-16,s*7.12,5.63],[-14.77,s*5.02,9.9],.65,[white,grey,rubber],rubber,8);
    tube([-8.1,s*5.02,7.31],[-13.1,s*5.02,9.05],.61,[silver,steel,ink],ink,8);
    box(-17.22,s*3.83-1.22,1.71,2.44,5.21,6.26,shade,ink,red);
    const flank=(x,z)=>[x,s*(8.68-(x+4)*.068),z];
    face(shade,flank(-3.79,6.08),flank(-1.36,9.25),flank(2.58,9.1),flank(1.38,6.08));
    for(const x of [-2.57,-1.32,-.07]){
      face(ink,flank(x,6.5),flank(x+1.27,8.67),flank(x+1.97,8.67),flank(x+.7,6.5));
    }
    face(gleam,[12.24,s*4.14,7.65],[12.35,s*3.08,7.63],[16.6,s*1.6,6.36]);
    face(light,[4.89,s*6.18,9.79],[6.09,s*6.02,9.44],[12.35,s*3.08,7.63],[12.24,s*4.14,7.65]);
  }
}

export function fanModel(model,kit){
  if(model===0)battleTrak(kit);
  else if(model===1)havac(kit);
}
