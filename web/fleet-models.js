// Fleet models use the same axles, cab, lamp and wing positions as the
// standard sprites. All dimensions are in the model's own pixel units.
const gleam=1, edge=2, enamel=3, bodywork=4, shadow=5;
const tail=6, steel=7, rubber=8, ink=9, glint=10, lamp=11, silver=12, iron=13, glass=14, sky=15;
const sides=[-1,1], chrome=[silver,iron,steel], rail=[edge,bodywork,shadow];

export function fleetModel(body,kit){
  const {box,wheel,tube}=kit;
  const truck=body===1, buggy=body===2;
  const w=buggy?6:9, l=truck?17:16, hood=truck?10:buggy?7:6;
  const back=truck?-2:-6, front=truck?6:3, roof=truck?16:buggy?13:11;

  // Chassis, bumpers and lower sills.
  box(-l,-w,2*l,2*w,2,5,steel,ink);
  box(-l+1,-w,2*l-1,2*w,4,hood,enamel,bodywork,shadow);
  box(-l-1,1-w,2*l+2,2*w-2,2,4,silver,steel,iron);
  for(const s of sides){
    const y=s*w;
    box(-5,y-.6,9,1.2,4,hood,edge,shadow);
    for(const x of [-10,10]){
      wheel(x,s,buggy?10:9,truck?6:buggy?5.5:4.5,5.2,body);
      if(!buggy){
        // Shoulder flares flank each exposed tire.
        box(x-5.5,y-2,11,4,hood-1,hood+1,edge,bodywork,shadow);
        box(x-5.5,y+s*1.62-.28,11,.56,hood+.55,hood+1.08,gleam,edge);
        box(x-5.6,y-1.65,1,3.3,hood-1,hood+1.06,enamel,bodywork);
      }
    }
    if(truck){
      tube([-4,y+s*.71,3.7],[4,y+s*.71,3.7],.57,chrome,steel);
    }else if(buggy){
      // Exposed side truss and suspension arms.
      for(const x of [-10,10]){
        tube([x-.8,y,6],[x+1,s*8,4],.7,rail,shadow);
        tube([x-1,y,3],[x+1,s*8,5],.55,chrome,ink);
      }
      tube([-6.4,y,5],[5.8,y,5],.56,chrome,iron);
      tube([-5,y,5],[3.6,y,7],.51,rail,shadow);
    }else{
      tube([-5,y,4.2],[5,y,4.2],.41,chrome,iron);
      box(-4,y-.2,6.7,.4,6,6.18,gleam,bodywork);
      for(let j=0;j<3;j++)box(-3.6+j*1.3,y-.6,.58,1.2,6,6.32,ink,steel);
    }
  }
  canopy(kit,w-2,back,front,hood,roof,buggy);
  if(truck)atlas(kit);
  else wing(kit,hood,roof,buggy);
  nose(kit,l,w,hood,truck,buggy);
}

function canopy({face,box,tube},b,back,front,hood,roof,buggy){
  const rise=roof-hood;
  box(back,-b,front-back,2*b,hood,roof,enamel,glass);
  // Place reflections directly on the sloping panes.
  for(const s of sides){
    const x=s>0?front:back, run=s>0?5:-4;
    const at=(u,y)=>[x+run*u,y,roof-rise*u+.02];
    face(glass,at(0,-b),at(0,b),at(1,b),at(1,-b));
    if(s===1){
      face(sky,at(.07,-b),at(.07,b),at(.32,b),at(.21,-b));
      face(silver,at(.04,-b),at(.04,b*.5),at(.13,-b));
      face(sky,at(.24,-b*.56),at(.24,-b*.14),at(.88,-b*.46),at(.88,-b*.64));
    }else{
      face(sky,at(.08,-b),at(.08,b),at(.22,b),at(.22,-b));
      for(const u of [.38,.65,.92])
        face(steel,at(u,-b),at(u,b),at(u+.07,b),at(u+.07,-b));
    }
    const y=b*s;
    face(glass,[back-4,y,hood],[back,y,roof],[front,y,roof],[front+5,y,hood]);
    face(sky,[back+1,y,roof-.65],[front,y,roof-.65],[front+1,y,roof-2],[back+1,y,roof-1.46]);
    box(back-1,y-.6,2,1.2,hood,roof,edge,bodywork);
    box(front-.8,y-.6,1.6,1.2,hood,roof,edge,shadow);
    box(back,y-.7,front-back,1.4,roof-.8,roof+.25,gleam,edge);
    if(buggy){
      tube([back-4,y,hood],[back,y,roof],.56,rail,iron);
      tube([front+5,y,hood],[front,y,roof],.56,rail,iron);
      tube([back,y,hood],[front,y,roof],.46,chrome,iron);
    }else{
      tube([front+5,y,hood],[front,y,roof],.42,rail,bodywork,8);
      tube([back-4,y,hood],[back,y,roof],.56,rail,bodywork,8);
    }
  }
  box(back,-1.4,front-back,2.8,roof,roof+.12,ink,shadow);
  if(buggy){
    for(const s of sides)tube([back,s*b,roof+.25],[front,-s*b,roof+.25],.34,chrome,steel,8);
  }else{
    for(const s of sides)box(back,s*1.8-.17,front-back,.34,roof,roof+.1,gleam,edge);
  }
}

