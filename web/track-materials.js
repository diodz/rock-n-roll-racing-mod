// Packed terrain cells retain the tile number and orientation. Resolve
// semantics once per planet, independent of priority, palette and camera.
const decks=[
  {count:859,end:401,road:[12,13,14,15,18,22,25,81,82,83,84,85,95,96,97,102,302],
    ramp:[186,266],finish:283,jump:297,lip:331,spill:819,arrow:842},
  {count:915,end:463,road:[15,16,17,18,19,20,21,25,26,27,28,29,36,37,40,41,42,43,44,45,46,47,48,49,50,53,54,55,56,57,61,66,112,113,114,123,124,125,126,131,132,133,145,203,204,231,232,312,371],
    ramp:[237,339],bank:[313,314,327,328,329,330],finish:341,jump:352,lip:386,spill:878,arrow:899},
  {count:988,end:397,road:[15,892,893,894,895,896,897,898,899,900,901,902,903],
    ramp:[196,265],bank:[242,243,247,248,249,250],finish:276,jump:288,lip:309,spill:950,arrow:971},
  {count:1014,end:434,road:[15,16,17,18,23,24,44,95,96,201,325,326,330],
    ramp:[205,295],bank:[286,287,288,289],finish:301,jump:313,lip:337,spill:974,arrow:997},
  {count:969,end:409,road:[17,18,19,20,21,25,26,27,31,32,43,47,51,92,93,121,152,161],
    ramp:[162,268],bank:[258,259,260],finish:273,jump:290,lip:311,spill:930,arrow:952},
  {count:943,end:386,road:[15,16,17,18,19,22,23,24,32,84],
    ramp:[147,239],bank:[235,236,237,238],finish:247,jump:263,lip:284,spill:906,arrow:926}
];

export const materials={road:1,bank:2,ramp:3,lip:4,finish:5,field:6,wall:7,prop:8,spill:9,arrow:10};
const {road,bank,ramp,lip,finish,field,wall,prop,spill,arrow}=materials;
function scenery(p,n){
  switch(p){
    case 0:
      if(n===344 || n===526 || n===567 || n===781 || n===782 || n===786 ||
          n>=403 && n<=433 || n>=699 && n<=756)return field;
      return n>=776?wall:prop;
    case 1: return n===401 || n>=856?field:n>=732?wall:prop;
    case 2:
      if(n>=439 && n<=500 || n>=755 && n<=765 || n>=857 && n<=864)return field;
      return n>=766 && n<=891?wall:prop;
    case 3: return n<=554?field:n>=726?wall:prop;
    case 4: return n<=466 || n>=704 && n<=723?field:n>=724?wall:prop;
    case 5: return n===186 || n<=461 || n===496 || n===499?field:n>=661?wall:prop;
  }
}

export function materialTable(planet){
  const table=new Uint8Array(1024);
  const d=decks[planet];
  if(!d)return table;
  for(let n=0;n<d.count;n++){
    let kind;
    if(n>=d.spill)kind=n>=d.arrow?arrow:spill;
    else if(n>=d.finish && n<d.jump)kind=finish;
    else if(d.road.includes(n))kind=road;
    else if(n>d.end || (planet===0 && n===344) || (planet===1 && n===401) || (planet===5 && n===186))
      kind=scenery(planet,n);
    else if(n>=d.jump && n<=d.lip)kind=lip;
    else if(n>=d.ramp[0] && n<=d.ramp[1] && !d.bank?.includes(n))kind=ramp;
    else kind=bank;
    table[n]=kind;
  }
  return table;
}

