import {paths} from './hd-labels.js';

// All timing, including the lamps, comes from the game frame. A restored
// checkpoint can display any part of the spin without replaying the art.
const tau=2*Math.PI, ink='#060819', ivory='#fffef1', gold='#ffda49';
const paint=['#60e1ff','#ffcd48','#f09eff','#94ef65'];
const chrome=['#fffde9','#bacde2','#5b6689','#24253e','#8499b6','#e1f7fa'];
const brass=['#ffffc2','#ffda53','#fb8314','#ab400a','#ffb321'];
// Indices match RNR_PRIZE_* in rnr_prizes.h.
const awards=[
  ['#08ab75','#014254','$75K','$75,000'],
  ['#fc4758','#770f49','',''],
  ['#9663ff','#3d1982','MAX KIT','MAX GUNS + JETS'],
  ['#ff8b1a','#981e29','3 NITRO','3 NITRO BOOSTS'],
  ['#16bdff','#0b3091','ARMOR','MAX ARMOR'],
  ['#069ccc','#123988','$35K','$35,000'],
  ['#c450f2','#6b1365','$50K','$50,000']
];

function prizeName(s,id,short=false){
  if(id===1)return short?'P'+s.leader+' CASH':'STEAL P'+s.leader+"'S CASH";
  if(id===2 && s.guns!==s.jets)return (short?'':'MAX ')+(s.guns?'GUNS':'JETS');
  return awards[id][short?2:3];
}

