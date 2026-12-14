import {adjacent,courseProblem,isStraight,starterTrack} from './track-data.js';

const tools=['Draw','Start','Hill','Hazard','Pickup','Erase'];
const kinds=['cash','repair','charge','slip','damage'];
const paths={
  Draw:'M4 20l1-5L17 3l4 4L9 19zM14 6l4 4M4 20h16',
  Start:'M4 21V3m0 1c6-4 9 4 16 0v11c-7 4-10-4-16 0M4 9c6-4 9 4 16 0M9 3v11m6-9v11',
  Hill:'M2 19L10 5l4 7 3-5 6 12H2zm5-9 3 2 3-2m1 2 2 3',
  Hazard:'M10.4 4a1.8 1.8 0 0 1 3.2 0l8 14a1.6 1.6 0 0 1-1.4 2.5H3.8A1.6 1.6 0 0 1 2.4 18ZM12 9v4m0 3.5v.1',
  Pickup:'M12 2 22 8v9l-10 5-10-5V8Zm0 20V12L2 8m10 4 10-4M7 5l10 5',
  Erase:'M9 20l-6-6L14 3l7 7-10 10H9Zm-2-10 7 7m-4 3h11',
  Reverse:'M3 8h18l-5-5M21 16H3l5 5',
  Starter:'M4 20V8a4 4 0 1 1 8 0v4a4 4 0 1 0 8 0V5m-3 3 3-3 3 3',
  Clear:'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
  Undo:'M3 9h11a6 6 0 0 1 0 12H9M3 9l6-6M3 9l6 6',
  Redo:'M21 9H10a6 6 0 0 0 0 12h5m6-12-6-6m6 6-6 6',
  cash:'M17 6H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6M12 3v18',
  repair:'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  charge:'M14 2 4 14h7l-1 8 10-12h-7Z',
  slip:'M12 2C9 7 5 10 5 14a7 7 0 0 0 14 0c0-4-4-7-7-12ZM9 14q0 3 3 3',
  damage:'M12 2l2 6 7-3-3 7 4 4-7 1-3 5-3-5-7-1 4-4-3-7 7 3Z'
};
const colors={Hill:'#bf9cff',Hazard:'#ff8c62',cash:'#ffdb64',repair:'#ff869e',
  charge:'#68eaff',slip:'#86a3ff',damage:'#ff644f'};
const label=s=>s[0].toUpperCase()+s.slice(1);
const copy=({name,route,hills,hazards,pickups})=>({name,route:[...route],hills:[...hills],
  hazards:[...hazards],pickups:pickups.map(p=>({...p}))});
const empty=()=>({route:[],hills:[],hazards:[],pickups:[]});
const closed=r=>r.length>=16 && adjacent(r[0],r.at(-1));
const rotate=(r,i)=>r.slice(i).concat(r.slice(0,i));
const feature=(t,c)=>t.hills.includes(c)?'Hill':t.hazards.includes(c)?'Hazard':t.pickups.find(p=>p.cell===c)?.kind;
const point=c=>[32+64*(c%8),32+64*(c>>3)];
const mid=([x,y],[u,v])=>[(x+u)/2,(y+v)/2];
const angle=(a,b)=>Math.atan2((b>>3)-(a>>3),b%8-a%8)*180/Math.PI;
const address=c=>'ABCDEFGH'[c%8]+(1+(c>>3));
let serial=0;

function el(tag,cls){
  const node=document.createElement(tag);
  node.className='tb-'+cls;
  return node;
}
function svg(tag,attrs,...children){
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
  node.append(...children);
  return node;
}
function icon(name){
  return svg('svg',{class:'tb-icon',viewBox:'0 0 24 24','aria-hidden':true},svg('path',{d:paths[name]}));
}
function group(name,desc){
  const row=el('div',name);
  row.setAttribute('role','group');
  row.setAttribute('aria-label',desc);
  return row;
}
function button(row,name,handler){
  const b=el('button','btn');
  b.type='button';
  b.title=label(name);
  b.setAttribute('aria-label',b.title);
  const text=el('span','caption');
  text.textContent=b.title;
  b.append(icon(name),text);
  b.addEventListener('click',handler);
  row.append(b);
  return b;
}

function badge(name){
  const color=colors[name];
  const shape=name==='cash'?'M0-15a15 15 0 1 0 0 30a15 15 0 1 0 0-30Z':
    name==='Hazard'?'M0-17 17 0 0 17-17 0Z':'M-8-15H8L15-8V8L8 15H-8L-15 8V-8Z';
  return svg('g',{'stroke-linejoin':'round'},
    svg('path',{d:shape,transform:'translate(0 2)',fill:'#090c20',stroke:'#090c20','stroke-width':5}),
    svg('path',{d:shape,stroke:color,'stroke-width':2,fill:'#111632'}),
    svg('path',{d:paths[name],transform:'translate(-12 -12)',fill:'none',stroke:color,'stroke-width':2.6,
      'stroke-linecap':'round'}));
}

