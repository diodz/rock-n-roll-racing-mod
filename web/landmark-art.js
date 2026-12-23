// Detail passes for the parts of each planet's scenery that always travel
// together. Each row describes runs of consecutive tiles as [column, first,
// length]. Skip shared ground, unrelated inserts and repeated mirrored tiles.
// The renderer flips the resulting tile with the source map word.
function detail(tiles,rows,paint){
  const pattern=rows.map(runs=>{
    const row=[];
    for(let i=0;i<runs.length;i+=3){
      for(let j=0;j<runs[i+2];j++)row[runs[i]+j]=runs[i+1]+j;
    }
    return row;
  });
  // Snap each stroke to the 6x grid. Paint into small buffers with one
  // canvas upload per used tile, including where a stroke straddles a seam.
  const pigments=new Map();
  function color(ink){
    if(!pigments.has(ink)){
      const n=Number.parseInt(ink.slice(1),16);
      pigments.set(ink,new Uint32Array(Uint8Array.of(n>>16,n>>8,n,255).buffer)[0]);
    }
    return pigments.get(ink);
  }
  function dot(x,y,n,rgba,h=n){
    for(let j=y;j<y+h;j++){
      const row=pattern[Math.floor(j/48)];
      if(!row)continue;
      for(let a=x;a<x+n;){
        const col=Math.floor(a/48),id=row[col],end=Math.min(x+n,(col+1)*48);
        if(id!==undefined){
          if(!tiles.has(id))tiles.set(id,new Uint32Array(48*48));
          const first=(j%48)*48+a%48;
          tiles.get(id).fill(rgba,first,first+end-a);
        }
        a=end;
      }
    }
  }
  function pen(ink,n,...path){
    const rgba=color(ink);
    let x=Math.round(path[0]*6),y=Math.round(path[1]*6);
    const r=n>>1;
    for(let i=2;i<path.length;i+=2){
      const dx=Math.round(path[i]*6)-x,dy=Math.round(path[i+1]*6)-y;
      const len=Math.max(Math.abs(dx),Math.abs(dy),1);
      for(let k=0;k<len;k++)dot(x+Math.round(dx*k/len)-r,y+Math.round(dy*k/len)-r,n,rgba);
      x+=dx;y+=dy;
    }
    dot(x-r,y-r,n,rgba);
  }
  function pin(x,y,r,ink){
    const rgba=color(ink);
    const a=Math.round(x*6),b=Math.round(y*6),radius=r*6;
    for(let j=-Math.floor(radius);j<=radius;j++){
      const w=Math.round(Math.sqrt(radius*radius-j*j));
      dot(a-w,b+j,2*w+1,rgba,1);
    }
  }
  paint(pen,pin);
}

function lens(pin,x,y,r){
  for(const [size,color] of [[1,'#110e1b'],[.88,'#675e6b'],[.77,'#251625'],[.58,'#9f0912'],[.42,'#ed1922']])
    pin(x,y,r*size,color);
  pin(x-r*.16,y-r*.18,r*.21,'#ff9383');
  pin(x-r*.2,y-r*.22,r*.11,'#fff4d7');
}

function turret(tiles,first){
  detail(tiles,[[0,first,4],[0,first+4,4],[0,first+8,4]],(pen,pin)=>{
    pen('#35303a',6,4,12,6,7,10,4,14,3,18,4);
    pen('#e4ebf4',4,6,10,8,7,11,5,14,4);
    pen('#211e28',6,3,14,8,16,17,16,24,14);
    pen('#c2c3ca',4,4,13,8,15,16,15,22,14);
    pen('#faf6ee',3,6,14,10,15);
    pen('#1a1622',6,18,10,27,2);
    pen('#efe9d8',3,18,8.5,26,1);
    pin(26.5,1.5,1,'#e1d7c7');pin(26.5,1.5,.67,'#1d1a25');
    lens(pin,14,11,2.4);
    for(const x of [9,12,15,18])pen('#282532',4,x,19,x,22);
  });
}

function sentry(tiles){
  // Chem VI's short and tall towers have the same head and base.
  turret(tiles,621);
  const silver='#dddce0',steel='#34333f',shine='#fffef7',black='#120f1d';
  detail(tiles,[[0,494,8],[0,502,8],[0,510,8],[0,518,8]],(pen,pin)=>{
    lens(pin,32.5,15,6);
    pen(silver,3,27.5,12,30,9.5,34,9.5,36.5,11);
    pen(shine,2,29,10,32,9.4);
    pen(steel,3,3,16.6,17,16.6,19.5,14);
    pen(silver,4,3,12.1,17,12.1);
    pen(shine,2,4,11.5,9.5,11.5);
    for(const x of [5,11,13,17]){
      pen(steel,3,x,11,x,16);
      pen(shine,2,x+.55,11.5,x+.55,13);
    }
    pen(silver,3,44,11,54,2);
    pen(black,4,46,11,55,3);
    pin(54.8,2.6,1.45,shine);pin(55,2.5,.95,black);
    pen(silver,3,14,8,19,8,23,5,31,4,39,5,44,8);
    pen(shine,3,21,6.5,26,5,30,5);
    pen(steel,4,5,20,12,23,23,25,43,25,54,23,59,20);
    pen(silver,2,7,20,14,22.8,24,24.2,42,24.2,54,22.5);
    for(const x of [10,18,24,40,46,54]){
      const y=26.5-(x-32)**2/110;
      pin(x,y,.67,black);pin(x-.17,y-.3,.42,shine);
    }
    for(let i=0;i<5;i++)pen(steel,4,34+i*2,28,33+i*2,30.5);
  });
  detail(tiles,[[0,434,8],[0,442,8],[0,450,8],[0,458,8]],(pen,pin)=>{
    for(const x of [10,12,48,50,52])pen(steel,4,x,1,x,6);
    pen(silver,3,6,6,14,8.5,22,9.5,40,10,53,8,58,6);
    for(const x of [15,21,27,33,39,45]){
      pin(x,6,.8,steel);pin(x-.25,5.75,.45,shine);
    }
    for(let i=0;i<4;i++)pen(steel,5,24,17+i*2.5,38,17+i*2.5);
    pen('#ff4f30',3,29,13,21,16,19,19,20.5,25);
    pen('#ff4f30',3,40,14,42,19,40,24);
    pen(silver,3,8,24,18,26,31,27,46,26,55,24.5);
  });
  detail(tiles,[[0,466,8],[0,474,6],[0,480,6],[0,486,8]],(pen,pin)=>{
    lens(pin,31.6,19,5.6);
    pen(silver,3,6,7,17,9.5,27,10,43,10,56,7);
    pen(steel,3,6,8,17,10.5,27,11,43,11,56,8);
    pen(steel,4,6,24,20,26,43,26,57,24);
    pen(silver,3,6,25,20,27,43,27,57,25);
    pen(shine,3,7,19,12,16,15,17);
    for(const x of [16,24,40,47]){
      pin(x,13,.7,steel);pin(x-.25,12.75,.35,shine);
    }
  });
}

