// Transparent race overlay, in the same logical coordinates as race-hud.js.
// Keep the map, moving markers and grid label in the game layer.
const cached = new WeakMap();
const colors = ['#60e1ff','#ffcd48','#f09eff','#94ef65'];
const podium = ['1ST','2ND','3RD','4TH'];
const ink = '#101726', ivory = '#fffae9', gold = '#ffcf4d';

// Original five-column racing lettering. Draw whole rows of adjacent pixels
// together so the silhouettes remain sharp at the 2x, 4x and 6x settings.
const letters = {
  0:[14,27,27,27,27,27,14], 1:[6,14,6,6,6,6,15],
  2:[30,3,3,14,24,24,31], 3:[30,3,3,14,3,3,30],
  4:[3,7,15,27,31,3,3], 5:[31,24,24,30,3,3,30],
  6:[14,24,24,30,27,27,14], 7:[31,3,3,6,12,12,12],
  8:[14,27,27,14,27,27,14], 9:[14,27,27,15,3,3,14],
  A:[14,27,27,31,27,27,27], C:[15,24,24,24,24,24,15],
  D:[30,27,27,27,27,27,30], F:[31,24,24,30,24,24,24],
  H:[27,27,27,31,27,27,27], I:[15,6,6,6,6,6,15],
  L:[24,24,24,24,24,24,31], N:[17,25,29,31,23,19,17],
  P:[30,27,27,30,24,24,24], R:[30,27,27,30,28,30,27],
  S:[15,24,24,14,3,3,30], T:[31,31,6,6,6,6,6],
  U:[27,27,27,27,27,27,14]
};

function text(ctx,s,x,y,color=ivory) {
  ctx.fillStyle=color;
  for (const ch of s) {
    const glyph=letters[ch];
    for(let j=0;j<7;j++) {
      let start=-1;
      for(let i=0;i<=5;i++) {
        if (i<5 && (glyph[j] & (16>>i))) {
          if (start===-1) start=i;
        } else if (start>=0) {
          ctx.fillRect(x+start,y+j,i-start,1);
          start=-1;
        }
      }
    }
    x+=6;
  }
}

function panel(ctx,x,y,w,h) {
  ctx.fillStyle=ink;
  ctx.fillRect(x+1,y,w-2,h);
  ctx.fillRect(x,y+1,w,h-2);
  ctx.fillStyle='#72849c';
  ctx.fillRect(x+1,y,w-2,.5);
  ctx.fillStyle='#050818';
  ctx.fillRect(x+1,y+h-1,w-2,1);
}

// A 14 × 12 stepped heart at half-pixel pitch. Keep the original two health
// points per heart and green/red threshold, including odd armor capacities.
function heart(ctx,x,y,hp,low) {
  const bright=low?'#ff7251':'#88fc81', dark=low?'#d22a32':'#0fba80';
  for (let i=0; i<12; i++) {
    const notch=i===0 ? 1 : i===1 ? .5 : 0;
    const inset=notch || Math.max(0,(i-5)/2);
    const length=3.5-inset-notch;
    for (let side=0;side<2;side++) {
      ctx.fillStyle=hp>side ? (i<6?bright:dark) : '#3d4a61';
      ctx.fillRect(x+(side?7-inset-length:inset),y+i/2,length,.5);
    }
  }
  if(hp>0) {
    ctx.fillStyle=ivory;
    ctx.fillRect(x+1,y+1,1.5,.5);
    ctx.fillRect(x+1,y+1.5,.5,.5);
  }
}

function stats(ctx,x,hud) {
  panel(ctx,x-3,5,54,21);
  if (hud.laps===0 && Number.isInteger(hud.place) && podium[hud.place]) {
    text(ctx,'FINISH',x+6,7);
    text(ctx,podium[hud.place],x+15,16,gold);
    for (const left of [x+2,x+36]) {
      for(let j=0;j<3;j++) for(let k=0;k<4;k++) {
        if ((k+j)%2===0) ctx.fillRect(left+2*k,16+2*j,2,2);
      }
    }
    return;
  }
  text(ctx,'LAPS',x,7);
  text(ctx,String(hud.laps),x+42,7,gold);
  ctx.fillStyle='#4e6280';
  for(let i=0;i<3;i++) {
    ctx.fillRect(x+27+4*i,10,2,3);
    ctx.fillRect(x+28+4*i,8,2,2);
  }
  const low=hud.hp<5;
  for(let i=0;i<Math.ceil(hud.maxHp/2);i++) {
    heart(ctx,x+i*8,17,hud.hp-i*2,low);
  }
}

