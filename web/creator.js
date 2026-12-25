// The laptop and family editors share these controls and the exact converted
// assets. Portraits share one palette for native tiles and a 2× browser image.
import {bonusUnits,maxDrivers,talentNames} from './characters.js';

const abilityHints=[
  'Optional for human players. Computer drivers keep their usual behavior.',
  'Cash and charge pickups also restore 2 HP, up to your armor limit.',
  'Cash and repair pickups also restore one use of the Y button item (P1 key S), up to its installed capacity.'
];

export const bonusHint='Bonuses match Select Hero. +1 acceleration adds 16 to the car’s acceleration. +1 jump adds 8 to its jump rating.';
const base64=bytes=>btoa(String.fromCharCode(...bytes));
const bytes=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0));
const clamp=(n,min,max)=>Math.max(min,Math.min(n,max));
function node(tag,cls,text){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!=null)n.textContent=text;
  return n;
}
function row(cls,...children){
  const n=node('div','cc-'+cls);n.append(...children);return n;
}
function button(text,action,cls=''){
  const b=node('button',cls,text);b.type='button';b.onclick=action;return b;
}
function canvas(size=64){
  const c=node('canvas');
  c.width=c.height=size;c.setAttribute('aria-hidden','true');return c;
}

// Quantize the crop, retaining all colors for art that fits a single palette.
// Split the largest ranges first, then assign each pixel to its nearest color.
const rgb=c=>[c&31,(c>>5)&31,c>>10];
function palette(colors){
  let groups=[colors];
  while(groups.length<15){
    let widest=0,axis,index;
    groups.forEach((group,i)=>{
      for(let k=0;k<3;k++){
        const values=group.map(c=>c[k]),width=Math.max(...values)-Math.min(...values);
        const weight=width*Math.sqrt(group.length);
        if(weight>widest){widest=weight;axis=k;index=i;}
      }
    });
    if(!widest)break;
    const group=groups[index].sort((a,b)=>a[axis]-b[axis]);
    const half=group.length>>1;
    // Avoid splitting a flat run into duplicate palette entries.
    let cut=half;
    while(cut && group[cut-1][axis]===group[half][axis])cut--;
    if(!cut){
      cut=half+1;
      while(group[cut][axis]===group[half][axis])cut++;
    }
    groups.splice(index,1,group.slice(0,cut),group.slice(cut));
  }
  return groups.map(group=>[0,1,2].map(k=>Math.round(group.reduce((n,c)=>n+c[k],0)/group.length)));
}
// Pairs of bitplanes per 16-byte half tile, eight tiles per row.
const plane=(x,y,b)=>32*((y>>3)*8+(x>>3))+2*(y&7)+8*(b&2)+(b&1);
function portrait(ctx,high){
  const data=ctx.getImageData(0,0,64,64).data,detail=high?.getImageData(0,0,128,128).data;
  const colors=[];
  function collect(image){
    for(let p=0;p<image.length;p+=4)if(image[p+3]>=128)
      colors.push([image[p]>>3,image[p+1]>>3,image[p+2]>>3]);
  }
  collect(data);
  if(!colors.length)throw Error('The crop is transparent. Choose a visible part of the photo.');
  // Include high-frequency details which may have blended away at 64 × 64.
  if(detail)collect(detail);
  const table=palette(colors),out=new Uint8Array(2080);
  table.forEach(([r,g,b],i)=>{
    const c=r|(g<<5)|(b<<10);
    out[2050+2*i]=c;out[2051+2*i]=c>>8;
  });
  function index(image,p){
    if(image[p+3]<128)return 0;
    const r=image[p]>>3,g=image[p+1]>>3,b=image[p+2]>>3;
    let best=Infinity,slot=0;
    table.forEach(([red,green,blue],j)=>{
      const d=2*(red-r)**2+3*(green-g)**2+(blue-b)**2;
      if(d<best){best=d;slot=j+1;}
    });
    return slot;
  }
  for(let i=0;i<4096;i++){
    const slot=index(data,i*4);
    for(let bit=0;bit<4;bit++)if(slot&(1<<bit))
      out[plane(i&63,i>>6,bit)]|=128>>(i&7);
  }
  const result={portrait:base64(out)};
  if(detail){
    // Linear rows of packed pixels, with each left pixel in the high nibble.
    const packed=new Uint8Array(8192);
    for(let i=0;i<packed.length;i++)packed[i]=(index(detail,8*i)<<4)|index(detail,8*i+4);
    result.hd=base64(packed);
  }
  return result;
}
function draw(c,encoded,hd){
  const src=bytes(encoded),detail=hd&&bytes(hd),size=detail?128:64;
  c.width=c.height=size;
  const ctx=c.getContext('2d'),frame=ctx.createImageData(size,size);
  const colors=Array.from({length:16},(_,i)=>rgb(src[2048+2*i]|(src[2049+2*i]<<8)&0x7fff)
    .map(n=>(n<<3)|(n>>2)));
  for(let i=0;i<size*size;i++){
    let slot=0;
    if(detail)slot=(detail[i>>1]>>(i&1?0:4))&15;
    else for(let bit=0;bit<4;bit++)if(src[plane(i&63,i>>6,bit)]&(128>>(i&7)))slot|=1<<bit;
    if(slot){frame.data.set(colors[slot],4*i);frame.data[4*i+3]=255;}
  }
  ctx.putImageData(frame,0,0);
}

