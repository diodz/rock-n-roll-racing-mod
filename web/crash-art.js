// Five original accent layers for the shared impact animation. Transparent
// gaps retain the moving game colors. Race compositing further clips each
// layer to the pixels still owned by that sprite.
const coal='#38142a',wine='#871627',red='#cb2721',orange='#ed5217';
const amber='#fa8c18',gold='#ffbd36',light='#ffe376';

function brush(ctx) {
  // Whole pixel outlines, including the thin radial streaks.
  function stroke(c,x,y,a,b,w=1){
    ctx.fillStyle=c;
    const len=Math.max(Math.abs(a-x),Math.abs(b-y))||1;
    for(let n=0;n<=len;n++)
      ctx.fillRect(Math.round(x+(a-x)*n/len),Math.round(y+(b-y)*n/len),w,w);
  }
  function facet(c,...pts){
    ctx.fillStyle=c;
    let lo=144,hi=0;
    for(let i=1;i<pts.length;i+=2){lo=Math.min(lo,pts[i]);hi=Math.max(hi,pts[i]);}
    for(let y=lo;y<hi;y++){
      const hits=[];
      for(let i=0;i<pts.length;i+=2){
        const j=(i+2)%pts.length, a=pts[i+1], b=pts[j+1];
        if((y>=a)===(y>=b))continue;
        hits.push(Math.round(pts[i]+(pts[j]-pts[i])*(y+.5-a)/(b-a)));
      }
      hits.sort((a,b)=>a-b);
      for(let i=0;i<hits.length;i+=2)ctx.fillRect(hits[i],y,hits[i+1]-hits[i],1);
    }
  }
  // Faceted tongues of flame with broken shadows under the lip.
  function plume(x,y,r){
    const draw=(c,...p)=>facet(c,...p.map((v,i)=>(i%2?y:x)+Math.round(v*r/20)));
    draw(red,-20,1,-15,-13,-8,-14,-3,-18,8,-17,17,-8,19,5,14,14,
      11,11,6,19,-5,18,-13,13,-13,8,-18,9);
    draw(orange,-17,0,-14,-11,-4,-16,8,-14,15,-6,14,4,18,0,
      14,10,6,13,1,17,-9,13,-5,10,-15,8);
    draw(amber,-14,-6,-5,-14,7,-13,14,-3,10,1,13,8,3,13,-9,9,-8,7,-15,3);
    draw(gold,-14,-2,-10,-10,-4,-10,0,-14,9,-9,11,-1,5,6,-5,10,-3,4,-10,5);
    draw(light,-10,-5,-3,-10,4,-9,7,-5,-1,-6,-5,-2,-9,2);
    draw(gold,12,7,14,5,13,9,9,11);
    draw(wine,3,18,10,14,9,17,4,20);
    // Broken ridges on the sunward lip of each lobe. Half steps land
    // on single 6x pixels and stay attached to the expanding flame.
    for(let i=0;i<r;i++){
      const t=i/r;
      ctx.fillStyle=t<.5?'#fff1a1':'#ffcb55';
      ctx.fillRect(x-r*.55+i*.5,y+Math.round(r*(t*t-1.8*t-.28))*.5,1,.5);
      ctx.fillStyle=t<.6?'#af2330':'#f24b19';
      ctx.fillRect(x+r*.28+i*.5,y+Math.round(r*(1.33-t*t))*.5,1,1);
    }
  }
  function sparks(...segments){
    for(const [x,y,a,b] of segments){
      stroke(orange,x,y,a,b,2);
      stroke(gold,x,y,Math.round((x+a)/2),Math.round((y+b)/2));
      ctx.fillStyle='#ffef95';
      ctx.fillRect(x+.5,y+.5,1.5,1.5);
    }
  }
  return {stroke,facet,plume,sparks};
}