// Round each bend between the two shared cell edges. All road layers use
// the same path, including the final curve at the seam of a closed lap.
function drawRoad(art,t,tool,id){
  const r=t.route,loop=closed(r),p=r.map(point);
  art.replaceChildren();
  if(!p.length)return;
  const next=i=>p[(i+1)%p.length];
  let d='M'+(loop?mid(p.at(-1),p[0]):p[0]);
  p.forEach((pt,i)=>{d+='Q'+pt+' '+(loop||i<p.length-1?mid(pt,next(i)):pt);});
  if(loop)d+='Z';
  const layer=(stroke,width,extras={})=>svg('path',{d,stroke,'stroke-width':width,...extras});
  art.append(
    layer('#060a19',53,{transform:'translate(0 4)'}),
    layer('#564096',49,{transform:'translate(0 2)'}),
    layer('#11152a',48),layer('#88efbe',44),
    layer('#d9ffe0',44,{'stroke-dasharray':'7 9'}),
    layer('#11162f',38),layer('#404963',34),layer('#282e49',27),
    layer('#b2bbd5',2,{'stroke-dasharray':'8 10'})
  );
  r.forEach((cell,i)=>{
    const group=svg('g',{transform:'translate('+p[i]+')'});
    const kind=feature(t,cell);
    const straight=isStraight(r,cell) && (loop || i && i<r.length-1);
    if(!loop && (i===0 || i===r.length-1)){
      const color=i===r.length-1?'#c5ff72':'#ab93ff';
      group.append(svg('circle',{r:kind?22:14,fill:'#0c1327',stroke:color,'stroke-width':4}),
        kind?badge(kind):svg('circle',{r:6,fill:color}));
    } else if(i===0){
      group.append(svg('g',{transform:'rotate('+angle(cell,r[1])+')'},
        svg('rect',{x:-15,y:-21,width:14,height:42,fill:'url(#'+id+'-flag)',stroke:'#14152c','stroke-width':2}),
        svg('path',{d:'M2 -14L24 0 2 14 7 0Z',fill:'#c5ff72',stroke:'#0b1227','stroke-width':3})));
    } else if(kind){
      group.append(badge(kind));
    } else if(straight){
      if(!['Draw','Erase'].includes(tool)){
        group.append(svg('circle',{r:12,fill:'#1c283c',stroke:'#c5ff72','stroke-width':2}),
          svg('path',{d:'M0 -6V6M-6 0H6',stroke:'#c5ff72','stroke-width':3}));
      } else {
        group.append(svg('path',{d:'M-7-8 3 0-7 8M2-8 12 0 2 8',fill:'none',
          transform:'rotate('+angle(cell,r[(i+1)%r.length])+')',stroke:'#abe9d1','stroke-width':3}));
      }
    }
    if(group.childElementCount)art.append(group);
  });
}