function spires(tiles){
  // Drakonis bioluminescent falls and the ribbed blaster.
  detail(tiles,[[2,679,4],[1,683,5],[1,688,5],[2,693,4],
    [2,697,2,5,700,2],[2,702,2,5,704,1],[0,706,8]],(pen,pin)=>{
    for(const [x,h] of [[19,49],[42,51]]){
      pen('#4c6db3',5,x,15,x+1,23,x,h);
      pen('#79caff',2,x,17,x,28);
      pen('#da9bff',2,x-.5,33,x-.5,41,x-1,h);
      pen('#ae71d5',3,x-6,h+1,x,h,x+5,h+1);
      pen('#edc7ff',2,x-3,h+1,x,h+1);
      for(let i=0;i<3;i++)pin(x-3+i,h-(i%2)*2,.32,'#b37edb');
    }
    pen('#216096',3,17,6,23,3,33,2,42,4,45,8);
    for(const x of [26,37]){
      pen('#3598bd',3,x-6,13,x-2,10,x+2,10,x+4,13);
      pen('#124168',4,x-4,19,x-2,21,x+1,21,x+4,19);
      pin(x,16,1.15,'#0d85ad');pin(x-.4,15.5,.42,'#b4ecff');
    }
  });
  detail(tiles,[[2,714,3],[2,717,4],[2,721,4],[2,725,4],[2,729,2,5,731,1]],(pen,pin)=>{
    pen('#114361',4,18,26,21,15,25,10,29,4,34,4,39,9,43,17,46,27);
    pen('#1c7590',3,20,21,23,14,27,12,31,16,30,20,25,21);
    for(const [x,y,r] of [[27,17,3],[39,20,2],[33,9,1],[21,28,1.5]]){
      pin(x,y,r,'#071526');pin(x-.5,y+.7,r*.55,'#09587a');pin(x-.7,y+.5,.34,'#a0dfeb');
    }
  });
  detail(tiles,[[4,490,5],[3,495,8],[0,503,11],[0,514,11],[3,525,8],
    [1,533,10],[2,543,10],[0,553,12],[0,565,11]],(pen,pin)=>{
    for(const [x,y,dx] of [[32,19,7],[40,20,6],[48,21,6],[65,27,-4],[74,29,-5],[83,32,-5]]){
      pen('#582d75',5,x,y,x+dx*.2,y-7,x+dx,y-17);
      pen('#c682db',2,x-.6,y-2,x+dx*.2-.6,y-7,x+dx*.7-.6,y-13);
    }
    for(const [x,y] of [[8,21],[17,23]]){
      pin(x,y,4,'#321843');pin(x,y,3,'#100a1c');
      pen('#c388e3',3,x-3.6,y,x-2.4,y-3,x+.5,y-3.5);
    }
    pen('#974dae',4,33,19,56,25,56,34,75,36,84,37);
    pen('#6cd4ff',3,31,22,49,26);
    for(let x=36;x<50;x+=4)pen('#267ea6',4,x,24+(x-36)*.2,x-2,26+(x-36)*.2);
    pen('#45a3da',3,53,53,53,60,55,66);
    pen('#1f699d',5,50,46,54,48,59,47);
  });
}