// Art is projected in world space, so marks can span any number of tile
// boundaries. The top half of the sheet is the road, the bottom is scenery.
// Wrap strokes along both axes, including strokes whose origin is off sheet.
function weathering(planet){
  const ctx=document.createElement('canvas').getContext('2d');
  const w=768,h=384;
  ctx.canvas.width=w;ctx.canvas.height=h*2;
  let seed=413+planet,offset=0;
  function rng(range){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return Math.floor(seed*range/4294967296);
  }
  function box(x,y,width,height,ink){
    x=(x%w+w)%w;y=(y%h+h)%h;
    ctx.fillStyle=ink;
    for(let j=y;j+height>0;j-=h)for(let i=x;i+width>0;i-=w){
      const l=Math.max(0,i),t=Math.max(0,j);
      ctx.fillRect(l,t+offset,Math.min(w,i+width)-l,Math.min(h,j+height)-t);
    }
  }
  const light=['#f7966d','#ba87f4','#ffc071','#e7d589','#b6ecff','#ffc88a'][planet];
  const shadow='#080713';
  function chips(count,bright,dark){
    for(let i=0;i<count;i++){
      const x=rng(w),y=rng(h),r=1+rng(4),width=r+rng(4);
      box(x,y,width,1+(r>>1),shadow+dark);
      box(x+1,y-1,r,1,light+bright);
      if(r===4)box(x+width+3,y+2,2,1,light+bright);
    }
  }
  // A few ragged pairs of tire streaks. The tracks curl through a bend
  // and taper into individual tread marks instead of crossing the whole lane.
  function skid(x,y,sign,length,curve){
    for(let j=0;j<length;j+=2){
      const dist=Math.round(sign*j/4+curve*j*j/(length*5));
      const strength=Math.min(j/25,1,(length-j)/42);
      for(const axle of [0,36]){
        if(rng(13)===0)continue;
        const v=y+dist+axle;
        const opacity=Math.floor(strength*(planet===0||planet===1?14:53));
        const ink=(planet===0||planet===1?light:shadow)+opacity.toString(16).padStart(2,'0');
        box(x+j,v,2,2,ink);
        box(x+j,v+4,2,3,ink);
        if(j%8<=2)box(x+j,v+1,2,4,ink);
      }
    }
  }
  skid(46,122,-1,204,1);skid(427,192,1,155,-.45);
  if(planet===2)skid(506,7,-1,191,-1);
  chips([220,130,1280,470,180,350][planet],planet===2?'4b':'28','51');
  for(let i=0;i<43;i++){
    const x=rng(w),y=rng(h),length=4+rng(15),sign=rng(2)?1:-1;
    for(let j=0;j<length;j++){
      const v=y+sign*j;
      box(x+4*j,v,4,1,shadow+'4a');
      if(j<length-2)box(x+4*j,v-1,4,1,light+'26');
    }
  }

  offset=h;
  if(planet===0||planet===2||planet===5){
    // Chemical eddies, choppy blue wavelets and the rim of molten vents.
    const glint=['#ffcd58',null,'#64caff',null,null,'#ff8120'][planet];
    for(let i=0;i<(planet===2?160:66);i++){
      const x=rng(w),y=rng(h),length=9+rng(45);
      box(x-3,y+4,length,2,shadow+'42');
      box(x+3,y+2,length-4,2,shadow+'46');
      box(x,y,length-4,2,glint+'51');
      box(x+length-5,y+1,6,1,glint+'6a');
      box(x+3,y-1,3+rng(length-6),1,glint+'65');
    }
    for(const [x,y,r] of [[64,70,25],[355,270,41],[478,123,17],[678,339,28]]){
      for(let j=-4;j<=4;j++){
        const a=Math.round(r*Math.sqrt(1-j*j/16));
        for(const sign of [-1,1])box(x+sign*a,y+j*2,j===0?4:8,2,j<0?glint+'74':shadow+'86');
      }
      box(x+r*.4|0,y+13,r-1,1,glint+'59');
    }
  }else{
    // Basalt facets, wind-cut sand and fractured snow crust.
    chips(planet===3?590:270,'64','36');
    const lit=['','#a885f7','','#ffd784','#ffffff'][planet];
    const shade=['','#583f82','','#7a3c1a','#538dc8'][planet];
    for(let i=0;i<(planet===1?41:23);i++){
      let x=rng(w),y=rng(h),length=7+rng(19),dy=rng(2)?1:-1;
      for(let k=0;k<length;k++){
        const dx=planet===3?7:3+rng(3);
        box(x,y,dx,2,shade+'59');
        box(x+1,y-1,dx,1,lit+(planet===1?'24':'8b'));
        if(k===Math.floor(length*.56))dy*=-1;
        x+=dx;y+=dy*(planet===3?1:1+rng(3));
      }
    }
  }
  return ctx.canvas;
}

