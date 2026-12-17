// Optional studio study for the side view. Original bodywork, wheels and
// lighting on a 144-square pixel grid, with two master pixels per step.
// Swatches run from the lower roll pan to the sun-facing roof edge.
const paintRamps=[
  ['#182450','#23399b','#395acf','#6899ff','#c0e7ff'],
  ['#401728','#843104','#be510b','#ef8b32','#ffcd79'],
  ['#1c2033','#34384c','#535a71','#8797ad','#cbd7df'],
  ['#61331d','#bf740b','#f5ba06','#ffe348','#fffdaf'],
  ['#501128','#9d1726','#da2525','#ff5b35','#ffb56e'],
  ['#123333','#045438','#0c973e','#47d25d','#aff788'],
  ['#612123','#ba420a','#f47509','#ffad21','#fff18a'],
  ['#384059','#6b768c','#acb7c1','#d7e2eb','#fffcf0'],
  ['#371341','#681968','#a42b96','#df57bf','#ffa7dc'],
  ['#5a6373','#949cad','#ced6e7','#eff7ff','#ffffff']
];
const ink='#090d19',black='#101624',rubber='#1d2433',tread='#344053';
const iron='#475671',alloy='#7388a0',silver='#b0c4cb',white='#fffbe4';
const gold='#ffb83f',sky='#92e5f3';

// Rasterize the hand-drawn facets in whole pixels. In particular, adjacent
// metal panels must meet without anti-aliased seams on transparent exports.
function tools(ctx) {
  const box=(c,x,y,w=1,h=1)=>{
    ctx.fillStyle=c;
    ctx.fillRect(x,y,w,h);
  };
  function line(c,x,y,x2,y2,w=1) {
    const length=Math.max(Math.abs(x2-x),Math.abs(y2-y)) || 1;
    for(let i=0;i<=length;i++)
      box(c,Math.round(x+(x2-x)*i/length),Math.round(y+(y2-y)*i/length),w,w);
  }
  function facet(c,...v) {
    let lo=144,hi=0;
    for(let i=1;i<v.length;i+=2){lo=Math.min(lo,v[i]);hi=Math.max(hi,v[i]);}
    for(let y=lo;y<hi;y++){
      const row=[];
      for(let i=0;i<v.length;i+=2){
        const j=(i+2)%v.length,a=v[i+1],b=v[j+1];
        if((a<=y && b>y)||(a>y && b<=y))
          row.push(Math.round(v[i]+(v[j]-v[i])*(y+.5-a)/(b-a)));
      }
      row.sort((a,b)=>a-b);
      for(let k=0;k<row.length;k+=2)box(c,row[k],y,row[k+1]-row[k]);
    }
  }
  return {box,line,facet};
}