function bog(tiles){
  // Bogmire's islets, drowned stump and luminous shoreline fronds.
  detail(tiles,[[0,439,6],[0,447,8],[0,455,8],[0,463,8]],(pen,pin)=>{
    pen('#9a5821',3,4,6,13,4,20,5,24,4,35,7,43,7);
    pen('#915320',4,9,12,18,13,21,10,31,11,37,14,44,15,53,14,58,12);
    pen('#301b13',4,7,13,16,14,21,11.5,31,12,38,16,43,17,50,16);
    pen('#804621',3,11,14,12,17,10,20,10,22);
    pen('#7f461b',3,23,13,26,20,31,25);
    pen('#7c4119',3,40,17,43,26);
    for(const [x,y] of [[5,24],[19,26],[30,28],[47,30],[54,28]]){
      pen('#155bb4',4,x-2,y,x+4,y);pen('#6cb6e7',2,x,y-.5,x+2,y-.5);
      pin(x+5,y+1,.3,'#4496e1');
    }
  });
  detail(tiles,[[0,489,4],[0,493,4],[0,497,4]],pen=>{
    pen('#a36523',3,4,3,9,2,16,2,24,4);
    pen('#7e4818',4,6,6,12,5,16,7,23,7,28,5);
    pen('#211209',4,6,7,12,6,16,8,23,8,28,6);
    pen('#804316',3,15,8,15,14,17,17);
    pen('#176bca',3,6,19,15,20,20,20,25,18);
    pen('#50a8e0',2,15,20,18,20);
  });
  detail(tiles,[[1,472,2],[1,476,3],[0,479,4],[0,483,4]],pen=>{
    pen('#935820',4,9.5,12,16.5,5,17.5,8);
    pen('#331907',4,9,15,14,19,17,24);
    pen('#72370b',3,14,9,13,13,19,19);
    pen('#1459bb',4,9,25,15,26,21,25,25,22);
    pen('#66bfff',2,10,24.5,13,25);
  });
  detail(tiles,[[0,828,4],[0,832,4],[0,836,4],[0,840,4]],pen=>{
    for(const [x,y,u,v] of [[9,9,5,9],[11,12,4,9],[20,8,26,5],[24,17,27,22],[19,20,19,27],[10,19,7,24]])
      pen('#459421',3,15,15,x,y,u,v);
    pen('#3d7d24',3,15,15,16,20,16,28);
  });
}

function desert(tiles){
  // New Mojave: cracked crater rims, sun-bleached ribs and a half-buried engine.
  // The crater's three leftmost columns are mirrored by the map on its right.
  detail(tiles,[[0,592,5],[0,597,5],[0,602,5],[0,607,5]],(pen,pin)=>{
    pen('#5d2109',5,4,14,13,11,18,9,29,8,39.8,8);
    pen('#d87914',3,5,13,13,10,18,8,26,7,39.8,7);
    pen('#994312',4,11,18,20,16,26,20,35,21,39,19);
    pen('#461409',4,9,22,13,19,22,19,27,21,35,22,39,21);
    pen('#cf6115',2,12,20,19,20,25,21.5,34,23,39,22);
    pen('#652707',3,9,28,13,24,13,21,16,19);
    pen('#652707',3,25,29,22,27,23,24,21,22);
    for(const [x,y] of [[13,6],[6,24],[21,25],[30,27],[37,24]]){
      pin(x,y,.7,'#6b2909');pin(x-.3,y-.4,.4,'#d88116');
    }
  });
  detail(tiles,[[0,562,5,6,567,2],[0,569,8],[0,577,8],[0,585,7]],(pen,pin)=>{
    for(const [x,y,dx,h] of [[6,4,-2,18],[15,1,-2,16],[20,1,-1,14],[31,1,-1,13],
      [42,15,1,11],[51,3,2,18],[58,3,2,16]]){
      pen('#4b291e',4,x,y,x+dx*2,y+h*.45,x+dx*1.8,y+h*.75,x,y+h);
      pen('#dfc18e',4,x-dx*.4,y,x+dx*1.25,y+h*.45,x+dx,y+h*.75,x-dx*.6,y+h);
      pen('#fff3bf',2,x-dx*.4,y+.5,x+dx*1.25,y+h*.45);
    }
    for(const [x,y] of [[10,25],[16,26],[24,22],[30,19],[38,29],[55,24]]){
      pin(x,y,.65,'#78350c');pin(x,y-.6,.4,'#e3a12d');
    }
  });
  detail(tiles,[[2,612,5],[0,617,8],[0,625,8],[0,633,8]],(pen,pin)=>{
    lens(pin,18,18,4.5);
    for(const [x,y] of [[18,10],[28,4],[46,8]]){
      pen('#30212b',6,x-5,y+1,x,y-1,x+6,y-1,x+11,y+3,x+12,y+8);
      pen('#e0c2a0',5,x-4,y+2,x,y,x+6,y,x+10,y+3,x+11,y+7);
      pen('#fff4d3',2,x-2,y+.5,x+4,y+.5);
      for(let i=0;i<3;i++)pen('#433338',5,x+9,y+5+1.8*i,x+6,y+6+1.8*i);
    }
    pen('#c77a1f',4,8,22,16,23,20,25,25,26);
  });
}