let last;
export function wearSheet(planet){
  if(last?.planet!==planet)last={planet,canvas:weathering(planet)};
  return last.canvas;
}

// Use only the winning tile. In particular a cable or a driver in front
// of the road must never pick up the metal joints or the wave animation.
export const trackShader=`
uniform highp usampler2D tileKinds;
uniform sampler2D wear;
uniform int planet;
uniform vec3 stripe;
uniform float liquidClock;
uniform vec2 airClock;

vec3 plate(vec3 c,vec2 q,int id) {
  // Follow the deck's two 4:1 edges in local, unmirrored coordinates.
  // Successive strips can start half a plate out of phase on a hill.
  float shift=-1.;
  if(planet==0){
    if(id==14)shift=0.;
    if(id==15)shift=8.;
    c=c*.64+vec3(.056,.034,.049);
  }else if(planet==3){
    if(id==17)shift=0.;
    if(id==18)shift=8.;
    c=c*.72+vec3(.033,.052,.018);
    c+=step(mod(q.x*3.,4.),.7)*vec3(.027,.03,.012);
  }else if(planet==5){
    if(id==17 || id==32)shift=0.;
    if(id==18)shift=8.;
    if(id==19 || id==24)shift=24.;
  }else if(planet==4){
    if(id==20 || id==27)shift=0.;
    if(id==21)shift=8.;
    if(id==19)shift=24.;
    if(id==18)shift=8.;
    c+=vec3(.015,.027,.045);
  }
  if(shift<0.)return c;
  vec2 d=vec2(q.x+shift+1.,4.*min(q.y,8.-q.y));
  float seam=d.x-d.y;
  if(shift>16.)seam=32.-d.x-d.y;
  float dist=abs(seam);
  if(planet==4){
    if(id==18 || id==19 || id==27)return c;
    // Ice-blue, polished seams and a narrow second reflection.
    if(dist<.82)return mix(c,vec3(.44,.93,1.),.78);
    if(dist<2.1)return mix(c,vec3(.16,.69,1.),.43);
    if(dist<3.)return c*.65;
    return c;
  }
  vec3 rim=planet==0?vec3(.57,.08,.09):planet==3?vec3(.43,.49,.1):vec3(.49,.45,.43);
  float bevel=q.y<4.?seam:-seam;
  if(dist<.8)return planet==0?vec3(.23,.012,.033):c*.30;
  if(dist<1.8)return bevel>0.?mix(c,rim,.64):c*.54;
  if(dist<2.7)return mix(c,rim,.16);
  return c;
}

vec3 checks(vec3 c,vec2 world) {
  if(stripe.z==0.)return c;
  // Measure both edges in the deck's diagonal coordinate system. Clipping
  // per tile would tear the line where the map reuses part of the checker.
  vec2 d=world-stripe.xy;
  float edgeDist=min(32.-abs(d.x+4.*stripe.z*d.y),128.-abs(d.x-4.*stripe.z*d.y));
  // The old stair steps and their antialiased edges extend as far as
  // six diagonal units (1.5 logical rows) beyond the stripe.
  if(edgeDist< -6.)return c;
  if(edgeDist<0.)return vec3(.037,.041,.067);
  if(edgeDist<.94)return vec3(.76,.80,.86);
  if(edgeDist<2.)return vec3(.17,.18,.23);
  vec2 check=mod(world-vec2(0.,.5)+vec2(8.,2.),vec2(16.,4.))-vec2(8.,2.);
  float dist=abs(check.x)+abs(check.y)*4.;
  if(dist>8.55)return vec3(.037,.041,.067);
  if(dist>7.35)return vec3(.20,.22,.28);
  if(dist>6.05)return check.y<0.?vec3(.90,.94,1.):vec3(.58,.62,.70);
  return check.y<0.?vec3(.99,1.,1.):vec3(.93,.95,.99);
}

// Reflections run at one tick per four simulation frames. Staggered
// isometric rings pop independently in the industrial and volcanic pools.
vec3 liquid(vec3 c,vec2 world){
  bool marsh=planet==2;
  vec3 gleam=marsh?vec3(.36,.83,1.):planet==0?vec3(1.,.81,.27):vec3(1.,.50,.06);
  vec2 cell=floor(world/vec2(35.,13.));
  float seed=mod(19.*cell.x+31.*cell.y+cell.x*cell.y,64.);
  float age=mod(liquidClock+seed,32.)/32.;
  vec2 d=mod(world,vec2(35.,13.))-vec2(9.+mod(seed*7.,16.),4.+mod(seed,5.));
  if(!marsh && seed<31.){
    float r=length(d*vec2(.78,1.75));
    float ring=abs(r-.6-age*3.9);
    if(ring<.38)c=mix(c,gleam,(1.-age)*(d.y<0.?.82:.46));
    else if(ring<.65)c*=.87+.13*age;
    if(age<.36 && r<1.35)c=mix(c,gleam,d.x+d.y<0.?.7:.26);
  }
  float v=abs(d.y+.18-abs(age-.5)*.75);
  if(v<.29 && abs(d.x)<(1.-abs(age*2.-1.))*(marsh?6.:4.))
    c=mix(c,gleam,(marsh?.52:.32)*(1.-abs(age*2.-1.)));
  return c;
}

// Smooth periodic lobes. Each time coefficient is a whole number of
// cycles per 2048 race frames so a wrap, replay or seat change is seamless.
float swell(float phase){
  float v=abs(2.*fract(phase)-1.);
  return v*v*(3.-2.*v);
}

// Scenery only. Shape the light in world space and keep the existing
// pixel detail underneath it. No scrolling noise texture or frame history.
vec3 atmosphere(vec3 c,vec2 world){
  float t=airClock.x/2048.;
  float gain=airClock.y>1.?.98:.65;
  vec2 p=world/vec2(128.,32.);
  vec3 light;
  if(planet==0){
    // Chem VI: thin amber vapor curling over the chemical bath.
    float drift=swell(p.x+.23*p.y+t*3.);
    float plume=swell(p.y-.33*drift+t*5.);
    light=vec3(.11,.073,.023)*drift*plume*plume;
  }else if(planet==1){
    // Drakonis: violet light travels along the facets of the basalt.
    float glow=swell(p.x-.35*p.y-t*4.);
    float seam=abs(fract(p.x*2.+abs(fract(p.y)-.5))-.5);
    light=vec3(.061,.029,.108)*glow*(.36+.64*max(0.,1.-seam*9.));
  }else if(planet==2){
    // Bogmire: crossing blue caustics, confined to the water.
    if(c.b<=c.r)return c;
    float eddy=swell(p.x*2.-.65*p.y+t*3.);
    float crest=swell(p.y*2.+.31*eddy-t*7.);
    light=vec3(.014,.105,.14)*crest*crest*eddy;
  }else if(planet==3){
    // New Mojave: long windswept sand ripples, sunlit on one side.
    float gust=swell(p.x-.27*p.y-t*8.);
    float ridge=swell(p.y*2.+.43*p.x+.21*gust-t*3.);
    light=vec3(.114,.093,.047)*gust*(ridge*ridge-.24);
  }else if(planet==4){
    // NHO: broad blue shadows and the cyan sheen of wind-polished ice.
    float frost=swell(p.x+.63*p.y+t*2.);
    float sheen=swell(2.*p.x-.29*p.y-.35*frost-t*5.);
    light=vec3(-.108,-.049,.008)*frost+vec3(.025,.062,.041)*sheen;
  }else{
    // Inferno: darker cooling crust drifts over a slowly heaving core.
    float heat=swell(p.x+.34*p.y+t*4.);
    float flow=swell(1.5*p.y-.34*heat-t*3.);
    light=vec3(.14,.048,.006)*flow*heat-vec3(.061,.009,.0)*(1.-flow);
  }
  return c+gain*light;
}

vec3 trackColor(vec3 c,vec2 p,vec2 local,int id) {
  int kind=int(texelFetch(tileKinds,ivec2(id&31,id>>5),0).r);
  if(kind==0)return c;
  // Snap to the art grid before adding the camera offset. This also
  // keeps split views and the fractional widescreen projection aligned.
  vec2 world=scroll+(floor(p*6.)+.5)/6.;
  vec2 q=(floor(local*6.)+.5)/6.;
  if(kind==${finish})return checks(c,world);
  vec2 xy=fract(world/vec2(128.,64.))*vec2(1.,.5);
  float l=dot(c,vec3(.26,.52,.22));
  if(kind==${field}){
    // Pools and shadows can share an ID. Keep dark voids underneath bridges.
    if(planet==5 && c.r<.20)return c;
    vec4 marks=texture(wear,xy+vec2(0.,.5));
    float weight=planet==1?1.:smoothstep(.025,.15,l);
    c=mix(c,marks.rgb,marks.a*weight);
    if(planet==0 || planet==2 || planet==5){
      if(planet==2?c.b>c.r+.04:c.r>c.b+.11)c=liquid(c,world);
    }
    return airClock.y>0.?atmosphere(c,world):c;
  }
  if(kind==${road}){
    if(planet==1){
      // The spine of each violet rib has two recessed strands.
      float cut=mod(q.x-4.*q.y,8.);
      c=c*1.07+vec3(.023,.009,.054);
      if(cut<1.25 && c.b>.14)c+=vec3(.088,.028,.126);
      if(cut>6.3)c*=.81;
    }else if(planet!=2)c=plate(c,q,id);
    vec4 marks=texture(wear,xy);
    return mix(c,marks.rgb,marks.a);
  }
  if(kind==${arrow} && c.r>.31 && c.r>c.g*1.8){
    // Inset reflector strips follow the stamp, including reversed boosts.
    float dash=mod(q.x+4.*q.y,8.);
    if(dash<1.75)return mix(c,vec3(1.,.72,.25),.69);
    if(dash>6.5)return c*.76;
    return c*1.12;
  }
  if(kind==${spill}){
    float shimmer=abs(mod(world.x+world.y*3.-liquidClock,32.)-16.);
    if(shimmer<1.1)return mix(c,vec3(.84,.95,1.),.27);
    return c*1.05;
  }
  if(kind==${ramp} || kind==${lip}){
    // Grippy tread across the grade, recessed slots with bright leading edges.
    float rib=mod(q.x+4.*q.y,8.);
    float shine=rib<1.15?.11:rib<2.5?-.08:.0;
    float strength=kind==${lip}?1.:.65;
    c+=strength*shine*(c+.23);
    if(kind==${lip} && l>.1 && mod(q.x,4.)<.65)c+=vec3(.16,.105,.037);
  }
  // Plane edges on rails, pylons, cliff faces, and incidental objects.
  // Only measure differences between terrain pixels. A car passing a
  // pillar must not leave a moving imprint on its highlights.
  ivec2 a=ivec2(p);
  // Keep equal corner distances tied even when interpolated UVs drift by a
  // few ulps between frames. Otherwise the bevel alternates its light source.
  vec2 s=round(fract(p)*1024.)/1024.;
  ivec2 dir=abs(s.x-.5)>abs(s.y-.5)?ivec2(s.x<.5?-1:1,0):ivec2(0,s.y<.5?-1:1);
  ivec2 b=clamp(a+dir,ivec2(0),ivec2(sourceSize)-1);
  int nearWord=int(texelFetch(cells,b,0).r);
  if(nearWord<65531 && ((layers&32)==0 || (nearWord&16383)<1024)){
    float shade=l-dot(pixel(b).rgb,vec3(.26,.52,.22));
    float rim=clamp(shade,-.25,.25);
    float border=max(abs(s.x-.5),abs(s.y-.5));
    if(border>.30)c+=rim*(dir.x+dir.y<0?.50:.24);
    else if(border>.16)c+=.10*rim;
  }
  if(kind==${wall}){
    float vein=mod(world.x+floor(world.y/9.)*2.,8.);
    if(vein<.51)c*=.84;
    if(vein>7.55)c*=1.09;
  }
  return c;
}
`;
