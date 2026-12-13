'use strict';
const $ = id=>document.getElementById(id);
const paths={
  menu:'M3 6h18M3 12h18M3 18h18',close:'M5 5l14 14M5 19 19 5',search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6',
  play:'M5 3l15 9-15 9Z',grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  list:'M4 5h.1M4 12h.1M4 19h.1M9 5h12M9 12h12M9 19h12',plus:'M5 12h14M12 5v14',minus:'M5 12h14',
  expand:'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',next:'M9 6l6 6-6 6',
  all:'M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  modified:'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4',
  characters:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21v-2a8 6 0 1 1 16 0v2z',
  vehicles:'M3 11l3-6h12l3 6M2 11h20v8H2zM5 15h2M17 15h2M5 19v2M19 19v2',
  frames:'M3 2v20M3 4q4-3 9 0t9 0v11q-4 3-9 0T3 15M3 9q4-3 9 0t9 0M9 3v11M15 5v11',
  planets:'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M4 12C-5 22 7 19 16 13S24 3 18 6',
  tracks:'M6 13a4 4 0 1 0 4 4V7a4 4 0 1 1 4 4',
  interface:'M2 4h20v14H2zM12 18v3M8 21h8',equipment:'M3 7h18v13H3zM8 7V4h8v3M3 13h18M11 12h2v3h-2z',
  effects:'M13 2 9 10H3l8 4-1 8 6-8h5l-6-4z',
  cinematics:'M2 5h20v14H2zM7 5v14M17 5v14M2 10h5M17 10h5M2 14h5M17 14h5',
  palettes:'M12 2a10 10 0 1 0 0 20c5 0-3-7 4-7 11 0 5-13-4-13zM6 12h1M9 7h1M14 6h1M17 10h1',
  voices:'M9 5a3 3 0 1 1 6 0v6a3 3 0 1 1-6 0zM5 10v1a7 7 0 0 0 14 0v-1M12 18v4M9 22h6',
  music:'M9 17V6l11-3v12M9 10l11-3M9 17a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0M20 15a3.5 3 0 1 1-7 0 3.5 3 0 1 1 7 0',
  instruments:'M5 3v5m0 4v9M12 3v11m0 4v3M19 3v3m0 4v11M3 8h4v4H3zM10 14h4v4h-4zM17 6h4v4h-4z',
  sounds:'M2 10v4M6 6v12M10 2v20M14 7v10M18 4v16M22 10v4',text:'M5 2h10l5 5v15H5zM14 2v6h6M9 12h7M9 16h5',
  gameplay:'M7 6h10q3 0 4 5l1 7q-1 4-6-1H8q-5 5-6 1l1-7q1-5 4-5M5 12h5M7.5 9.5v5M16 11h.2M18 14h.2',
  resources:'M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5M12 12v10',unknown:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M9 9q0-4 4-3t1 5q-2 1-2 3M12 18h.1',
  image:'M3 4h18v16H3zM3 17l6-6 5 5 2-2 5 5M15 8h.3',
  export:'M12 2v13M7 10l5 5 5-5M4 16v5h16v-5',replace:'M3 7h18l-4-4M21 17H3l4 4',
  restore:'M3 5v6h6M3 11a9 9 0 1 1 3 8',pause:'M7 4v16M17 4v16'
};
function icon(key) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
  const p=document.createElementNS(svg.namespaceURI,'path'); p.setAttribute('d',paths[key]||paths.resources);
  if(key==='play'||key==='grid') p.setAttribute('fill','currentColor');
  svg.append(p);return svg;
}
document.querySelectorAll('[data-icon]').forEach(n=>n.prepend(icon(n.dataset.icon)));
const groups={
  Library:{all:'All assets',modified:'Modified'},
  Graphics:{characters:'Characters',vehicles:'Vehicles',frames:'Race frames',planets:'Planets',tracks:'Tracks',interface:'Interface',effects:'Effects',equipment:'Equipment',cinematics:'Cinematics',palettes:'Palettes'},
  Audio:{voices:'Announcer',music:'Music',instruments:'Instruments',sounds:'Sound effects'},
  Data:{text:'Text',gameplay:'Gameplay',demos:'Demos',resources:'Resources',unknown:'Unknown'}
};
const names=Object.assign({},...Object.values(groups)), cats=Object.keys(names);
let items,lookup,token,modified,visible,selected,timer,noticeTimer,category='characters',list=false,version=0,editing=false;
const undo=new Set();
const mobile=()=>matchMedia('(max-width:920px)').matches;
const el=(tag,text,cls)=>{
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
};
function button(text,action,symbol,cls) {
  const b=el('button',text,cls);b.onclick=action;
  if(symbol)b.prepend(icon(symbol));
  return b;
}
const file=(a,type='preview')=>'/file/'+a.id+'/'+type+'?v='+version;
const fmt=n=>n.toLocaleString('en-US');
const size=n=>n<1024?n+' B':(n/1024).toFixed(1)+' KB';
const isImage=a=>(a.preview||a.path).endsWith('.png');
const isAudio=a=>(a.preview||a.path).endsWith('.wav');
const sym=a=>isImage(a)?'image':a.category;
function notify(text,error=false) {
  clearTimeout(noticeTimer); const box=$('notice');box.className=error?'error':'';
  box.textContent=text;box.hidden=false;noticeTimer=setTimeout(()=>box.hidden=true,error?7200:3500);
}
async function request(route,body=null) {
  const res=await fetch(route,body===null?{}:{method:'POST',body,headers:{'X-Asset-Token':token}});
  const data=await res.json(); if(!res.ok)throw Error(data.error);return data;
}
function nav(){
  const n=$('nav');n.replaceChildren();
  for(const [label,group] of Object.entries(groups)){
    n.append(el('h3',label));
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
  if(!visible.length) grid.append(el('p',query?'No matches. Try a driver, a track or a file name.':'No replacements yet. Select a driver, race frame, voice clip or track and choose Replace.','empty'));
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
  else c.append(el('p','Export only','fine'));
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
$('play').onclick=async()=>{
  const win=window.open('about:blank','_blank');if(win)win.opener=null;
  $('play').disabled=true;
  try{
    const res=await request('/play','');
    if(win)win.location.replace(res.url);else location.assign(res.url);
    notify(res.changed.length?'Game opened with '+res.changed.length+' edited assets.':'Game opened with original assets. No replacements are active.');
  }catch(e){win?.close();notify(e.message,true);}
  finally{$('play').disabled=false;}
};
request('/catalog').then(data=>{
  token=data.token;modified=new Set(data.modified);items=data.items;
  items.sort((a,b)=>cats.indexOf(a.category)-cats.indexOf(b.category));
  lookup=new Map(items.map(a=>[a.id,a]));
  for(const a of items)a.search=[a.name,a.id,names[a.category],a.path,a.text,a.details?.homePlanet,a.details?.role,a.source?.cpu].join(' ').toLowerCase();
  for(const [name,n] of Object.entries(data.coverage)){
    const row=el('div',undefined,'row');row.append(el('span',name),el('strong',fmt(n)+' B'));$('breakdown').append(row);
  }
  $('breakdown').append(el('p',fmt(items.filter(a=>a.editable).length)+' assets support replacements. Originals and changes stay on this computer.','fine'));
  render();
}).catch(e=>notify('Library unavailable. '+e.message,true));
