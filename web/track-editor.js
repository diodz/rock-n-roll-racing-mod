import {trackBoard} from './track-board.js';
import {SERIES,FIRST_TRACK,MAX_TRACKS,MAX_ROUNDS,worlds,conditions,venueName,trackName,firstSeries,exampleSeries,CHILE,chileSeries,
  courseProblem,validateSeries} from './track-data.js';
import {coursePreview} from './courses.js';

const libraryKey='rnr-track-library-v1';
const fold=s=>s.trim().toLowerCase();
const saved=()=>{
  const items=JSON.parse(localStorage.getItem(libraryKey)??'[]');
  if(!Array.isArray(items))throw Error('Cannot read the track library.');
  return items.map(validateSeries);
};
export const cupLabel=s=>s.name+' · '+s.rounds.length+(s.rounds.length===1?' round':' rounds');

// All cups share one engine circuit. Keep other choices in the menu only,
// including the last custom draft while the player tries a built-in cup.
export function createCupMenu(){
  const builtins=[chileSeries(),firstSeries(),exampleSeries()];
  let custom;
  return current=>{
    const selected=JSON.stringify(current??builtins[0]);
    const match=builtins.find(cup=>JSON.stringify(cup)===selected);
    if(current && !match)custom=current;
    const cups=custom?[...builtins,custom]:builtins;
    return cups.map((series,i)=>{
      const duplicate=series===custom && builtins.some(cup=>fold(cup.name)===fold(series.name));
      return {id:series===(match??current)?SERIES:-(i+1),
        label:series.name+(duplicate?' (custom)':''),series};
    });
  };
}
const paths={
  close:'M6 6l12 12M6 18 18 6',add:'M12 4v16M4 12h16',up:'M5 15l7-7 7 7',down:'M5 9l7 7 7-7',
  copy:'M9 9h11v12H9zM15 5V3H4v12h1',remove:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  import:'M12 15V3M7 8l5-5 5 5M4 14v6h16v-6',export:'M12 3v12M7 10l5 5 5-5M4 14v6h16v-6',
  save:'M4 4h13l3 3v13H4zM8 4v6h7V4M8 20v-6h8v6',play:'M6 4v16l13-8z'
};
function el(tag,cls,...children){
  const node=document.createElement(tag);
  if(cls)node.className='te-'+cls;
  node.append(...children);
  return node;
}
const box=(cls,...children)=>el('div',cls,...children);
function action(name,fn,icon,compact=false){
  const b=el('button',compact?'icon':'button');
  b.type='button';b.onclick=fn;
  if(icon){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    path.setAttribute('d',paths[icon]);svg.append(path);b.append(svg);
  }
  if(compact){b.title=name;b.setAttribute('aria-label',name);}
  else b.append(name);
  return b;
}
function field(label,node){
  node.setAttribute('aria-label',label);
  return el('label','field',el('span','caption',label),node);
}
function select(items,initial,change){
  const list=el('select','control');
  for(const [id,title] of items)list.add(new Option(title,id));
  list.value=initial;
  list.onchange=()=>change(list.value);
  return list;
}
function nameInput(value,change){
  const input=el('input','control');
  input.value=value;input.maxLength=31;input.spellcheck=false;
  input.oninput=()=>change(input.value);
  input.onchange=()=>change(input.value=input.value.trim());
  return input;
}

