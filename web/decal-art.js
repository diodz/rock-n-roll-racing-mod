// Track signs use a 48 × 24 grid, with half steps for 6× detail. Each pair is
// designed together so a symbol or reflection can cross the tile boundary.
const ink='#0d1222', white='#fffef0';
const reflection=['#5ce0ff','#ff9d54','#abed71','#ffd064','#bd9cff','#ff6669'];

function spill(box,glint) {
  // Off-center pools and separate beads of oil.
  const drops=[
    [3,11,12,3],[9,8,23,9],[20,5,13,12],[29,8,8,8],
    [4,13,7,4],[31,12,12,5],[16,15,11,4],[1,7,5,2],
    [37,5,7,3],[41,9,4,2],[10,19,5,2],[29,19,4,1]
  ];
  for(const [x,y,w,h] of drops) {
    box(x+1,y,w-2,h,ink);
    if (h>2) box(x,y+1,w,h-2,ink);
  }
  box(8,12,26,3,'#292e49');
  box(15,10,20,3,'#424666');
  box(20,8,11,3,'#454766');
  box(22,6,8,2,'#696991');
  box(6,13,9,2,'#647593');
  box(11,10,10,2,'#687ca5');
  box(18,15,6,2,'#5f4c86');
  box(24,14,5,1,'#b371b6');
  box(29,13,7,1,'#598cb6');
  box(34,14,5,1,'#7483ba');
  box(36,15,4,1,white);
  box(4,11,6,1,'#9eb6d6');
  box(10,9,8,1,white);
  box(19,8,6,1,glint);
  box(23,6,6,1,white);
  box(40,5,2,1,'#b9d3fb');
  box(9,13,4,1,white);
  box(12,14,6,1,glint);
  box(19,16,3,1,'#b994db');
  // Thin oil-film bands trace the pool rather than the adjacent road.
  for(let i=0;i<18;i++){
    const x=13+i,y=11+Math.round(4*Math.cos(i*.31))*.5;
    box(x,y,1,.5,i<9?'#7772ac':'#80a4d0');
    box(x,y+.5,1,.5,i<9?'#51477e':'#4d5481');
  }
  box(33,13.5,3,.5,'#62dae8');
  box(29,14,4,.5,'#8172b9');
}

function hazard(box,glint) {
  // Blue impact teeth on a dark striped road plate.
  box(4,13,40,8,ink);
  box(2,15,44,4,ink);
  box(3,15,42,2,'#303967');
  for(let i=0;i<7;i++) for(let j=0;j<3;j++) {
    box(4+i*6+2-j,17+j,3,1,'#4896ed');
  }
  for(const [x,y] of [[3,6],[33,6],[13,2],[23,2]]) {
    for(let row=0;row<16-y;row++) {
      const d=Math.floor(row*6/(16-y)),mid=x+6;
      box(mid-d-1,y+row,2*d+3,1,ink);
      if(row<2) continue;
      box(mid-d,y+row,d+1,1,row<7?'#6ad6ff':'#2587eb');
      box(mid+1,y+row,d,1,'#2834ca');
      box(mid-d,y+row,1,1,white);
    }
    box(x+6,y+2,1,4,white);
    box(x+6,y+6,1,4,glint);
    for(let j=0;j<13-y;j++){
      box(x+6.5,y+3+j,.5,1,'#b5ecff');
      box(x+7+Math.floor(j/3)*.5,y+3+j,.5,1,'#152579');
    }
  }
  box(7,16,34,1,'#a8cded');
  for(const x of [5,15,25,35])box(x,15.5,7,.5,'#64bfef');
  box(7,16.5,34,.5,'#4471c2');
}