export function trackBoard({track,onChange}){
  const id='tb-'+(++serial),element=el('div','board');
  const modes=group('tools','Track tools'),actions=group('actions','Route actions');
  const palette=group('palette','Pickup type'),surface=el('div','surface');
  const message=el('div','hint'),count=el('span','count'),hint=el('span','text');
  message.id=id+'-hint';
  message.setAttribute('role','status');
  message.append(count,hint);
  const art=svg('g',{'stroke-linejoin':'round','stroke-linecap':'butt'});
  const flag=svg('pattern',{id:id+'-flag',patternUnits:'userSpaceOnUse',width:14,height:14,x:-15,y:-21},
    svg('rect',{width:14,height:14,fill:'#fafbff'}),svg('path',{d:'M0 0h7v7H0zM7 7h7v7H7z',fill:'#10152a'}));
  const grid=el('div','grid');
  grid.setAttribute('role','grid');
  grid.setAttribute('aria-label','Track grid, 8 by 8. Move with arrow keys and apply with Enter or Space.');
  grid.setAttribute('aria-describedby',message.id);
  surface.append(svg('svg',{class:'tb-art',viewBox:'0 0 512 512','aria-hidden':true},svg('defs',{},flag),art),grid);
  element.append(modes,surface,message,palette,actions);

  let state=copy(track),tool='Draw',kind='cash',stroke=null,focus=state.route[0]??0;
  let preferredStart=state.route[0];
  const past=[],future=[],cells=[];
  const toolButtons=tools.map(name=>button(modes,name,()=>{tool=name;render();}));
  const kindButtons=kinds.map(name=>{
    const b=button(palette,name,()=>{kind=name;render();});
    b.style.setProperty('--tb-kind',colors[name]);
    return b;
  });
  const undo=button(actions,'Undo',()=>history(past,future));
  const redo=button(actions,'Redo',()=>history(future,past));
  const reverse=button(actions,'Reverse',()=>{
    const r=state.route;
    replace({...state,route:closed(r)?[r[0],...r.slice(1).reverse()]:[...r].reverse()});
  });
  button(actions,'Starter',()=>{tool='Draw';replace(starterTrack());});
  const clear=button(actions,'Clear',()=>{tool='Draw';replace(empty());});

  function remember(previous){
    past.push(previous);
    if(past.length>100)past.shift();
    future.length=0;
  }
  function publish(){
    render();
    onChange(copy(state));
  }
  function replace(next){
    remember(state);
    state=copy({...next,name:state.name});
    if(closed(next.route))preferredStart=state.route[0];
    publish();
  }
  function history(from,to){
    if(stroke||!from.length)return;
    to.push(state);
    state=from.pop();
    if(closed(state.route))preferredStart=state.route[0];
    publish();
  }
  function setTrack(next){
    stroke=null;
    past.length=future.length=0;
    state=copy(next);
    preferredStart=state.route[0];
    tool='Draw';
    moveFocus(state.route[0]??0);
    render();
  }
  function feedback(text,error=false){
    hint.textContent=text;
    message.classList.toggle('tb-error',error);
  }
  function render(){
    const r=state.route,problem=courseProblem(state),loop=closed(r);
    undo.disabled=!past.length;
    redo.disabled=!future.length;
    reverse.disabled=r.length<2;
    clear.disabled=!r.length;
    palette.hidden=tool!=='Pickup';
    toolButtons.forEach((b,i)=>b.setAttribute('aria-pressed',tools[i]===tool));
    kindButtons.forEach((b,i)=>b.setAttribute('aria-pressed',kinds[i]===kind));
    count.textContent=r.length+' / 64';
    count.classList.toggle('tb-ready',!problem);
    if(!r.length)feedback('Tap or drag to draw a loop of at least 16 squares.');
    else if(tool==='Erase')feedback('Remove a feature, open the loop or trim an end.');
    else if(!loop && tool==='Draw' && r.length<16)feedback('Extend the green end to at least 16 squares.');
    else if(!loop)feedback(tool==='Draw'?'Join the green and purple ends to close the loop.':problem);
    else if(tool==='Draw')feedback(problem||'Loop closed. Use Erase to reopen the road.',!!problem);
    else if(tool==='Start')feedback('Tap a + to move the starting line.');
    else if(tool==='Pickup')feedback(label(kind)+' selected. Tap a + to place it.');
    else feedback('Tap a + to add a '+tool.toLowerCase()+'. Tap again to remove it.');
    drawRoad(art,state,tool,id);
    cells.forEach((node,c)=>{
      const i=r.indexOf(c),f=feature(state,c);
      const name=i<0?'Empty':!i?(loop?'Starting line':'First point'):
        !loop&&i===r.length-1?'Drawing end':f?label(f):isStraight(r,c)?'Straight':'Corner';
      node.setAttribute('aria-label',address(c)+' · '+name);
      node.title=address(c)+' · '+name;
      node.classList.toggle('tb-next',tool==='Draw'&&!loop&&i<0&&r.length>0&&adjacent(c,r.at(-1)));
    });
  }

  function eraseFeature(c){
    state.hills=state.hills.filter(v=>v!==c);
    state.hazards=state.hazards.filter(v=>v!==c);
    state.pickups=state.pickups.filter(p=>p.cell!==c);
  }
  function edit(c){
    const r=state.route,i=r.indexOf(c),loop=closed(r),f=feature(state,c);
    if(tool==='Draw'){
      if(loop)return 'Erase a road square to reopen the loop.';
      if(i===r.length-1 && i>=0)return;
      if(i>=0){
        if(i===0){r.reverse();return;}
        if(i===r.length-2){eraseFeature(r.pop());return;}
        return 'Roads cannot cross. Choose an empty square.';
      }
      if(r.length&&!adjacent(c,r.at(-1)))return 'Choose a square next to the green end.';
      if(!r.length)preferredStart=c;
      r.push(c);
      // Reopening a lap rotates its endpoints. Preserve the old start and
      // decorations when possible, dropping only features turned into bends.
      const last=r.at(-2);
      if(r.length>2&&feature(state,last)&&!isStraight(r,last))eraseFeature(last);
      if(closed(r)){
        if(feature(state,r[0])&&!isStraight(r,r[0]))eraseFeature(r[0]);
        const clear=v=>isStraight(r,v)&&!feature(state,v);
        const start=clear(preferredStart)?r.indexOf(preferredStart):r.findIndex(clear);
        if(start>=0)state.route=rotate(r,start);
      }
    } else if(tool==='Erase'){
      if(f){eraseFeature(c);return;}
      if(i<0)return;
      if(loop)state.route=rotate(r,i+1).slice(0,-1);
      else if(i===0||i===r.length-1)r.splice(i,1);
      else return 'Trim from either end of the road.';
    } else {
      if(!loop)return 'Finish drawing the loop first.';
      if(i<0||!isStraight(r,c))return 'Select a straight marked +.';
      if(tool==='Start'){
        if(f)return 'Remove the feature here before moving the start.';
        state.route=rotate(r,i);
        preferredStart=c;
        return;
      }
      if(!i)return 'Keep the start clear. Select another straight.';
      if(f){
        if(f!==(tool==='Pickup'?kind:tool))return 'Erase the existing feature first.';
        eraseFeature(c);
      } else if(tool==='Pickup'){
        if(state.pickups.length>=32)return 'Use up to 32 pickups on each track.';
        state.pickups.push({cell:c,kind});
      } else state[tool==='Hill'?'hills':'hazards'].push(c);
    }
  }

  // A whole drag is one undo step. Keep the in-progress drawing local so a
  // cancelled gesture cannot publish a partial edit or invalidate redo.
  function visit(c){
    if(c===stroke.last)return;
    stroke.last=c;
    const problem=edit(c);
    if(problem)feedback(problem,true);
    else render();
  }
  function begin(c,pointer){
    stroke={before:state,pointer,preferredStart};
    state=copy(state);
    moveFocus(c);
    visit(c);
  }
  function finish(cancel=false){
    const {before,preferredStart:priorStart}=stroke;
    stroke=null;
    if(cancel){state=before;preferredStart=priorStart;render();return;}
    if(JSON.stringify(before)===JSON.stringify(state))return;
    remember(before);
    publish();
  }
  function moveFocus(c){
    cells[focus].tabIndex=-1;
    focus=c;
    cells[c].tabIndex=0;
  }
  for(let y=0;y<8;y++){
    const row=el('div','row');
    row.setAttribute('role','row');
    for(let x=0;x<8;x++){
      const cell=el('div','cell'),c=y*8+x;
      cell.setAttribute('role','gridcell');
      cell.tabIndex=c===focus?0:-1;
      cell.addEventListener('focus',()=>moveFocus(c));
      cell.addEventListener('click',e=>{if(!stroke&&!e.detail){begin(c);finish();}});
      cell.addEventListener('pointerdown',e=>{
        if(stroke||!e.isPrimary||e.button!==0)return;
        e.preventDefault();
        grid.setPointerCapture(e.pointerId);
        begin(c,e.pointerId);
      });
      row.append(cell);
      cells.push(cell);
    }
    grid.append(row);
  }
  grid.addEventListener('pointermove',e=>{
    if(!stroke||stroke.pointer!==e.pointerId||!['Draw','Erase'].includes(tool))return;
    const box=grid.getBoundingClientRect();
    const x=Math.floor(8*(e.clientX-box.left)/box.width),y=Math.floor(8*(e.clientY-box.top)/box.height);
    if(x<0||y<0||x>=8||y>=8)return;
    // Fill skipped squares on fast axis-aligned swipes.
    const end=8*y+x,prev=stroke.last;
    if(prev===end)return;
    if(prev%8===x||prev>>3===y){
      const step=(prev%8===x?8:1)*Math.sign(end-prev);
      for(let c=prev+step;c!==end;c+=step)visit(c);
    }
    visit(end);
  });
  for(const type of ['pointerup','pointercancel','lostpointercapture']){
    grid.addEventListener(type,e=>{
      if(stroke&&stroke.pointer===e.pointerId)finish(type!=='pointerup');
    });
  }
  grid.addEventListener('keydown',e=>{
    if(stroke)return;
    const delta={ArrowUp:-8,ArrowDown:8,ArrowLeft:-1,ArrowRight:1}[e.key];
    if(delta){
      const c=focus+delta;
      if(c>=0&&c<64&&adjacent(focus,c)){moveFocus(c);cells[c].focus();}
    } else if(e.key===' '||e.key==='Enter'){
      if(!e.repeat){begin(focus);finish();}
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  element.addEventListener('keydown',e=>{
    if(!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='z')return;
    e.preventDefault();
    (e.shiftKey?redo:undo).click();
  });
  render();
  return {element,setTrack};
}