function glacier(tiles){
  // NHO's crystal outcrops, snow-capped trees and the bunker at the waterline.
  detail(tiles,[[4,584,2],[2,586,4],[0,590,1,2,591,4],[0,595,7],[0,602,8],[0,610,8],[1,618,7]],(pen,pin)=>{
    for(const [x,y,w,h] of [[9,33,4,8],[25,21,6,12],[31,35,7,12],[40,16,6,26],[56,41,4,5]]){
      pen('#477ad3',5,x-w,y-1,x,y-w*2,x+w,y+1,x+2,y+h);
      pen('#ddf9ff',4,x-w,y-1,x,y-w*2,x-1,y+1,x-1,y+h);
      pen('#7fc8ff',4,x-w,y-1,x-1,y+1,x+w,y+1);
      pen('#fffafa',2,x-w,y-1,x-1,y+1,x+1,y+1);
      pen('#4994e5',3,x-1,y+1,x+2,y+5,x,y+7);
      pin(x-1,y+1,.6,'#ffffff');
    }
    pen('#7fc5fd',4,12,49,23,49,32,52,43,50,53,53);
  });
  detail(tiles,[[1,467,2],[1,469,2],[1,471,3],[0,474,4],[0,478,4],[0,482,4],[0,486,4]],(pen,pin)=>{
    for(const [x,y,d] of [[16,7,-1],[18,9,1],[19,16,1],[13,22,-1],[21,25,1],
      [11,32,-1],[16,31,1],[23,33,1],[9,42,-1],[16,43,1],[23,42,1]]){
      pen('#075934',4,x,y+3,x+d*2,y+6,x+d*4,y+4.5);
      pen('#f3fcff',6,x,y,x+d*2,y+1,x+d*4,y+4);
      pen('#8bbfee',4,x,y+2,x+d*2,y+3,x+d*3,y+4);
      pin(x+d*2,y+1,1,'#f5faff');
    }
  });
  detail(tiles,[[0,661,6],[0,667,6],[0,673,7],[0,680,7],[0,687,7],[0,694,7]],(pen,pin)=>{
    pen('#30324a',6,4,10,4,23,13,30,25,30,31,27);
    pen('#bac8de',3,5,11,5,22,13,29,25,29);
    for(const x of [7,10,13,16])pen('#2b2847',5,x,19,x,22+x*.25);
    pen('#fcffff',6,3,7,6,7,16,15,21,10,29,8,35,8);
    pen('#8bbdf7',3,16,16,17,21,18,15);
    pin(48,23,5.4,'#252132');pin(48,23,4.6,'#999cb6');pin(48,23,3,'#1f1b30');
    pen('#d7ebff',4,44,21,46,19,49,19);
    pen('#d7ebff',3,30,16,35,14,42,16);
    pen('#4177c5',5,31,21,38,26,43,26);
  });
}

function forge(tiles){
  // Inferno: obsidian capped chimneys. The middle segment only appears on
  // taller stacks. Keep each lava seam contained within its own section.
  turret(tiles,485);
  detail(tiles,[[3,517,3],[2,521,4],[0,525,8],[1,533,7]],pen=>{
    pen('#260413',6,12,21,33,2,37,26,12,21);
    pen('#961619',3,14,20,33,2,53,20);
    pen('#ff9d1e',5,36,6,39,10,41,11,46,16,49,17);
    pen('#ff5308',5,36,6,38,21,42,23);
    pen('#ad210a',4,21,18,29,11,28,16,32,19);
    pen('#ff8031',3,38,26,55,22);
    pen('#ffdc41',4,37,27,41,26);
  });
  function column(pen,pin){
    pen('#26030c',8,13,3,16,7,29,7,34,11,38,20);
    pen('#8e1313',4,13,2,16,6,26,6,28,4);
    pen('#57070e',5,23,7,21,12,24,18,23,21);
    pen('#f6750c',5,56,5,52,9,52,13,46,15,43,20);
    pen('#ffaf14',3,52,9,52,13,47,15);
    pen('#39101b',5,8,21,22,24,28,24,38,28,53,24);
    pen('#bd240a',4,10,20,21,23,29,23,38,27);
    pen('#ff6611',4,37,27,47,24,54,23);
    for(const [x,y] of [[38,27],[51,12],[49,15],[42,25],[54,7]])
      pin(x,y,.5,'#ffd32b');
  }
  detail(tiles,[[1,540,7],[0,547,8],[0,555,8],[0,563,8]],column);
  detail(tiles,[[0,571,8],[0,579,8],[0,587,8],[1,595,7],[0,602,8],[0,610,8]],(pen,pin)=>{
    column(pen,pin);
    pen('#330314',7,11,25,15,33,14,39,25,44);
    pen('#ff3308',4,8,38,19,43,29,44,35,46,46,43,56,40);
    pen('#ff9822',3,9,38,14,40);
    pen('#ff9f10',3,39,45,42,44,45,44);
  });
}

// The lower walls assemble from interchangeable strips. Keep architectural
// joints on the original strip edges and repeat hardware on the canonical
// half of mirrored columns. No foreground rail or bridge tile is used here.
const strips=(start,count)=>Array.from({length:count},(_,i)=>[0,start+4*i,4]);

