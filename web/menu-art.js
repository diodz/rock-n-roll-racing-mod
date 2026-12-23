import {paths} from './hd-labels.js';
import {casing,dish,plate} from './garage-art.js';

// Use the same angular lettering as the gold main menu. Stamps are
// independent of the installed system fonts, device DPI and locale.
const stamps=new Map();
const finishes={
  silver:['#ffffff','#f8fbff','#ccd9eb','#f3f5ff'],
  gold:['#ffffb5','#ffda53','#ff9d1e','#ffc251'],
  ice:['#efffff','#afffff','#50d3ff','#a4f2ff'],
  mint:['#edffcf','#b7ff8c','#66df8b','#a7ffb5']
};
function ramp(c,y,h,colors){
  const g=c.createLinearGradient(0,y,0,y+h);
  colors.forEach((v,i)=>g.addColorStop(i/(colors.length-1),v));
  return g;
}
function glyph(ch,finish){
  const key=ch+finish;
  if(stamps.has(key))return stamps.get(key);
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=48;
  const c=canvas.getContext('2d');
  const path=new Path2D(paths[ch]);
  c.translate(ch==='I'?15:ch==='.'?16:4,3);
  c.scale(3.08,2.4);
  c.lineJoin='bevel';
  c.lineWidth=1;
  c.strokeStyle='#040715';
  c.translate(.5,1);
  c.stroke(path);
  c.translate(-.5,-1);
  c.stroke(path);
  c.fillStyle=ramp(c,0,16,finishes[finish]);
  c.fill(path,'evenodd');
  stamps.set(key,canvas);
  return canvas;
}
function bar(c,x,y,w,h,color){
  c.fillStyle=color;
  c.fillRect(x,y,w,h);
}
function word(c,text,x,y,finish){
  for(const ch of text){
    if(ch!==' ')c.drawImage(glyph(ch,finish),x,y,8,8);
    x+=8;
  }
}

function captions(c,scene){
  for(const {x,y,text} of scene.rows){
    if(![...text].every(ch=>Object.hasOwn(paths,ch)))continue;
    const {mode,selector}=scene;
    const key=mode===8 && y>=112;
    const price=text.startsWith('$');
    const accent=mode===24 && y===(selector===1?112:128) || mode===10 && y===200 ||
      mode===8 && y===16 || mode===22 && (y===24 || y===152);
    const color=price || mode===22 && text==='ON'?'mint':accent?'gold':
      text.startsWith('+') || text==='PLAYER' || mode===24 && !selector && y===144?'ice':'silver';
    // Confine each recessed strip to matched cells. The globe behind
    // garage text, the two password cursors and adjacent glyphs stay live.
    const width=text.length*8;
    bar(c,x,y,width,8,ramp(c,y,8,key?['#141623','#292f45']:['#292c3b','#181824']));
    word(c,text,x,y,color);
  }
}

// The bottom row is part of the background, outside the keyboard font.
// Keep the two cursor outlines and their original blinking colors visible.
function actions(c){
  for(const [x,label] of [[64,'<'],[80,'>'],[160,'CLR'],[176,'END']]){
    bar(c,x,176,8,8,'#171923');
    if(label.length===1){
      const arrow=new Path2D('M0 3H4V1L8 4L4 7V5H0Z');
      c.save();c.translate(label==='<'?x+8:x,176);c.scale(label==='<'?-1:1,1);
      c.fillStyle='#ffdf62';c.fill(arrow);c.restore();
    }else{
      c.save();c.translate(x+.1,177);c.scale(.33,.75);
      word(c,label,0,0,label==='END'?'mint':'gold');
      c.restore();
    }
  }
}

function optionPointer(c,data){
  // The game blinks the cursor. During the dark interval nothing is drawn.
  for(let y=48;y<=96;y+=16){
    if(data[(y+3)*256+79]!==0xff00fff7 || data[(y+5)*256+86]!==0xff00cead)continue;
    bar(c,78,y,14,10,'#242533');
    const arrow=new Path2D('M79 3H86V0L92 5L86 10V7H79Z');
    c.save();c.translate(0,y);
    c.lineWidth=1;c.strokeStyle='#161224';c.stroke(arrow);
    c.fillStyle=ramp(c,0,10,finishes.gold);c.fill(arrow);
    c.restore();
  }
}