// A hand-pixeled helmet for drivers without a photo.
const paint=[['#c4fb60','#55b043'],['#ff7143','#c32f51'],['#57dbff','#2474d3'],
  ['#ffcb44','#e06a29'],['#ed90ff','#9944d0'],['#f9f6f1','#a8a8bd'],
  ['#59ffd0','#0e978f'],['#ff709c','#c5277e'],['#ffd979','#bd2037']];
function helmet(index){
  const ctx=canvas().getContext('2d'),[light,shade]=paint[index];
  const ink='#080e24',steel='#4b5680',glow='#c2fcff';
  const fill=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(2*x,2*y,2*w,2*h);};
  function band(color,y,outline){
    for(const [x,w,h] of outline){fill(color,x,y,w,h);y+=h;}
  }
  band(ink,1,[[12,9,1],[9,15,1],[7,19,2],[5,23,3],[4,24,2],[3,24,7],[4,24,3],
    [6,23,2],[7,23,3],[9,19,1],[6,17,1],[3,22,2],[1,28,2],[0,32,2]]);
  band(shade,2,[[12,9,1],[9,15,1],[7,19,2],[6,21,3],[5,21,1],[4,10,7],[5,10,2],[7,12,2]]);
  band(light,2,[[12,9,1],[9,15,1],[8,17,1],[7,19,1],[6,21,2],[6,8,2],[5,6,4]]);
  fill('#ffffff',12,3,6,1);fill('#ffffff',10,4,3,1);fill('#ffffff',9,5,2,1);
  band(ink,8,[[15,13,1],[13,15,2],[12,15,5],[14,12,2],[17,11,3]]);
  band('#1e2951',10,[[15,11,1],[14,12,5],[16,10,1],[18,7,1]]);
  fill('#3a6995',15,11,11,3);fill('#62c4e5',17,11,9,1);
  fill(glow,16,12,4,1);fill(glow,15,13,3,1);fill(glow,15,14,1,1);
  fill(ink,6,13,6,5);fill(steel,7,14,4,3);fill(glow,8,14,2,2);
  band(shade,18,[[11,4,2],[13,15,2],[13,16,2],[16,11,1]]);
  fill(light,18,19,9,1);fill(light,21,20,7,3);fill(ink,24,21,3,1);
  fill(steel,8,21,4,2);fill(steel,10,23,4,2);fill(steel,12,25,6,1);
  fill(shade,5,27,5,2);fill(light,2,29,9,3);fill(shade,11,30,2,2);
  fill(steel,16,28,6,1);fill(steel,18,30,7,2);fill(shade,25,29,3,1);fill(light,27,30,3,2);
  return portrait(ctx).portrait;
}