function wing({box,face},hood,roof,buggy){
  for(const s of sides){
    box(-14,s*3.5-.65,2,1.3,hood,roof,iron,ink,steel);
    const y=s*9.5;
    box(-17,y-.5,6,1,roof-2,roof+2,gleam,bodywork,edge);
    const side=(x,z)=>[x,s*10.01,roof+z];
    face(edge,side(-17,1.8),side(-11,1.8),side(-11,1),side(-17,-1));
  }
  box(-16,-10,4,20,roof-1,roof+.5,buggy?silver:enamel,bodywork,shadow);
  box(-16,-9,.55,18,roof+.5,roof+.58,buggy?iron:gleam,edge);
  box(-16,-1.4,4,2.8,roof+.5,roof+.6,ink,steel);
  // Cooling slots in the engine cover, visible below the raised wing.
  for(let j=0;j<3;j++)
    box(-14.8+j*1.35,-2.66,.8,5.32,hood,hood+.31,steel,ink);
}

function atlas({box,tube,disc,face}){
  // Ribbed cargo bed, galvanized tailgate and four roof-mounted lamps.
  box(-16,-6,10,12,10,11,rubber,steel);
  for(let x=-15;x<-5;x+=3)box(x,-6,.76,12,11,11.3,iron,steel);
  for(const s of sides){
    box(-16,s*6-.42,10,.84,10,11.28,silver,iron);
    // Twin slashes on the door and a recessed handle under the window.
    const p=(x,z)=>[x,s*9.64,z];
    for(const x of [-3,-.45])
      face(edge,p(x,5),p(x+1.25,5),p(x+3.5,8.6),p(x+2.25,8.6));
    box(-1.41,s*9.75-.12,2.4,.24,8.9,9.45,silver,steel);
  }
  box(-17,-4.55,.6,9.1,4,9,enamel,shadow,bodywork);
  box(-17.1,-1.6,.4,3.2,7,8.1,iron,steel,ink);
  box(1,-6,2,12,16,17,iron,ink);
  for(const y of [-4,-1,2,5]){
    tube([1.6,y,17],[3.85,y,17],1.08,chrome,ink);
    disc(lamp,[3.9,y,17],.83);
    disc(glint,[3.95,y-.25,17.25],.37);
  }
}

function nose({box,disc,tube},l,w,hood,truck,buggy){
  const hoodStart=truck?11:8;
  box(hoodStart,-1.5,l-hoodStart,3,hood,hood+.15,shadow,ink);
  for(const s of sides){
    const y=s*(w-2.5);
    box(hoodStart,2*s-.19,l-hoodStart,.38,hood,hood+.12,gleam,edge);
    if(!buggy){
      for(let j=0;j<3;j++)
        box(hoodStart+1.2+1.25*j,s*4.2-1.3,.58,2.6,hood,hood+.17,steel,iron);
    }
    if(truck||buggy){
      tube([l-.6,y,hood-1],[l+.5,y,hood-1],1.26,chrome,ink);
      disc(lamp,[l+.6,y,hood-1],.94);
      disc(glint,[l+.65,y-.28,hood-.73],.49);
    }else{
      box(l-.6,y-1.6,1.2,3.2,hood-2,hood,silver,edge,ink);
      box(l+.61,y-1.37,.12,2.74,hood-1.65,hood-.42,glint,lamp,lamp);
    }
    box(-l-.5,y-1.7,1.4,3.4,hood-2,hood,gleam,tail,tail);
    box(-l-.55,y-1.22,.12,2.44,hood-1,hood-.61,lamp,tail,lamp);
    tube([-l-1.1,y*.62,2.93],[-l+.2,y*.62,2.93],.81,chrome,silver);
    disc(ink,[-l-1.17,y*.62,2.93],.53);
  }
  const half=w-4.5;
  box(l,-half,.35,2*half,4,hood-.1,silver,iron,ink);
  for(let z=4.35;z<hood-.36;z+=1.13)
    box(l+.35,-half+.25,.12,2*half-.5,z,z+.32,silver,iron,iron);
  if(truck)for(const s of sides){
    box(l+.48,2.65*s-.23,.38,.46,3.48,9.18,silver,iron,steel);
    box(l+.56,5.74*s-.85,.53,1.7,2.4,4.5,iron,rubber,steel);
  }
  if(buggy){
    box(9.2,-1.54,3.7,3.08,hood+.15,hood+.82,iron,steel,ink);
    for(let j=0;j<3;j++)
      box(9.5+j*1.19,-1.55,.55,3.1,hood+.82,hood+.95,silver,iron);
  }
  box(l+.96,-w+1,.12,2*w-2,2.6,3.36,iron,steel,ink);
}
