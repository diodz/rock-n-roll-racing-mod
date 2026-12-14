import {trackBoard} from './track-board.js';
import {FIRST_TRACK,MAX_TRACKS,MAX_ROUNDS,worlds,climates,trackName,firstSeries,exampleSeries,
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
const hues=[230,191,8,110,30,205,352,156,21,254];
function landscape(world){
  const canvas=el('canvas','sky'),c=canvas.getContext('2d');
  canvas.width=208;canvas.height=48;canvas.setAttribute('aria-hidden','true');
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
      ...library.map((s,i)=>[i,s.name])],'',value=>{
      list.value='';
      if(value==='new')replace();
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
        t.name=name;drawList();check();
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
      const name=el('strong','title',trackName(cup,id)||'Untitled');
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
    const planet=select([7,8,9,0,1,2,3,4,5,6].map(id=>[id,worlds[id]]),r.world,id=>{
      r.world=+id;drawList();drawPlanet();check();
    });
    const scenery=box('planet');
    const weather=el('span','weather');
    scenery.append(box('world',field('Planet',planet),weather));
    function drawPlanet(){
      scenery.querySelector('canvas')?.remove();
      scenery.prepend(landscape(r.world));
      weather.textContent=climates[r.world];
    }
    drawPlanet();drawList();
    right.replaceChildren(box('row',name,remove),box('row',el('h3','name','Race schedule'),add),rounds,
      box('detail',el('div','caption','Round '+(active+1)+' of '+cup.rounds.length),
        box('row',field('Round track',circuit),field('Laps',laps)),scenery),
      el('p','note','After the final round, the schedule repeats. Career progress and shops stay the same.'));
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
