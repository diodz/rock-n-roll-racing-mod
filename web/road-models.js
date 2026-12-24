// Dealer cars with exposed wheels. All dimensions are local to the axles.
// Keep the enamel and trim as palette indices so repainting never tints glass,
// tires or the bright metal on the engines.
const shine=1,edge=2,coat=3,base=4,shade=5,red=6,steel=7,rubber=8,ink=9,
  glint=10,white=11,silver=12,gray=13,glass=14,sky=15;
const chrome=[white,silver,steel], gunmetal=[silver,steel,ink];
const sides=[-1,1];

// The two lifted cars sit on the same off-road running gear. The raised
// blocks form chevrons across the tire, with a deep inset steel center.
function offroad({tube,disc,face,box},rear,front,radius){
  box(-11,-5.3,22,10.6,4.2,10.6,ink,ink,rubber);
  for(const x of [rear,front]){
    const r=radius+(x<0?.22:0);
    tube([x,-10,r],[x,10,r],1.24,[steel,rubber,ink],ink,8);
    tube([x,-1.52,r],[x,1.52,r],2.01,gunmetal,ink,12);
    for(const side of sides){
      const point=(a,k,y)=>[x+k*Math.cos(a),side*y,r+k*Math.sin(a)];
      const ring=(c,k,d)=>disc(c,[x,side*(12.82+d),r],k*r,'y');
      for(let i=0;i<18;i++){
        const a=i*Math.PI/9,b=a+Math.PI/9;
        const tread=(t,y)=>point(t+(y===9.7?.1:0),r,y);
        face(ink,point(a,r-.24,6.6),point(a,r-.24,12.6),point(b,r-.24,12.6),point(b,r-.24,6.6));
        for(const y of [6.6,12.6]){
          const u=b-.10;
          face(i<9?rubber:ink,tread(a,y),tread(a,9.7),tread(u,9.7),tread(u,y));
          face(i<9?ink:rubber,tread(u,y),tread(u,9.7),point(b+.1,r-.24,9.7),point(b,r-.24,y));
        }
        face(i<8?rubber:ink,tread(a,12.6),tread(b-.1,12.6),
          point(b-.11,r-.68,12.86),point(a,r-.68,12.86));
      }
      disc(ink,[x,side*6.58,r],r-.25,'y');
      ring(ink,.973,0);
      ring(rubber,.65,.06);
      ring(ink,.58,.09);
      ring(gray,.515,.12);
      ring(steel,.45,.15);
      ring(ink,.377,.18);
      for(let i=0;i<5;i++){
        const a=i*Math.PI*.4+.22;
        face(i<2?white:silver,point(a-.31,.45*r,13.04),point(a+.31,.45*r,13.04),
          point(a+.48,.15*r,13.04),point(a-.48,.15*r,13.04));
        disc(ink,point(a,.32*r,13.08),.29,'y');
      }
      ring(steel,.2,.30);ring(silver,.15,.36);ring(white,.075,.38);
      tube([x,side*6.3,r], [x*.69,side*5.6,10.7],.57,gunmetal,ink,8);
      tube([x,side*7,r], [x*.34,side*5.9,6.9],.68,[steel,rubber,ink],ink,8);
      tube([x,side*5.9,r],[x+(x<0?-2:2),side*5.91,10.54],.52,gunmetal,steel,8);
    }
  }
}

// Sweep mirrored cross sections along the length of the body. All the
// contours, including the dark wheel wells, turn and pitch with the axles.
function shell({face},sections,profile,colors,end=shade){
  for(const side of sides){
    let last;
    for(const [x,b,z,t] of sections){
      const row=profile.map(([l,h])=>[x,side*b*l,z+h*(t-z)]);
      if(last){
        for(let j=0;j<colors.length;j++)face(colors[j],last[j],row[j],row[j+1],last[j+1]);
      }else face(end,...row);
      last=row;
    }
    face(end,...last);
  }
}
const round=[[0,1],[.48,.98],[.68,.91],[.84,.81],[.95,.64],[1,.41],[.97,.17],[.86,0],[0,0]];
const curves=[coat,coat,coat,base,base,shade,shade,ink];

