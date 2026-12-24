import {heroes,driverBonuses,heroOwner,models,prices,planets,lengths,inventory,partList,money} from './career.js';
import {baseModel} from './motorsport.js';

// Render directly to the driver's existing video surface. The guest only
// receives their finished image and continues using the ordinary race pad.
const white='#fffdee', muted='#bec9e6', green='#adf64e', yellow='#ffcf54';
const accents=['#e9a2ff','#c1d5ff'];
const place=['1ST','2ND','3RD','4TH'];
const names={hero:'Select driver',cars:'Buy car',garage:'Garage',parts:'Upgrades',ready:'Ready'};
// Draw the same menu, values and controls directly into the high-resolution
// target. Scaling the *context* keeps the text rasterizer at the final size.
// The original, unscaled pit surface remains available to the comparison view.
export function drawHDPit(ctx,art,c,index,local,scale) {
  ctx.save();
  try {
    ctx.setTransform(scale,0,0,scale,0,0);
    drawPit(ctx,art,c,index,local,true);
  } finally {
    ctx.restore();
  }
}
export function drawPit(ctx,art,c,index,local,hd=false) {
  const {round:r,drivers,menus}=c;
  const d=drivers[index], m=menus[index];
  const badge=accents[index];
  const rect=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h);};
  function metal(y,h,start,end) {
    const g=ctx.createLinearGradient(0,y,0,y+h);
    g.addColorStop(0,start);
    g.addColorStop(1,end);
    return g;
  }
  function text(s,x,y,size=13,color=white,align='left',width=240,italic=false) {
    ctx.textAlign=align;
    ctx.textBaseline='middle';
    ctx.font=italic?'italic 900 '+size+'px Racer, Impact, sans-serif':'700 '+size+'px Barlow, Arial, sans-serif';
    if(hd && italic) {
      ctx.fillStyle='#040924';
      ctx.fillText(String(s),x+.5,y+1,width);
    }
    ctx.fillStyle=color;
    ctx.fillText(String(s),x,y,width);
  }
  function strips(x,y,color) {
    for(let j=0;j<3;j++) for(let i=0;i<4;i++) if((i+j)%2===0) rect(x+4*i-j,y+4*j,4,4,color);
  }
  function row(i,y,label,value='',color=muted,h=19) {
    const selected=m.choice===i;
    if(selected) {
      rect(10,y,236,h,hd?metal(y,h,'#c53b22','#9d2117'):'#b5301b');
      rect(10,y,3,h,yellow);
      if(hd) rect(13,y,233,.5,'#ff8960');
    }
    text(label,18,y+h/2,13,selected?white:muted,'left',157);
    if(value) text(value,238,y+h/2,12,selected?white:color,'right',74);
  }
  function title(value) {
    rect(0,0,256,30,hd?metal(0,30,'#273c70','#172347'):'#1a2651');
    if(hd) rect(0,29.5,256,.5,badge || muted);
    strips(12,9,'#ff593a');
    text(value.toUpperCase(),34,16,17,white,'left',146,true);
    if(d) text(money(d.cash),246,15,14,green,'right',64);
  }
  function prompt(label,back=true) {
    const steer=local?(index===0?'4 / 6':'Num 4 / 6'):'◀   ▶';
    const gas=local?'1':'D / A', cancel=local?'2':'F / B';
    const msg=m.message || '';
    if(msg) text(msg,128,189,13,m.confirm?yellow:msg.startsWith('Installed')?green:'#ffb09c','center');
    rect(0,201,256,23,hd?metal(201,23,'#202f5a','#141f40'):'#1a2651');
    if(hd) rect(0,201,256,.5,'#65729b');
    text(steer,9,212,12,muted);
    text(label?gas+'  '+label:'Choose another',128,212,13,yellow,'center',108);
    if(back) text(cancel+'  Back',247,212,12,muted,'right',66);
  }
  function track(y) {
    text('World '+(r.planet+1)+'  /  '+planets[r.planet]+'  /  Race '+r.race+' of '+lengths[r.planet],128,y,13,muted,'center',238);
  }
  rect(0,0,256,224,'#080f2d');
  for(let y=32;y<201;y+=4) rect(0,y,256,1,'#0c1636');
  if(!m) {
    title('Pit lane');
    track(47);
    menus.forEach((menu,i)=>{
      const y=63+61*i, p=drivers[i];
      rect(10,y,236,56,'#172247');
      art.hero(ctx,menu.page==='hero'?menu.choice:p.hero,14,y+4,48,48);
      text('P'+(i+3)+'  '+(menu.page==='hero'?'Choosing driver':heroes[p.hero]),70,y+16,14,accents[i]);
      text(names[menu.page],70,y+38,13,menu.page==='ready'?green:muted);
      if(p.model>=0) art.car(ctx,p.model,166,y+23,74,31,p.paint??(8-i));
    });
    text('Race starts when everyone is ready',128,207,13,yellow,'center');
    return;
  }
  const {page,choice}=m;
  title('P'+(index+3)+'  '+names[page]);
  if(page==='hero') {
    const owner=heroOwner(c,index,choice);
    for(let j=0;j<7;j++) {
      const x=10+34*j, id=(choice+j-3+heroes.length)%heroes.length;
      const taken=heroOwner(c,index,id);
      rect(x,40,32,32,j===3?yellow:'#263457');
      art.hero(ctx,id,x+2,42,28,28);
      if(taken) {
        rect(x+2,42,28,28,'#080f2dbb');
        text('P'+taken,x+16,56,13,white,'center',26);
      }
    }
    art.hero(ctx,choice,12,85,94,94);
    text((choice+1)+' / '+heroes.length,59,189,12,muted,'center');
    text(heroes[choice].toUpperCase(),179,105,17,badge,'center',132,true);
    text(owner?'TAKEN BY P'+owner:'BONUSES',179,132,12,yellow,'center');
    const skills=driverBonuses(c.gameplay,choice);
    const compact=skills.length===4;
    skills.forEach((skill,i)=>text(skill,179,149+i*(compact?13:16),compact?12:14,white,'center'));
    prompt(owner?'':'Choose',false);
  } else if(page==='cars') {
    const cars=inventory(r,d), car=cars[choice];
    text('◀',13,92,19,yellow);
    text('▶',243,92,19,yellow,'right');
    art.car(ctx,car,34,35,188,109,d.paint??(8-index));
    text(models[car].toUpperCase(),128,149,21,badge,'center',224,true);
    const price=(c.gameplay?.prices??prices)[baseModel(car)];
    text(money(price),128,171,16,d.cash>=price?green:'#ff9782','center');
    if(!m.message) text((choice+1)+' / '+cars.length,128,189,12,muted,'center');
    prompt(m.confirm?'Confirm':'Buy');
  } else if(page==='parts') {
    const parts=partList(d,c.gameplay);
    parts.forEach(({name,level,max,price,rounds},i)=>{
      const value=price===null?'MAX':money(price);
      row(i,34+18*i,rounds?name+' +'+rounds:name,value,price>d.cash?'#ff9082':green,17);
      for(let n=0;n<max;n++) rect(152+5*n,41+18*i,3,5,n<level?green:'#65729b');
    });
    row(parts.length,34+18*parts.length,'Back to garage','','',17);
    prompt(m.confirm?'Confirm':'Select');
  } else {
    art.hero(ctx,d.hero,10,37,45,45);
    text(heroes[d.hero],62,47,14,badge,'left',106);
    text(models[d.model],62,66,13,white,'left',100);
    art.car(ctx,d.model,162,36,85,47,d.paint??(8-index));
    text('WORLD '+(r.planet+1)+'   '+d.points*100+' / '+r.target*100,12,95,12,yellow,'left',128);
    text('CAREER   '+d.total*100,244,95,12,white,'right',96);
    if(page==='ready') {
      text('READY',128,130,26,green,'center',220,true);
      text('Waiting for the other driver',128,155,13,white,'center');
      text((local?'2':'F / B')+'  Return to garage',128,207,13,yellow,'center');
    } else {
      row(0,108,'Start race',planets[r.planet]);
      row(1,130,'Upgrades');
      row(2,152,'Buy car');
      if(d.last) text(place[d.last.rank]+'    +'+money(d.last.prize+d.last.bonus)+'    +'+d.last.points*100+' pts    '+d.wins+(d.wins===1?' win':' wins'),
        128,188,12,green,'center');
      else track(188);
      prompt('Select',false);
    }
  }
}