// Same BRR predictors and half-amplitude history as scripts/assetlib/audio.py.
const rate=8988, maxFrames=455*16;
function predict(filter,a,b){
  if(filter===1)return a+(-a>>4);
  if(filter===2)return 2*a+(-3*a>>5)-b+(b>>4);
  if(filter===3)return 2*a+(-13*a>>6)-b+(3*b>>4);
  return 0;
}
export function encodeVoice(samples){
  const out=new Uint8Array(9*Math.ceil(samples.length/16));
  let a=0,b=0;
  for(let p=0,j=0;p<samples.length;p+=16,j+=9){
    const block=new Uint8Array(9);
    let best=Infinity,endA,endB;
    for(let f=0;f<(p?4:1);f++)for(let shift=12;shift>=0;shift--){
      let x=a,y=b,error=0;
      for(let i=0;i<16;i++){
        const s=samples[p+i]||0,base=predict(f,x,y);
        const n=clamp(Math.round((s-2*base)/(1<<shift)),-8,7);
        const v=base+((n<<shift)>>1);
        if(v< -16384||v>16383){error=Infinity;break;}
        error+=(s-2*v)**2;
        if(error>=best)break;
        if(i&1)block[(i>>1)+1]|=n&15;else block[(i>>1)+1]=(n&15)<<4;
        y=x;x=v;
      }
      if(error<best){
        best=error;endA=x;endB=y;
        block[0]=(shift<<4)|(f<<2)|Number(j+9===out.length);
        out.set(block,j);
      }
    }
    a=endA;b=endB;
  }
  return base64(out);
}
export function decodeVoice(encoded){
  const src=bytes(encoded),pcm=new Float32Array(src.length/9*16);
  let a=0,b=0,index=0;
  for(let j=0;j<src.length;j+=9){
    const shift=src[j]>>4,filter=(src[j]>>2)&3;
    for(let i=0;i<16;i++){
      const byte=src[j+1+(i>>1)],n=((i&1?byte:byte>>4)&15);
      const diff=shift<13?(((n>=8?n-16:n)<<shift)>>1):(n>=8?-2048:0);
      const v=clamp(diff+predict(filter,a,b),-32768,32767);
      b=a;a=((v+16384)&32767)-16384;
      pcm[index++]=a/16384;
    }
  }
  return pcm;
}

// A single mic pop can be much louder than the whole name. Use pairs of
// samples 1 ms apart to bound isolated spikes before trimming and levelling.
function speechLimit(samples){
  let sustained=0;
  for(let i=9;i<samples.length;i++){
    sustained=Math.max(sustained,Math.min(Math.abs(samples[i]),Math.abs(samples[i-9])));
  }
  return sustained*5;
}

// Master only the selected excerpt. Leave old recordings and saved rules
// untouched. The announcer shares a channel with the following phrase.
export function masterVoice(samples){
  if(!samples.length || samples.length>maxFrames)throw Error('Choose up to 0.81 seconds of speech.');
  const limit=speechLimit(samples);
  const x=new Float64Array(samples.length),power=new Float64Array(x.length+1);
  let bass=0,mid=0,peak=0;
  for(let i=0;i<x.length;i++){
    // Reduce mic rumble and give consonants some headroom over the music.
    if(!Number.isFinite(samples[i]))throw Error('Choose a portion with audible speech.');
    const sample=clamp(samples[i],-limit,limit);
    bass+=.068*(sample-bass);
    const high=sample-bass;
    mid+=.47*(high-mid);
    x[i]=high+.46*(high-mid);
    peak=Math.max(peak,Math.abs(x[i]));
    power[i+1]=power[i]+x[i]*x[i];
  }
  if(!Number.isFinite(peak)||peak<.0005)throw Error('Choose a portion with audible speech.');
  // A centred 32 ms envelope anticipates peaks without boosting room noise
  // in pauses. Count only active speech when matching the name level.
  let energy=0,active=0;
  for(let i=0;i<x.length;i++){
    const lo=Math.max(0,i-144),hi=Math.min(x.length,i+144);
    const rms=Math.sqrt((power[hi]-power[lo])/(hi-lo))/peak;
    const fade=Math.min(1,i/23,(x.length-1-i)/55);
    x[i]=fade*x[i]/peak*Math.min(2.8,(.24/(rms+.025))**.55);
    if(rms>.045){energy+=x[i]*x[i];active++;}
  }
  if(!energy)throw Error('Choose a portion with audible speech.');
  // The SNES sample interpolator attenuates bright recordings. Match the
  // louder two-syllable names, with a soft ceiling before BRR quantization.
  const gain=.435*Math.sqrt(active/energy);
  const pcm=Int16Array.from(x,v=>Math.round(30500*Math.tanh(gain*v/.93)));
  return encodeVoice(pcm);
}