// Convex smoked glass with a narrow reflected glint on the curved edge.
function windscreen({face},x,b,z,X,B,Z){
  const at=(u,v,d)=>[x+u*(X-x)+d-.53*v*v,(b+u*(B-b))*v,z+u*(Z-z)-.61*v*v+d];
  for(const s of sides){
    for(const [l,r] of [[0,.55],[.55,.83],[.83,1]]){
      face(ink,at(0,s*l,0),at(0,s*r,0),at(1,s*r,0),at(1,s*l,0));
      face(glass,at(.17,s*l,.03),at(.17,s*r,.03),at(.83,s*r,.03),at(.83,s*l,.03));
    }
    face(steel,at(.12,s*.62,.08),at(.12,s*.92,.08),at(.91,s*.86,.08),at(.91,s*.27,.08));
    face(silver,at(.19,s*.79,.11),at(.92,s*.73,.11),at(.92,s*.42,.11));
    face(white,at(.5,s*.75,.14),at(.91,s*.73,.14),at(.91,s*.45,.14));
  }
}

function lamp({tube,disc},x,y,z,r){
  tube([x-r*.78,y,z],[x,y,z],r,[steel,rubber,ink],ink,16);
  disc(gray,[x+.03,y,z],r*.79);
  disc(ink,[x+.06,y,z+.09*r],r*.72);
  disc(silver,[x+.09,y,z-.17*r],r*.46,'x',r*.39);
  disc(glint,[x+.11,y-.08*r,z],r*.34);
  disc(steel,[x-r*.8,y,z],r*.45);
}

