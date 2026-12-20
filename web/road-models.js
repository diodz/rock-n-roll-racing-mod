// Dealer cars with exposed wheels. All dimensions are local to the axles.
// Keep the enamel and trim as palette indices so repainting never tints glass,
// tires or the bright metal on the engines.
const shine=1,edge=2,coat=3,base=4,shade=5,red=6,steel=7,rubber=8,ink=9,
  glint=10,white=11,silver=12,gray=13,glass=14,sky=15;
const chrome=[white,silver,steel], gunmetal=[silver,steel,ink];
const sides=[-1,1];

// A short fluted housing, glass, upper crescent and a pinpoint reflection.
function spot({tube,disc},x,y,z,r){
  tube([x-1.8,y,z],[x,y,z],r,gunmetal,ink,16);
  disc(silver,[x+.03,y,z],r*.83);
  disc(ink,[x+.07,y,z],r*.69);
  disc(white,[x+.11,y,z-.19*r],r*.48,'x',r*.38);
  disc(glint,[x+.15,y-.13*r,z+.07*r],r*.28);
}

function chassis({wheel,box,tube},rear,front,hub){
  box(-12,-5.75,24,11.5,3.3,6.6,steel,rubber,ink);
  for(const [x,r] of [[-10.45,rear],[10.45,front]]){
    tube([x,-9,r],[x,9,r],1.17,gunmetal,gray,8);
    for(const side of sides)wheel(x,side,9.15,r,6.45,hub);
  }
}

// Rolled, open fenders leave the tread and suspension visible from above.
function arches({face},x,r,reach){
  for(const side of sides){
    const arc=(a,y,d)=>[x+(r+d)*Math.cos(a),side*y,r+(r+d)*Math.sin(a)];
    for(let j=0;j<10;j++){
      const a=Math.PI*(.14+.072*j),b=a+.072*Math.PI;
      const c=j===3?edge:j<2||j>7?base:coat;
      face(c,arc(a,5,1.15),arc(a,reach,.75),arc(b,reach,.75),arc(b,5,1.15));
      face(j<2||j>7?shade:base,arc(a,reach,.75),arc(a,reach,-.03),arc(b,reach,-.03),arc(b,reach,.75));
    }
  }
}

// Raked windshield between two straight edges, with a dark top visor.
function screen({face},x0,y0,z0,x1,y1,z1){
  const dir=Math.sign(x0-x1);
  const at=(t,y,layer)=>[x0+t*(x1-x0)+dir*layer,y*(y0+t*(y1-y0)),z0+t*(z1-z0)+layer];
  function pane(c,a,b,l,r,L=l,R=r,d=.02){
    face(c,at(a,l,d),at(a,r,d),at(b,R,d),at(b,L,d));
  }
  pane(ink,0,1,-1,1);
  pane(glass,.1,.92,-.91,.91,-.91,.91,.05);
  pane(sky,.59,.89,-.9,.9,-.9,.9,.08);
  pane(sky,.12,.64,.18,.43,-.37,-.12,.1);
  pane(silver,.59,.89,-.29,-.14,-.66,-.46,.12);
  pane(glint,.78,.89,-.51,-.45,-.66,-.56,.15);
}

