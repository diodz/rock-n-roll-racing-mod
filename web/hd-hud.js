// Transparent race overlay, in the same logical coordinates as rnr_hud.c.
// Keep the live map, moving markers and equipment in the game layer.
import {minigun,roundsPerCharge} from './motorsport.js';
const cached = new WeakMap();
const colors = ['#60e1ff','#ffcd48','#f09eff','#94ef65'];
const podium = ['1ST','2ND','3RD','4TH'];
const ink = '#0d1424', ivory = '#fffdf8', gold = '#ffce4e';
const steel='#75899f', shadow='#030715', edge='#bccddd';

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
  E:[31,24,24,30,24,24,31], G:[15,24,24,23,27,27,15],
  H:[27,27,27,31,27,27,27], I:[15,6,6,6,6,6,15],
  L:[24,24,24,24,24,24,31], N:[17,25,29,31,23,19,17],
  P:[30,27,27,30,24,24,24], R:[30,27,27,30,28,30,27],
  S:[15,24,24,14,3,3,30], T:[31,31,6,6,6,6,6],
  M:[17,27,31,31,21,17,17], O:[14,27,27,27,27,27,14],
  U:[27,27,27,27,27,27,14], W:[17,17,17,21,31,27,17],
  Y:[27,27,27,14,6,6,6], '!':[6,6,6,6,6,0,6]
};

// Cut a half-pixel from exposed corners in the bold face and keep the
// thinner diagonals intact. Cache the runs, never the scene behind them.
const spans={};
for(const [ch,rows] of Object.entries(letters)){
  const runs=spans[ch]=[];
  for(let y=0;y<14;y++){
    const row=rows[y>>1],next=rows[(y>>1)+(y%2?1:-1)]||0;
    let start=-1;
    for(let i=0;i<=5;i++){
      if(i<5 && (row & (16>>i))){
        if(start<0)start=i;
      }else if(start>=0){
        const cut=i-start>=2;
        const a=start+(cut && !(next & (16>>start)) && (next & (8>>start)) ? .5 : 0);
        const b=i-(cut && !(next & (32>>i)) && (next & (64>>i)) ? .5 : 0);
        const last=runs.at(-1);
        if(last && last[0]===a && last[2]===b-a && last[1]+last[3]===y/2)last[3]+=.5;
        else runs.push([a,y/2,b-a,.5]);
        start=-1;
      }
    }
  }
}

function text(ctx,s,x,y,color=ivory,advance=6) {
  const wide=advance>7;
  const step=d=>wide?Math.round(d*2.6)/2:d;
  for (const ch of s) {
    for(const [left,top,w,h] of spans[ch]??[]) {
      ctx.fillStyle=!wide && top>=6?(color===ivory?'#c5d6ec':color===gold?'#ffa539':color):color;
      ctx.fillRect(x+step(left),y+top,step(left+w)-step(left),h);
    }
    x+=advance;
  }
}

// A stepped metal bezel with a narrow reflected line. Light falls from
// the upper left, consistent with the grilles on the remastered cars.
function bar(ctx,color,x,y,w,h) {
  ctx.fillStyle=color;
  ctx.fillRect(x,y,w,h);
}
function panel(ctx,x,y,w,h,accent=edge) {
  bar(ctx,shadow,x+1,y,w-2,h);
  bar(ctx,shadow,x,y+1,w,h-2);
  bar(ctx,steel,x+1,y+.5,w-2,1);
  bar(ctx,accent,x+2,y+.5,w-4,.5);
  bar(ctx,'#27354d',x+1,y+1.5,w-2,h-2);
  bar(ctx,ink,x+1,y+1.5,w-2,h-3);
  bar(ctx,'#1a263b',x+1,y+1.5,w-2,1.5);
  bar(ctx,'#40506b',x+2,y+h-1,w-4,.5);
}

// A 14 × 12 stepped heart at half-pixel pitch. Keep the original two health
// points per heart and green/red threshold, including odd armor capacities.
function heart(ctx,x,y,hp,low) {
  const shades=low?['#ffada1','#ff6945','#ef3942','#ae2350']:
    ['#c6ffac','#72ff98','#28d98f','#0f9380'];
  for (let i=0; i<12; i++) {
    const notch=i===0 ? 1 : i===1 ? .5 : 0;
    const inset=notch || Math.max(0,(i-5)/2);
    const length=3.5-inset-notch;
    for (let side=0;side<2;side++) {
      ctx.fillStyle=hp>side ? shades[i<1?0:i<5?1:i<9?2:3] : i<2?'#627790':'#34435b';
      ctx.fillRect(x+(side?7-inset-length:inset),y+i/2,length,.5);
    }
  }
  if(hp>0) {
    ctx.fillStyle=ivory;
    ctx.fillRect(x+1,y+1,1.5,.5);
    ctx.fillRect(x+1,y+1.5,.5,.5);
  }
}