function wheel({box,line,facet},x,accent) {
  const y=97;
  function ring(c,r) {
    const k=Math.round(r*.42);
    facet(c,x-k,y-r,x+k,y-r,x+r,y-k,x+r,y+k,x+k,y+r,
      x-k,y+r,x-r,y+k,x-r,y-k);
  }
  // Squared shoulder blocks protrude beyond the sidewall in alternating
  // pairs. The leading edge catches a second, colder bounce from the road.
  ring(ink,22);
  for(const i of [-9,-3,3,9]){
    const h=Math.abs(i)===9?21:23;
    box(ink,x+i-2,y-h,5,4);
    box(ink,x+i-2,y+h-4,5,4);
    box(ink,x-h,y+i-2,4,5);
    box(ink,x+h-4,y+i-2,4,5);
    box(tread,x+i-2,y-h+1,4,1);
    box(rubber,x+i-2,y+h-3,4,1);
    box(i<0?tread:rubber,x+h-2,y+i-2,1,4);
    box(rubber,x-h+1,y+i-2,1,4);
  }
  ring(black,20);
  for(const [a,b,c,d] of [
    [-18,-6,-14,-12],[-12,-14,-7,-18],[-4,-18,3,-18],[7,-18,12,-14],
    [14,-12,18,-6],[18,-3,18,3],[18,7,14,12],[12,14,7,18],
    [4,18,-3,18],[-7,18,-12,14],[-14,12,-18,6],[-18,3,-18,-3]
  ]) {
    line(b<0?tread:rubber,x+a-1,y+b-1,x+c-1,y+d-1,2);
    if(b<-8) line(iron,x+a,y+b-1,x+c,y+d-1);
  }
  ring(ink,15);
  ring(iron,13);
  line(tread,x-10,y+9,x-6,y+13);
  line(tread,x+6,y+13,x+10,y+9);
  line(alloy,x-5,y+11,x+4,y+11);
  line(white,x+2,y+11,x+4,y+11);
  facet(silver,x-12,y-4,x-5,y-12,x+5,y-12,x+11,y-5,x+7,y-5,
    x+4,y-9,x-5,y-9,x-10,y-3,x-10,y+5,x-12,y+4);
  box(white,x-5,y-12,8,1);
  ring(black,10);
  // A forged six-spoke hub with polished leading edges and a painted cap.
  for(const [a,b] of [[0,-8],[7,-4],[7,4],[0,8],[-7,4],[-7,-4]]) {
    line(iron,x-1,y-1,x+a-1,y+b-1,3);
    line(b<0?white:silver,x-1,y-1,x+a-1,y+b-1);
    box(silver,x+a,y+b,2,2);
  }
  ring(ink,5);
  ring(alloy,4);
  ring(accent,3);
  box(white,x-2,y-2,3,1);
  box(ink,x-1,y,2,2);
}