function devil(kit){
  const {face,box,loft,tube,disc}=kit;
  chassis(kit,6.65,6.1,1);
  // Barrel hood and the ridged, rounded roof of the sand rail.
  loft([[-16,5.7,6.7,10.1],[-13,7,5.7,13.3],[-8,7.75,5.2,14.2],
    [4.9,7.75,5.2,14],[10,6.8,5.4,13.2],[14.9,5.9,6,11.1],[16.7,5.5,7,8.8]],
    [coat,edge,base,shade,base]);
  loft([[-12.7,6.1,12,13.2],[-8.9,6.9,12,17.9],[-5.3,6.5,12,19.25],
    [1.1,6.35,12,19.3],[3.3,6.1,12,18.1],[6,6.45,12,13.6]],
    [coat,edge,base,shade,shade]);
  arches(kit,-10.45,6.65,10.05);
  arches(kit,10.45,6.1,10.15);
  screen(kit,6.42,6.5,13.85,3.13,5.88,18.7);
  screen(kit,-13.1,5.4,13,-8.7,5.6,18.45);
  face(edge,[-2.75,-4.5,19.32],[1,-4.45,19.34],[1,4.45,19.34],[-.35,4.5,19.32]);
  face(base,[-7.95,-5,18.33],[-5.42,-5,19.28],[-6.6,5,18.84],[-7.95,5,18.33]);
  tube([6.49,-6,14.11],[6.49,6,14.11],.26,gunmetal,ink,8);
  for(const s of sides){
    // Recessed quarter window, door and running board.
    const side=(c,offset,...xz)=>face(c,...xz.map(([x,z])=>[x,s*offset,z]));
    side(ink,7.06,[-9.45,13.7],[-8.18,17.66],[-5.15,18.3],[-5.15,13.7]);
    side(glass,7.08,[-8.5,14.22],[-7.83,17.15],[-5.59,17.62],[-5.59,14.22]);
    side(ink,7.05,[-4.6,13.23],[-4.6,18.33],[2.5,18.14],[5.31,13.23]);
    side(glass,7.08,[-4.05,13.77],[-4.05,17.7],[2.18,17.61],[4.52,13.77]);
    side(sky,7.1,[-3.7,16.7],[-4,17.7],[2.15,17.61],[3,16.57]);
    side(silver,7.12,[-.1,17.51],[.64,17.51],[2.07,15.08]);
    tube([-8.36,s*6.85,18.18],[2.22,s*6.85,18.54],.24,[edge,coat,shade],shade,8);
    side(shade,7.84,[-4.6,6],[-4.6,13.3],[4.3,13.3],[3.9,6]);
    side(base,7.87,[-4.03,6.6],[-4.03,12.9],[3.86,12.9],[3.5,6.6]);
    side(coat,7.9,[-4.03,11.95],[-4.03,12.9],[3.86,12.9],[3.86,11.5]);
    box(-3.3,s*8-.35,2,.7,11.1,11.6,white,silver,gray);
    tube([-4.8,s*8.4,5.8],[4.8,s*8.4,5.8],.75,gunmetal,ink,8);
    // Two embossed ridges follow the arc of the hood.
    for(const [a,b] of [[[5.85,13.94],[10,13.27]],[[10,13.27],[14.9,11.17]]]){
      const p=(v,y)=>[v[0],s*y,v[1]];
      face(base,p(a,2),p(a,2.95),p(b,2.95),p(b,2));
      face(edge,p(a,2.95),p(a,3.3),p(b,3.3),p(b,2.95));
    }
    // Roof lamps and the upswept twin pipes on each flank.
    box(.35,s*3.65-.73,1.6,1.46,19,20.2,silver,steel);
    spot(kit,2.55,s*3.65,20.66,1.7);
    for(const d of [0,1]){
      const y=s*(6.65+1.86*d), tip=-17.75+1.5*d;
      tube([-9.3,y,12.5],[tip,y,16.4],.82,chrome,ink);
      tube([tip+.92,y,15.97],[tip-.3,y,16.54],1.06,chrome,ink);
    }
    disc(ink,[-16.05,s*4.4,8.9],1.35);
    disc(red,[-16.12,s*4.4,8.9],1);
    disc(white,[-16.18,s*4.6,9.25],.33);
    tube([12.8,s*4.34,5.7],[17.1,s*4.34,6.6],.77,gunmetal,gray);
  }
  for(let i=0;i<4;i++)box(-16.22,-3.02,.5,6.04,7.1+i*.74,7.52+i*.74,steel,ink,ink);
  for(let i=0;i<3;i++){
    const x=-15.5+i*.75,z=10.67+i*.8;
    face(shade,[x,-3.08,z],[x,3.08,z],[x+.41,3.08,z+.44],[x+.41,-3.08,z+.44]);
  }
  box(-16.66,-5.9,1.5,11.8,5.65,6.65,silver,steel,gray);
  box(16.4,-6.3,1.45,12.6,6,7.36,white,silver,gray);
  for(const y of [-4.55,0,4.55]){
    spot(kit,17.95,y,9.2,2.17);
    box(17.63,y-.58,.55,1.16,5.7,7.58,white,gray,steel);
  }
}

