import {worlds,conditions,venueName,CHILE} from './track-data.js';

function overlay({number,total,world,title}){
  const pane=document.createElement('div');
  pane.className='world-fx';
  pane.dataset.world=world;
  if(world===CHILE)pane.dataset.region=title;
  pane.setAttribute('aria-hidden','true');
  if(world>=7){
    const air=document.createElement('div');
    air.className='world-air';
    pane.append(air);
  }
  const banner=document.createElement('div');
  banner.className='world-intro';
  const round=document.createElement('span'),name=document.createElement('strong');
  round.textContent='Round '+number+'/'+total;
  name.textContent=venueName(world,title);
  banner.append(round,worlds[world],world>=7?' · '+conditions(world,title):'',name);
  banner.addEventListener('animationend',()=>banner.remove(),{once:true});
  pane.append(banner);
  return pane;
}

// Keep atmospheric effects out of the frames used for simulation and rollback.
// The source canvas bounds follow split screens, letterboxing and touch layouts.
export function worldEffects(stage){
  let venue,observer,panes=[],setting,light=1;
  function clear(){
    observer.disconnect();
    observer=null;
    for(const pane of panes)pane.remove();
    panes=[];
    venue=setting=null;
    light=1;
  }
  function mount(next){
    venue=next;
    const grid=stage.querySelector('#screens');
    const screens=[...stage.querySelectorAll('canvas:not(.presentation)')];
    panes=screens.map(()=>{
      const pane=overlay(next);
      pane.hidden=true;
      return pane;
    });
    // Keep the family site's touch controls and dialogs above the weather.
    if(grid)grid.after(...panes);
    else stage.append(...panes);
    observer=new ResizeObserver(()=>{
      const bounds=stage.getBoundingClientRect();
      screens.forEach((canvas,i)=>{
        const {left,top,width,height}=canvas.getBoundingClientRect();
        panes[i].hidden=!width || !height;
        if(panes[i].hidden)return;
        Object.assign(panes[i].style,{left:left-bounds.left+'px',top:top-bounds.top+'px',
          width:width+'px',height:height+'px'});
      });
    });
    observer.observe(stage);
    if(grid)observer.observe(grid);
    for(const canvas of screens)observer.observe(canvas);
  }
  return function update(data,prefs){
    const next=data?.venue;
    if(!next){
      if(venue)clear();
      return;
    }
    if(!venue || venue.number!==next.number || venue.total!==next.total || venue.cup!==next.cup ||
        venue.world!==next.world || venue.title!==next.title){
      if(venue)clear();
      mount(next);
    }
    if(light!==(data.finishLight??1)){
      light=data.finishLight??1;
      for(const pane of panes)pane.style.opacity=String(light);
    }
    const effects=data.effects??prefs?.effects;
    const level=effects==='off' || prefs?.mode==='original' ? 'off' :
      data.reducedMotion || prefs?.reducedMotion || effects==='low' ? 'still' : 'on';
    if(level!==setting){
      setting=level;
      for(const pane of panes)pane.dataset.weather=level;
    }
  };
}