function stats(ctx,x,hud,retired) {
  const low=hud.hp<5;
  panel(ctx,x-3,4,54,22,low && hud.laps?'#ff6945':edge);
  if (hud.laps===0 && Number.isInteger(hud.place) && podium[hud.place]) {
    text(ctx,retired?'RETIRED':'FINISH',x+(retired?3:6),7);
    text(ctx,podium[hud.place],x+15,16,gold);
    for (const left of [x+2,x+36]) {
      for(let j=0;j<3;j++) for(let k=0;k<4;k++) {
        bar(ctx,(k+j)%2===0?ivory:'#33445d',left+2*k,16+2*j,2,2);
      }
    }
    return;
  }
  text(ctx,'LAPS',x,7,ivory,7);
  bar(ctx,shadow,x+40,6,9,9);
  text(ctx,String(hud.laps),x+42,7,gold);
  for(let row=0;row<5;row++){
    bar(ctx,'#455773',x+29+row/2,8+row,1.5,1);
    bar(ctx,gold,x+32+row/2,8+row,1.5,1);
  }
  bar(ctx,'#31415b',x,15.5,47,.5);
  for(let i=0;i<Math.ceil(hud.maxHp/2);i++) {
    heart(ctx,x+i*8,17,hud.hp-i*2,low);
  }
}

// The game layer already has the live 16 × 16 symbols in the original
// palette. Only cover them when the player supplies a replacement sheet.
function equipment(ctx,x,id,art,scale) {
  if(!art || !Number.isInteger(id) || id<0 || id>7) return;
  const size=16*scale;
  ctx.fillStyle=ink;
  ctx.fillRect(x,8,16,16);
  ctx.drawImage(art,id*size,0,size,size,x,8,16,16);
}

// The native frame can be paused, rewound or already on the next countdown
// number. Match the panel that actually won this frame in rnr_hud.c.
// A different palette or layout keeps the native signal and its exact text.
const ready=['GO!','READY 3','READY 2','READY 1'];
const banners=[['WRONG WAY',0xff0000ff],['RACE FINISHED',0xff00ff00],['RETIRED',0xff00efff]];
function signal(width,pixels){
  if(pixels?.byteLength!==width*224*4 || (pixels.byteOffset & 3))return '';
  const data=new Uint32Array(pixels.buffer??pixels,pixels.byteOffset??0,68*width);
  const center=width/2,edge=0xff737373;
  // Check the two top corners before looking at the lamp housings.
  let p=47*width+center-52;
  if(data[p]===edge && data[p+103]===edge && data[p+19*width+103]===edge){
    const stripe=data[p+2*width+2];
    p+=8*width+7;
    const a=data[p],b=data[p+12],c=data[p+24];
    if(stripe===0xff00ff00 && a===stripe && b===a && c===a)return ready[0];
    if(stripe===0xff00efff && a===0xff0000ff && (b===a || b===c))return ready[b!==a?1:c!==a?2:3];
  }
  for(const [label,color] of banners){
    const w=label.length*8+12;
    p=48*width+center-w/2;
    if(data[p]===edge && data[p+w-1]===edge && data[p+16*width]===edge &&
        data[p+2*width+2]===color && data[p+2*width+w-3]===color)return label;
  }
  return '';
}

// Circular lenses on a 20×20 grid. Each lens has a recessed collar,
// a bright glass cap and a separate unlit face.
function lamp(ctx,x,y,on,green){
  const shades=on?(green?['#a6ff98','#50ff88','#13b378','#077167']:
    ['#ffb579','#ff6048','#e5223a','#8d1944']):['#5b6985','#3e4963','#2d3751','#202942'];
  for(let j=0;j<20;j++){
    const inset=[6,4,3,2,1,1,0,0,0,0][Math.min(j,19-j)];
    const w=10-inset;
    bar(ctx,j<10?shadow:steel,x+inset/2,y+j/2,w,.5);
    if(j>1 && j<18){
      const d=[2,2,1.5,1.5,1.5,1,1,1][Math.min(j-2,17-j)];
      bar(ctx,shades[j<6?0:j<10?1:j<15?2:3],x+inset/2+d,y+j/2,w-2*d,.5);
    }
  }
  bar(ctx,on?ivory:steel,x+3,y+2.5,2.5,.5);
  bar(ctx,on?ivory:steel,x+2.5,y+3,1,1);
}
function message(ctx,mid,label){
  const lit=ready.indexOf(label);
  if(lit!==-1){
    const left=mid-52,color=lit?gold:'#73ffa5';
    panel(ctx,left-1,46,107,23,color);
    for(let i=0;i<3;i++)lamp(ctx,left+5+i*13,52,!lit||i<lit,!lit);
    bar(ctx,steel,left+43,50,.5,14);
    text(ctx,label,left+(lit?50:62),53.5,lit?ivory:color,7.5);
    return;
  }
  const w=label.length*8+12;
  const accent=label==='WRONG WAY'?'#ff664c':label==='RETIRED'?gold:'#73ffa5';
  panel(ctx,mid-w/2-1,47,w+3,20,accent);
  text(ctx,label,mid-4*label.length+1.5,53,ivory,8);
}