function pistons(tiles){
  const black='#211d26',pewter='#585462',sheen='#dee2e6',white='#fffdf5';
  function rivet(pin,x,y){
    pin(x,y,.78,black);pin(x,y-.23,.51,'#aaa7b2');pin(x-.2,y-.4,.2,white);
  }
  // Interlocking chrome collars. The middle section can repeat anywhere
  // along a pillar, with the narrowest band aligned to the brightest steel.
  detail(tiles,[[0,776,3]],(pen,pin)=>{
    pen(black,7,.5,.8,5,2.3,19,2.3,23.4,.8);
    pen('#7b7782',6,.5,1.8,5,3.3,19,3.3,23.4,1.8);
    pen(sheen,4,2,2.1,6,3.1,17.6,3.1,21,2.3);
    pen(white,3,8.5,3,14,3);
    pen(black,5,5.2,3.8,7.8,5.4,16.2,5.4,18.6,3.8);
    pen(sheen,4,7.7,6.2,15.8,6.2);
    for(const x of [4,20])rivet(pin,x,4.5);
  });
  for(const [id,mirror] of [[779,true],[783,false],[813,true],[814,true]]){
    detail(tiles,[[0,id,1]],(pen,pin)=>{
      pen(black,8,1,0,1,7.8);
      pen(pewter,5,1.4,1,1.4,6.6);
      pen('#9896a5',3,1.6,1.8,1.6,4);
      pen('#5b5762',3,5,0,5,7.9);
      pen('#a3a0a9',3,5.55,0,5.55,7.9);
      if(mirror)rivet(pin,3.5,3.8);
    });
  }
  detail(tiles,[[0,784,2]],pen=>{
    pen('#bbb7bc',3,10,0,10,7);
    pen(black,5,0,7.6,10,7.6,12,6.5,15,6.5);
  });
  detail(tiles,[[0,757,3]],pen=>{
    pen(black,5,.6,.9,6,1.1,8.5,3.5,15.5,3.5,18,1.1,23,.9);
    pen(sheen,3,6,1.8,8.6,4.1,15.3,4.1,18,1.8);
    pen('#b07417',4,5,6,13,6.2,19,5.5);
    pen('#ecc25b',3,10,6.2,14,6.2);
  });
  // Paired warning lamps, red side louvers and downward chevrons.
  detail(tiles,[[0,787,3],[0,790,3],[0,793,3],[1,796,1]],(pen,pin)=>{
    for(const y of [4.7,13.7]){
      lens(pin,12,y,4.35);
      for(const x of [6,18])rivet(pin,x,y-2.5);
    }
    for(const x of [0,20.5])for(let i=0;i<4;i++){
      pen('#500811',9,x,4+i*3,x+3,5+i*3);
      pen('#fa251a',4,x,3.4+i*3,x+3,4.4+i*3);
    }
    pen(black,5,2,18,7,19.4,17,19.4,22,18);
    pen(sheen,3,4,18,7,18.8,16,18.8,20,18);
    for(const y of [23.3,26]){
      pen('#9f1018',8,9,y,12,y+2,15,y);
      pen('#f43926',3,9,y-.5,12,y+1.5,15,y-.5);
    }
  });
  detail(tiles,[[0,797,3],[0,800,2]],pen=>{
    pen('#6a0914',10,7,6,12,1,17,6);
    pen('#fd261b',5,7,6,12,1,17,6);
    pen('#ffc5a5',2,7.6,5,11.9,1);
    for(const y of [9,12]){
      pen('#8b0a12',10,10,y,14,y);
      pen('#fb170e',6,10,y-.5,14,y-.5);
    }
  });
  detail(tiles,[[0,816,3]],(pen,pin)=>{
    for(const x of [3,21])lens(pin,x,4,2.9);
    pen(black,4,7,5,12,6,17,5);pen(white,3,10,5,14,5);
  });
}

function ribs(tiles){
  const dark='#030718',blue='#123463',cyan='#2378a9',silver='#69d6e2';
  function joint(pin,x,y){
    pin(x,y,1.7,dark);pin(x,y,1.25,blue);pin(x-.2,y-.2,.86,cyan);
    pin(x-.33,y-.5,.37,silver);
  }
  // Looping collar and vertebrae on the upper retaining wall.
  for(const [id,n] of [[740,4],[732,4],[736,4],[851,2]]){
    detail(tiles,[[0,id,n]],(pen,pin)=>{
      for(const x of n===4?[4,15,28]:[4,14]){
        pen(blue,5,x,0,x,3,x-2,5,x,7.9);
        pen(cyan,3,x-.5,.5,x-.5,2.7,x-2.3,4.6);
      }
      if(n===4){
        pen(blue,6,9,1,12,3,18,3,21,1);
        pen(cyan,3,11,1.5,14,2.3,17,2.3);
        joint(pin,23,5.5);
      }
    });
  }
  const variants=[[[1,747,2],...strips(749,3)],
    [[0,761,4],[0,765,3],[0,768,4],[0,772,4]],strips(776,4),
    [[0,831,3],[0,834,4],[0,838,4],[0,842,3]]];
  for(const [i,rows] of variants.entries()){
    detail(tiles,rows,(pen,pin)=>{
      for(const x of [3,28]){
        pen(blue,6,x,9,x,14,x+2,17,x+2,25,x,29);
        pen(cyan,3,x-.3,10,x-.3,14,x+1.5,17);
        joint(pin,x+1,24);
      }
      if(i===3){
        pin(15,15,9.5,dark);pin(15,15,8,'#360014');
        pin(15,16,6.5,'#930317');pin(15,17.5,4.7,'#da131e');pin(15,14.2,5.9,'#29000d');
        pen('#ff3019',4,11,19,13,21,17,21,19,19);
        pin(12,12,.8,'#ffada3');pin(12,12,.48,'#fff0d8');
        pen(cyan,4,6,11,10,7,16,5.5,21,7,24,11);
      }else if(i===0){
        pen(blue,8,6,15,11,10,16,8.5,23,11,26,17);
        pen(cyan,3,7,14,12,10,16,9,20,10);
        pen(blue,6,7,21,14,26,22,24,24,20);
        pen(cyan,5,15,13,13,17,16,20,18,14);
        pen(silver,2,15,13,14,15);
      }else if(i===1){
        pen(blue,6,8,6,11,15,16,18,15,27);
        pen(blue,7,24,6,21,13,16,18);
        joint(pin,16,18);
        for(let j=0;j<5;j++)pen('#1d5382',4,7,17+j*2,12,19+j*2);
      }else{
        for(let j=0;j<4;j++){
          const y=8+j*6;
          pen(blue,6,8,y,14,y-3,19,y-3,24,y);
          pen(cyan,3,11,y-1,15,y-2,19,y-2);
        }
        joint(pin,9,14);joint(pin,23,14);
      }
    });
  }
  for(const rows of [strips(806,4),[[1,822,2],[0,824,3],[0,827,4]]]){
    detail(tiles,rows,pen=>{
      const ext=rows.length===4?8:0;
      for(let i=0;i<5;i++)pen('#0e2b4a',4,6,ext+1+i*2.5,10,ext+i*2.5);
      pen(blue,6,17,1,17,ext+5,14,ext+15,9,ext+21);
      pen(cyan,3,16,1,16,ext+4,14,ext+10);
      pen(blue,4,25,ext+1,23,ext+13,19,ext+18,12,ext+23);
    });
  }
}

