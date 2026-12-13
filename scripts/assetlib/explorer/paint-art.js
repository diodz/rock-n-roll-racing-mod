// The master never leaves this dialog until the user saves a draft.
// History stores just the changed pixel indices and their prior values.
const bound=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const element=(kind,id,text)=>Object.assign(el(kind,text),{id:'paint'+id});

export function paintArt({image,mask=false,title,onSave}){
  const width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
  const dialog=element('dialog','Art'),heading=element('h2','Title',title);
  dialog.setAttribute('aria-labelledby',heading.id);
  const top=el('div',undefined,'paintRow'),tools=el('div',undefined,'paintRow');
  const foot=el('div',undefined,'paintRow'),message=element('span','Message');
  message.setAttribute('role','status');
  const view=element('div','View'),paper=element('div','Paper'),canvas=element('canvas','Canvas');
  const cursor=element('div','Cursor'),grid=element('div','Grid'),coordinates=element('span','Point');
  canvas.width=width;canvas.height=height;canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Use arrow keys to move one pixel. Press Enter to apply the tool.');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(image,0,0);
  const bitmap=ctx.getImageData(0,0,width,height),pixels=new Uint32Array(bitmap.data.buffer);
  const color=element('input','Color');
  color.type='color';color.value=mask?'#ffffff':'#ff900d';
  color.setAttribute('aria-label','Pen color');
  const size=element('select','Size');
  size.setAttribute('aria-label','Brush size');
  for(const n of [1,2,3,5,9,15])size.add(new Option(n+' px',n));
  const control=(id,label,action,symbol)=>Object.assign(button(label,action,symbol),{id:'paint'+id});
  const pen=control('Pen',mask?'Paint':'Pen',()=>choose('pen'),'modified');
  const erase=control('Erase','Erase',()=>choose('erase'));
  const pick=control('Pick','Sample',()=>choose('pick'),'palettes');
  const pan=control('Pan','Pan',()=>choose('pan'));
  const undo=control('Undo','Undo',()=>transfer(past,future),'restore');
  const redo=control('Redo','Redo',()=>transfer(future,past),'restore');
  const scale=element('span','Scale'),fit=control('Fit','Fit',resize);
  const minus=control('Out','',()=>zoom(.5),'minus'),plus=control('In','',()=>zoom(2),'plus');
  const save=control('Save','Save as draft',publish),cancel=control('Cancel','Cancel',()=>dialog.close());
  minus.setAttribute('aria-label','Zoom out');plus.setAttribute('aria-label','Zoom in');
  save.className='primary';
  const kind=el('strong',mask?'Paint mask':'Edit pixels');
  top.append(kind,heading,el('span',width+' × '+height+' px'));
  tools.append(pen,erase);
  if(!mask)tools.append(pick,color);
  tools.append(size,pan,undo,redo,el('span',undefined,'paintSpace'),minus,scale,plus,fit);
  paper.append(canvas,grid,cursor);view.append(paper);
  foot.append(coordinates,message,cancel,save);
  dialog.append(top,tools,view,foot);
  const past=[],future=[];
  const touch=matchMedia('(pointer: coarse)').matches;
  let tool='pen',factor=1,x=0,y=0,draw,busy=false,space=false,count=0,trimmed=false;
  let point={u:Math.floor(width/2),v:Math.floor(height/2)};
  function controls(){
    undo.disabled=!past.length;redo.disabled=!future.length;
    save.disabled=!past.length&&!trimmed;
    cancel.textContent=save.disabled?'Cancel':'Discard';
    message.textContent=mask?'White pixels take the car color. Erase to leave the artwork unchanged.':
      touch?'Use + to zoom in. Select Pan and drag to move the artwork.':
      'Scroll to zoom. Hold Space and drag to pan. Use Ctrl+Z to undo.';
  }
  function choose(next){
    tool=next;
    for(const node of [pen,erase,pick,pan]){
      node.setAttribute('aria-pressed',node.id.toLowerCase()==='paint'+tool);
    }
    view.dataset.tool=space?'pan':tool;
    cursor.hidden=true;
  }
  color.oninput=()=>choose('pen');
  tools.addEventListener('click',e=>{
    if(e.target.closest('button'))canvas.focus({preventScroll:true});
  });
  function layout(){
    const w=width*factor,h=height*factor;
    x=bound(x,-w+Math.min(w,32),view.clientWidth-Math.min(w,32));
    y=bound(y,-h+Math.min(h,32),view.clientHeight-Math.min(h,32));
    paper.style.width=w+'px';paper.style.height=h+'px';
    paper.style.left=Math.round(x)+'px';paper.style.top=Math.round(y)+'px';
    grid.hidden=factor<10;
    grid.style.backgroundSize=factor+'px '+factor+'px';
    scale.textContent=Math.round(factor*100)+'%';
    cursor.hidden=true;
  }
  function resize(){
    factor=bound(Math.min((view.clientWidth-24)/width,(view.clientHeight-24)/height),.05,64);
    if(factor>2)factor=Math.floor(factor);
    x=(view.clientWidth-width*factor)/2;y=(view.clientHeight-height*factor)/2;
    layout();
  }
  function zoom(multiplier,cx=view.clientWidth/2,cy=view.clientHeight/2){
    if(draw)return;
    const next=bound(factor*multiplier,.05,64);
    x=cx-(cx-x)*next/factor;y=cy-(cy-y)*next/factor;
    factor=next;layout();
  }
  view.addEventListener('wheel',event=>{
    event.preventDefault();
    const box=view.getBoundingClientRect();
    zoom(event.deltaY<0?2:.5,event.clientX-box.left,event.clientY-box.top);
  },{passive:false});
  function locate(event){
    const box=canvas.getBoundingClientRect();
    return {u:Math.floor((event.clientX-box.left)*width/box.width),
            v:Math.floor((event.clientY-box.top)*height/box.height)};
  }
  const inside=({u,v})=>u>=0 && v>=0 && u<width && v<height;
  function mark(p){
    cursor.hidden=!inside(p)||view.dataset.tool==='pan';
    if(cursor.hidden)return;
    point=p;
    coordinates.textContent='X '+p.u+'   Y '+p.v;
    const n=tool==='pick'?1:Number(size.value),r=Math.floor(n/2);
    cursor.style.left=(p.u-r)*factor+'px';cursor.style.top=(p.v-r)*factor+'px';
    cursor.style.width=cursor.style.height=n*factor+'px';
  }
  function begin(action,p){
    if(!inside(p))return;
    if(action==='pick'){
      const i=(p.v*width+p.u)*4;
      if(bitmap.data[i+3]){
        color.value='#'+Array.from(bitmap.data.slice(i,i+3),c=>c.toString(16).padStart(2,'0')).join('');
        choose('pen');
      }else choose('erase');
      return;
    }
    const rgba=new Uint8Array([0,0,0,0]);
    if(action==='pen')rgba.set([...color.value.slice(1).match(/../g).map(s=>parseInt(s,16)),255]);
    draw={p,size:Number(size.value),ink:new Uint32Array(rgba.buffer)[0],before:new Map()};
    line(p);
  }
  function line({u,v}){
    const {p,ink,before,size:n}=draw,r=Math.floor(n/2);
    // Fill the gaps between pointer samples without antialiasing a stroke.
    u=bound(u,-n,width+n);v=bound(v,-n,height+n);
    const du=u-p.u,dv=v-p.v,steps=Math.max(1,Math.abs(du),Math.abs(dv));
    for(let i=1;i<=steps;i++){
      const a=p.u+Math.round(i*du/steps)-r,b=p.v+Math.round(i*dv/steps)-r;
      for(let j=Math.max(0,b);j<Math.min(height,b+n);j++){
        for(let k=Math.max(0,a);k<Math.min(width,a+n);k++){
          const index=j*width+k;
          if(pixels[index]===ink)continue;
          before.set(index,pixels[index]);
          pixels[index]=ink;
        }
      }
    }
    ctx.putImageData(bitmap,0,0,Math.min(p.u,u)-r,Math.min(p.v,v)-r,Math.abs(du)+n,Math.abs(dv)+n);
    draw.p={u,v};
  }
  function end(){
    const stroke=draw;draw=null;
    if(!stroke?.before?.size)return;
    const indices=Uint32Array.from(stroke.before.keys());
    past.push({indices,values:Uint32Array.from(stroke.before.values())});
    count+=indices.length;
    while(past.length>1 && (past.length>150 || count>2000000)){
      count-=past.shift().indices.length;trimmed=true;
    }
    future.length=0;controls();
  }
  function transfer(from,to){
    if(draw||!from.length)return;
    const stroke=from.pop(),{indices,values}=stroke;
    for(let i=0;i<indices.length;i++){
      const j=indices[i],old=pixels[j];
      pixels[j]=values[i];values[i]=old;
    }
    count+=(from===past?-1:1)*indices.length;
    to.push(stroke);
    ctx.putImageData(bitmap,0,0);
    controls();
  }
  view.oncontextmenu=e=>e.preventDefault();
  view.onpointerdown=e=>{
    if(draw || !e.isPrimary || e.button>2)return;
    e.preventDefault();
    canvas.focus({preventScroll:true});
    const p=locate(e);
    mark(p);
    if(space || e.button===1 || tool==='pan')draw={pan:true,dx:e.clientX-x,dy:e.clientY-y};
    else begin(e.button===2?'erase':e.altKey&&!mask?'pick':tool,p);
    if(draw){
      draw.id=e.pointerId;
      view.setPointerCapture(e.pointerId);
    }
  };
  view.onpointermove=e=>{
    if(!e.isPrimary || (draw&&draw.id!==e.pointerId))return;
    if(draw?.pan){
      x=e.clientX-draw.dx;y=e.clientY-draw.dy;layout();
    }else{
      const p=locate(e);mark(p);
      if(draw)line(p);
    }
  };
  view.onpointerleave=()=>{cursor.hidden=true;};
  view.onlostpointercapture=view.onpointerup=view.onpointercancel=e=>{
    if(draw?.id===e.pointerId)end();
  };
  dialog.onkeydown=e=>{
    if(busy||draw)return;
    const key=e.key.toLowerCase();
    if((e.ctrlKey||e.metaKey)&&(key==='z'||key==='y')){
      e.preventDefault();
      if(e.shiftKey||key==='y')redo.click();else undo.click();
    }else if(key===' '&&e.target===canvas){
      e.preventDefault();space=true;choose(tool);
    }else if(e.target===canvas){
      const {u,v}=point;
      if(key==='enter'&&tool!=='pan'){begin(tool,point);end();}
      else if((key==='+'||key==='-')&&!e.ctrlKey&&!e.metaKey)zoom(key==='+'?2:.5);
      else if(key.startsWith('arrow')){
        mark({u:bound(u+(key==='arrowright')-(key==='arrowleft'),0,width-1),
              v:bound(v+(key==='arrowdown')-(key==='arrowup'),0,height-1)});
      }else return;
      e.preventDefault();
    }
  };
  function release(){if(space){space=false;choose(tool);}}
  dialog.onkeyup=e=>{if(e.key===' ')release();};
  canvas.onblur=release;
  async function publish(){
    if(draw||busy)return;
    busy=true;tools.inert=view.inert=save.disabled=cancel.disabled=true;
    message.textContent='Saving draft…';
    try{
      const data=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!data||await onSave(data)===false)throw Error('Could not save draft. Your changes are still here.');
      dialog.close();
    }catch(error){
      busy=false;tools.inert=view.inert=save.disabled=cancel.disabled=false;
      message.textContent=error.message;
    }
  }
  dialog.oncancel=e=>{
    if(busy || !save.disabled){
      e.preventDefault();
      if(!busy){
        message.textContent='Save your changes or choose Discard to close.';
        cancel.focus();
      }
    }
  };
  const observer=new ResizeObserver(resize);
  dialog.onclose=()=>{observer.disconnect();dialog.remove();};
  document.body.append(dialog);
  dialog.showModal();choose('pen');controls();resize();
  observer.observe(view);
  canvas.focus({preventScroll:true});
}
