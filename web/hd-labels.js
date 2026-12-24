// The title menu has a black backdrop and a separate, blinking cursor.
// Use unhinted outlines so all six labels and the extended count menu stay
// aligned at 2×, 4× and 6× without depending on system font metrics.
const labels={
  'label-7d-0':'NEW GAME','label-7d-1':'PASSWORD','label-7d-2':'VS. MODE',
  'label-7e-0':'ROOKIE','label-7e-1':'VETERAN','label-7e-2':'WARRIOR'
};

// Paint the sequel numeral on the same 256×224 grid as the title lettering,
// before the display filter. This keeps Original, HD and guest video in sync.
let numeral;
function titleNumeral(){
  if(numeral)return numeral;
  numeral=document.createElement('canvas');
  numeral.width=40;numeral.height=44;
  const c=numeral.getContext('2d');
  const two=new Path2D('M13 13 C16 3 32 -1 34 8 C36 18 12 26 5 37 Q16 35 30 37');
  c.lineJoin='round';
  c.lineCap='round';
  for(const [width,color] of [[10,'#000'],[6,'#690000'],[4.5,'#df1800'],[3.4,'#ff7100'],[2,'#ffcc00'],[1,'#ffff26']]){
    c.lineWidth=width;
    c.strokeStyle=color;
    c.stroke(two);
  }
  return numeral;
}

// The sign drops and bounces during the intro. Anchor to the visible
// underline, which follows the original fade even on a restored menu.
export function drawTitleNumber(ctx,{frame,scene,pixels}){
  if(!pixels || (scene?.mode && scene.mode!==12))return false;
  const rgba=new Uint32Array(pixels);
  const moving=frame>=988 && frame<1045;
  for(let y=moving?1:87;y<=(moving?207:87);y++){
    const k=y*256,bar=rgba[k+140],gold=rgba[k+256+140],light=bar&255;
    if(!light || (bar&0xff0000) || (bar>>8&255)>=light || (gold&0xffffff)!==light*257 ||
       rgba[k+90]!==bar || rgba[k+200]!==bar || rgba[k+512+140]!==bar)continue;
    ctx.save();
    ctx.globalAlpha=light/255;
    ctx.drawImage(titleNumeral(),211,y-36);
    ctx.restore();
    return true;
  }
  return false;
}