function basalt(tiles){
  // Alternate faces split at different heights, with a continuous crack
  // running down each slab. Small lighter facets sit under the broken lip.
  for(const rows of [strips(766,4),[...strips(782,3),[0,794,3]],
     [...strips(797,3),[0,809,3]],strips(812,4)]){
    detail(tiles,rows,(pen,pin)=>{
      for(const [x,y] of [[3,5],[20,12]]){
        pen('#160804',9,x,1,x+.5,y+5,x-1,y+9,x,y+15);
        pen('#602e0d',3,x+1,y,x+1.3,y+5,x-.3,y+10);
        pen('#1d0e06',7,x+1,y+8,x+7,y+4,x+10,y+3);
        pen('#804413',4,x+2,y+8.5,x+7,y+5,x+9,y+4.7);
        pen('#a05e20',2,x+3,y+8,x+5,y+6.8);
        pin(x+4,y+11,.55,'#5c300d');
        pin(x+5,y+12,.3,'#924c17');
      }
      pen('#271308',5,7,23,11,20,14,15,16,16,17,19,17,28);
      pen('#70320b',4,8,24,11,21,13,18);
      pen('#3c1a06',3,23,3,25,8,28,8,30,13);
    });
  }
  detail(tiles,[[0,844,1,2,845,1],[0,846,3],...strips(849,2)],pen=>{
    pen('#080774',6,1,23,5,22,11,23,16,22.5,22,24,30,26);
    pen('#1362be',4,3,23,6,22.6,12,24);
    pen('#237dd4',3,16,24,22,25,27,25.7);
    pen('#2b3cee',3,8,27,13,28,18,27);
    pen('#60baf2',2,5,22.4,8,23);
    pen('#74c7e6',2,21,24.7,23,25);
  });
}

function armour(tiles){
  // Offset plates meet the next set of rivets one strip lower. All marks
  // on the exposed face stay inside the two middle tiles.
  const seam='#0b0c03',edge='#444708',rim='#62651c';
  function bolt(pin,x,y){
    pin(x,y,1.2,seam);pin(x,y,.85,'#4e531c');
    pin(x-.25,y-.33,.43,'#82853a');pin(x+.3,y+.4,.32,'#1d2509');
  }
  for(const [first,y] of [[742,0],[826,1]]){
    detail(tiles,strips(first,12),(pen,pin)=>{
      const start=22+8*y,end=72+8*y;
      pen(seam,8,.5,start-14,16,start,16,end,2,end+14,2,end+19);
      pen(edge,5,.5,start-15,16.7,start,16.7,end);
      pen(rim,4,14.8,start,14.8,end-1,1.5,end+12);
      pen('#313807',6,1,start-5,10,start+3,10,start+7);
      pen('#242806',6,22,end-14,22,end-3,26,end,31,end+2);
      pen('#575b15',3,3,end+8,10,end+1,10,end-3);
      for(const v of [start+5,end-19,end-5]){
        bolt(pin,13,v);bolt(pin,19,v+3);
      }
      for(let n=0;n<3;n++){
        pen('#070900',6,24.8,start+9+n*3,29,start+11+n*3);
        pen('#3f430d',3,24.8,start+10+n*3,29,start+12+n*3);
      }
    });
  }
  // Alternate scarred armor inserts use the same center joint.
  for(const rows of [[[1,906,1],[0,908,2],[0,910,2],[1,912,1]],
      [[1,913,3],[1,916,2],[0,918,3],[1,921,1]],
      [[1,922,2],[1,924,3],[1,927,3],[1,930,2]]]){
    detail(tiles,rows,(pen,pin)=>{
      pen(seam,8,16,0,16,31.9);pen(rim,4,14.8,0,14.8,31.9);
      pen('#060702',6,8.5,13,13,17,17,16,21,21,23,28);
      pen('#515618',3,9,14.5,13,18,17,17,20,21);
      bolt(pin,13,27);bolt(pin,19,5);
    });
  }
}

function girders(tiles){
  // The 1-in-4 slope passes through a single tile repeated upside down.
  // The two halves of the post also occur individually on corner pieces.
  for(const [ids,ink,edge] of [
    [[724,727,729,783,784,785],'#020306','#1b1e23'],
    [[730,733,734,737,740,743,786,787,788,789,790,791,792],'#070915','#484956']
  ]){
    for(const id of ids)detail(tiles,[[0,id,1]],(pen,pin)=>{
      const phase=[724,727,730,734].includes(id)?0:
        [783,784,786,788,790].includes(id)?2:[785,787,789,791].includes(id)?4:6;
      pen(edge,4,0,phase,8,phase+2);
      if([727,729,730,737,786,789].includes(id)){
        pin(4,(phase+4)%8,.65,ink);pin(3.8,(phase+3.7)%8,.32,edge);
      }
    });
  }
  for(const [id,x] of [[725,2],[726,5]]){
    detail(tiles,[[0,id,1]],pen=>{
      pen('#081853',5,x,0,x,7.9);
      pen('#01031b',4,x+.6,0,x+.6,7.9);
      pen('#142868',3,x-.4,1,x-.4,5.8);
    });
  }
  detail(tiles,[[0,731,2],[0,735,2],[0,738,2],[0,741,2]],(pen,pin)=>{
    pen('#152b73',7,2,0,2,31);
    pen('#08144b',6,13,0,13,23);
    pen('#2b508b',3,2.5,6,2.5,28);
    pen('#020822',8,3,6,12,15,3,24);
    pen('#1a2a63',3,3.5,5,13,14.5,3.5,24);
    for(const [x,y] of [[3,6],[12,14.5],[3,24]]){
      pin(x,y,1.2,'#040b30');pin(x,y,.85,'#213882');pin(x-.25,y-.33,.36,'#67a6cf');
    }
  });
  // Glint along the base of the girders, above the first layer of ice.
  detail(tiles,[...strips(744,4)],pen=>{
    pen('#153fae',5,10,21,19,24,30,16);
    pen('#80cbff',5,11,12,15,7,23,2,27,3);
    pen('#e1faff',3,13,9,16,6,23,2);
  });
}