function cash(box) {
  const rim='#642718',amber='#e16a19', gold='#ffc126',shine='#fff474';
  // Coin stacks in perspective, with a raised face on the front coin.
  for(const [x,y] of [[3,14],[30,14],[3,10],[30,10],[30,6]]) {
    box(x+1,y,13,7,rim);
    box(x,y+1,15,5,rim);
    box(x+1,y+2,13,3,amber);
    box(x+3,y+2,3,4,gold);
    box(x+7,y+2,1,4,gold);
    box(x+4,y+2,1,3,shine);
    box(x+1,y+1,13,2,gold);
    box(x+3,y,9,2,shine);
    box(x+4,y,6,1,white);
    for(let i=2;i<14;i+=2)box(x+i,y+3,.5,2,'#be4610');
    box(x+1,y+5,13,.5,'#f98c16');
    box(x+3,y+1,9,.5,'#ffde48');
  }
  const widths=[5,7,8,9,10,10,11,11,11,11,11,11,11,10,10,9,8,7,5];
  for(let y=0;y<widths.length;y++){
    const w=widths[y];
    box(24-w,y+2,2*w,1,rim);
    if(y===0 || y===18) continue;
    box(25-w,y+2,2*w-2,1,y<8?shine:amber);
    if(y>=3 && y<=15) {
      box(27-w,y+2,2*w-6,1,y<13?gold:'#efa31d');
      box(25-w,y+2,1,1,white);
      box(21+w,y+2,.5,1,'#ffef66');
      box(26-w,y+2,.5,1,'#ec8913');
    }
  }
  box(23,5,2,13,rim);
  box(21,6,7,2,rim);
  box(19,8,3,3,rim);
  box(21,10,6,2,rim);
  box(26,11,3,4,rim);
  box(20,14,7,2,rim);
  box(27,7,1,1,rim);
  box(23.5,5,.5,13,'#aa4813');
  box(21,8,5,.5,shine);
  box(20,16,7,.5,shine);
  box(17,4,4,1,white);
  box(18,3,1,3,white);
}

function supply(box,glint,repair) {
  const accent=repair?'#ed313b':'#295bf1';
  const dark=repair?'#98182d':'#19286c';
  const light=repair?'#ff886c':'#69d9ff';
  // Brushed metal housing with corner latches and illuminated side strips.
  box(5,6,38,16,ink);
  box(2,8,44,12,ink);
  box(3,9,42,9,'#4b586c');
  box(5,7,38,9,'#92a7bb');
  box(6,6,36,2,'#d3e3ed');
  box(5,18,38,2,dark);
  for(const x of [5,35]){
    box(x,11,8,6,ink);
    for(let i=0;i<3;i++) {
      box(x+1+i*2,12,1,4,light);
      box(x+1+i*2,12,1,1,white);
    }
    box(x+1,7,5,2,white);
    box(x+1,9,5,1,glint);
    box(x+1,18,5,1,accent);
    for(let i=0;i<3;i++){
      box(x+1+i*2,13,.5,3,glint);
      box(x+1+i*2,15.5,1,.5,accent);
    }
    box(x,9.5,8,.5,'#314059');
    box(x+1,19,6,.5,'#374865');
  }
  box(15,2,18,20,ink);
  box(13,4,22,16,ink);
  box(16,3,16,18,'#667890');
  box(14,5,20,13,'#667890');
  box(16,3,16,16,white);
  box(15,5,18,12,white);
  if(repair) {
    box(21,5,6,12,dark);
    box(17,9,14,5,dark);
    box(21,5,6,11,accent);
    box(17,9,14,4,accent);
    box(21,5,6,1,light);
    box(17,9,5,1,light);
    box(26.5,5.5,.5,10.5,dark);
    box(17,12.5,4,.5,dark);
    box(27,12.5,4,.5,dark);
  } else {
    box(16,5,16,12,dark);
    box(17,4,14,14,accent);
    box(17,4,14,1,light);
    for(let i=0;i<6;i++) {
      box(23-i,5+i,6+(i===5?5:0),1,white);
      box(22,11+i,7-i,1,white);
      box(22.5-i,5.5+i,.5,.5,'#b5f9ff');
      box(28.5-i,12+i,.5,.5,'#b5f9ff');
    }
  }
}

export function decalArt(tile,planet=0) {
  if(!Number.isInteger(tile) || tile<1014 || tile>1023) throw RangeError('Expected a track decal tile.');
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=48;
  const ctx=canvas.getContext('2d');
  ctx.setTransform(2,0,0,2,tile%2 ? -48 : 0,0);
  const box=(x,y,w,h,color)=>{
    ctx.fillStyle=color;
    ctx.fillRect(x,y,w,h);
  };
  const index=(tile-1014)>>1;
  const glint=reflection[planet] || reflection[0];
  [spill,hazard,cash,supply,supply][index](box,glint,index===4);
  ctx.resetTransform();
  return canvas;
}
