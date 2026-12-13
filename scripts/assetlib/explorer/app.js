'use strict';
const groups={
  Library:{all:'All assets',modified:'Modified'},
  Graphics:{characters:'Characters',vehicles:'Vehicles',frames:'Race frames',planets:'Planets',tracks:'Tracks',interface:'Interface',effects:'Effects',equipment:'Equipment',cinematics:'Cinematics',palettes:'Palettes'},
  Audio:{voices:'Announcer',music:'Music',instruments:'Instruments',sounds:'Sound effects'},
  Data:{text:'Text',gameplay:'Gameplay',demos:'Demos',resources:'Resources',unknown:'Unknown'}
};
const names=Object.assign({},...Object.values(groups)), cats=Object.keys(names);
let items,lookup,modified,visible,selected,timer,gameplayActive,category='characters',list=false,version=0,editing=false;
const undo=new Set();
const mobile=()=>matchMedia('(max-width:920px)').matches;
const file=(a,type='preview')=>'/file/'+a.id+'/'+type+'?v='+version;
const size=n=>n<1024?n+' B':(n/1024).toFixed(1)+' KB';
const isImage=a=>(a.preview||a.path).endsWith('.png');
const isAudio=a=>(a.preview||a.path).endsWith('.wav');
const sym=a=>isImage(a)?'image':a.category;
function nav(){
  const n=$('nav');n.replaceChildren();
  for(const [label,group] of Object.entries(groups)){
    n.append(el('h3',label));
    if(label==='Library'){
      const open=el('a','Gameplay editor','open-editor');open.href='/editor';open.prepend(icon('tuning'));
      if(gameplayActive){open.append(el('span','Active'));open.classList.add('tuned');}
      n.append(open);
      const graphics=el('a','Graphics editor','open-editor');graphics.href='/graphics';graphics.prepend(icon('image'));
      n.append(graphics);
    }
    for(const [key,text] of Object.entries(group)){
      const count=key==='all'?items.length:key==='modified'?modified.size:items.filter(i=>i.category===key).length;
      if(!count && key!=='modified')continue;
      const b=button(text,()=>{category=key;$('q').value='';$('nav').classList.remove('open');render();},key);
      if(!list && key==='modified') b.title='Local replacements';
      if(category===key&&!$('q').value)b.className='active';
      b.append(el('span',fmt(count)));n.append(b);
    }
  }
}
function render(id,open=false) {
  const query=$('q').value.trim().toLowerCase();
  visible=items.filter(a=>query?a.search.includes(query):category==='all'||(category==='modified'?modified.has(a.id):a.category===category));
  nav();
  $('heading').textContent=query?'Search results':names[category];
  $('count').textContent=fmt(visible.length);
  $('list').setAttribute('aria-pressed',String(list));$('grid').setAttribute('aria-pressed',String(!list));
  const grid=$('results');grid.className=list?'list':'';grid.replaceChildren();
  for(const a of visible){
    const b=button('',()=>choose(a,true),null,'tile'+(modified.has(a.id)?' modified':''));
    b.id='tile-'+a.id;b.title=a.name;
    const pic=el('div',undefined,'thumbnail');
    if(isImage(a)){
      const img=el('img');img.loading='lazy';img.alt='';
      img.src=file(a,modified.has(a.id)&&a.path.endsWith('.png')?'edit':'preview');pic.append(img);
    }else pic.append(icon(a.category));
    b.append(pic,el('strong',a.name),el('small',a.format+' · '+size(a.bytes)));
    grid.append(b);
  }
  if(!visible.length) grid.append(el('p',query?'No matches. Try a driver, a track or a file name.':
    gameplayActive?'Gameplay settings are active. There are no artwork, audio or track replacements.':'No replacements yet. Select a driver, race frame, voice clip or track and choose Replace.','empty'));
  grid.parentElement.scrollTop=0;
  const a=visible.find(a=>a.id===id)||visible[0];
  choose(a,open); if(id&&a)$('tile-'+a.id).scrollIntoView({block:'nearest'});
}
function choose(a,open) {
  if(selected)$('tile-'+selected.id)?.classList.remove('selected');
  selected=a;
  if(a)$('tile-'+a.id).classList.add('selected');
  inspect(a,true);
  if(mobile()&&a&&open)$('inspector').classList.add('open');
}
function related(a){
  const link=button('',()=>{$('q').value='';category=a.category;render(a.id,true);},sym(a));
  link.append(el('span',a.name),el('small',a.format),icon('next'));return link;
}
function download(a,label,mode) {
  const b=el('a',label);b.href=file(a,mode);b.download='';b.prepend(icon('export'));return b;
}
async function edit(a,op,data=''){
  if(editing)return;
  editing=true;
  try{
    const response=await request('/'+op+'/'+a.id,data);
    version++;modified=new Set(response.modified);undo.add(a.id);
    const scroll=$('results').parentElement.scrollTop;
    render(a.id,true);
    $('results').parentElement.scrollTop=scroll;
    notify(op==='restore'?'Original restored.':op==='undo'?'Previous version restored.':response.changed.includes(a.id)?'Replacement saved. Play with mods to test it.':'This replacement matches the original in game.');
  }catch(e){notify(e.message,true);}
  finally{editing=false;}
}
function picker(a){
  const input=el('input');input.type='file';input.accept='.'+a.path.split('.').at(-1);
  input.onchange=()=>{if(input.files[0])edit(a,'replace',input.files[0]);};
  input.click();
}
function imagePreview(a,container,mode){
  const bar=el('div',undefined,'row toolbar'),stage=el('div',undefined,'preview'),extra=el('div',undefined,'row extra');
  const im=el('img'),indicator=el('span');im.alt=a.name;
  const variant=el('div',undefined,'row extra'),legend=el('p',undefined,'fine');
  const legends={
    'route.png':'S marks the start. Numbers show checkpoints. Arrows show local AI targets, and + marks a crossing.',
    'collision.png':'Gray is clear, amber deflects, red triggers recovery and black is off the road. Speed and height also affect collisions.'
  };
  let description=a.name;
  let zoom=0;
  function resize(step){
    if(!im.naturalWidth)return;
    const fit=Math.min((stage.clientWidth-2)/im.naturalWidth,(stage.clientHeight-2)/im.naturalHeight);
    if(!step) zoom=fit>=1?Math.floor(fit):fit;
    else zoom=Math.min(16,Math.max(.0625,zoom*(step===1?2:.5)));
    im.style.width=Math.round(im.naturalWidth*zoom)+'px';
    indicator.textContent=zoom<1?Math.round(zoom*100)+'%':Number(zoom.toFixed(2))+'×';
  }
  function tool(sym,name,fn){const b=button('',fn,sym,'icon');b.title=name;b.setAttribute('aria-label',name);return b;}
  bar.append(tool('minus','Zoom out',()=>resize(-1)),indicator,tool('plus','Zoom in',()=>resize(1)),
    tool('expand','Expand preview',()=>{
      const large=im.cloneNode(); large.style.width='';$('largeName').textContent=description;
      $('bigPic').replaceChildren(large);$('large').showModal();
    }));
  im.onload=()=>resize(0);im.onerror=()=>notify('Preview unavailable. Refresh the library.',true);
  im.src=file(a,mode);stage.append(im);
  container.append(bar,stage);
  if(a.animation){
    const canvas=el('canvas');canvas.width=canvas.height=48;canvas.style.width='192px';canvas.hidden=true;
    stage.append(canvas);
    const sheet=el('img');sheet.src=file(a,'animation');let frame=0;
    const b=button('Rotate',()=>{
      if(canvas.hidden){
        if(!sheet.naturalWidth)return;
        canvas.hidden=false;im.hidden=true;bar.hidden=true;
        b.replaceChildren(icon('pause'),'Stop');
        const draw=()=>{const ctx=canvas.getContext('2d');ctx.clearRect(0,0,48,48);
          ctx.drawImage(sheet,48*(frame++%32),0,48,48,0,0,48,48);};
        draw();timer=setInterval(draw,100);
      }else{
        clearInterval(timer);canvas.hidden=true;im.hidden=false;bar.hidden=false;b.replaceChildren(icon('play'),'Rotate');
      }
    },'play','control');
    b.disabled=!sheet.naturalWidth;sheet.onload=()=>b.disabled=false;extra.append(b);
  }
  if(a.paints?.length){
    const select=el('select');select.setAttribute('aria-label','Palette');
    select.add(new Option('Default colors','preview'));
    a.paints.forEach((p,i)=>{if(p!==a.path)select.add(new Option('Palette '+(i+1),'paint'+i));});
    select.onchange=()=>{
      if(im.hidden)extra.querySelector('button').click();
      if(variant.firstChild)variant.firstChild.selectedIndex=0;
      description=a.name+' · '+select.selectedOptions[0].text;im.src=file(a,select.value);
    };extra.append(select);
  }
  if(extra.childElementCount)container.append(extra);
  if(a.attachments?.some(p=>p.endsWith('.png'))){
    const select=el('select');select.setAttribute('aria-label','Image view');
    select.add(new Option(({tracks:'Full map',vehicles:'Showroom',planets:'Terrain'})[a.category]||'Main view',mode));
    const labels={route:'Route and checkpoints',collision:'Collision responses',terrain:'Terrain',foreground:'Foreground',
      minimap:'Minimap',indices:'Tile indices',decals:'Decals',palette:'Palette',rotation:'Rotation strip',sheet:'All racing frames'};
    a.attachments.forEach((p,i)=>{
      if(!p.endsWith('.png'))return;
      const label=p.split('/').at(-1).slice(0,-4);
      select.add(new Option(labels[label]||label,'image'+i));
    });
    select.onchange=()=>{
      if(im.hidden)extra.querySelector('button').click();
      const palette=extra.querySelector('select');if(palette)palette.selectedIndex=0;
      description=a.name+' · '+select.selectedOptions[0].text;
      const selected=a.attachments[Number(select.value.replace('image',''))];
      legend.textContent=legends[selected?.split('/').at(-1)]||'';
      legend.hidden=!legend.textContent;
      im.src=file(a,select.value);
    };
    legend.hidden=true;variant.append(select);container.append(variant,legend);
  }
}
function inspect(a,edited) {
  clearInterval(timer);const c=$('selection');c.querySelector('audio')?.pause();c.replaceChildren();$('inspector').scrollTop=0;
  if(!a){c.append(el('p','Choose an asset to see its details.','fine'));return;}
  const has=modified.has(a.id);
  if(has){
    const toggle=el('div',undefined,'extra row');
    for(const [show,label] of [[false,'Original'],[true,'Modified']]){
      const b=button(label,()=>inspect(a,show),'','control');b.setAttribute('aria-pressed',String(edited===show));toggle.append(b);
    }
    c.append(toggle);
  }
  const useEdit=has&&edited;
  const mode=useEdit&&a.category!=='tracks'?'edit':'preview';
  if(isImage(a))imagePreview(a,c,mode);
  else{
    const stage=el('div',undefined,'preview');stage.style.marginTop='14px';c.append(stage);
    if(isAudio(a)){const audio=el('audio');audio.controls=true;audio.preload='metadata';audio.src=file(a,mode);stage.append(audio);}
    else{
      const pre=el('pre','Loading…');stage.append(pre);
      fetch(file(a,mode)).then(r=>r.arrayBuffer()).then(buf=>{
        if(/\.(txt|json)$/.test(a.path))pre.textContent=new TextDecoder().decode(buf)||'Empty slot';
        else pre.textContent=Array.from(new Uint8Array(buf,0,Math.min(buf.byteLength,512)),(v,i)=>
          (i&&i%8===0?'\n':'')+v.toString(16).padStart(2,'0')).join(' ')+(buf.byteLength>512?'\n…':'');
      }).catch(()=>pre.textContent='Preview unavailable.');
    }
  }
  c.append(el('h2',a.name));
  const meta=el('div',undefined,'row meta');meta.append(icon(sym(a)));
  if(a.width)meta.append(el('span',a.width+' × '+a.height));
  meta.append(el('span',a.format),el('span',size(a.bytes)));c.append(meta);
  if(a.palette?.length){
    const pal=el('div',undefined,'pal');
    for(const [i,color] of a.palette.slice(0,32).entries()){
      const sw=el('span',undefined,'swatch');sw.style.backgroundColor=color;sw.title='Original '+i+' · '+color;pal.append(sw);
    }
    c.append(pal);
    if(useEdit)c.append(el('p','Original palette','fine'));
  }
  if(a.details?.sharedArt)c.append(el('p',a.details.sharedArt,'fine'));
  if(a.category==='tracks'){
    const row=el('div',undefined,'row extra'), select=el('select');select.setAttribute('aria-label','Laps');
    for(let i=1;i<=9;i++)select.add(new Option(i+' lap'+(i===1?'':'s'),i));
    select.value=a.details.laps;
    const save=button('Save laps',async()=>{
      try{
        const response=await fetch(file(a,'download'));
        if(!response.ok)throw Error('Cannot load original track.');
        const obj=await response.json();obj.laps=Number(select.value);
        await edit(a,'replace',JSON.stringify(obj,null,2)+'\n');
      }catch(e){notify(e.message,true);}
    },'modified','control');
    if(useEdit)fetch(file(a,'edit')).then(r=>r.json()).then(d=>select.value=d.laps).catch(()=>notify('Cannot read lap override.',true));
    row.append(select,save);c.append(row);
  }
  const actions=el('div',undefined,'actions');
  const dl=download(a,'Export',useEdit?'downloadEdit':'download');dl.classList.add('primary');actions.append(dl);
  if(a.category==='gameplay'){
    const link=el('a','Open editor','control');link.href='/editor';link.prepend(icon('tuning'));actions.append(link);
  }
  if(a.editable)actions.append(button('Replace',()=>picker(a),'replace'));
  if(has)actions.append(button('Restore',()=>edit(a,'restore'),'restore'));
  if(undo.has(a.id))actions.append(button('Undo',()=>edit(a,'undo')));
  if(a.related.length){
    const links=el('div',undefined,'links');
    for(const id of a.related.slice(0,3))links.append(related(lookup.get(id)));
    c.append(el('h3','Related assets'),links);
    if(a.related.length>3){
      const more=button('Show '+(a.related.length-3)+' more',()=>{
        for(const id of a.related.slice(3))links.append(related(lookup.get(id)));more.remove();
      },'plus');links.append(more);
    }
  }
  c.append(actions);
  const tips={characters:'64 × 64 PNG · 15 opaque colors and transparency',frames:'48 × 48 PNG · Keep the original palette and transparency',
    effects:'48 × 48 PNG · Keep the original palette and transparency',tracks:'Only the lap count is editable. Track art stays the same.',
    voices:'Mono 16-bit PCM · '+a.details?.rate+' Hz · '+a.details?.frames+' samples'};
  if(a.editable)c.append(el('p',tips[a.category],'fine'));
  else c.append(el('p',a.category==='gameplay'?'Original data. Tune supported values in the gameplay editor.':'Export only','fine'));
  if(a.preview && a.path!==a.preview)c.append(download(a,'Export '+(a.category==='tracks'?'map':'preview'),'downloadPreview'));
  if(a.attachments?.length){
    const files=el('details');files.append(el('summary','Additional files'));
    const links=el('div',undefined,'links');
    for(const [i,path] of a.attachments.entries())links.append(download(a,path.split('/').at(-1),'extra'+i));
    files.append(links);c.append(files);
  }
  const more=el('details'),props=el('dl');more.append(el('summary','Source and details'),props);
  for(const [key,value] of Object.entries({file:a.path,...a.details,source:a.source,sha256:a.sha256})){
    if(value===null||value===undefined)continue;
    props.append(el('dt',key),el('dd',typeof value==='object'?JSON.stringify(value):String(value)));
  }
  c.append(more);
}
$('toggle').onclick=()=>$('nav').classList.toggle('open');
$('close').onclick=()=>{$('inspector').classList.remove('open');clearInterval(timer);$('selection').querySelector('audio')?.pause();};
$('q').oninput=()=>render();
$('list').onclick=()=>{list=true;render(selected?.id);};
$('grid').onclick=()=>{list=false;render(selected?.id);};
$('coverage').onclick=()=>$('info').showModal();
$('dismiss').onclick=()=>$('info').close();
$('shrink').onclick=()=>$('large').close();
document.addEventListener('keydown',e=>{
  if(e.key==='/'&&e.target.tagName!=='INPUT'){e.preventDefault();$('q').focus();}
  if(e.key==='Escape'&&!document.querySelector('dialog[open]')){$('nav').classList.remove('open');if(mobile())$('close').click();}
});
$('play').onclick=()=>play();
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
request('/catalog').then(data=>{
  token=data.token;gameplayActive=data.gameplay;modified=new Set(data.modified);items=data.items;
  items.sort((a,b)=>cats.indexOf(a.category)-cats.indexOf(b.category));
  lookup=new Map(items.map(a=>[a.id,a]));
  for(const a of items)a.search=[a.name,a.id,names[a.category],a.path,a.text,a.details?.homePlanet,a.details?.role,a.source?.cpu].join(' ').toLowerCase();
  for(const [name,n] of Object.entries(data.coverage)){
    const row=el('div',undefined,'row');row.append(el('span',name),el('strong',fmt(n)+' B'));$('breakdown').append(row);
  }
  $('breakdown').append(el('p',fmt(items.filter(a=>a.editable).length)+' assets support replacements. Originals and changes stay on this computer.','fine'));
  render();
}).catch(e=>notify('Library unavailable. '+e.message,true));