function cladding(tiles){
  // Inferno uses alternating sheets above the molten channels.
  detail(tiles,[[0,661,3]],pen=>{
    pen('#3d0b10',6,6,0,6,7.9);
    pen('#681012',3,6.8,1,6.8,7);
    pen('#2c060c',3,9,1,17,1,20,3);
  });
  detail(tiles,strips(666,4),(pen,pin)=>{
    pen('#140f19',9,0,7.5,12,10.5,18,11.5,32,15.5);
    pen('#616066',5,0,7.5,12,10.5,18,11.5,32,15.5);
    pen('#b5aca4',3,7,9,13,10.5);
    pen('#250714',10,13,11,13,25);
    pen('#6f6061',5,12.2,11,12.2,15);
    pen('#801017',5,12.2,17,12.2,25);
    pen('#a6100d',6,0,24,12,27,16,28,32,32);
    pen('#590407',5,0,23,12,26,16,27,32,31);
    for(const [x,y] of [[3,11],[10,13],[17,15],[28,18]]){
      pin(x,y,.92,'#180f18');pin(x-.15,y-.2,.55,'#695b60');pin(x-.4,y-.45,.27,'#ad9693');
    }
    for(let i=0;i<4;i++)pen('#33070b',4,18+i*2.4,23+i*.6,19+i*2.4,19+i*.6);
  });
  detail(tiles,strips(686,7),(pen,pin)=>{
    pen('#47030a',7,1,20,12,6,16,4,22,8,24,14);
    pen('#ba240e',4,7,13,12,6,14,6);
    pen('#9c0a0c',5,10,35,20,33,26,26,25,18,30,9);
    pen('#ff6f12',5,23,28,24,23,27,20,26,17,29,11);
    for(const [x,y] of [[25,25],[28,14],[10,35],[16,34]])pin(x,y,.5,'#ffc628');
    pen('#450409',5,3,49,8,53,15,54,21,48);
  });
  detail(tiles,strips(743,7),pen=>{
    pen('#750611',6,2,34,14,46,26,33,30,23);
    pen('#eb2c0e',4,4,34,13,43,18,40);
    pen('#ffbe25',3,11,40,13,42,14,42);
    pen('#94110d',4,8,23,14,18,14,11);
    pen('#fb6406',3,9,22,13,17);
  });
}