function body(pen,ramp) {
  const {box,line,facet}=pen;
  const [deep,shade,base,bright,glint]=ramp;
  // Rock sliders, rear bracing and the exposed section of the front axle.
  facet(ink,6,63,111,59,133,69,135,85,124,92,92,99,47,99,9,85);
  facet(iron,36,86,104,84,90,95,53,96);
  box(black,44,87,53,5);
  line(alloy,42,90,85,90,2);
  line(silver,52,93,82,93);
  for(const x of [48,85]) {
    line(ink,x,73,x+6,92,5);
    line(silver,x+1,75,x+6,90,2);
    for(let j=0;j<4;j++)line(gold,x+j,77+3*j,x+5+j,76+3*j);
  }
  // Twin high pipes and a ventilated rear deck.
  for(const [x,y] of [[5,40],[2,48]]) {
    facet(ink,x,y+3,x+3,y,x+21,y+15,x+20,y+23,x+1,y+8);
    line(alloy,x+3,y+3,x+17,y+15,3);
    line(white,x+4,y+3,x+16,y+13);
    line(iron,x+4,y+6,x+17,y+17);
    box(ink,x+2,y+3,2,3);
    line(silver,x+8,y+9,x+11,y+6);
  }
  facet(ink,9,55,16,43,32,41,46,29,80,29,98,56,120,57,132,64,132,79,10,82);
  facet(iron,12,55,18,45,37,44,31,55);
  for(let i=0;i<4;i++)line(black,15+i*4,53,19+i*4,46,2);
  line(silver,17,45,31,45);
  facet(deep,15,57,43,36,81,34,98,57,122,60,130,68,123,83,86,82,79,90,58,90,49,82,16,79);
  // High roof, slotted visor and amber rally lamps.
  facet(ink,30,43,42,27,72,25,82,29,87,37,40,40);
  facet(base,35,41,44,29,70,27,79,30,84,35,43,37);
  facet(bright,39,36,46,29,69,28,77,30,68,33,48,34);
  line(glint,46,29,66,28);
  box(white,48,29,7,1);
  facet(ink,53,27,55,23,75,23,78,30,54,30);
  for(const x of [55,62,69]){
    box(iron,x,24,6,5);
    box(gold,x+1,25,4,3);
    box(white,x+1,25,3,1);
  }
  // Reflective glazing, roll cage and dark seat.
  facet(ink,29,53,43,35,79,34,97,58,94,64,29,65);
  facet('#304d67',33,54,45,38,51,38,48,55);
  line(sky,38,49,46,39);
  facet('#356782',53,38,73,37,81,55,50,55);
  facet('#173245',54,42,73,39,81,55,50,55);
  facet(black,52,46,57,44,62,49,63,55,51,55);
  line(iron,54,45,59,45);
  line('#46768b',68,40,74,52,2);
  line('#356782',66,41,72,53);
  line(iron,61,52,69,52);
  line(alloy,68,50,71,52);
  line(iron,55,48,60,53);
  line('#56899e',53,38,72,37);
  facet('#3c6579',77,37,80,37,94,55,85,55);
  line(sky,79,38,92,54,2);
  line(white,82,41,86,46);
  line(base,48,38,45,55,2);
  line(glint,48,39,45,54);
  line(alloy,74,37,82,55);
  box(ink,47,55,49,4);
  box(silver,48,56,30,1);
  // Stepped side panel, two cream stripes and a recessed door handle.
  facet(base,16,56,46,57,80,58,97,55,124,61,130,70,89,73,79,87,58,87,47,75,11,67);
  facet(bright,16,56,45,57,82,58,92,56,121,60,126,65,89,64,53,64,31,61,12,62);
  line(glint,18,56,80,58);
  line(white,44,57,54,57);
  facet(shade,50,71,86,70,77,87,58,87);
  facet(deep,53,79,82,77,77,87,59,87);
  line(ink,51,59,55,76);
  line(deep,83,59,79,79);
  box(deep,54,60,7,3);box(silver,55,60,5,1);
  facet(white,43,68,82,65,79,69,48,72);
  line(glint,51,73,78,71);
  // White number panel with bold inset numerals.
  facet(ink,60,63,75,63,78,66,75,82,58,82,57,79);
  facet(white,61,64,75,64,77,66,74,80,59,80,58,79);
  box(black,61,67,6,10);
  box(white,63,69,2,6);
  box(black,68,67,6,10);
  box(white,70,69,4,2);box(white,70,73,2,2);
  // Hood scoop, side mirror and metal straps.
  facet(ink,95,54,102,49,114,50,119,58,98,57);
  facet(iron,98,54,103,51,113,52,116,56);
  box(black,105,53,9,2);
  line(silver,102,51,111,52);
  line(glint,96,56,119,59);
  line(ink,81,57,86,51,2);box(ink,83,50,8,5);box(silver,85,51,5,2);
  box(white,85,51,3,1);
  // Large flared arches and inset liners bridge the chassis and tires.
  for(const x of [31,105]) {
    facet(ink,x-26,81,x-24,69,x-11,61,x+10,62,x+21,69,x+27,84,x+17,90,x-17,90);
    facet(shade,x-24,78,x-22,69,x-10,63,x+9,64,x+20,70,x+24,79,x+16,79,x+7,71,x-7,71,x-16,78);
    facet(base,x-23,77,x-22,69,x-10,63,x+9,64,x+20,70,x+21,73,x+7,68,x-9,68);
    line(bright,x-21,69,x-10,63,2);
    line(glint,x-11,63,x+7,64);
    box(white,x-10,63,7,1);
    line(bright,x+9,65,x+17,69);
    box(iron,x-14,71,3,2);box(silver,x-14,71,2,1);
    box(iron,x+13,71,3,2);box(silver,x+13,71,2,1);
  }
  // Brake lamp and chromed front crash bar.
  box(ink,6,64,8,6);box('#ff4131',7,65,5,4);box('#ffb572',7,65,4,1);
  box(ink,122,64,12,9);box(gold,124,66,8,5);box(white,125,66,7,3);
  facet(ink,126,76,138,76,139,84,129,90,123,88);
  facet(iron,127,77,136,77,137,82,130,86,126,85);
  line(silver,128,78,135,78,2);
  line(white,129,78,134,78);
  line(black,129,83,134,82);
  wheel(pen,31,bright);
  wheel(pen,105,bright);
}

export function vehicleDetail(id,paint=4) {
  if(id!=='frame-096' && id!==96) return null;
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=288;
  const ctx=canvas.getContext('2d');
  ctx.scale(2,2);
  body(tools(ctx),paintRamps[paint]||paintRamps[2]);
  ctx.resetTransform();
  return canvas;
}