function ramp(c,y,h,colors){
  const g=c.createLinearGradient(0,y,0,y+h);
  colors.forEach((color,i)=>g.addColorStop(i/(colors.length-1),color));
  return g;
}
function box(c,fill,x,y,w,h){
  c.fillStyle=fill;c.fillRect(x,y,w,h);
}
function finish(c,fill,edge,size){
  if(fill){c.fillStyle=fill;c.fill();}
  if(edge){c.strokeStyle=edge;c.lineWidth=size;c.stroke();}
}
function disc(c,fill,x,y,r,edge,size=1){
  c.beginPath();c.arc(x,y,r,0,tau);finish(c,fill,edge,size);
}
function poly(c,fill,points,edge,size=1){
  c.beginPath();
  for(let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
  c.closePath();finish(c,fill,edge,size);
}

// Use the same unhinted letter outlines as the title. Keep the outlines
// together so the keyline never covers the next letter.
const glyphs=new Map();
const advance=ch=>ch==='I'||ch===' '||ch===','?8:15;
function label(c,value,x,y,h,fill=ivory,max=240,slant=0){
  const w=[...value].reduce((n,ch)=>n+advance(ch),-3);
  const scale=Math.min(max/w,h/16);
  c.save();
  c.translate(x-w*scale/2-slant*h/2,y);
  c.transform(scale,0,-slant*h/16,h/16,slant*h,0);
  c.strokeStyle=ink;c.lineWidth=3;c.fillStyle=fill;
  for(const outline of [true,false]){
    c.save();
    for(const ch of value){
      if(paths[ch]){
        if(!glyphs.has(ch))glyphs.set(ch,new Path2D(paths[ch]));
        const p=glyphs.get(ch);
        if(outline)c.stroke(p);
        else c.fill(p,'evenodd');
      }
      c.translate(advance(ch),0);
    }
    c.restore();
  }
  c.restore();
}

function banknotes(c){
  c.rotate(-.22);
  for(let i=4;i>=0;i-=2){
    box(c,ink,-11,-8+i,22,12);
    box(c,i?'#27985e':'#b4ff8e',-10,-7+i,20,10);
  }
  box(c,'#17a65a',-9,-6,18,8);
  for(const x of [-7,7])disc(c,'#b2ff90',x,-2,1.5);
  disc(c,'#135b48',0,-2,5);
  label(c,'$',0,-5.5,7,'#fbff91');
  for(let y=6;y>=2;y-=2){
    box(c,ink,3,y-1,10,4);
    box(c,'#ff9a12',4,y,8,2);
    box(c,'#fff28b',4,y,8,1);
  }
}

function emblem(c,id){
  c.save();
  c.scale(.87,.87);
  const metal=ramp(c,-9,18,chrome);
  if(id===1){
    // Black racing visor over narrowed eyes.
    poly(c,ink,[-12,-6,-6,-7,0,-4,6,-7,12,-6,10,4,5,7,0,4,-5,7,-10,4],'#ffd1ac',1.3);
    for(const d of [-1,1]){
      c.save();c.scale(d,1);
      poly(c,'#656385',[1,-3,6,-6,11,-5,7,-4]);
      poly(c,ivory,[1,1,9,-2,7,2,4,3]);
      disc(c,'#ff451b',5,1,1.4);
      c.restore();
    }
  }else if(id===2){
    c.rotate(.63);
    for(const d of [-5,5]){
      c.save();c.translate(d,0);
      poly(c,'#ff571e',[-3,3,0,12,3,3]);
      poly(c,gold,[-2,4,0,9,2,4]);
      poly(c,metal,[-4,5,-3,-5,0,-10,3,-5,4,5],ink,1.4);
      poly(c,'#ff544e',[-3,-4,0,-10,3,-4],ink);
      box(c,'#fff',-2,-3,1,6);
      box(c,'#28345e',-3,2,6,2);
      c.restore();
    }
  }else if(id===3){
    c.rotate(.24);
    box(c,ink,-4,-11,8,5);box(c,metal,-3,-10,6,4);
    poly(c,'#085fe3',[-6,-4,-3,-7,3,-7,6,-4,6,8,4,10,-4,10,-6,8],ink,1.5);
    box(c,'#4bceff',-5,-4,2,10);
    box(c,'#adcaff',-5,7,10,1);
    poly(c,'#fff67e',[1,-6,-4,1,0,1,-2,7,5,-1,1,-1],ink,.8);
  }else if(id===4){
    poly(c,metal,[0,-10,10,-7,9,3,5,8,0,11,-5,8,-9,3,-10,-7],ink,1.5);
    poly(c,'#2554af',[0,-7,7,-5,6,2,0,8,-6,2,-7,-5],ink);
    poly(c,'#7cf5ff',[0,-6,0,7,-5,2,-6,-4]);
    poly(c,gold,[0,-4,4,0,2,2,0,0,-2,2,-4,0],ink,.8);
  }else banknotes(c);
  c.restore();
}

function cabinet(c,t,won,steady){
  box(c,ramp(c,0,224,['#050417','#100e36','#293265','#131637','#050417']),0,0,256,224);
  const speed=won?2:1;
  for(const side of [-1,1]){
    c.save();c.translate(side===1?0:256,0);c.scale(side,1);
    // Raised checkered wings behind the wheel, with running amber lamps.
    for(let i=0;i<14;i++){
      const x=(i*29+speed*t*.4)%128;
      box(c,i%2?'#5672bd88':'#9cb8ff66',x,33+i*11,i%3?10:32,.6);
    }
    c.save();c.transform(1,.34,-.23,1,-3,49);
    for(let i=0;i<11;i++)for(let j=0;j<4;j++){
      box(c,(i+j)%2?'#9fb4ef54':'#090d2588',10*i,10*j,10,10);
    }
    c.restore();
    poly(c,ink,[0,88,76,107,76,151,0,128],'#6d78a3',1.5);
    poly(c,'#253157',[0,92,76,110,76,144,0,124]);
    for(let i=0;i<3;i++){
      const x=7+13*i,y=96+3*i,lit=won||steady||Math.floor(t/10)%3===i;
      poly(c,lit?ramp(c,y,24,brass):'#576798',[x,y,x+7,y+2,x+14,y+15,x+7,y+26,x,y+24,x+7,y+13],ink);
    }
    c.restore();
  }
  box(c,'#0b0d24',0,0,256,25);
  box(c,'#556691',0,24,256,1);
  for(const side of [-1,1])for(let i=0;i<3;i++){
    const x=128+side*(94+8*i);
    poly(c,i===0?gold:i===1?'#ff783a':'#dc2c4d',[x,6,x+5,6,x+1,18,x-4,18]);
  }
  label(c,'COMEBACK SPIN',128,5,15,ramp(c,5,15,['#fff','#ffe573','#ff9a16']),167,.2);
}

function celebrate(c,t){
  // Mirrored bursts fall behind the wheel. Fixed paths let both peers
  // display the same celebration from the first frame after a rollback.
  for(const side of [-1,1]){
    for(let i=0;i<30;i++){
      const age=t-i%5*6;
      if(age<0)continue;
      const x=side*(60+age*((i*31%47)/47-.35));
      const y=171-age*(3+i*41%19/7)+age*age*.037;
      if(y<29 || y>186)continue;
      c.save();c.translate(128+x,y);c.rotate(i+t*.14);
      box(c,[gold,ivory,'#ff713d','#88eeff'][i%4],-1,-2,2*Math.cos(age*.2),4);
      c.restore();
    }
  }
}

function wheel(c,s,angle,steady){
  const n=s.prizes.length,arc=tau/n,won=s.phase===3,t=steady?0:s.frame;
  const x=128,y=107;
  c.save();c.translate(x,y);
  // Native pixels are wider than tall on the 4:3 game screen.
  c.scale(6/7,1);
  disc(c,ink,0,2,82);
  disc(c,ramp(c,-81,162,chrome),0,0,81);
  disc(c,'#131631',0,0,78,ink,1.4);
  for(let i=0;i<36;i++){
    const a=i*tau/36,lit=(i-Math.floor(t/8))%3===0;
    const lx=74*Math.cos(a),ly=74*Math.sin(a);
    disc(c,lit?'#fff4aa':won?'#ffaf21':'#955325',lx,ly,2,lit?'#ffaf23':'#4f2e27');
  }
  disc(c,ramp(c,-70,140,brass),0,0,70);
  const glow=.17+.12*Math.cos(t*.18);
  for(let i=0;i<n;i++){
    const [light,shade]=awards[s.prizes[i]];
    const a=angle+i*arc-tau/4;
    c.save();c.rotate(a);
    const enamel=c.createLinearGradient(17,0,68,0);
    enamel.addColorStop(0,shade);enamel.addColorStop(1,light);
    c.beginPath();c.moveTo(0,0);c.arc(0,0,68,-arc/2,arc/2);c.closePath();
    finish(c,enamel,ink,1.6);
    if(won){
      c.fillStyle=i===s.winner?'rgba(255,245,154,'+glow+')':'#02042177';c.fill();
    }
    c.beginPath();c.arc(0,0,65,-arc/2+.04,arc/2-.04);
    finish(c,null,won&&i===s.winner?ivory:'#ffffff52',1.6);
    c.restore();
  }
  c.restore();
  // Keep all symbols upright, even while the drum rotates underneath.
  for(let i=0;i<n;i++){
    const id=s.prizes[i],a=angle+i*arc;
    const dy=Math.cos(a);
    c.save();c.translate(x+37*Math.sin(a),y-43*dy);
    if(won && i!==s.winner)c.globalAlpha=.62;
    c.translate(0,-6);emblem(c,id);
    label(c,prizeName(s,id,true),0,12,8,ivory,dy<-.3?31:34);
    c.restore();
  }
  c.save();c.translate(x,y);c.scale(6/7,1);
  disc(c,ink,0,0,18);
  disc(c,ramp(c,-17,34,chrome),0,0,17);
  disc(c,'#10132d',0,0,14,ink);
  for(const p of [-11,11])disc(c,'#bec4d1',0,p,1);
  c.restore();
  label(c,'P'+s.player,x,y-5.5,11,paint[s.player-1],19,.13);
  poly(c,ramp(c,23,21,brass),[118,24,138,24,128,44],ink,2);
  poly(c,ivory,[120,25,135,25,123,27,128,40]);
  disc(c,ink,x,29,3);disc(c,ivory,x,29,1.5);
}

function button(c,x,y,r){
  disc(c,'#ed3146',x,y,r,'#ffcfaa');
  label(c,'B',x,y-r/2,r);
}

function readout(c,s,angle,reducedMotion){
  const {frame,phase,player,leader,winner,prizes}=s;
  const seat='P'+player,accent=paint[player-1];
  const won=phase===3,rolling=phase===2;
  box(c,'#050818',0,190,256,34);
  box(c,won?gold:'#6579ab',0,190,256,1);
  if(won){
    const id=prizes[winner];
    let title=seat+' WINS '+prizeName(s,id);
    if(id===1)title=seat+' STEALS $'+s.cash.toLocaleString('en-US')+' FROM P'+leader;
    if(id===3&&s.nitroButton)title+=' ON '+s.nitroButton;
    label(c,title,128,194,12,gold,240,.14);
    if(frame>=45){
      button(c,93,214,6);
      label(c,'CONTINUE',136,210,8);
    }
    box(c,gold,0,222,256*(1-frame/150),2);
  }else if(rolling){
    // Only read out the pointer once sectors pass slowly enough to read.
    const n=prizes.length,i=(n-Math.round(angle*n/tau)%n)%n;
    const text=reducedMotion||frame<100?seat+' IS SPINNING':prizeName(s,prizes[i]);
    label(c,text,128,200,13,ivory,226,.15);
  }else{
    label(c,seat,54,194,12,accent,24,.14);
    button(c,80,200,8);
    label(c,'SPIN',115,194,12,ivory,46,.15);
    label(c,'AUTO IN '+Math.ceil((300-frame)/60),180,196,9,gold,72);
    label(c,s.travel?'PLANET COMPLETE':s.gap+' PTS BEHIND',128,210,8,'#c5d6ff');
    box(c,accent,0,222,256*(1-frame/300),2);
  }
}

export function drawPrizeWheel(c,spin,{reducedMotion=false,reducedFlash=false}={}){
  const {phase,frame,winner,prizes}=spin;
  const t=phase===2&&!reducedMotion?Math.min(1,frame/161):phase===3?1:0;
  // Stop on the exact center of the awarded sector at twelve o'clock.
  const angle=t?tau*(5-winner/prizes.length)*(1-(1-t)**3):0;
  const steady=reducedMotion||reducedFlash;
  c.save();
  c.lineJoin='round';c.globalAlpha=1;
  cabinet(c,reducedMotion?0:frame,phase===3,steady);
  if(phase===3&&!steady)celebrate(c,frame);
  wheel(c,spin,angle,steady);
  readout(c,spin,angle,reducedMotion);
  c.restore();
}