// Small, deterministic pixel landscapes, drawn locally for the planet picker.
function chileSky(c,name){
  const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
  const port=name==='Valparaiso',snow=name==='Portillo',valley=name==='Valle de Colchagua';
  const night='#231e4d',light='#fffad7',ice='#9bcdeb',blue='#3978b5',red='#e54a3f',gold='#ffbb40';
  for(let y=0;y<48;y++)rect('hsl('+(snow?225-y:256+3*y)+' 76% '+(22+y*1.5)+'%)',0,y,208,1);
  for(let i=0;i<42;i++)rect(ice,(i*83)%208,(i*i+7*i)%23,1,1);
  for(let i=-12;i<=12;i++){
    const w=Math.round(Math.sqrt(144-i*i));
    rect(i<1?light:gold,165-w,19+i,2*w,1);
  }
  for(const [x,y] of [[109,15],[136,9],[185,12],[152,19],[197,23]]){
    for(let i=0;i<39-y;i++){
      const w=Math.floor(i*1.3);
      rect(i<6?light:'#a47193',x-w,y+i,w+1,1);
      rect(i<5?ice:'#585788',x+1,y+i,w,1);
      if(i<12)rect(i<8?light:'#ae93aa',x-w+2,y+i,3,1);
    }
  }
  for(let x=0;x<208;x++)rect(night,x,Math.round(32+3*Math.sin(x/9)),1,20);
  if(port){
    rect('#158eae',0,41,208,7);
    for(let i=0;i<12;i++){
      const x=117+i*6,y=22+i+(i*7)%6;
      rect([gold,'#47c7b8',red][i%3],x,y,7,9);
      rect(night,x-1,y-1,9,2);rect(light,x+1,y+3,2,3);
    }
    for(let i=0;i<8;i++)rect(ice,129+9*i,43+3*(i%2),5,1);
  }else if(valley){
    rect(light,133,28,38,8);rect(red,131,26,42,3);
    for(let i=0;i<8;i++)rect(night,135+i*4,31,2,5);
    for(let i=0;i<12;i++)for(let j=0;j<12;j++)
      rect(i%2?'#afcc54':'#598441',120+i*6-j+Math.floor(i*j/8),36+j,4,1);
  }else if(snow){
    rect('#47b7d5',0,37,208,11);
    rect(gold,133,28,45,10);rect(light,133,27,45,2);
    for(let i=0;i<10;i++)for(let j=0;j<2;j++)rect(night,136+i*4,30+j*4,2,2);
    for(let i=0;i<6;i++)rect(ice,131+9*i,39+3*(i%2),6,1);
  }else{
    for(let i=0;i<15;i++){
      const h=5+(i*7)%14,x=108+6*i;
      rect(night,x,43-h,5,h);
      for(let y=44-h;y<41;y+=3)rect(i%2?gold:ice,x+2,y,2,1);
    }
    rect(night,142,12,10,32);rect(blue,143,14,8,26);rect(ice,144,14,3,26);
    for(let y=15;y<40;y+=3)rect('#395794',143,y,8,1);
  }
  rect(light,182,22,1,19);rect(light,183,22,13,8);
  rect(blue,183,22,5,4);rect(light,185,23,1,2);rect(red,183,26,13,4);
}
const hues=[230,191,8,110,30,205,352,156,21,254];
function landscape(world,name){
  const canvas=el('canvas','sky'),c=canvas.getContext('2d');
  canvas.width=208;canvas.height=48;canvas.setAttribute('aria-hidden','true');
  if(world===CHILE){
    chileSky(c,name);
    return canvas;
  }
  const hue=hues[world];
  const pixel=(x,y,l,s=70,h=hue,w=1,d=1)=>{
    c.fillStyle='hsl('+h+' '+s+'% '+l+'%)';c.fillRect(x,y,w,d);
  };
  for(let y=0;y<48;y++)pixel(0,y,8+y*.74,61,hue+36-y,208);
  for(let i=0;i<80;i++)pixel((i*47)%208,(i*i*17+i*3)%37,50+i%46,60);
  for(let y=-19;y<=19;y++)for(let x=-19;x<=19;x++){
    const r=x*x+y*y;
    if(r>360)continue;
    const band=Math.floor((y+Math.sin(x/8+y*.4)*2+x*.27)/3);
    const sun=Math.floor((Math.sqrt(361-r)-x-y)/6);
    const v=Math.max(13,28+sun*9+Math.round(Math.sin(band*11+world)*7));
    pixel(160+x,24+y,r>328?82:v,73,hue+band);
  }
  for(let x=-34;x<=34;x++){
    const y=Math.round(-.32*x+6*Math.sqrt(1-x*x/1156));
    pixel(160+x,24+y,86,77,hue+15,1,2);
    if(Math.abs(x)>19)pixel(160+x,24+y-4,64);
  }
  for(let j=0;j<3;j++)for(let x=0;x<208;x++){
    const y=Math.floor(37+j*5+Math.sin(x*.16+j*6.8)*3+Math.cos(x*.093+j)*3+Math.sin(x*.65+j));
    pixel(x,y,23-j*8,50,hue+28,1,48-y);
  }
  return canvas;
}