function marauder(kit){
  const {face,box,loft,tube,disc}=kit;
  chassis(kit,6.15,5.8,0);
  // A low wedge with squared-off corners and an armored chin.
  loft([[-17.3,8.3,5.6,11.3],[-13,9.75,5,12.53],[-8,9.3,4.7,12.35],
    [4,9.3,4.7,12.3],[11,9.7,5,11.56],[16.9,8.6,5.35,10.23],[17.58,7,5.9,9.82]],
    [coat,edge,base,shade,base]);
  loft([[-11.48,7,11.6,12.55],[-7.5,6.7,11.6,15.8],[-5,6.64,11.6,16.2],
    [-1.1,6.6,11.6,16.18],[5.33,7.48,11.6,12.11]],[coat,edge,base,shade,shade]);
  screen(kit,5.87,7.28,12.14,-1,6.27,16.27);
  screen(kit,-11.9,5.87,12.37,-7.41,5.76,16.13);
  arches(kit,-10.45,6.15,10.44);
  arches(kit,10.45,5.8,10.15);
  box(17.48,-7.3,.35,14.6,6.53,9.2,shade,ink,ink);
  for(let k=0;k<3;k++)box(17.8,-4.2,.09,8.4,6.86+.81*k,7.2+.81*k,steel,gray,gray);
  box(17,-8.6,1.16,17.2,5.1,6.36,base,ink,shade);
  box(17.25,-7.9,1.14,15.8,5.12,5.65,gray,ink,steel);
  for(const s of sides){
    const panel=(c,y,...p)=>face(c,...p.map(([x,z])=>[x,s*y,z]));
    panel(ink,7.48,[-7.95,12.17],[-6.72,15.54],[-1.08,15.54],[4.1,12.17]);
    panel(glass,7.5,[-5.55,12.57],[-5.3,15.15],[-1.26,15.15],[2.85,12.57]);
    panel(sky,7.55,[-3.33,15.13],[-1.31,15.13],[.92,13.74],[-.55,13.74]);
    panel(shade,9.42,[-5.3,6.33],[-5.53,12.1],[4.03,11.92],[3.24,6.33]);
    panel(base,9.47,[-4.94,6.64],[-5.15,11.75],[3.67,11.54],[2.94,6.64]);
    panel(coat,9.52,[-5.15,11.73],[3.64,11.53],[3.57,10.69],[-5.09,9.5]);
    box(-4.12,s*9.61-.19,1.57,.38,10,10.55,white,silver);
    box(-5,s*9.22-.68,9.84,1.36,5.5,6.36,coat,steel,ink);
    // Twin ridges run forward from the cabin to recessed projector lamps.
    for(const c of [edge,base]){
      const d=c===edge ? .45 : 0;
      const rib=(x,y,z)=>[x,s*(y+d),z];
      face(c,rib(4,3.92,12.36),rib(4,4.41,12.36),rib(11,4.52,11.62),rib(11,4.02,11.62));
      face(c,rib(11,4.02,11.62),rib(11,4.52,11.62),rib(16.9,4.74,10.29),rib(16.9,4.31,10.29));
    }
    box(17.55,s*5.9-1.45,.4,2.9,7.48,8.83,white,silver,white);
    box(17.88,s*6.2-.73,.15,1.46,8,8.81,glint,silver,glint);
    box(-17.55,s*5.3-2.39,.62,4.78,8.1,10.1,ink,ink,ink);
    for(let i=0;i<3;i++)box(-17.69,s*(3.8+i*1.55)-.58,.25,1.16,8.47,9.73,white,red,red);
    tube([-16,s*4.87,5.68],[-18.25,s*4.87,5.68],1.13,chrome,ink);
    disc(steel,[-18.34,s*4.87,5.69],.62);
    box(-16.5,s*6.33-.64,2.46,1.28,11.52,15.55,shade,shade,base);
    tube([-13.17,s*6.33,12.3],[-16.16,s*6.33,15.41],.43,gunmetal,steel,8);
  }
  // Spoiler, light bar and forward-facing intake.
  box(-17.98,-9.7,3.8,19.4,15.37,16.09,steel,shade,ink);
  box(-17.98,-9.76,.76,19.52,16,16.55,edge,base,base);
  box(-17.56,-2.34,.38,4.68,8.28,9.78,ink,ink,silver);
  box(-17.65,-1.24,.26,2.48,8.58,9.37,steel,steel,ink);
  box(-17.7,-6.04,1.34,12.08,6.36,7.07,shade,rubber,ink);
  for(const y of [-2.55,-.85,.85,2.55])box(-17.89,y-.23,2.68,.46,4.25,6.41,steel,ink,gray);
  box(-5.12,-5.75,1.48,11.5,16.18,16.95,white,gray,steel);
  for(const y of [-4.2,0,4.2])spot(kit,-3.15,y,17.95,1.94);
  box(6.45,-2.34,6.66,4.68,11.09,13.11,silver,steel,gray);
  for(const y of [-1.67,1.67])tube([7.05,y,12.45],[12.41,y,12.45],.49,chrome,steel,8);
  box(9,-1.39,3.67,2.78,13.09,13.76,gray,ink,ink);
  loft([[6.07,1.17,13.73,14.53],[8.5,2.44,13.38,15.66],[14.8,2.7,13.57,15.76]],
    [white,glint,silver,steel,white]);
  face(silver,[6.11,-.65,14.61],[8.5,-1.49,15.71],[8.5,1.49,15.71],[6.11,.65,14.61]);
  face(white,[8.5,-1.46,15.71],[10.8,-1.5,15.75],[8.5,1.47,15.71]);
  face(glint,[11.09,-1.87,15.76],[12.5,-1.87,15.78],[14.2,1.94,15.81],[12.78,1.94,15.79]);
  box(14.77,-2.33,.2,4.66,13.95,15.34,gray,steel,ink);
  box(14.91,-1.94,.1,3.88,14.95,15.27,white,steel,gray);
}