async function listen(encoded){
  const ctx=new AudioContext();
  try{
    await ctx.resume();
    const pcm=decodeVoice(encoded),buffer=ctx.createBuffer(1,pcm.length,rate);
    buffer.getChannelData(0).set(pcm);
    const sound=ctx.createBufferSource();
    sound.buffer=buffer;sound.connect(ctx.destination);
    await new Promise(done=>{sound.onended=done;sound.start();});
  }finally{await ctx.close();}
}
async function readVoice(file){
  if(file.size>4*1024*1024)throw Error('Choose a short recording under 4 MB.');
  const decoder=new OfflineAudioContext(1,1,rate);
  const clip=await decoder.decodeAudioData(await file.arrayBuffer()).catch(()=>{
    throw Error('Could not read this recording. Try WAV or MP3.');
  });
  if(clip.duration>30)throw Error('Use a recording of 30 seconds or less.');
  const mix=new OfflineAudioContext(1,clip.length,rate);
  const source=mix.createBufferSource();
  source.buffer=clip;source.connect(mix.destination);source.start();
  const samples=(await mix.startRendering()).getChannelData(0);
  let peak=0;
  for(const v of samples)peak=Math.max(peak,Math.abs(v));
  peak=Math.min(peak,speechLimit(samples));
  if(!Number.isFinite(peak)||peak<0.001)throw Error('This clip is silent. Try a louder recording.');
  const voiced=x=>Math.abs(x)>peak*0.03;
  const start=Math.max(0,samples.findIndex(voiced)-100);
  let end=samples.length-1;
  while(!voiced(samples[end]))end--;
  return samples.subarray(start,end+200);
}

function label(text,input){
  const field=node('label','cc-field',text);
  input.setAttribute('aria-label',text);field.append(input);return field;
}
function range(text,min,max,value,step,onchange,unit){
  const input=node('input');
  input.type='range';Object.assign(input,{min,max,value,step});
  const output=node('span');
  const update=()=>{
    output.textContent=unit?'+'+input.value/unit:input.value;
    if(unit)input.setAttribute('aria-valuetext',output.textContent);
    input.style.setProperty('--fill',100*(input.value-min)/(max-min||1)+'%');
  };
  input.oninput=()=>{update();onchange(+input.value);};
  update();
  const field=label(text,input);
  field.classList.add('cc-range');field.append(output);return field;
}
function upload(text,accept,convert){
  const input=node('input'),pick=button(text,()=>input.click());
  input.type='file';input.accept=accept;input.hidden=true;input.setAttribute('aria-label',text);
  const error=node('div','cc-error');error.setAttribute('role','alert');
  input.onchange=async()=>{
    const file=input.files[0];
    if(!file)return;
    pick.disabled=true;pick.textContent='Converting…';error.textContent='';
    try{await convert(file);}
    catch(e){error.textContent=e.message;}
    finally{input.value='';pick.disabled=false;pick.textContent=text;}
  };
  return row('upload',pick,input,error);
}