const pickups=new Map([
  [0x3fa,['MONEY POWERUP',gold]],
  [0x3fc,['CHARGE POWERUP','#66dfff']],
  [0x3fe,['ARMOR POWERUP','#80ffac']]
]);
function pickupBanner(ctx,left,[label,accent]){
  // Match the native message row, including the final P of CHARGE.
  const w=label.length*8;
  panel(ctx,left-4,29,w+8,14,accent);
  bar(ctx,accent,left-2,32,1,8);
  bar(ctx,accent,left+w+1,32,1,8);
  text(ctx,label,left+1.5,32.5,ivory,8);
}

function mapFrame(ctx,player,accent,rank){
  // Reserve the entire native 64×64 minimap. Keep the corner brackets
  // outside it, even on the last row where dots regularly overlap.
  for(const x of [7,72])for(const y of [7,72]){
    bar(ctx,steel,x===7?x:x-5,y,6,1);
    bar(ctx,steel,x,y===7?y:y-5,1,6);
    bar(ctx,accent,x===7?x:x-2,y,3,1);
  }
  const ranked=Number.isInteger(rank) && !!podium[rank];
  const width=player==='CPU'?27:21;
  panel(ctx,6,74,width+(ranked?23:0),10,accent);
  bar(ctx,accent,7,75.5,2,7);
  text(ctx,player,11,75.5);
  if(ranked){
    bar(ctx,'#475d78',5+width,76,.5,6);
    text(ctx,podium[rank],8+width,75.5,rank===0?gold:ivory);
  }
}

// The caller owns one dedicated transparent 84-row surface per presenter.
// A single stream presenter can switch seats. Only upload on a true return.
export function drawHud(ctx,view,scale,opt,sheet,pixels) {
  const hud=view?.hud;
  const ids=Array.isArray(hud?.equipment) && hud.equipment.length===3 ? hud.equipment : [];
  const valid=hud && (!opt?.mode || opt.mode==='remastered') && view.height===224 &&
    (view.width===256 || view.width===342) &&
    Number.isInteger(view.car) && view.car>=0 && view.car<4 &&
    Number.isInteger(hud.seats) && hud.seats>=1 && hud.seats<=4 &&
    Number.isInteger(hud.player) && hud.player>=0 && hud.player<4 &&
    Number.isInteger(hud.laps) && hud.laps>=0 && hud.laps<=9 &&
    Number.isInteger(hud.hp) && hud.hp>=0 && hud.hp<=12 &&
    Number.isInteger(hud.maxHp) && hud.maxHp>=1 && hud.maxHp<=12 &&
    Array.isArray(hud.charges) && hud.charges.length===3 &&
    hud.charges.every((n,i)=>Number.isInteger(n) && n>=0 && n<=(ids[i]===minigun?7*roundsPerCharge:9));
  const art=ids.length && sheet?.width===256*scale && sheet.height===16*scale ? sheet : null;
  const label=valid && signal(view.width,pixels);
  const rank=valid && hud.laps && !hud.grid && !label ? hud.rank : undefined;
  const pickup=valid && view.car<hud.seats && pickups.get(hud.pickup);
  const key=valid ? [view.width,scale,view.car,hud.player,hud.seats,hud.laps,
    hud.place,hud.hp,hud.maxHp,label,rank,pickup?.[0],...hud.charges,...ids].join('/') : '';
  const previous=cached.get(ctx);
  if(previous?.key===key && previous.art===art) return false;
  cached.set(ctx,{key,art});
  ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);
  if(!valid) return true;
  const extra=view.width-256;
  ctx.save();
  ctx.scale(scale,scale);
  const player=view.car<hud.seats ? 'P'+(hud.player+1) : 'CPU';
  mapFrame(ctx,player,colors[hud.player],rank);
  for(let i=0;i<3;i++) {
    const x=104+extra/2+i*32;
    const amount=hud.charges[i];
    equipment(ctx,x-16,ids[i],art,scale);
    const width=ids[i]===minigun?16:10;
    const accent=amount?edge:'#ff7e62';
    // A small bracket links the count to its own icon. The native
    // equipment is transparent where the track shows through.
    bar(ctx,shadow,x-16,24,17,1.5);
    bar(ctx,accent,x-15,24.5,15,.5);
    panel(ctx,x,13,width,12,accent);
    text(ctx,String(amount),x+(width-(amount>=10?11:5))/2,15.5,amount?ivory:accent);
  }
  stats(ctx,192+extra,hud,label==='RETIRED');
  if(label)message(ctx,view.width/2,label);
  if(pickup)pickupBanner(ctx,88+extra/2,pickup);
  ctx.restore();
  return true;
}
