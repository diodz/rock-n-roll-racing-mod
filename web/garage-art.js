// Draw at six samples per native pixel, including on phones. Cache individual
// pieces, never a framebuffer or an unbounded set of player configurations.
const masters=new Map();
function stamp(c,id,x,y,w,h,paint) {
  let canvas=masters.get(id);
  if(!canvas){
    canvas=document.createElement('canvas');
    canvas.width=w*6;canvas.height=h*6;
    const g=canvas.getContext('2d');
    g.scale(6,6);
    paint(g);
    masters.set(id,canvas);
  }
  c.drawImage(canvas,x,y,w,h);
}

function box(c,ink,x,y,w,h){
  c.fillStyle=ink;c.fillRect(x,y,w,h);
}
function oval(c,ink,x,y,rx,ry=rx){
  c.beginPath();c.ellipse(x,y,rx,ry,0,0,Math.PI*2);c.fillStyle=ink;c.fill();
}
function polygon(c,ink,...p){
  c.beginPath();
  for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  c.closePath();c.fillStyle=ink;c.fill();
}
function line(c,ink,size,...p){
  c.beginPath();
  for(let i=0;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  c.strokeStyle=ink;c.lineWidth=size;c.stroke();
}
function ramp(c,x,y,w,h,inks){
  const g=c.createLinearGradient(x,y,x+w,y+h);
  inks.forEach((ink,i)=>g.addColorStop(i/(inks.length-1),ink));
  return g;
}
const steel=['#3a3846','#9192a4','#fcfdff','#b7b5bb','#555361','#302d3a','#7a7984'];
const ruby=['#67101c','#ea2e23','#ffb096','#fa4428','#bc0913','#64051a','#cd1827'];
const cobalt=['#101a46','#137de6','#91eaff','#258afa','#1831ab','#181249','#3748d1'];
const black='#060611';

function screw(c,x,y,r=1){
  oval(c,'#080911',x,y+.25,r+.25);
  oval(c,ramp(c,x,y-r,0,2*r,steel),x,y,r);
  line(c,'#2c2941',.4,x-r*.64,y+r*.56,x+r*.64,y-r*.56);
}
function bevel(c,ink,x,y,w,h,s){
  polygon(c,ink,x,y+s,x+s,y,x+w-s,y,x+w,y+s,x+w,y+h-s,x+w-s,y+h,x+s,y+h,x,y+h-s);
}

// Clip to runs of source pixels. Black glyph shadows, live highlights and
// all pixels of the globe keep their original priority under the label pass.
function runs(c,data,x,y,w,h,owns){
  c.beginPath();
  for(let j=y;j<y+h;j++){
    let first=-1;
    for(let i=x;i<=x+w;i++){
      if(i<x+w&&owns(data[256*j+i],i,j)){
        if(first<0)first=i;
      }else if(first>=0){
        c.rect(first,j,i-first,1);
        first=-1;
      }
    }
  }
  c.clip();
}
export function plate(c,data,x,y,w,h,globe){
  c.save();
  runs(c,data,x,y,w,h,(p,i,j)=>{
    const shade=p&255;
    if(!shade || shade>=224 || shade*0x10101!==(p&0xffffff))return false;
    if(globe && (i-128)**2+(j-76)**2<=32**2)return false;
    return true;
  });
  stamp(c,'plate'+w+'x'+h,x,y,w,h,g=>{
    const d=Math.min(6,h/4);
    box(g,black,0,0,w,h);
    bevel(g,ramp(g,0,0,0,h,['#f3eff0','#8b8d95','#575769','#23232f','#080811']),0,0,w,h,d);
    bevel(g,'#161522',1,1,w-2,h-2,d-.5);
    bevel(g,ramp(g,0,0,w*.2,h,['#5c5c66','#393a46','#272835','#494853','#292933']),1.5,1.5,w-3,h-3,d-.75);
    // Fine brushed grain and two restrained reflexes along the lip.
    for(let j=0;j<h*3-15;j++){
      const a=j*61%97/97,b=j*17%43/43;
      box(g,j&1?'#ffffff10':'#00000c24',6+(w-14)*a*.6,2.5+j/3,(w-14)*b*.4,1/6);
    }
    box(g,'#fff7e2',6,0,w/4,.5);box(g,'#ffffffbb',.25,6,.33,h/3);
    line(g,'#cbc5cd66',.5,w-7,h-1,w/2,h-1);
  });
  c.restore();
}

export function casing(c,mode,data){
  c.save();
  const banner=mode===10 && data.subarray(148*256,156*256).some(p=>(p&255)>200);
  const paint=[49,99,132,148,189];
  // The mottled paint has just five colors. Exclude areas where a driver,
  // vehicle, paint, clamp or button may legitimately share the same red.
  runs(c,data,0,0,256,224,(p,x,y)=>{
    if((p&0xffff00) || !paint.includes(p&255))return false;
    if(mode===24)return y>=104 && !(x>=15 && x<79 && y>=118 && y<182);
    if(mode===8 || mode===22)return true;
    if(mode===10){
      if(y>=7&&y<76&&(x>=8&&x<81||x>=179&&x<253))return false;
      if(y>=160&&y<184&&x>=16&&x<176)return false;
      return !(y>=140&&y<156&&x>=72&&x<184&&banner);
    }
    if(mode===4)return !(x>=24&&x<88&&y>=16&&y<80 || x>=16&&x<240&&y>=88&&y<208);
    return !(x>=16&&x<80&&y>=8&&y<72 || x>=16&&x<56&&y>=80&&y<216 ||
      x>=56&&x<248&&y>=88&&y<204 || x>=248&&y>=104&&y<174);
  });
  const claret=ramp(c,0,0,64,224,['#801019','#650714','#50040e','#820911','#590414']);
  box(c,claret,0,0,256,224);
  for(let i=-32;i<140;i++){
    line(c,'#18092122',.55,i*2,0,i*2-56,224);
  }
  for(const x of [1,250]){
    box(c,'#2b0410',x,4,5,216);box(c,'#a31b22',x,4,.5,216);
    box(c,'#6a0711',x+1,5,3,214);
    for(const y of [78,148,215])screw(c,x+2.5,y,1.25);
    for(const y of [25,95,173])for(let i=0;i<6;i++)
      line(c,'#310414',1,x+1,y+i*3+1.5,x+4,y+i*3);
  }
  for(const y of [1,220]){
    box(c,'#310616',6,y,244,3);box(c,'#aa1720',6,y,244,1.5);
    box(c,'#f0493c',12,y,28,.4);box(c,'#f0493c',186,y,41,.4);
  }
  c.restore();
}

// The garage glyphs are painted outlines. Their native 1px focus frames
// are not inside these stamps. All lettering follows the original sequence.
const letters={
  E:'M0 0H6V2H2V4H5.5V6H2V8H6V10H0Z',
  X:'M0 0H2.4L4 3 5.6 0H8L5.3 5 8 10H5.5L4 7 2.5 10H0L2.7 5Z',
  I:'M0 0H3V10H0Z',T:'M0 0H7V2H4.6V10H2.4V2H0Z',
  B:'M0 0H6L8 1.5V4L7 5 8 6V8.5L6 10H0ZM2.5 2V4H5L5.5 3.5V2.5L5 2ZM2.5 6V8H5L5.5 7.5V6.5L5 6Z',
  U:'M0 0H2.5V7L3.3 8H4.8L5.5 7V0H8V8L6 10H2L0 8Z',
  Y:'M0 0H2.6L4 3.8 5.4 0H8L5.3 6V10H2.7V6Z',
  F:'M0 0H7V2H2.5V4H6V6H2.5V10H0Z',L:'M0 0H2.5V8H6V10H0Z'
};
function enamel(c,word,green){
  const starts={EXIT:[0,7,16,20],BUY:[0,9.5,19],FLY:[0,8,15]}[word];
  const g=ramp(c,0,0,0,10,green?['#e5ff85','#74f642','#01a52f','#38e938']:['#ffe18b','#ff6731','#e00b0a','#ff3621']);
  for(const [i,ch] of Array.from(word).entries()){
    c.save();c.translate(starts[i],0);
    const path=new Path2D(letters[ch]);
    c.translate(.5,.75);c.fillStyle=green?'#03531e':'#720414';c.fill(path,'evenodd');
    c.translate(-.5,-.75);c.fillStyle=g;c.fill(path,'evenodd');
    c.restore();
  }
}
function sign(c,x,y,word,green=false){
  stamp(c,word+green,x+1,y+1,30,14,g=>{
    box(g,black,0,0,30,14);
    bevel(g,green?'#0a291d':'#2d0a1b',.5,.5,29,13,1);
    g.translate(1.25,1.5);enamel(g,word,green);
  });
}

// Utility sprites use the shop's label order (not the editor's price IDs).
const sockets=[0,4,8,12,64,68,72,76,255,254,253];
function barrel(c,x,y,w,h,inks=steel){
  box(c,ramp(c,x,y,0,h,inks),x,y,w,h);
  oval(c,'#151525',x,y+h/2,h*.37,h/2);
  oval(c,ramp(c,x,y,0,h,inks),x,y+h/2,h*.33,h*.44);
  oval(c,black,x,y+h/2,h*.23,h*.33);
}

function gear(c,id){
  // Coordinates span 28 × 22. Reuse the same equipment on the smaller
  // garage rack so a custom kit always follows its actual slot.
  const metal=ramp(c,0,1,0,20,steel);
  if(id===0 || id===5){
    const mine=id===0,ink=mine?ruby:cobalt;
    c.translate(14,11);
    for(let i=0;i<8;i++){
      c.rotate(Math.PI/4);
      if(mine || !(i&1)){
        polygon(c,'#6a697a',-2,-7,.2,-11,2,-7);
        polygon(c,'#fffaff',-2,-7,.2,-11,0,-6);
      }
    }
    oval(c,ramp(c,-5,-6,10,12,ink),0,0,9,7.5);
    oval(c,ramp(c,0,-5,0,5,ink),0,-2,6,4);
    oval(c,black,0,-2,4,2);
    oval(c,mine?'#ff3725':'#57ddff',0,-2.5,2,1);
    if(!mine){
      polygon(c,metal,-2,3,0,-6,2,3,0,9);
      polygon(c,'#fff',-2,3,0,-6,0,2);
    }
  }else if(id===1 || id===2 || id===3){
    c.translate(14,11);c.rotate(-.53);c.scale(.86,.86);
    for(const y of id===1?[0]:[-4,4]){
      const r=id===1?6:3.6;
      if(id!==1)polygon(c,id===2?'#172ab3':'#249513',1,y,9,y-r-2.5,10,y+r+2.5);
      barrel(c,-8,y-r,17,r*2);
      box(c,ramp(c,1,y-r,0,r*2,id===3?steel:cobalt),2,y-r,4,2*r);
      if(id===2){
        polygon(c,ramp(c,0,y-r,0,r*2,ruby),-14,y,-7,y-r+1,-7,y+r-1);
        line(c,'#ffdbbc',.6,-12,y,-8,y-1);
      }else{
        oval(c,id===3?'#12d91e':'#e60018',-8,y,r*.36,r*.54);
        oval(c,id===3?'#b0ff3b':'#ffbf77',-8.35,y-.7,r*.25,r*.3);
      }
    }
  }else if(id===4){
    line(c,'#1243e4',2,9,6,4,6,2,9,2,13,5,15,21,15,26,12,26,7,21,6);
    for(const x of [3,22])box(c,metal,x,4,3,11);
    box(c,ramp(c,6,0,16,0,steel),6,5,16,12);
    oval(c,metal,14,16,8,3);
    oval(c,'#b7c4cd',14,5,8,3);oval(c,'#282830',14,4.5,6,2);
    for(const y of [8,14])box(c,metal,5,y,18,1.5);
    line(c,'#d0e4ff',1,9,7,9,14);
    oval(c,'#181828',14,11,1.6,2.2);
  }else if(id===6){
    for(const d of [-1,1]){
      c.save();c.translate(14,0);c.scale(d,1);
      polygon(c,ramp(c,6,6,5,9,['#ffb6ff','#e236c9','#641985']),6,6,13,15,5,16);
      c.restore();
    }
    for(const x of [10,18]){
      polygon(c,'#f45516',x-3,16,x+3,16,x,22);
      polygon(c,'#fff59b',x-2,16,x+2,16,x,20);
    }
    box(c,ramp(c,6,0,16,0,cobalt),6,5,16,12);
    oval(c,'#1695fd',14,5,8,4);oval(c,'#0a1557',14,5,6,2.6);
    box(c,'#67e4ff',9,8,1,6);box(c,metal,5,15,18,2);
    polygon(c,'#bc28b8',13,9,15,10,15,17,13,16);
  }else if(id===7){
    c.save();line(c,'#4269eb',1.3,11,6,16,1,24,1,27,9,26,16,23,18);
    c.translate(13,11);c.rotate(-.78);c.scale(.86,.86);
    for(const y of [-5,4]){
      oval(c,'#788092',8,y,3,3.8);barrel(c,-8,y-4,16,8);
      oval(c,'#776b67',-8,y,1,2);
      box(c,'#153580',3,y-4,2,8);box(c,'#4fb6ff',3,y-2.7,2,2);
    }
    c.restore();
    oval(c,metal,23,18,3.3);oval(c,'#fff',23,18,2.1);line(c,'#ce0308',.7,23,18,24,16.5);
  }else if(id===8){
    box(c,ramp(c,0,16,0,6,['#744409','#ffe958','#a76b09']),18,16,9,5);
    for(let i=19;i<27;i+=2)box(c,'#16101d',i,17,.5,4);
    bevel(c,metal,15,2,12,16,2);
    for(const y of [5,10,15])barrel(c,5,y-1.8,15,3.6);
    for(const x of [6,15,21])box(c,metal,x,3,2.5,14);
    box(c,'#e02319',21,6,5,2);
    oval(c,metal,5,10,5,7);oval(c,'#272637',5,10,4,5.8);
    for(const [x,y] of [[5,7],[3,12],[7,12]]){oval(c,'#d7e0eb',x,y,1.6,2);oval(c,black,x,y,1.2,1.6);}
  }else if(id===9){
    line(c,'#aa9896',1,12,10,13,4,17,1,21,4);
    for(const x of [2,8,14]){
      const y=x===8?5:7;
      box(c,ramp(c,x,y,6,0,ruby),x,y,6,14);
      oval(c,'#ff6844',x+3,y,3,1.2);
    }
    box(c,metal,1,12,20,3);
    polygon(c,'#ff8713',21,4,23,0,24,4,28,3,25,6,27,10,23,8,20,11,21,7,17,6);
    oval(c,'#fff58a',23,5,2);
  }else if(id===10){
    line(c,'#ba7233',2,16,8,22,2,26,4,26,15,22,19);
    line(c,'#ffe183',.6,16,7,22,1,26,3,26,15);
    line(c,'#646778',4,15,7,10,16,6,18,2,15,2,10);
    line(c,'#e1ebf6',1.3,14,7,9,16,5,17,2,15,2,10);
    polygon(c,metal,0,12,3,5,7,13);
    oval(c,metal,16,6,5);oval(c,black,16,6,2.1);
    box(c,'#fa7537',8,10,6,2);
  }
}

function hardware(c,row,level){
  const paint=level===3?cobalt:steel;
  if(row===0){
    // Block, air cleaner, then a progressively larger blower.
    bevel(c,ramp(c,0,8,20,12,steel),3,8,22,13,2);
    for(const x of [4,19])for(let i=0;i<3;i++)barrel(c,x,11+3*i,5,2.6);
    for(const x of [11,16])screw(c,x,15,2.2);
    if(level<2){
      const rim=level===1?ruby:steel;
      box(c,ramp(c,3,0,22,0,rim),3,4,22,5);
      for(let i=4;i<25;i+=1.3)box(c,'#171726aa',i,5,.7,4);
      oval(c,ramp(c,0,1,0,8,rim),14,5,11,4.5);
      oval(c,'#262431',14,5,7,2.5);screw(c,14,5,1.6);
    }else{
      bevel(c,ramp(c,0,0,0,10,paint),3,1,23,9,2);
      for(let i=0;i<3;i++)barrel(c,7+6*i,4,3,6);
      line(c,level===2?'#ff291d':'#157ada',1,21,11,24,11,26,14,26,19);
    }
  }else if(row===1){
    c.translate(14,11);c.rotate(-.22);
    const tire=ramp(c,0,-10,0,20,['#13161c','#454654','#16151c','#060717','#282834']);
    oval(c,tire,-6,0,5,10);box(c,tire,-6,-10,12,20);
    for(let j=-9;j<=9;j+=level===1?3:4){
      const color=level===3?'#1260f4':'#666a72';
      if(!level)continue;
      if(level===1)for(let x=-7;x<6;x+=3)box(c,color,x,j,1.8,1.4);
      else line(c,color,1.6,-8,j-1,-2,j+1,5,j-1);
    }
    if(!level)for(let x=-6;x<6;x+=3)line(c,'#5a5d67',.6,x,-10,x-2,-4,x-2,4,x,10);
    oval(c,'#10111b',6,0,6.2,10);oval(c,ramp(c,3,-8,6,16,steel),6,0,4.3,8);
    oval(c,'#373540',6,0,3,6);screw(c,6,0,1.75);
    for(const y of [-4,4])oval(c,'#111',6,y,.8,1);
  }else if(row===2){
    const n=level===1||level===2?3:1;
    for(let j=0;j<n;j++){
      const x=1+j*26/n,w=25/n;
      polygon(c,ramp(c,x,7,w,8,paint),x,4,x+w,9,x+w,21,x+w*.72,21,x+w*.54,17,x,15);
      polygon(c,ramp(c,x,0,0,9,paint),x,4,x+2,1,x+w+1,6,x+w,9);
      line(c,'#e7edff',.75,x,4,x+w,9);
      if(level===2){
        oval(c,'#343342',x+w/2,12,3,3);
        polygon(c,'#cdd5e7',x+1,12,x+3.5,4,x+6.5,12);
        polygon(c,'#ffffff',x+1,12,x+3.5,4,x+3,12);
      }else for(let i=2;i<w;i+=4)screw(c,x+i,7+5*i/w,.75);
    }
  }else{
    c.translate(14,11);c.rotate(-.83);
    if(level===2)c.scale(.85,.85);
    for(const x of level===2?[-5,5]:[0]){
      for(const y of [-12,12])screw(c,x,y,2);
      box(c,ramp(c,x-2,0,4,0,steel),x-2,-11,4,22);
      box(c,ramp(c,x-3,0,6,0,paint),x-3,-10,6,10);
      for(let j=0;j<5;j++)line(c,ramp(c,x-4,0,8,0,level===3?cobalt:level?ruby:steel),1.6,x-4,-8+j*2,x+4,-10+j*2);
      for(const y of [-11,1])box(c,'#161222',x-4,y,8,1);
    }
  }
}

function parts(c,s,model,pack){
  const x=[17,18,17,18,18,18][model],y=[89,89,89,90,89,90][model];
  if(x)sign(c,x,y,'EXIT');
  for(let slot=0;slot<7;slot++){
    const p=56+4*slot,x=s[p],y=s[p+1],tile=s[p+2];
    if(x<16||x>208||y<88||y>176)continue;
    const level=(tile>>2)&3,id=sockets.indexOf(tile);
    if(slot>=4 && id===-1)continue;
    const label=slot<4?[0x23,0x2b,0x27,0x2f][slot]+level:0x34+id;
    if(pack?.entry?.('part-'+label.toString(16)))continue;
    // The 1px cursor and all lower charge/upgrade ticks are native.
    if(slot<4)box(c,black,x+14,y+25,17,6);
    stamp(c,'part'+label,x+1,y+1,30,24,g=>{
      box(g,black,0,0,30,24);
      bevel(g,ramp(g,0,0,0,24,['#8a8793','#242536','#090813']),.5,.5,29,23,3);
      bevel(g,ramp(g,0,0,9,24,['#343546','#10101a','#060611']),1,1,28,22,2.5);
      g.translate(1,1);
      if(slot<4)hardware(g,slot,level);
      else gear(g,id);
    });
  }
}

function consoleIcon(c,i){
  stamp(c,'console'+i,17+32*i,162,30,20,g=>{
    box(g,black,0,0,30,20);
    bevel(g,ramp(g,0,0,0,20,['#434351','#1d1e26','#0a0911']),.5,.5,29,19,2);
    if(i===0){
      box(g,'#3971bc',1,1,28,7);box(g,'#178015',1,8,28,11);
      polygon(g,'#37313c',14,8,20,8,27,19,3,19);
      line(g,'#fffae2',1,2,19,14,8,20,8,27,19);
      bevel(g,'#0f0d19',5,0,9,20,1);
      for(let n=0;n<3;n++){
        const y=n*6+4;
        oval(g,['#fa1610','#ffc71a','#57dc1e'][n],9,y,2.4);
        oval(g,'#fff8cf',8.5,y-.7,.8);
      }
    }else if(i===1){
      for(let j=0;j<3;j++){
        line(g,'#a6a3ae',.7,16,4+j*6,26,4+j*6);
        screw(g,23-j*3,4+j*6,1.4);
      }
      g.translate(-1,0);g.scale(.83,.86);hardware(g,3,1);
    }else if(i===2){
      oval(g,'#545563',6,14,5.5);oval(g,'#d31e14',25,8,4);
      line(g,'#f2efea',3,25,8,19,3,12,3,7,7,7,11);
      polygon(g,'#fffaf6',1,10,13,10,7,17);
      line(g,'#a5a5b4',.7,2,11,7,17,12,11);
    }else if(i===3){
      // Side profile of the dealership coupe and roof-mounted lamp.
      polygon(g,'#890716',1,10,10,8,14,3,23,3,26,7,29,8,28,14,1,15);
      polygon(g,'#fa3014',1,10,10,8,25,7,29,8,26,11,2,12);
      polygon(g,'#b4e8fc',11,8,15,4,22,4,24,7);
      polygon(g,'#22192f',14,8,17,4,22,4,24,7);
      line(g,'#e63221',1,19,3,19,8);
      for(const x of [7,23]){
        oval(g,'#090813',x,14,4.8);screw(g,x,14,2.4);
      }
      box(g,'#ffedde',1,10,2,2);box(g,'#f6a93c',18,1,2,2);
    }else{
      g.transform(1,0,-.38,1.5,6,2);enamel(g,'FLY');
    }
  });
}
export function dish(c,x,y){
  stamp(c,'pearl',x,y,57,58,g=>{
    // Glossy black circular car display, with a chromed retaining ring.
    oval(g,ramp(g,0,0,9,58,steel),28.5,29,28.5);
    oval(g,'#0d0e1c',28.5,29,27.5);
    oval(g,ramp(g,28,1,4,50,['#85858e','#3c3c49','#282a36','#090914']),28.5,28,26.5);
    oval(g,'#080810',28.5,39,21,6);
    line(g,'#d0d7ea',1.8,6,19,10,13,16,8,20,6);
    line(g,'#fff',1,9,15,16,8);
    line(g,'#a9abb8',1.3,5,21,4,25);
    line(g,'#6a6c83',.67,40,50,44,48,48,44);
  });
}
function garage(c,data,s){
  plate(c,data,85,5,86,142,true);
  plate(c,data,16,192,160,24);
  for(const x of [16,184])dish(c,x,83);
  for(let i=0;i<5;i++){
    // Remove protruding tips of the old icons. Match each player's
    // live focus color on interrupted sections of the top and bottom lip.
    const x=16+32*i;
    const rgb=data[161*256+x];
    const ink='rgb('+(rgb&255)+','+(rgb>>8&255)+','+(rgb>>16&255)+')';
    box(c,black,x,160,32,1);box(c,black,x+31,161,1,22);
    for(const y of [161,182])box(c,ink,x,y,31,1);
    box(c,ink,x,162,1,20);box(c,ink,x+30,162,1,20);
    consoleIcon(c,i);
  }
  // Clip to the equipment boxes. Retain the exact C gauge crops and any
  // overlaid PLAYER banner instead of estimating charges from the icon.
  c.save();
  c.beginPath();c.rect(184,153,64,63);
  for(let i=0;i<3;i++){
    c.rect(190,156+20*i,16,16);
    c.rect(212,160+20*i,30,8);
  }
  c.clip('evenodd');
  stamp(c,'rack',184,153,64,63,g=>{
    bevel(g,ramp(g,0,0,0,63,['#c3bcc5','#525368','#1a1927']),0,0,64,63,3);
    bevel(g,ramp(g,0,0,0,63,['#4a4b5d','#242435','#363540']),1,1,62,61,2);
    for(let j=0;j<3;j++){
      const y=20*j;
      for(const [x,w,h] of [[5,18,18],[27,32,10]]){
        const top=y+11-h/2;
        box(g,'#9d9ca7',x,top,w,h);
        box(g,'#0a0a12',x,top,w-.5,h-.5);
      }
      for(let n=0;n<8;n++)box(g,'#9897a7',29+n*4,y+17,.5,1);
      for(const x of [2.75,61])screw(g,x,10+y,.9);
    }
  });
  c.restore();
  for(let i=0;i<3;i++){
    const p=16+4*i,tile=s[p+2],id=tile>=253?sockets.indexOf(tile):(tile-32)/2;
    if(!Number.isInteger(id)||id<0||id>10||s[p]!==190||s[p+1]!==156+20*i)continue;
    stamp(c,'rack'+id,190,156+20*i,16,16,g=>{
      box(g,black,0,0,16,16);
      g.translate(.25,1.75);g.scale(.55,.55);gear(g,id);
    });
  }
}

function turntable(c,x,w){
  stamp(c,'bay'+w,x,125,w,73,g=>{
    const a=w/2;
    box(g,'#02020b',0,0,w,73);
    const light=ramp(g,0,0,w,0,['#060b35','#17297a','#0d1a54','#153094','#0a1244']);
    const contour=[1,10,6,6,13,4,w-13,4,w-6,6,w-1,10,w-1,59,1,59];
    polygon(g,light,...contour);
    g.save();g.clip();
    for(let i=0;i<5;i++)
      polygon(g,'#3752c320',i*13,4,i*13+7,4,i*13-5,56,i*13-12,56);
    for(let i=0;i<4;i++)line(g,'#06092739',.5,0,14+i*10,a,11+i*10,w,14+i*10);
    g.restore();
    line(g,'#3252cc',.65,...contour.slice(0,12));
    line(g,'#7a8aff',.5,6,6,13,4,w-16,4);
    for(const d of [-1,1]){
      const edge=a+d*(a-2);
      box(g,'#14236b',edge,13,.6,34);box(g,'#2e47bc',edge,17,.6,10);
    }
    // Red drum, polished metal strata, inset lamp track and contact shadow.
    const metal=ramp(g,0,0,w,0,['#170819','#653345','#332034','#19091a','#752835','#160713']);
    oval(g,'#130815',a,63,a-3,9.5);
    oval(g,metal,a,61,a-2,9.5);
    oval(g,'#ff3021',a,59,a-1.5,9.5);
    oval(g,ramp(g,0,0,w,0,['#5b0009','#cd0b12','#6e020e','#a0121b','#3a050d']),a,58,a-1.5,9.5);
    oval(g,'#fc5035',a,55,a-1,9.5);
    oval(g,ramp(g,0,46,0,18,['#781122','#ad0714','#ea120b']),a,54.5,a-1,9.5);
    oval(g,'#710715',a,54.5,a-3.5,8);
    oval(g,'#ca121f',a,54.5,a-4.3,7.6);
    oval(g,'#6a0012',a,54,a-7,5.5);
    for(let j=-3;j<=3;j++){
      const angle=j*.4;
      oval(g,'#ff9767',a+(a-2)*Math.sin(angle),58+8.25*Math.cos(angle),.5,.35);
    }
  });
}

function swatches(c,data){
  if(data[123*256+18]===0xff520000){
    const paints=[['#727584','#1a1823'],['#557eff','#1915bd'],['#ff6245','#b10a10'],
      ['#68eb4a','#098410'],['#fff476','#d49500']];
    for(let i=0;i<5;i++)stamp(c,'brush'+i,21,129+i*16,29,13,g=>{
      const [light,body]=paints[i];
      const paint=ramp(g,0,0,0,9,[light,body,body]);
      box(g,'#04042c',0,0,29,13);
      polygon(g,paint,1,0,14,0,21,1,29,4,29,12,20,9,12,8,1,8);
      line(g,'#ffffff9f',.6,10,1,14,1,19,2);
      line(g,'#ffffff7c',.45,21,2.5,23,3.25);
      for(let j=0;j<9;j++)box(g,j%3?'#302131':'#10101d',j,2+j%2,1,6);
      box(g,paint,0,0,9,3);box(g,ramp(g,0,6,0,4,steel),0,6,9,4);
      box(g,ramp(g,3,0,3,0,steel),3,10,3,3);
    });
    return;
  }
  // New paint strips have flexible height and a pointer to the *current*
  // paint. Add the reflection only on the enamel, away from both cursors.
  c.save();runs(c,data,29,125,21,86,p=>(p&0xffffff)!==0 && p!==0xff00f7ff);
  for(let y=125;y<211;){
    if(!(data[y*256+40]&0xffffff)){y++;continue;}
    const top=y;
    while(y<211 && (data[y*256+40]&0xffffff))y++;
    polygon(c,'#ffffff24',34,top,40,top,35,y-1,29,y-1);
  }
  c.restore();
}
function dealer(c,data,s,art){
  sign(c,20,87,'EXIT',true);
  sign(c,20,104,'BUY');
  swatches(c,data);
  // Two stationary bays disambiguate the layout even during travel.
  const four=s[8]===48||s[12]===96||s[16]===144;
  const width=four?48:56,x=four?56:68;
  c.save();
  // Under each moving car the native foreground mask takes priority.
  // Between cars, the blue backdrop and the black stage are free.
  const cars=art.filter(a=>a.under);
  runs(c,data,x,125,width*(four?4:3),73,(p,i,j)=>{
    if(j>=174)return true;
    for(const car of cars)if(i>=car.x&&i<car.x+48&&j>=car.y&&j<car.y+48)
      return !!car.under[(j-car.y)*48+i-car.x];
    return (p&0xffff)===0;
  });
  for(let n=0;n<(four?4:3);n++)turntable(c,x+n*width,width);
  c.restore();
  // Clear the lower arc left by the original, deeper podium but keep
  // the exact white triangle below the selected Family car.
  c.save();
  runs(c,data,x,198,width*(four?4:3),6,p=>!(p&0xff00));
  box(c,'#02020b',x,198,width*(four?4:3),6);
  c.restore();
  // Trolley travels with the actual rail glint. If the glint is off
  // screen (or in a fade), retain the complete native assembly.
  for(let x=64;x<=250;x++)if(data[89*256+x+5]===0xffffcece){
    c.save();
    c.beginPath();
    if(x>64)c.rect(64,88,x-64,8);
    if(x+28<240)c.rect(x+28,88,240-(x+28),8);
    c.clip();
    stamp(c,'rail',64,88,176,8,g=>{
      box(g,'#110e19',0,0,176,8);
      box(g,ramp(g,0,0,0,3,steel),1,0,174,3);
      box(g,ramp(g,0,4,0,4,steel),0,4,176,4);
      for(let j=4;j<176;j+=8)box(g,'#241e32',j,2.5,3,2);
      for(let j=6;j<176;j+=24)screw(g,j,5.5,.75);
    });
    c.restore();
    stamp(c,'trolley',x+4,89,20,12,g=>{
      bevel(g,ramp(g,0,0,0,12,['#dcd7fd','#9993be','#776e9d','#514879']),0,0,20,12,1.5);
      bevel(g,'#39364d',2,2,16,7,1);
      for(let j=0;j<3;j++)polygon(g,'#f7ac36',3+j*4,8,5+j*4,3,7+j*4,3,5+j*4,8);
      screw(g,15,5.5,1.8);
      box(g,'#b9b7d0',3,10,13,.4);
    });
    break;
  }
}

export function drawGarage(c,scene,scale,pack,frame){
  const data=frame?.menuPixels,s=scene?.sprites,mode=scene?.mode;
  if(![4,6,10].includes(mode)||!data||data.length!==256*224||s?.length!==84 ||
      scene.background&&pack?.entry?.(scene.background))return false;
  // The original source owns transition frames. Never flash a full-light
  // overlay as the shop fades through black or another menu.
  if(scene.brightness!==15 || !(data[0]&255))return false;
  c.save();
  c.scale(scale,scale);
  c.imageSmoothingEnabled=scale<6;
  casing(c,mode,data);
  if(mode===10)garage(c,data,s);
  else{
    plate(c,data,101,13,142,62);
    if(mode===4)parts(c,s,scene.model,pack);
    else dealer(c,data,s,scene.art);
  }
  c.restore();
  return true;
}