function portraitTools(d,i,redraw){
  const view=canvas(),crop=row('adjust');
  draw(view,d.portrait,d.hd);
  function set({portrait,hd}){
    d.portrait=portrait;
    if(hd)d.hd=hd;else delete d.hd;
    draw(view,portrait,hd);redraw();
  }
  const reset=button('Use helmet',()=>{
    crop.replaceChildren();set({portrait:helmet(i)});
  });
  const photo=upload('Upload portrait','image/jpeg,image/png,image/webp',async file=>{
    if(file.size>12*1024*1024)throw Error('Choose a photo under 12 MB.');
    if(!['image/jpeg','image/png','image/webp'].includes(file.type))
      throw Error('Choose a JPEG, PNG or WebP image.');
    const bitmap=await createImageBitmap(file).catch(()=>{throw Error('Could not read this image.');});
    if(!photo.isConnected){bitmap.close();return;}
    // Keep only a small copy while the user adjusts the crop. The original
    // file, its metadata and unused pixels are never saved or shared.
    const small=canvas(),scale=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
    small.width=Math.max(1,Math.round(bitmap.width*scale));
    small.height=Math.max(1,Math.round(bitmap.height*scale));
    small.getContext('2d').drawImage(bitmap,0,0,small.width,small.height);bitmap.close();
    const contexts=[64,128].map(n=>canvas(n).getContext('2d',{willReadFrequently:true}));
    let zoom=100,x=50,y=50;
    const error=node('div','cc-error');
    error.setAttribute('role','alert');
    function apply(){
      const size=Math.min(small.width,small.height)*100/zoom;
      for(const ctx of contexts){
        const n=ctx.canvas.width;
        ctx.clearRect(0,0,n,n);
        ctx.imageSmoothingEnabled=size>n;
        ctx.drawImage(small,(small.width-size)*x/100,(small.height-size)*y/100,size,size,0,0,n,n);
      }
      try{set(portrait(...contexts));error.textContent='';}
      catch(e){error.textContent=e.message;}
    }
    crop.replaceChildren(range('Zoom',100,300,zoom,5,n=>{zoom=n;apply();}),
      range('Left / right',0,100,x,1,n=>{x=n;apply();}),
      range('Up / down',0,100,y,1,n=>{y=n;apply();}),error);
    apply();
  });
  return row('portrait',view,row('buttons',photo,reset),crop);
}
function voiceTools(d,changed){
  const adjust=row('adjust'),duration=node('span','cc-hint');
  const error=node('div','cc-error');error.setAttribute('role','alert');
  const preview=button('Play voice',async()=>{
    preview.disabled=true;
    try{await listen(d.voice);}
    catch{error.textContent='Could not play the recording on this device.';}
    finally{preview.disabled=false;}
  });
  const clear=button('Clear voice',()=>{adjust.replaceChildren();set('');});
  const refresh=()=>{
    preview.hidden=clear.hidden=!d.voice;
    duration.textContent=d.voice?(bytes(d.voice).length/9*16/rate).toFixed(2)+' s':'Optional · Say the name in 0.8 s.';
  };
  function set(voice){
    d.voice=voice;error.textContent='';refresh();changed();
  }
  const voice=upload('Upload voice','audio/*',async file=>{
    const audio=await readVoice(file);
    if(!voice.isConnected)return;
    adjust.replaceChildren();
    const apply=start=>{
      try{set(masterVoice(audio.subarray(start,start+maxFrames)));}
      catch(e){error.textContent=e.message+(d.voice?' The previous clip is still selected.':'');}
    };
    if(audio.length>maxFrames){
      adjust.append(node('span','cc-hint','Move the start to choose the 0.8 s you want to hear.'),
        range('Start (ms)',0,Math.ceil((audio.length-maxFrames)*1000/rate),0,1,
          ms=>apply(Math.round(ms*rate/1000))));
    }
    apply(0);
  });
  refresh();return row('voice',row('buttons',voice,preview,clear,duration),adjust,error);
}