// Twelve by sixteen design grid. Interior counters use the even-odd rule.
export const paths={
  A:'M0 16V4L4 0H10L12 3V16H8V12H4V16ZM4 8H8V4H5L4 5Z',
  D:'M0 0H8L12 4V12L8 16H0ZM4 4V12H7L8 11V5L7 4Z',
  E:'M0 0H12V4H4V6H10V10H4V12H12V16H0Z',
  G:'M4 0H9L12 3V5H8L7 4H5L4 5V11L5 12H8V10H6V7H12V13L9 16H4L0 12V4Z',
  I:'M0 0H5V16H0Z',
  K:'M0 0H4V6L8 0H12L7 8L12 16H7L4 11V16H0Z',
  L:'M0 0H4V12H12V16H0Z',
  M:'M0 16V0H4L6 5L8 0H12V16H8V8L6 12L4 8V16Z',
  N:'M0 16V0H4L8 8V0H12V16H8L4 8V16Z',
  O:'M4 0H8L12 4V12L8 16H4L0 12V4ZM5 4L4 5V11L5 12H7L8 11V5L7 4Z',
  P:'M0 0H9L12 3V9L9 12H4V16H0ZM4 4V8H7L8 7V5L7 4Z',
  R:'M0 0H9L12 3V8L9 11L12 16H7L4 11V16H0ZM4 4V8H7L8 7V5L7 4Z',
  S:'M3 0H12V4H5L12 10V13L9 16H0V12H7L0 6V3Z',
  T:'M0 0H12V4H8V16H4V4H0Z',
  V:'M0 0H4L6 10L8 0H12L8 16H4Z',
  W:'M0 0H4L4 9L6 5L8 9V0H12L11 16H7L6 13L5 16H1Z',
  Y:'M0 0H4L6 6L8 0H12L8 10V16H4V10Z',
  '.':'M0 12H4V16H0Z',
  1:'M1 4L5 0H8V12H11L12 16H0L1 12H4V6L1 8Z',
  2:'M0 3L3 0H9L12 3V7L5 12H12V16H0V11L8 5V4H4V6H0Z',
  3:'M0 3L3 0H9L12 3V6L10 8L12 10V13L9 16H3L0 13V11H4V12H8V10H4V6H8V4H4V5H0Z',
  4:'M6 0H10V9H12V12H10V16H6V12H0V8ZM6 5L3 9H6Z',
  B:'M0 0H9L12 3V6L10 8L12 10V13L9 16H0ZM4 3V6H8V3ZM4 10V13H8V10Z',
  C:'M4 0H10L12 2V6H8V4H5L4 5V11L5 12H8V10H12V14L10 16H4L0 12V4Z',
  F:'M0 0H12V4H4V7H10V11H4V16H0Z',
  H:'M0 0H4V6H8V0H12V16H8V10H4V16H0Z',
  J:'M4 0H12V12L8 16H3L0 13V9H4V12H7L8 11V4H4Z',
  Q:'M3 0H9L12 3V12L11 13L13 16H10L9 15L8 16H3L0 13V3ZM4 4V12H6L5 9H8V4Z',
  U:'M0 0H4V11L5 12H7L8 11V0H12V12L8 16H4L0 12Z',
  X:'M0 0H4L6 4L8 0H12L8 8L12 16H8L6 12L4 16H0L4 8Z',
  Z:'M0 0H12V4L5 12H12V16H0V12L7 4H0Z',
  0:'M3 0H9L12 3V13L9 16H3L0 13V3ZM3.5 3.5V12.5H8.5V3.5Z',
  5:'M0 0H12V4H4V6H9L12 9V13L9 16H0V12H8V10H0Z',
  6:'M4 0H12V4H5L4 5V6H9L12 9V13L9 16H3L0 13V4ZM4 9.5V12.5H8V9.5Z',
  7:'M0 0H12V4L7 16H2L7 4H0Z',
  8:'M3 0H9L12 3V6L10 8L12 10V13L9 16H3L0 13V10L2 8L0 6V3ZM4 3V6H8V3ZM4 10V13H8V10Z',
  9:'M3 0H9L12 3V12L8 16H1V12H7L8 11V10H3L0 7V3ZM4 3.5V6.5H8V3.5Z',
  '+':'M4 2H8V6H12V10H8V14H4V10H0V6H4Z',
  '-':'M1 6H11V10H1Z',
  '=':'M1 3H11V6H1ZM1 10H11V13H1Z',
  '>':'M2 1L11 7V9L2 15V11L7 8L2 5Z',
  '<':'M10 1L1 7V9L10 15V11L5 8L10 5Z',
  '/':'M8 0H12L4 16H0Z',
  ':':'M4 3H8V7H4ZM4 10H8V14H4Z',
  ',':'M4 11H9V14L6 17H3L5 14H4Z',
  '!':'M4 0H9L8 10H5ZM4 12H9V16H4Z',
  '?':'M0 3L3 0H9L12 3V7L8 10V11H4V8L8 5V4H4V5H0ZM4 13H8V16H4Z',
  '$':'M5 0H7V2H12V5H4V6L12 9V12L10 14H7V16H5V14H0V11H8V10L0 7V4L2 2H5Z',
  "'":'M4 0H9V4L6 7H3L5 4H4Z'
};
const glyphs=new Map();
const advance=ch=>ch==='I'?8:ch==='.'?7:ch===' '?6:15;
function lettering(ctx,text,x,y,w,h,light=1) {
  ctx.save();
  // Only clear the exact text slot. Keep the animated skull to its left.
  ctx.fillStyle='black';
  ctx.fillRect(x,y,w,h);
  const total=[...text].reduce((n,ch)=>n+advance(ch),0);
  ctx.translate(x+.6,y+.6);
  ctx.scale((w-1.2)/total,(h-1.2)/16);
  const gold=ctx.createLinearGradient(0,0,0,16);
  for(const [stop,r,g,b] of [[0,255,255,116],[.12,255,237,26],[.44,250,156,19],
    [.51,221,102,0],[.6,181,65,0],[1,153,46,0]]) {
    gold.addColorStop(stop,'rgb('+[r,g,b].map(n=>Math.round(n*light)).join(',')+')');
  }
  ctx.strokeStyle=gold;
  ctx.lineJoin='bevel';
  ctx.lineWidth=.84;
  for(const ch of text) {
    if(ch!==' ') {
      if(!glyphs.has(ch)) glyphs.set(ch,new Path2D(paths[ch]));
      const glyph=glyphs.get(ch);
      ctx.fillStyle=gold;
      for(let d=2;d>0;d-=.5) {
        ctx.translate(d,0);
        ctx.fill(glyph,'evenodd');
        ctx.translate(-d,0);
      }
      ctx.fillStyle='#050404';
      ctx.fill(glyph,'evenodd');
      ctx.stroke(glyph);
    }
    ctx.translate(advance(ch),0);
  }
  ctx.restore();
}

export function drawLabels(ctx,scene,scale,pack) {
  if(scene?.mode!==12) return false;
  let used=false;
  ctx.save();
  ctx.setTransform(scale,0,0,scale,0,0);
  for(const {id,x,y,width,height} of scene.art) {
    if(!labels[id] || pack.entry(id)) continue;
    lettering(ctx,labels[id],x,y,width,height);
    used=true;
  }
  if(scene.count || scene.pair) {
    const {choice,locked}=scene.count??{};
    const limit=scene.rowLimit??(scene.count?4:2);
    for(let i=1;i<=limit;i++) {
      const light=!choice||i===choice ? 1 : locked ? .5 : .75;
      const y=scene.count?96+31*(i-1):112+40*(i-1);
      lettering(ctx,String(i),64,y,32,scene.count?28:32,light);
      lettering(ctx,'PLAYER',96,y+(scene.count?5:0),128,scene.count?20:32,light);
    }
    used=true;
  }
  ctx.restore();
  return used;
}