// Each 16 × 16 HUD slot has a 32 × 32 drawing grid. Original symbols use
// different silhouettes as well as color so they stay legible at low scale.
function equipment(ctx,x,id,art,scale) {
  if(!Number.isInteger(id) || id<0 || id>7) return;
  ctx.fillStyle=ink;
  ctx.fillRect(x,8,16,16);
  if(art) {
    const size=16*scale;
    ctx.drawImage(art,id*size,0,size,size,x,8,16,16);
    return;
  }
  const [light,base]=[
    ['#ffb482','#fd623f'],['#69e7ff','#388fff'],['#d59cff','#8b58f6'],
    ['#ffd269','#ff763a'],['#ffe168','#fa9e2e'],['#ff9acf','#ed4482'],
    ['#ffe871','#f99935'],['#62eff9','#347dee']
  ][id];
  const box=(i,j,w,h,c=base)=>{
    ctx.fillStyle=c;
    ctx.fillRect(x+i/2,8+j/2,w/2,h/2);
  };
  box(2,0,28,1,'#72849c');
  box(0,2,1,28,'#3d4a61');
  box(2,31,28,1,'#050818');
  box(31,2,1,28,'#050818');
  const spark=(i,j)=>{
    box(i-3,j-4,6,8);box(i-4,j-2,8,4);
    box(i-2,j-3,4,4,light);box(i-2,j-2,2,2,ivory);
  };
  switch(id) {
    case 0: // Three claw marks
      for(const i of [4,11,18]) for(let j=0;j<10;j++) {
        const col=i+Math.floor((9-j)*.75),w=j===9?2:4;
        box(col,5+2*j,w,2,j<=3?light:base);
        if(j<7)box(col,5+2*j,1,2,ivory);
      }
      break;
    case 1: // Plasma comet
      for(let i=0;i<6;i++) box(5+i*2,21-i*2,6,6,i<3?base:light);
      box(15,5,10,14);box(13,7,14,10);
      box(16,6,8,12,light);box(14,8,12,8,light);
      box(18,8,4,8,ivory);box(16,10,8,4,ivory);
      box(6,15,3,3,light);box(15,24,3,3,light);
      break;
    case 2: // Slip drop with a glint
      for(let i=0;i<11;i++){
        const r=[1,2,3,4,6,7,8,8,8,7,5][i];
        box(16-r,4+i*2,r*2,2,i<6?light:base);
      }
      box(11,14,3,5,ivory);box(12,12,3,3,ivory);
      box(7,26,18,1,light);box(4,23,3,1,light);box(25,23,3,1,light);
      break;
    case 3: // Twin diagonal speed arrows
      for(const offset of [0,9]) for(let i=0;i<6;i++) {
        const d=Math.min(i,5-i);
        box(6+offset+d*3,5+4*i,6,4,base);
        box(6+offset+d*3,5+4*i,3,4,i<3?ivory:light);
      }
      break;
    case 4: // Sunburst
      for(const j of [5,23])for(const i of [5,23])box(i,j,4,4,light);
      box(14,3,4,26);box(3,14,26,4);
      box(11,11,10,10,light);box(9,13,14,6,light);box(13,9,6,14,light);
      box(13,13,6,6,ivory);
      break;
    case 5: // Scatter cluster
      for(const [i,j] of [[10,10],[22,10],[10,22],[22,22],[16,16]]) spark(i,j);
      break;
    case 6: // Nitro
      for(let j=0;j<6;j++) {
        box(15-j*2,4+j*2,11,2,light);
        box(15-j*2,4+j*2,2,2,ivory);
        box(17-j,16+j*2,10-j,2);
      }
      box(5,14,22,3,light);
      break;
    case 7: // Jump jets
      for(let j=0;j<5;j++) {
        box(14-2*j,4+2*j,4+4*j,2,j<3?ivory:light);
        box(7+j,16+2*j,8-j*2,2,j<2?light:base);
        box(17+j,16+2*j,8-j*2,2,j<2?light:base);
      }
      box(12,12,8,6,light);box(14,17,4,11,ivory);
      break;
  }
}

// The caller owns one dedicated transparent 84-row surface per presenter.
// A single stream presenter can switch seats. Only upload on a true return.
export function drawHud(ctx,view,scale,opt,sheet) {
  const hud=view?.hud;
  const valid=hud && (!opt?.mode || opt.mode==='remastered') && view.height===224 &&
    (view.width===256 || view.width===342) &&
    Number.isInteger(view.car) && view.car>=0 && view.car<4 &&
    Number.isInteger(hud.seats) && hud.seats>=1 && hud.seats<=4 &&
    Number.isInteger(hud.player) && hud.player>=0 && hud.player<4 &&
    Number.isInteger(hud.laps) && hud.laps>=0 && hud.laps<=9 &&
    Number.isInteger(hud.hp) && hud.hp>=0 && hud.hp<=12 &&
    Number.isInteger(hud.maxHp) && hud.maxHp>=1 && hud.maxHp<=12 &&
    Array.isArray(hud.charges) && hud.charges.length===3 &&
    hud.charges.every(n=>Number.isInteger(n) && n>=0 && n<=9);
  const ids=valid && Array.isArray(hud.equipment) && hud.equipment.length===3 ? hud.equipment : [];
  const art=ids.length && sheet?.width===256*scale && sheet.height===16*scale ? sheet : null;
  const key=valid ? [view.width,scale,view.car,hud.player,hud.seats,hud.laps,
    hud.place,hud.hp,hud.maxHp,...hud.charges,...ids].join('/') : '';
  const previous=cached.get(ctx);
  if(previous?.key===key && previous.art===art) return false;
  cached.set(ctx,{key,art});
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  if(!valid) return true;
  const extra=view.width-256;
  ctx.save();
  ctx.scale(scale,scale);
  const player=view.car<hud.seats ? 'P'+(hud.player+1) : 'CPU';
  panel(ctx,6,74,player==='CPU'?24:21,10);
  ctx.fillStyle=colors[hud.player];
  ctx.fillRect(7,75,2,8);
  text(ctx,player,11,75.5);
  for(let i=0;i<3;i++) {
    const x=104+extra/2+i*32;
    const amount=hud.charges[i];
    equipment(ctx,x-16,ids[i],art,scale);
    panel(ctx,x,13,10,12);
    text(ctx,String(amount),x+2.5,15.5,amount?ivory:'#a5afbf');
  }
  stats(ctx,192+extra,hud);
  ctx.restore();
  return true;
}