function curls({facet,stroke,sparks}) {
  // Opening shock curls leave the center entirely clear.
  facet(coal,19,55,31,44,43,43,47,49,37,58,35,68,46,80,27,79,19,70);
  facet(red,22,54,34,45,43,45,43,52,33,59,34,69,42,77,29,76,21,68);
  facet(orange,24,55,38,45,34,51,42,49,30,61,31,71,36,74,26,70);
  facet(gold,25,59,33,51,28,61,29,68,25,65);
  facet(wine,61,32,74,22,86,22,100,30,103,41,93,36,79,27);
  facet(orange,67,28,77,23,85,23,90,27,78,25);
  stroke(amber,98,34,102,40);
  facet(coal,66,106,81,119,94,118,106,109,109,92,98,78,115,90,119,106,
    113,121,96,131,80,129,70,123);
  facet(red,69,109,84,121,98,118,108,109,109,91,103,84,115,97,113,116,
    100,126,86,129,75,124);
  facet(orange,74,116,90,122,104,115,111,100,111,114,101,123,83,126);
  facet(gold,84,121,95,120,108,110,103,119,91,123);
  facet(amber,105,87,113,96,110,99);
  facet(wine,31,95,38,109,51,119,42,118,32,109);
  sparks([33,103,35,110],[37,112,44,117],[6,20,15,10],[123,13,127,18]);
}

function burst({facet,plume,sparks,stroke}){
  // The largest frame has a split core. Dark gaps between the lobes keep
  // its brightness close to the following two frames.
  facet(wine,18,68,29,62,19,37,42,45,65,27,88,36,113,22,104,48,
    120,66,106,76,111,107,95,104,76,123,53,115,65,90,35,102,43,83);
  facet(orange,32,62,19,41,45,55,60,34,70,9,78,43,93,48,109,31,
    100,61,126,67,104,73,106,102,80,98,64,114,68,85,38,103,51,72);
  facet(gold,66,51,71,21,74,53,88,62,111,66,86,69,72,86,60,72);
  plume(81,44,15);plume(98,46,11);
  plume(48,61,21);plume(69,67,14);
  plume(85,99,26);
  facet(amber,42,97,56,86,49,97,33,111);
  facet(light,38,101,54,88,46,98);
  facet(gold,7,7,42,33,51,46,41,41);
  stroke(light,15,14,40,37,2);
  sparks([53,17,50,5],[101,38,123,18],[107,108,134,135],[34,105,7,132],
    [100,66,138,66],[33,67,2,67],[72,13,71,4],[113,15,119,18]);
}

function flare({facet,plume,sparks}) {
  facet(wine,33,38,57,49,84,35,104,44,99,65,111,74,92,106,57,109,
    44,101,52,85,30,78,47,63);
  facet(orange,38,40,61,53,69,19,80,45,102,38,95,61,113,67,92,77,91,97,
    70,112,54,99,63,77,42,76,51,60);
  plume(73,52,19);plume(49,66,17);plume(77,78,22);
  facet(gold,55,65,63,61,77,61,64,65,57,74);
  sparks([70,52,70,8],[71,104,71,138],[37,67,16,67],[97,67,123,67],
    [96,92,121,116],[49,85,37,101],[89,48,103,35],[46,45,40,39]);
}

function embers({facet,plume,sparks}){
  facet(wine,41,67,57,51,69,50,85,42,92,54,103,64,96,82,78,103,61,104,
    50,91,57,83,45,79);
  facet(orange,45,68,67,55,70,35,75,49,97,44,86,61,104,67,90,75,85,88,
    97,102,80,93,67,104,58,84);
  plume(72,59,15);plume(56,70,14);plume(76,79,17);
  sparks([70,45,70,21],[71,97,71,129],[50,70,31,70],[92,69,117,69],
    [89,92,111,113],[46,52,39,52],[56,87,42,100]);
}

function lastSpark({facet,plume,sparks}) {
  facet(red,49,70,68,64,72,48,78,63,92,70,76,75,72,91,64,75);
  plume(72,70,14);
  facet(gold,61,71,70,68,73,56,75,69,83,71,73,73,72,78,69,73);
  sparks([72,58,72,40],[72,80,72,99],[61,70,44,70],[83,70,107,70],
    [80,61,85,55],[62,61,57,55]);
}

export function crashArt(id) {
  const frame=typeof id==='string' && /^frame-22[5-9]$/.test(id) ? Number(id.slice(6)) : id;
  if(!Number.isInteger(frame)||frame<225||frame>229)return null;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=288;
  const ctx=canvas.getContext('2d');
  ctx.scale(2,2);
  [curls,burst,flare,embers,lastSpark][frame-225](brush(ctx));
  ctx.resetTransform();
  return canvas;
}