function devil(kit){
  const {face,box,tube,disc}=kit;
  offroad(kit,-10.68,10.69,6.41);
  kit.lift(1.25);
  // Stubby nose and high, narrow shoulders. The fenders roll around
  // the bonnet, leaving the big front tires outside the bodywork.
  shell(kit,[[-14,5.4,10,13.9],[-11.8,6.7,9.6,15.1],[-5,7.6,8,15.3],
    [3.3,7.55,8,15.65],[7.1,6.88,9,15.1],[11,6.5,9.2,14.4],
    [14,6,9.6,13.1],[15.85,5.55,9,11.5],[16.65,5,9.1,10]],round,curves);
  // The roof runs all the way into the sloping rear panel of the buggy.
  shell(kit,[[-14.15,4.9,12.4,13.2],[-12.7,5.8,12.3,16.1],[-10,6.6,12,18.75],
    [-7.1,6.86,12,20.32],[-3,6.94,12,20.95],[.2,6.8,12,20.8],
    [2.36,6.72,12,19.85],[4.1,6.64,12,16.1],[4.4,6.35,12,15.3]],round,curves);
  windscreen(kit,4.93,6,15.44,2.45,5.39,19.97);
  for(const s of sides){
    const flank=(c,y,...points)=>face(c,...points.map(([x,z])=>[x,s*y,z]));
    // A curved quarter light and a deep, rounded door aperture.
    flank(ink,6.56,[-11.86,14.7],[-10.05,17.45],[-8.2,18.5],[-6.7,18.65],[-6.7,14.44]);
    flank(glass,6.79,[-11.1,15.05],[-9.7,17.22],[-7.07,18.24],[-7.07,15.05]);
    flank(ink,6.97,[-6.1,14.3],[-6.1,18.69],[-3.3,19.26],[.71,19.14],[3.65,14.3]);
    flank(glass,7,[-5.72,14.84],[-5.72,18.17],[-3.13,18.71],[.44,18.66],[3.03,14.84]);
    flank(steel,7.02,[-2,18.55],[.04,18.5],[2.4,14.92],[1.2,14.92]);
    flank(silver,7.04,[-1.4,18.54],[.06,18.5],[1.3,15.49]);
    flank(shine,7.08,[-1.39,19.08],[1.12,18.83],[1.86,17.2],[.56,18.48]);
    flank(shade,7.68,[-5.8,14.12],[3.92,14.12],[3.02,9.32],[1.4,8.08],[-3.9,8.08],[-5.5,9.8]);
    flank(base,7.71,[-5.39,13.93],[3.46,13.93],[2.68,9.44],[1.3,8.52],[-3.71,8.52],[-5.12,9.9]);
    flank(coat,7.75,[-5.39,13.93],[3.46,13.93],[2.92,12.84],[-5.36,13.55]);
    box(-4.8,s*7.78-.16,1.55,.32,12.45,12.85,silver,gray);
    const rail=[[3.2,6.2,14.85],[6.7,6.1,15.5],[10.3,5.95,14.94],[13.4,5.25,13.84],[15.8,4.8,11.6],[16.6,4.6,10]];
    const shoulder=[[0,-1],[.31,-.12],[.53,.16],[.76,.08],[.96,-.54],[1,-1.4],[.82,-3.68],[.12,-3.15]];
    const panels=[base,coat,coat,base,shade,shade,base];
    let last;
    for(const [x,b,z] of rail){
      const row=shoulder.map(([l,h])=>[x,s*(b-2.52+4.81*l),z+h]);
      if(last)for(let i=0;i<panels.length;i++)face(panels[i],last[i],last[i+1],row[i+1],row[i]);
      last=row;
    }
    face(base,...last);
    // Short highlights on the crest of the bonnet and roof.
    const at=(x,y,z)=>[x,s*y,z];
    face(edge,at(4.65,5.94,15.42),at(6.66,5.72,15.72),at(10.12,6.08,15.19),at(6.76,6.63,15.78));
    face(edge,at(.28,4.6,20.16),at(-2.86,4.45,20.37),at(-5.88,5.23,19.37));
    // Narrow rolled seam between the domed hood and each fender.
    for(const [a,b] of [[[5.12,15.12],[7.1,14.85]],[[7.1,14.85],[11,14.16]],
                         [[11,14.16],[14,12.95]],[[14,12.95],[16.6,10.27]]]){
      tube(at(a[0],3.66,a[1]),at(b[0],3.66,b[1]),.17,[base,shade,base],shade,6);
    }
    tube([.52,s*4.46,19.2],[.52,s*4.46,21.56],.54,gunmetal,steel);
    lamp(kit,1.25,s*4.46,21.78,1.58);
    // Tubular engine cage, with the two high exhaust tips at the back.
    const railEnd=[-17.7,s*5.93,8.23];
    tube([-9,s*6.6,8.6],railEnd,.51,chrome,gray,8);
    tube(railEnd,[-17.76,s*5.92,10.45],.51,chrome,gray,8);
    tube([-17.76,s*5.92,10.45],[-13.36,s*5.63,12.7],.46,chrome,gray,8);
    const tip=[-17.98,s*4.66,15.47];
    tube([-15.3,s*3,10.75],tip,.62,chrome,ink);
    tube([-17.32,s*4.27,14.31],tip,.83,chrome,ink);
    // Twin rolled lips border the sunken rear engine cover.
    const lip=[[-14.33,4,12.95],[-12.85,4.42,15.84],[-10,4.92,18.04],[-7.12,5.05,19.54],[-4,5.05,20.03]];
    for(let i=1;i<lip.length;i++)tube(at(...lip[i-1]),at(...lip[i]),.47,[coat,base,shade],base,8);
    tube([12.3,s*4.6,7.6],[17.65,s*4.6,8.4],.64,gunmetal,gray);
  }
  for(const [x,z] of [[-13.6,14.42],[-12.99,15.65],[-12.36,16.65]])
    face(shade,[x,-3.3,z],[x,3.3,z],[x+.21,3.27,z+.28],[x+.21,-3.27,z+.28]);
  face(edge,[4.97,-1.39,15.55],[5.41,1.65,15.5],[8.07,.04,15.04],[6.48,-2.61,15.29]);
  face(shine,[5.2,-.96,15.59],[5.53,.25,15.56],[6.55,-1.65,15.38]);
  box(-16.81,-3.62,.94,7.24,8.65,12.4,white,silver,gray);
  for(let i=0;i<4;i++)box(-16.97,-3.7,2.9,7.4,9+i*.74,9.28+i*.74,silver,gray,steel);
  disc(steel,[-17.13,0,10.75],1.92);disc(silver,[-17.17,0,10.75],1.51);disc(white,[-17.21,0,10.75],.65);
  box(-16.88,-2.97,2.62,5.94,12.24,12.97,white,silver,gray);
  tube([-17.7,-6.06,8.23],[-17.7,6.06,8.23],.55,chrome,silver);
  tube([17.35,-6.55,8.19],[17.35,6.55,8.19],.68,gunmetal,gray);
  for(const y of [-4.94,0,4.94])lamp(kit,17.73,y,10,1.64);
}

