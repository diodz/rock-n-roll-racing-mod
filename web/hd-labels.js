// The title menu has a black backdrop and a separate, blinking cursor.
// Use unhinted outlines so all six labels and the extended count menu stay
// aligned at 2×, 4× and 6× without depending on system font metrics.
const labels={
  'label-7d-0':'NEW GAME','label-7d-1':'PASSWORD','label-7d-2':'VS. MODE',
  'label-7e-0':'ROOKIE','label-7e-1':'VETERAN','label-7e-2':'WARRIOR'
};

// Twelve by sixteen design grid. Interior counters use the even-odd rule.
const paths={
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
  4:'M6 0H10V9H12V12H10V16H6V12H0V8ZM6 5L3 9H6Z'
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
  if(scene.count) {
    const {choice,locked}=scene.count;
    for(let i=1;i<=4;i++) {
      const light=i===choice ? 1 : locked ? .5 : .75, y=96+31*(i-1);
      lettering(ctx,String(i),64,y,32,28,light);
      lettering(ctx,'PLAYER',96,y+5,128,20,light);
    }
    used=true;
  }
  ctx.restore();
  return used;
}
