import {heroes,money} from './career.js';
import {tourNames} from './motorsport.js';

// RnrTour is a native read-only projection. Never re-score or settle a tie
// here. The same 256 x 224 surface feeds local displays and guest streams.
export function drawStandings(c,table,drivers){
  if(!table)return;
  const [mode,target,races,winner]=table, humans=table[24],leader=table[26];
  const seat=i=>(i<humans?'P':'CPU ')+(i+1);
  const name=i=>{
    const hero=table[4+i*5];
    return (hero>=15?drivers?.[hero-15]?.name:undefined)??heroes[hero]??seat(i);
  };
  const mint='#c4fb60',muted='#bcc6df',gold='#ffda71';
  c.save();
  function text(label,x,y,color='#fff',size=11,max=240,align='left'){
    c.textAlign=align;c.fillStyle=color;c.font='700 '+size+'px Barlow, sans-serif';c.fillText(label,x,y,max);
  }
  function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h);}
  const title=mode===1?'CUP   '+races+' / '+target:'FIRST TO '+target;
  if(!winner){
    rect(0,0,256,15,'#080f2d');
    text(title,5,11,mint,10,60);
    for(let i=0;i<4;i++){
      const value=mode===1?table[5+i*5]*100:table[6+i*5];
      text(seat(i)+' '+value,71+i*46,11,i+1===leader?gold:'#fff',10,42);
    }
  }else{
    rect(0,0,256,224,'#0c1126');
    for(let i=0;i<32;i++)rect(i*8,i%2*4,8,4,mint);
    text(tourNames[mode].toUpperCase()+'    /    FINAL STANDINGS',128,29,mint,12,240,'center');
    text(name(winner-1).toUpperCase(),128,53,gold,20,225,'center');
    text(seat(winner-1)+' WINS   ·   '+races+(races===1?' RACE':' RACES'),128,68,'#fff',11,230,'center');
    for(const [t,x] of [['DRIVER',10],['PTS',119],['WINS',153],['STREAK BONUS',186]])text(t,x,90,muted,9,64);
    for(let i=0;i<4;i++){
      const y=108+i*23,color=i+1===winner?gold:'#fff';
      rect(5,y-13,246,21,i+1===winner?'#34324a':'#181f3a');
      text(seat(i),10,y,color,10,24);
      text(name(i),36,y,color,11,76);
      text(String(table[5+5*i]*100),119,y,color,11,29);
      text(String(table[6+5*i]),158,y,color);
      text(money(table[8+5*i]),244,y,mint,11,61,'right');
    }
    text('TOUR COMPLETE',128,209,muted,11,230,'center');
  }
  c.restore();
}