export function createCreator({drivers,planets,changed,availability,removed,mark}){
  const root=row('creator'),picks=row('picks'),body=row('body');
  const title=node('h3','','Character creator'),count=node('span','cc-hint');
  const add=button('Add driver',()=>{
    if(drivers.length>=maxDrivers)return;
    let n=1;
    while(drivers.some(d=>d.name==='DRIVER '+n))n++;
    drivers.push({name:'DRIVER '+n,planet:'EARTH',role:0,bonus:[1,16,0,0],portrait:helmet(drivers.length),voice:''});
    render(drivers.length-1);changed();
    const input=body.querySelector('input[type=text]');
    input.focus({preventScroll:true});input.select();
  },'cc-add');
  add.setAttribute('aria-label','Add driver');
  root.append(row('header',title,count,add),picks,body);
  const roles=['Player only',...planets.map(p=>p+' boss'),'Rival · Rip’s spot','Rival · Shred’s spot'];
  function render(selected=-1){
    add.disabled=drivers.length>=maxDrivers;count.textContent=drivers.length+' / '+maxDrivers;
    picks.replaceChildren();body.replaceChildren();
    drivers.forEach((d,i)=>{
      const icon=canvas(),name=node('span');
      const b=button('',()=>{
        render(selected===i?-1:i);
        picks.children[i].focus({preventScroll:true});
        body.querySelector('input[type=checkbox]')?.scrollIntoView({block:'nearest'});
      });
      b.setAttribute('aria-pressed',String(i===selected));b.append(icon,name);picks.append(b);
      mark?.(b,i);
      const caption=()=>{
        name.textContent=d.name||'Driver '+(i+1);
        b.title=name.textContent+' · '+roles[d.role]+(d.ability?' · '+talentNames[d.ability]:'');
      };
      caption();draw(icon,d.portrait,d.hd);
      if(i!==selected)return;
      function text(field,title,width){
        const input=node('input');
        input.type='text';input.maxLength=width;input.autocomplete='off';input.spellcheck=false;
        input.autocapitalize='characters';input.value=d[field];
        input.oninput=()=>{
          const clean=str=>str.normalize('NFD').replace(/\p{M}/gu,'').toUpperCase()
            .replace(/[’‘]/g,"'").replace(/[^A-Z0-9 .'-]/g,'').slice(0,width);
          const cursor=clean(input.value.slice(0,input.selectionStart)).length;
          input.value=clean(input.value);input.setSelectionRange(cursor,cursor);
          d[field]=input.value.trim();caption();changed();
        };
        input.onblur=()=>{input.value=d[field];};
        return label(title,input);
      }
      const role=node('select');
      roles.forEach((choice,id)=>{
        const option=new Option(choice,id);
        option.disabled=id!==0 && drivers.some(other=>other!==d && other.role===id);
        role.add(option);
      });
      const hint=node('span','cc-hint');
      const explain=()=>{
        hint.textContent=d.role?'The computer takes this role if nobody selects this driver.':
          'Choose a boss or rival role to let the computer race as this driver.';
      };
      role.value=d.role;explain();
      role.onchange=()=>{d.role=+role.value;caption();explain();changed();};
      const form=row('fields',text('name','Driver name',15),text('planet','Home planet',10),
        label('Computer role',role));
      const planetHint=node('span','cc-hint','Select Hero shows Earth by default. Enter California or Caribbean for a different view.');
      const ability=node('select'),effect=node('span','cc-hint');
      talentNames.forEach((name,id)=>ability.add(new Option(name,id)));
      ability.value=d.ability??0;
      effect.setAttribute('aria-live','polite');
      effect.textContent=abilityHints[ability.value];
      ability.onchange=()=>{
        if(+ability.value)d.ability=+ability.value;
        else delete d.ability;
        effect.textContent=abilityHints[ability.value];caption();changed();
      };
      const photo=portraitTools(d,i,()=>{draw(icon,d.portrait,d.hd);changed();});
      const bonuses=row('bonuses');
      for(const [name,id,max,unit] of [['Top speed',0,4,bonusUnits.topSpeed],['Acceleration',1,24,bonusUnits.acceleration],
        ['Cornering',3,3,bonusUnits.cornering],['Jump',2,16,bonusUnits.jump]]){
        bonuses.append(range(name,0,max,d.bonus[id],1,n=>{d.bonus[id]=n;changed();},unit));
      }
      const remove=button('Remove driver',()=>{
        if(!confirm('Remove '+(d.name||'this driver')+' from this roster?'))return;
        drivers.splice(i,1);removed?.(i);render();changed();add.focus({preventScroll:true});
      },'cc-remove');
      const done=button('Done',()=>{render();picks.children[i].focus({preventScroll:true});});
      body.append(row('profile',photo,row('details',form,...(availability?[availability(i)]:[]),planetHint,hint,row('ability',label('Driver ability',ability),effect),
          bonuses,node('span','cc-hint',bonusHint))),
        voiceTools(d,changed),
        row('actions',node('span','cc-hint','Shared with invited players and included in exported presets.'),remove,done));
    });
  }
  render();return root;
}
