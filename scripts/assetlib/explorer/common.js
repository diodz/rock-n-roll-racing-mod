'use strict';
let token,noticeTimer;
const $ = id=>document.getElementById(id);
const paths={
  back:'M21 12H4M12 4l-8 8 8 8',bookmark:'M5 3h14v18l-7-5-7 5z',
  economy:'M3 11a6 2.7 0 1 1 12 0a6 2.7 0 1 1-12 0M3 11v8c0 3 12 3 12 0v-8M3 15c0 3 12 3 12 0M9 8V5a6 2.7 0 0 1 12 0v10c0 1-3 2-6 2M9 5c0 3 12 3 12 0M15 12q6 0 6-3',
  upgrades:'M14 4a6 6 0 0 0-2 7l-9 8 2 3 9-9a6 6 0 0 0 7-7l-4 4-3-3 4-4q-2-1-4 1',
  tuning:'M3 5h3m4 0h11M3 12h11m4 0h3M3 19h5m4 0h9M6 5a2 2 0 1 0 4 0 2 2 0 0 0-4 0M14 12a2 2 0 1 0 4 0 2 2 0 0 0-4 0M8 19a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  trash:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  upload:'M12 16V3M7 8l5-5 5 5M4 16v5h16v-5',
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

const el=(tag,text,cls)=>{
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;
};
function button(text,action,symbol,cls) {
  const b=el('button',text,cls);b.onclick=action;
  if(symbol)b.prepend(icon(symbol));
  return b;
}

const fmt=n=>n.toLocaleString('en-US');

function notify(text,error=false) {
  clearTimeout(noticeTimer); const box=$('notice');box.className=error?'error':'';
  box.textContent=text;box.hidden=false;noticeTimer=setTimeout(()=>box.hidden=true,error?7200:3500);
}
async function request(route,body=null,headers={}) {
  const res=await fetch(route,body===null?{}:{method:'POST',body,headers:{'X-Asset-Token':token,...headers}});
  const data=await res.json(); if(!res.ok)throw Error(data.error);return data;
}

async function play(revision,graphicsRevision){
  const win=window.open('about:blank','_blank');if(win)win.opener=null;
  $('play').disabled=true;
  try{
    const res=await request('/play','',graphicsRevision?{'X-Graphics-Revision':graphicsRevision}:
      revision?{'X-Gameplay-Revision':revision}:{});
    if(win)win.location.replace(res.url);else location.assign(res.url);
    notify(graphicsRevision?'Remastered preview opened.':res.changed.length?'Game opened with '+res.changed.length+(res.changed.length===1?' change.':' changes.'):'Game opened with original assets. No replacements are active.');
  }catch(e){win?.close();notify(e.message,true);}
  finally{$('play').disabled=false;}
};