// A straight barrier repeats every 32 logical pixels, eight pixels lower.
// The near and far faces have different outlines and sometimes share tiles
// with a corner. Keep the new highlights inside their original profiles.
function barriers(tiles,planet){
  switch(planet){
    case 0:{
      // Brushed steel, pairs of red running lights and chrome teeth.
      function rail(pen,pin,y){
        pen('#93959c',2,0,y+1,32,y+9);
        pen('#1c1c24',3,0,y+5,32,y+13);
        for(const x of [0,16]){
          const v=y+x/4;
          pen('#383942',3,x+3,v+2,x+3,v+5);
          pen('#adaeb3',2,x+3.6,v+2.3,x+3.6,v+5.1);
          pen('#ccccce',2,x+3.6,v+2.3,x+6,v+2.8);
          for(const i of [1,5]){
            pin(x+i,v+6.5+i/4,.8,'#d70b06');
            pin(x+i-.2,v+6.2+i/4,.33,'#ffb149');
          }
        }
      }
      detail(tiles,[[0,167,4],[0,171,4],[3,175,1]],(pen,pin)=>{
        rail(pen,pin,0);
        for(const x of [0,16]){
          const y=x/4;
          pen('#55545c',4,x+1,y+14.5,x+13,y+13.5,x+15,y+12);
          pen('#dedee4',4,x+1,y+14.3,x+10,y+9.2,x+12,y+9);
          pen('#ffffff',2,x+4,y+13,x+11,y+10.5);
        }
      });
      detail(tiles,[[0,176,4],[0,180,4]],(pen,pin)=>rail(pen,pin,-2.5));
      break;
    }
    case 1:{
      // Twin chitin ridges on the far edge, a curled claw on the near one.
      const ribs=pen=>{
        pen('#341060',4,0,2,5,3.3,9,5.5,12,7,17,7.3,22,6,26,7,32,10);
        pen('#a265cf',3,1,4,3,2.8,5,3.3,7,4.7);
        pen('#612599',4,19,8,22,6.8,25,7.2,27,8.5);
        pen('#deacfc',2,21,7.4,23,6.9,24,7.2);
        pen('#150530',3,12,9,16,9.2,20,8);
      };
      detail(tiles,[[0,221,4],[0,225,4]],ribs);
      detail(tiles,[[1,229,1,3,230,1],[1,235,2]],ribs);
      detail(tiles,[[0,205,4],[0,209,4],[0,213,1,3,215,1]],pen=>{
        pen('#40126a',3,0,3,6,3.5,11,5,17,6.5,22,6.5,26,6,32,11);
        pen('#732e9e',4,3,15,2,12,2,7,4,4,6,3,9,4);
        pen('#a055d6',3,2,10,2.2,7,4,4.6,6,4);
        pen('#d9acff',2,3,6,4,4.8,5.5,4.3);
        pen('#571a86',4,25,15,25,11,26,9,29,7.6,31,8);
        pen('#b080eb',2,25.5,12,26,10,28,8.5);
        pen('#d5a4fc',2,29,14.5,29.7,12,31.5,11);
      });
      break;
    }
    case 2:{
      function pipe(pen,pin,near){
        const y=near?4:2;
        pen('#929297',2,0,y,8,y+2);
        pen('#939399',2,21,y+5.25,32,y+8);
        pen('#11111a',3,21,y+8.25,32,y+11);
        pen('#43424a',4,10,y+7,12,y+4,17,y+2.5,20,y+3.5);
        pen('#d3d2d5',3,10,y+6,12,y+4,16,y+3);
        const x=near?16:17;
        pin(x,y+5,.98,'#58565d');pin(x-.2,y+4.6,.5,'#d1cfcd');
      }
      detail(tiles,[[0,174,4],[0,178,4],[1,182,3]],(pen,pin)=>{
        pipe(pen,pin,true);
        pen('#dfdede',3,12,2.5,16,6,18,8);
        pen('#89898c',3,8.5,12.8,14,10.5,16.2,10.5);
        pen('#b7b8ba',2,10.5,20.4,14.4,16.6);
      });
      detail(tiles,[[0,185,1,1,242,2,3,188,1],[1,189,3]],(pen,pin)=>{
        pipe(pen,pin,false);
        pen('#f2eee8',3,18,6,22,4.5,24,2.5);
      });
      break;
    }
    case 3:{
      detail(tiles,[[0,185,4],[0,189,4],[0,193,4]],(pen,pin)=>{
        pen('#969213',3,0,3,8,5,17,5.5,23,5,28,6.5,32,11);
        pen('#fff584',4,12,7,19,5.9,23,5.9,27,7.6);
        pen('#e7970f',3,12,7.8,22,10.3,24,8.6,28,9);
        pen('#2f3300',3,7,11,9,15,17,17,17,11);
        pin(10.8,13.4,1,'#282b00');pin(10.6,13,.5,'#bfaf22');
      });
      detail(tiles,[[0,197,4],[1,202,3]],pen=>{
        pen('#969213',3,0,2,7,1.3,17,1,24,3,32,10);
        pen('#fff584',4,6,3.3,13,1.8,19,2.3,24,4.5);
        pen('#e7970f',3,8,4.2,17,6.2,19,4.4,22,4.7);
      });
      break;
    }
    case 4:{
      detail(tiles,[[0,56,4],[0,62,4],[0,66,4]],pen=>{
        pen('#1884ed',4,0,2,9,4,20,7,32,10);
        pen('#012176',4,1,14,2,10,4,6,6,4.8);
        pen('#29b4ff',3,3,21,8,16,15,13,22,11,28,11,32,12);
        pen('#8fe7ff',2,5,18.8,8,16.1,13,14);
        pen('#0077ec',3,6,6,12,7,21,10,11,11);
        pen('#4dcdff',2,10,7,15,8);
      });
      detail(tiles,[[0,153,1,2,154,2],[0,156,4]],pen=>{
        pen('#6cd4ff',3,0,6,3,2,6,2,7,3);
        pen('#2da8ff',4,18,10,25,4,27,1,29,6);
        pen('#99e7ff',2,22,7,26,3,27,2);
        pen('#0143b9',3,21,9,26,7,29,10);
        pen('#168aff',3,0,8,32,16);
      });
      break;
    }
    case 5:{
      detail(tiles,[[0,100,4],[0,104,4],[0,112,4]],pen=>{
        pen('#555054',3,0,7,8,3,16,1,24,2,32,5);
        pen('#a9a5a1',2,10,7.4,13,4.6,16,3);
        pen('#340c0d',5,0,14,6,16,11,19,23,15,32,16);
        pen('#af1c09',3,7,17,9,14,9.5,9,10.5,15,13,17,18,16);
        pen('#f35a0f',2,8.9,14,9.6,12,10,15);
      });
      detail(tiles,[[0,1,4],[0,7,4]],pen=>{
        pen('#555052',2,0,10,32,2);
        pen('#17171a',3,0,12,32,4);
        pen('#8b8580',2,9,7.8,13,6.8);
      });
      break;
    }
  }
}

const landmarks=[sentry,spires,bog,desert,glacier,forge];
const supports=[pistons,ribs,basalt,armour,girders,cladding];
export function landmarkPixels(planet){
  const tiles=new Map();
  landmarks[planet]?.(tiles);
  supports[planet]?.(tiles);
  barriers(tiles,planet);
  return tiles;
}

export function landmarkArt(planet){
  const tiles=landmarkPixels(planet);
  for(const [id,pixels] of tiles){
    const tile=document.createElement('canvas');
    tile.width=tile.height=48;
    tile.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(pixels.buffer),48,48),0,0);
    tiles.set(id,tile);
  }
  return tiles;
}