function panelEdge(c,x,y,w,h){
  bar(c,x,y,w,1,'#370712');
  bar(c,x+1,y,w-2,.5,'#e2503d');
  bar(c,x,y+1,1,h-1,'#860d20');
  bar(c,x+w-1,y+1,1,h-1,'#390415');
  bar(c,x,y+h-1,w,1,'#420613');
}
function selector(c,planet){
  // Rebuild only the brass nameplate and arrows along the bottom rail.
  bar(c,7,189,242,31,ramp(c,189,31,['#570517','#850d1e','#620618']));
  panelEdge(c,7,189,242,31);
  for(const side of [-1,1]){
    c.save();
    c.translate(128+side*103,203);
    c.scale(side,1);
    const p=new Path2D('M-13 -4H0V-9L16 0L0 9V4H-13L-10 0Z');
    c.lineJoin='bevel';
    c.strokeStyle='#220413';c.lineWidth=2;c.stroke(p);
    c.fillStyle=ramp(c,-9,18,finishes.gold);c.fill(p);
    bar(c,-11,-3.8,13,.7,'#fff4a5');
    c.restore();
  }
  c.save();
  c.translate(128,195);
  c.transform(1,-.012,-.19,1,1.6,0);
  const text=planet?'SELECT PLANET':'SELECT HERO';
  const advance=planet?12:13;
  c.translate(-text.length*advance/2,0);
  for(const ch of text){
    if(ch!==' '){
      c.save();c.scale(.84,1);
      const path=new Path2D(paths[ch]);
      c.lineWidth=1.9;
      c.lineJoin='bevel';c.strokeStyle='#2c0510';c.stroke(path);
      c.fillStyle=ramp(c,0,16,['#fff7a8','#ffcf2f','#ff890d','#ffbd32']);
      c.fill(path,'evenodd');
      c.restore();
    }
    c.translate(advance,0);
  }
  c.restore();
}
function rails(c,scene){
  // No changes to the opening animation or the skull cursor.
  const large=scene.count || scene.pair;
  if(!large && !scene.art.some(a=>a.id.startsWith('label-')))return false;
  for(const y of large?[94.5,221]:[105,198]){
    bar(c,35,y,186,1,'#812215');
    bar(c,54,y,148,.5,'#dc7632');
    for(const side of [0,1]){
      c.save();c.translate(side?224:32,y);c.scale(side?-1:1,1);c.transform(1,0,-.5,1,0,0);
      for(let i=0;i<4;i++)bar(c,4*i,-1.5,2.5,4,['#ffdd66','#f38c32','#c84b1c','#822014'][i]);
      c.restore();
    }
  }
  if(scene.count){
    const y=96+31*(scene.count.choice-1);
    for(let i=0;i<3;i++)bar(c,226+i*2,y+4+i*2,1,20-i*4,['#ffda49','#ea7924','#842910'][i]);
  }
  return true;
}
export function drawMenu(c,scene,scale,pack,{menuPixels},renderCar){
  if(scene.background && pack.entry(scene.background))return false;
  if(!menuPixels || menuPixels.length!==256*224 || scene.brightness!==15)return false;
  if(scene.mode!==12 && !scene.rows?.length)return false;
  c.save();c.scale(scale,scale);c.imageSmoothingEnabled=scale<6;
  if(scene.mode===12){
    const used=rails(c,scene);
    c.restore();
    return used;
  }
  if(scene.mode===24){
    casing(c,scene.mode,menuPixels);
    plate(c,menuPixels,85,109,166,78);
    selector(c,scene.selector===1);
  }else if(scene.mode===8 || scene.mode===22){
    const password=scene.mode===8;
    casing(c,scene.mode,menuPixels);
    if(renderCar)for(const body of scene.displays??[]){
      dish(c,body.x,body.y);
      c.drawImage(renderCar(body,scale),body.x+4.5,body.y+5,48,48);
    }
    if(password){
      plate(c,menuPixels,21,13,214,70);
      plate(c,menuPixels,61,101,126,94);
      actions(c);
    }else{
      plate(c,menuPixels,69,13,118,110);
      optionPointer(c,menuPixels);
      plate(c,menuPixels,21,141,214,62);
    }
  }
  captions(c,scene);
  c.restore();
  return true;
}