function marauder(kit){
  const {face,box,tube,disc,loft}=kit;
  offroad(kit,-10.85,10.52,6.29);
  kit.lift(1.92);
  // A long, almost flat hood, a raised tail and wraparound front valance.
  const deck=[[0,1],[.58,1],[.76,.97],[.91,.88],[1,.67],[1,.33],[.91,.06],[.7,0],[0,0]];
  shell(kit,[[-18,7.96,9.3,12.78],[-15.1,8.75,8.4,13.76],[-10.26,9.01,8.3,14.33],
    [-4.1,8.4,7.9,14.25],[3.91,8.39,7.82,14.51],[9.8,8.96,8.7,14.06],
    [15.16,8.35,8.63,13.01],[17.48,7.87,8.64,12.15],[18.65,6.9,8.9,11.8]],
    deck,[coat,base,base,shade,shade,shade,shade,ink]);
  shell(kit,[[-12.91,6.6,13,13.91],[-8.32,6.81,13,16.5],[-6.03,6.64,13,17.66],
    [-.85,6.02,13,17.86],[4.38,6.55,13,14.7],[5.21,6.01,13,14.28]],
    deck,[coat,coat,edge,base,base,base,shade,ink]);
  windscreen(kit,5.79,6.67,14.53,-.72,5.69,18.13);
  // The fastback glass sits flush between the rear pillars. A dark
  // parcel shelf separates its lower edge from the painted trunk.
  const rear=(x,z,b)=>[[x,-b,z],[x,b,z]];
  function windowBand(color,a,b){
    const [l,r]=rear(...a),[L,R]=rear(...b);
    face(color,l,r,R,L);
  }
  windowBand(ink,[-11.92,14.78,4.8],[-8.44,16.62,4.57]);
  windowBand(ink,[-8.44,16.62,4.57],[-6.46,17.68,4.42]);
  windowBand(glass,[-11.37,15.17,4.31],[-7.28,17.32,4.1]);
  windowBand(steel,[-11.31,15.26,4.29],[-10.95,15.46,4.27]);
  face(steel,[-7.4,-3.76,17.38],[-7.4,-2.58,17.38],[-10.6,.46,15.68],[-10.6,-.09,15.68]);
  // Recessed, uninterrupted grille across the front with a chin below.
  loft([[17.86,7.35,8.68,11.94],[18.83,6.75,8.37,11.51],[19.14,5.72,8.53,11.29]],
    [coat,edge,base,shade,shade]);
  box(19.08,-5.82,.16,11.64,8.96,11.06,shade,ink,ink);
  box(19.22,-5.54,.08,11.08,9.35,10.75,ink,ink,ink);
  box(18.18,-6.73,1.36,13.46,7.88,8.88,coat,base,base);
  box(19.46,-5.32,.1,10.64,8.64,8.91,coat,base,coat);
  box(19,-3.21,.22,6.42,7.1,7.9,steel,ink,rubber);
  box(19.3,-4.04,.08,8.08,9.02,9.37,gray,steel,steel);
  for(const s of sides){
    const panel=(c,y,...points)=>face(c,...points.map(([x,z])=>[x,s*y,z]));
    panel(ink,6.81,[-9.33,13.88],[-5.72,17.05],[-1.14,17.08],[3.55,14.01]);
    panel(glass,6.86,[-8.43,14.24],[-5.57,16.8],[-1.2,16.83],[2.65,14.34]);
    panel(steel,6.9,[-4.4,16.78],[-2.13,16.78],[.83,14.3],[-.3,14.3]);
    panel(silver,6.96,[-3.84,16.74],[-2.5,16.74],[.53,14.39]);
    panel(shine,6.98,[-2.36,17.42],[-.89,17.35],[1.15,15.84],[-1.36,16.86]);
    panel(shade,8.54,[-6.78,13.32],[4.2,13.38],[2.9,8.66],[-4.01,8.66]);
    panel(base,8.64,[-6.23,13.17],[3.78,13.2],[2.64,9.14],[-3.72,9.14]);
    panel(coat,8.7,[-6.17,13.19],[3.91,13.29],[3.51,12.56],[-5.49,11.83]);
    box(-4.6,s*8.74-.15,1.84,.3,11.9,12.41,white,gray);
    for(const x of [-10.85,10.52]){
      const arc=(a,y,r)=>[x+r*Math.cos(a),s*y,6.26+r*Math.sin(a)];
      for(let i=0;i<10;i++){
        const a=.31+i*.25,b=a+.25;
        face(i===5?base:shade,arc(a,7.5,7.43),arc(b,7.5,7.43),arc(b,8.82,6.87),arc(a,8.82,6.87));
        face(shade,arc(a,8.82,6.87),arc(b,8.82,6.87),arc(b,8.58,6.41),arc(a,8.58,6.41));
      }
    }
    for(const [u,v] of [[[4.18,14.49],[9.8,14.1]],[[9.8,14.1],[15.16,13.05]],[[15.16,13.05],[17.48,12.2]]]){
      const p=(a,y,z)=>[a[0],s*y,a[1]+z];
      face(base,p(u,3.2,0),p(u,3.77,.31),p(v,3.77,.31),p(v,3.2,0));
      face(edge,p(u,3.77,.31),p(u,4.03,.27),p(v,4.03,.27),p(v,3.77,.31));
      face(coat,p(u,4.03,.27),p(u,4.5,0),p(v,4.5,0),p(v,4.03,.27));
    }
    // Shallow tail lip tucked close to the rear deck.
    box(-17.49,s*5.68-.58,1.75,1.16,12.6,14.27,rubber,shade,ink);
    box(-18.21,s*5.16-1.73,.33,3.46,10.31,11.46,shade,shade,ink);
    box(-18.31,s*5.16-1.46,.12,2.92,10.71,11.16,shade,ink,base);
    tube([-14,s*3.54,6.37],[-17.26,s*3.54,6.37],.78,gunmetal,ink);
  }
  box(-18.53,-7.32,2.27,14.64,14.06,14.64,shade,ink,ink);
  box(-18.64,-7.48,.58,14.96,14.41,14.91,rubber,shade,ink);
  box(-17.83,-6.37,1.01,12.74,8.19,9.22,shade,ink,rubber);
  box(-17.32,-2.83,1.16,5.66,6.14,8.97,rubber,ink,steel);
  box(-3.74,-5.16,1.65,10.32,17.53,18.44,steel,rubber,ink);
  for(const y of [-3.81,0,3.81])lamp(kit,-1.65,y,19.43,1.55);
  // Exposed belt-driven blower. The scoop sits above a round front pulley.
  box(5.38,-2.04,4.56,4.08,14.06,16.25,silver,steel,gray);
  for(const s of sides){
    tube([5.42,1.79*s,15.47],[10.01,1.79*s,15.47],.54,chrome,gray);
    tube([5.68,1.23*s,16.02],[9.56,1.23*s,16.02],.54,chrome,gray);
  }
  box(8.96,-.89,1.62,1.78,14.29,17.67,steel,rubber,ink);
  disc(white,[10.8,0,15.82],1.66);
  disc(gray,[10.87,0,15.82],1.37);
  disc(ink,[10.92,0,15.82],.94);
  disc(silver,[10.99,0,15.82],.54);
  loft([[4.55,1.23,16.32,17.29],[6.18,2.37,16.27,18.18],[11.6,2.83,16.66,18.76]],
    [silver,white,gray,steel,white]);
  face(white,[6.22,1.5,18.24],[9.14,2.04,18.55],[10.19,-1.91,18.66],[8.65,-1.81,18.51]);
  box(11.56,-2.47,.2,4.94,17.03,18.4,silver,gray,ink);
  box(11.74,-2.33,.06,4.66,18.16,18.38,white,steel,gray);
}

function chassis({wheel,box,tube},rear,front,hub){
  box(-12,-5.75,24,11.5,3.3,6.6,steel,rubber,ink);
  for(const [x,r] of [[-10.45,rear],[10.45,front]]){
    tube([x,-9,r],[x,9,r],1.17,gunmetal,gray,8);
    for(const side of sides)wheel(x,side,9.15,r,6.45,hub);
  }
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