function blade(kit){
  const {face,box,loft,tube,disc}=kit;
  chassis(kit,5.92,5.24,2);
  // Spear nose and fuselage taper to the narrow tail between the turbines.
  loft([[-16.9,4.5,6.6,10.46],[-13.55,6.1,6.1,12.8],[-7,7.07,5.35,14.68],
    [1,6.38,4.63,13.7],[10.48,4.56,4.96,10.02],[17.45,2.5,6.08,7.89],[18.52,1.17,6.5,7.27]],
    [coat,edge,base,shade,base]);
  for(const s of sides){
    // Delta wings have sharply folded leading edges and an outer chine.
    const nose=[17.86,s*1.31,7.61],root=[-11,s*4,12.7],tip=[-9.88,s*12.12,12.31];
    const elbow=[5.2,s*7.38,10.1],lip=[-8.6,s*11.77,10.24];
    face(coat,nose,elbow,root);
    face(edge,elbow,tip,root);
    face(base,nose,[16.55,s*2.8,6.4],[5.12,s*7.62,8.38],elbow);
    face(base,elbow,[5.12,s*7.62,8.38],lip,tip);
    face(shade,tip,lip,[-10.28,s*4.4,9.25],root);
    face(shine,nose,[5.26,s*7.32,10.2],[4.65,s*6.94,10.28]);
    face(shine,elbow,tip,[-10.22,s*11.42,12.53]);
    face(base,[10.1,s*3.6,9.92],[-9.88,s*8.86,12.57],[-10.24,s*7.81,12.69]);
    // A split step on each wing carries a running light.
    tube([4.8,s*7.4,9.62],[-8.8,s*11.72,11.72],.34,[shine,base,shade],shade,8);
    tube([12.24,s*4.46,7.77],[16.62,s*2.67,6.83],.33,chrome,white,8);
    tube([-8.78,s*11.87,11.59],[-9.95,s*12.19,11.8],.52,gunmetal,red,8);
    // Twin engines and horizontal stabilizers.
    const y=s*4.41;
    tube([-8,y,12.56],[-16.8,y,12.56],2.46,gunmetal,ink,16);
    for(const x of [-15.71,-14.16,-12.61,-11.06])
      tube([x,y,12.56],[x+.52,y,12.56],2.55,chrome,gray,16);
    tube([-16.22,y,12.56],[-17.86,y,12.56],2.77,chrome,ink,16);
    disc(red,[-17.95,y,12.56],1.86);
    disc(ink,[-18.01,y,12.56],1.32);
    disc(white,[-18.05,y,12.56],.69);
    face(coat,[-8,s*5.26,14.53],[-14.32,s*11.56,14.75],[-16.58,s*11.5,14.75],[-14.9,s*5.74,14.45]);
    face(edge,[-8,s*5.26,14.54],[-14.32,s*11.56,14.77],[-15.28,s*11.55,14.78],[-9.24,s*5.56,14.53]);
    tube([-14.39,s*11.54,14.66],[-16.55,s*11.49,14.66],.38,gunmetal,red,8);
    // Swept tail with inset vent and a contrasting leading edge.
    const fin=(c,d,...p)=>face(c,...p.map(([x,z])=>[x,s*d,z]));
    fin(coat,1.07,[-1.35,13.7],[-14.7,23.25],[-14.73,11.54]);
    fin(edge,1.12,[-2.2,14.12],[-14.6,23.21],[-13.41,20.5]);
    fin(base,1.15,[-14.57,20.09],[-11.41,15.68],[-14.61,13.8]);
    for(let k=0;k<3;k++)fin(shade,1.17,[-9.7-k,16.2],[-10.35-k,16.2],[-11.3-k,14.84],[-10.65-k,14.84]);
    tube([-14.61,s*1.05,23.11],[-2.35,s*1.08,14.11],.27,[shine,edge,coat],edge,8);
  }
  face(edge,[-14.73,-1.09,23.21],[-14.73,1.09,23.21],[-1.35,1.09,13.7],[-1.35,-1.09,13.7]);
  face(shade,[-14.75,-1.08,12],[-14.75,1.08,12],[-14.75,1.08,23.21],[-14.75,-1.08,23.21]);
  // A teardrop canopy with an upper reflection and a narrow silver gasket.
  loft([[-3.68,2.27,13.2,14.72],[-1,3.72,12.7,16.78],[2.52,3.65,12.34,16.02],
    [6.12,3.09,10.94,13.71],[9.2,1.71,10.3,10.87]],[glass,sky,glass,ink,ink]);
  face(sky,[.24,-2.36,16.64],[.24,-1,16.64],[2.54,.58,16.12],[2.54,-.76,16.12]);
  face(sky,[2.54,-.76,16.12],[2.54,.58,16.12],[5.76,1.77,14.06],[5.76,1.05,14.06]);
  face(white,[1.16,-1.6,16.48],[1.16,-.95,16.48],[2.54,-.12,16.17]);
  for(const s of sides)tube([6.09,s*2.96,11.83],[9.44,s*1.56,10.45],.27,chrome,ink,8);
  tube([-7.65,0,17.45],[-1.2,0,17.45],1.55,[edge,base,shade],ink,16);
  disc(silver,[-1.15,0,17.45],1.19);
  disc(ink,[-1.09,0,17.45],.84);
  box(17,-2.74,1.43,5.48,5.82,6.84,white,gray,silver);
}

export function roadModel(model,kit){
  if(model===2)devil(kit);
  else if(model===3)marauder(kit);
  else if(model===4)blade(kit);
}