export function openTrackEditor({series,onUse,locked=false}){
  const dialog=el('dialog','editor');
  dialog.setAttribute('aria-label','Track editor');
  const status=box('status'),left=box('left'),right=box('right'),main=box('main',left,right);
  status.setAttribute('role','status');
  let library=[],unavailable=false;
  try{library=saved();}catch{unavailable=true;}
  let cup=validateSeries(series??library[0]??firstSeries()),active=0,baseline=JSON.stringify(cup);
  const current=()=>cup.rounds[active];
  const track=()=>cup.tracks[current().track-FIRST_TRACK];
  function report(text,error=false){
    status.textContent=text;status.classList.toggle('te-error',error);
  }
  function guard(fn){
    return async()=>{try{await fn();}catch(err){report(err.message,true);}};
  }
  function check(){
    try{validateSeries(cup);}
    catch(e){report(e.message,true);return;}
    report(locked?'Finish your race to switch cups.':unavailable?'Storage unavailable. Export to keep a copy.':
      baseline!==JSON.stringify(cup)?'Unsaved changes':'Ready to race');
  }
  const discard=()=>JSON.stringify(cup)===baseline || confirm('Discard unsaved track changes?');
  function replace(value){
    const next=value?validateSeries(value):{v:1,name:'New Cup',tracks:[{name:'Route 1',route:[],hills:[],hazards:[],pickups:[]}],
      rounds:[{track:FIRST_TRACK,laps:3,world:7}]};
    if(!discard())return;
    cup=next;active=0;baseline=JSON.stringify(cup);render();main.scrollTop=0;
  }
  function write(next){
    localStorage.setItem(libraryKey,JSON.stringify(next));
    library=next;refreshLibrary();
  }
  function save(){
    const value=validateSeries(cup);
    const entries=saved(),old=entries.find(item=>fold(item.name)===fold(value.name));
    if(old && JSON.stringify(old)!==JSON.stringify(value) && !confirm('Replace the saved copy of '+old.name+'?'))return;
    const next=[value,...entries.filter(x=>fold(x.name)!==fold(value.name))];
    if(next.length>24)throw Error('Library full. Export and delete a saved cup first.');
    write(next);baseline=JSON.stringify(value);
    right.querySelector('[aria-label="Delete saved cup"]').disabled=false;
    report('Saved on this device.');
  }
  function removeSaved(){
    const entries=saved(),key=fold(cup.name);
    if(!entries.some(x=>fold(x.name)===key))return;
    if(confirm('Delete the saved copy of '+cup.name+' from this browser?')){
      write(entries.filter(x=>fold(x.name)!==key));render();report('Saved copy deleted. Your draft is still open.');
    }
  }
  const loader=box('loader');
  function refreshLibrary(){
    const list=select([['','Load cup'],['new','New cup'],['sample','Frontier Cup · example'],
      ['chile','Chile Central · 4 races'],...library.map((s,i)=>[i,s.name])],'',value=>{
      list.value='';
      if(value==='new')replace();
      else if(value==='chile')replace(chileSeries());
      else if(value!=='')replace(value==='sample'?exampleSeries():library[+value]);
    });
    list.setAttribute('aria-label','Load cup');
    loader.replaceChildren(list);
  }
  const file=el('input');file.type='file';file.hidden=true;file.accept='.json,application/json';
  file.onchange=guard(async()=>{
    const input=file.files[0];file.value='';
    if(!input)return;
    if(input.size>65536)throw Error('Choose a cup file under 64 KB.');
    let next;
    try{next=JSON.parse(await input.text());}catch{throw Error('Choose a valid cup JSON file.');}
    replace(next);
  });
  function download(){
    const value=validateSeries(cup),a=el('a');
    a.href=URL.createObjectURL(new Blob([JSON.stringify(value)],{type:'application/json'}));
    a.download=fold(value.name).replaceAll(' ','-')+'.cup.json';a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),5000);report('Cup exported.');
  }
  const close=()=>{if(discard())dialog.close();};
  dialog.oncancel=e=>{e.preventDefault();close();};
  const parent=document.querySelector('dialog[open]');
  const dismiss=()=>dialog.close();
  parent?.addEventListener('close',dismiss);
  dialog.onclose=()=>{
    parent?.removeEventListener('close',dismiss);
    dialog.remove();
  };
  const board=trackBoard({track:track()??firstSeries().tracks[0],onChange({route,hills,hazards,pickups}){
    Object.assign(track(),{route,hills,hazards,pickups});
    check();drawList();
  }});
  function createTrack(duplicate=false){
    let n=1;
    while(cup.tracks.some(t=>fold(t.name)==='route '+n))n++;
    const source=duplicate?structuredClone(track()):{route:[],hills:[],hazards:[],pickups:[]};
    cup.tracks.push({...source,name:'Route '+n});
    const next={...current(),track:FIRST_TRACK+cup.tracks.length-1};
    cup.rounds.push(next);active=cup.rounds.length-1;
    render();
    left.querySelector('input').select();
  }
  function deleteTrack(){
    const id=current().track;
    if(!confirm('Remove '+track().name+' and all its rounds from this draft?'))return;
    cup.tracks.splice(id-FIRST_TRACK,1);
    cup.rounds=cup.rounds.filter(r=>r.track!==id);
    for(const r of cup.rounds)if(r.track>id)r.track--;
    if(!cup.rounds.length)cup.rounds.push({track:cup.tracks.length?FIRST_TRACK:37,laps:3,world:7});
    active=Math.min(active,cup.rounds.length-1);render();
  }
  function drawTrack(){
    const t=track(),add=action('New track',()=>createTrack(),'add');
    add.disabled=cup.tracks.length>=MAX_TRACKS || cup.rounds.length>=MAX_ROUNDS;
    add.title=add.disabled?'Up to eight tracks and twelve rounds per cup':'Add a new route and round';
    const tools=box('row',add);
    if(t){
      const copy=action('Duplicate track',()=>createTrack(true),'copy',true);
      copy.disabled=add.disabled;
      tools.prepend(field('Track name',nameInput(t.name,name=>{
        t.name=name;drawList();drawPlanet();check();
        right.querySelector('[aria-label="Round track"]').selectedOptions[0].textContent=name;
      })));
      tools.append(copy,action('Delete track',deleteTrack,'remove',true));
      board.setTrack(t);left.replaceChildren(tools,board.element);
    }else{
      const title=trackName(cup,current().track);
      tools.prepend(el('h3','name',title));
      const preview=coursePreview();preview.update(current().track,[[current().track,current().laps]]);
      left.replaceChildren(tools,box('fixed',el('strong','big',String(current().track).padStart(2,'0')),
        preview.element,el('strong','',title+' · Read only'),
        el('span','','Choose a planet and lap count for this round, or add your own track to draw a route.')));
    }
  }
  const rounds=box('rounds');
  function move(dir){
    const target=active+dir;
    [cup.rounds[active],cup.rounds[target]]=[cup.rounds[target],cup.rounds[active]];
    active=target;render();
  }
  function drawList(){
    rounds.replaceChildren();
    cup.rounds.forEach(({track:id,laps,world},i)=>{
      const selected=i===active,invalid=id>=FIRST_TRACK && courseProblem(cup.tracks[id-FIRST_TRACK]);
      const num=el('span','index',String(i+1).padStart(2,'0'));
      const name=el('strong','title',venueName(world,trackName(cup,id))||'Untitled');
      const pick=action('',()=>{if(i!==active){active=i;render();}});
      pick.className='te-pick';pick.setAttribute('aria-pressed',selected);
      pick.append(num,box('summary',name,el('span','',worlds[world]+' · '+laps+(laps===1?' lap':' laps')+(invalid?' · Incomplete':''))));
      pick.title=trackName(cup,id);
      const row=box('round',pick);
      if(selected){
        const up=action('Move round up',()=>move(-1),'up',true),down=action('Move round down',()=>move(1),'down',true);
        const remove=action('Remove round',()=>{
          cup.rounds.splice(active,1);active=Math.min(active,cup.rounds.length-1);render();
        },'remove',true);
        up.disabled=!i;down.disabled=i===cup.rounds.length-1;remove.disabled=cup.rounds.length===1;
        row.classList.add('te-selected');row.append(up,down,remove);
      }
      rounds.append(row);
    });
  }
  function drawPlanet(){
    const r=current(),title=trackName(cup,r.track);
    const scenery=right.querySelector('.te-planet');
    scenery.querySelector('canvas')?.remove();
    scenery.prepend(landscape(r.world,title));
    scenery.querySelector('.te-weather').textContent=conditions(r.world,title);
  }
  function render(){
    drawTrack();
    const r=current();
    const name=field('Championship',nameInput(cup.name,value=>{
      cup.name=value;remove.disabled=!library.some(s=>fold(s.name)===fold(value));check();
    }));
    const remove=action('Delete saved cup',guard(removeSaved),'remove',true);
    remove.disabled=!library.some(s=>fold(s.name)===fold(cup.name));
    const add=action('Add round',()=>{
      cup.rounds.push({...current()});active=cup.rounds.length-1;render();
    },'add');
    add.disabled=cup.rounds.length>=MAX_ROUNDS;
    const trackOptions=[...cup.tracks.map((t,i)=>[i+FIRST_TRACK,t.name]),[37,'Switchback 37'],
      ...Array.from({length:36},(_,i)=>[i+1,'Track '+(i+1)])];
    const circuit=select(trackOptions,r.track,id=>{r.track=+id;render();});
    const laps=select(Array.from({length:9},(_,i)=>[i+1,i+1]),r.laps,value=>{
      r.laps=+value;
      if(!track())drawTrack();
      drawList();check();
    });
    const planet=select([7,8,9,CHILE,0,1,2,3,4,5,6].map(id=>[id,worlds[id]]),r.world,id=>{
      r.world=+id;drawList();drawPlanet();check();
    });
    const scenery=box('planet');
    const weather=el('span','weather');
    scenery.append(box('world',field('Planet',planet),weather));
    drawList();
    right.replaceChildren(box('row',name,remove),box('row',el('h3','name','Race schedule'),add),rounds,
      box('detail',el('div','caption','Round '+(active+1)+' of '+cup.rounds.length),
        box('row',field('Round track',circuit),field('Laps',laps)),scenery),
      el('p','note','After the final round, the schedule repeats. Career progress and shops stay the same.'));
    drawPlanet();
    const selected=rounds.querySelector('.te-selected');
    if(selected.offsetTop<rounds.scrollTop || selected.offsetTop+selected.offsetHeight>rounds.scrollTop+rounds.clientHeight)
      rounds.scrollTop=selected.offsetTop;
    check();
  }
  refreshLibrary();
  const use=action('Use championship',guard(()=>{
    onUse(validateSeries(cup));dialog.close();
  }),'play');
  use.disabled=locked;use.classList.add('te-go');
  dialog.append(box('head',el('h2','heading',el('span','flag'),'Track editor'),loader,
    action('Import cup',()=>file.click(),'import',true),file,action('Export cup',guard(download),'export',true),
    action('Close track editor',close,'close',true)),main,
    box('foot',status,action('Save cup',guard(save),'save'),use));
  document.body.append(dialog);dialog.showModal();render();
}
