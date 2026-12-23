import {pipeline,preferences} from '/display.js';
import {decalArt} from '/decal-art.js';
import {effectSheet} from '/race-effects.js';
import {vehicleDetail} from '/vehicle-detail.js';
import {terrainDetail,trackPreview} from './track-art.js';
import {crashArt} from '/crash-art.js';

const categories={frames:'Race frames',characters:'Drivers',vehicles:'Showroom',terrain:'Terrain',
  decals:'Track decals',effects:'Effects',interface:'Interface',equipment:'Equipment',cinematics:'Cinematics'};
const colors=['#4252c6','#bd5200','#464749','#efef00','#d51711','#008400','#fa8100','#bebebe','#8f228c'];
let items,entries,revision,undo,lookup,active,list,category='frames',index=0,zoom=1,paint=4,repeat=false,sequence=0;
let timer,orientation=0,animation,render,track,working=false;
let study=false;
const cache=new Map(),gpu=el('canvas');
const key=a=>a.category==='frames'?a.details.model??'crash':a.details.planet;
const label=a=>a.category==='frames' && a.details.model!=null?'Frame '+String(a.details.frame).padStart(2,'0'):a.name.split(' · ').at(-1);
const path=(a,type)=>'/graphics/'+a.id+'/'+type;
const terrain=a=>a.category==='terrain'||a.category==='decals';
const dims=(a,n)=>a.width*n+' × '+a.height*n;
const status=a=>!entries[a.id]?'missing':entries[a.id].reviewed?'reviewed':'draft';
function layered(a,base){
  const detail=a.category==='terrain'?terrainDetail(a.details.planet,a.details.tile):
    crashArt(a.id) || effectSheet(a.id);
  if(!detail)return;
  const canvas=el('canvas');
  canvas.width=detail.width;canvas.height=detail.height;
  const ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  ctx.drawImage(base,0,0,canvas.width,canvas.height);
  ctx.drawImage(detail,0,0);
  return canvas;
}
function picture(a,type){
  const url=path(a,type)+(type==='original'||type==='paint'?'':'?v='+revision);
  if(!cache.has(url)){
    const im=new Image();im.src=url;
    cache.set(url,im.decode().then(()=>im));
    if(cache.size>96)cache.delete(cache.keys().next().value);
  }
  return cache.get(url);
}
function paintCanvas(image,mask,flip=false){
  const canvas=el('canvas'),c=canvas.getContext('2d');
  canvas.width=image.width;canvas.height=image.height;
  if(flip){c.translate(canvas.width,0);c.scale(-1,1);}
  c.imageSmoothingEnabled=false;c.drawImage(image,0,0);
  if(mask && paint>=0){
    const layer=el('canvas');layer.width=canvas.width;layer.height=canvas.height;
    const tint=layer.getContext('2d');
    tint.imageSmoothingEnabled=false;tint.drawImage(mask,0,0,layer.width,layer.height);
    tint.globalCompositeOperation='source-in';tint.fillStyle=colors[paint];tint.fillRect(0,0,layer.width,layer.height);
    c.globalCompositeOperation='source-atop';c.globalAlpha=.61;c.drawImage(layer,0,0);
  }
  return canvas;
}
function show(id,im,times=1){
  const canvas=$(id);
  canvas.width=im.width*times;canvas.height=im.height*times;
  const c=canvas.getContext('2d');c.imageSmoothingEnabled=false;
  for(let i=0;i<times;i++)for(let j=0;j<times;j++)c.drawImage(im,i*im.width,j*im.height);
  canvas.style.transform='scale('+zoom+')';
}
async function preview(a,flip=false){
  const turn=++sequence,entry=entries[a.id];
  try{
    const [base,mask,master,custom]=await Promise.all([
      picture(a,'original'),a.mask&&picture(a,'paint'),entry&&picture(a,'6'),entry?.masks&&picture(a,'mask6')]);
    if(turn!==sequence)return;
    const original=paintCanvas(base,mask,flip);
    const times=repeat&&terrain(a)?3:1;
    show('before',original,times);
    const detail=!master&&layered(a,base);
    if(study && a.id==='frame-096'){
      show('after',vehicleDetail(a.id,paint));
      $('previewLabel').textContent='Hand-drawn study';
    }else if(master)show('after',paintCanvas(master,custom,flip),times);
    else if(detail){
      show('after',detail,times);
      $('previewLabel').textContent='HD detail';
      if(a.category==='terrain'){
        $('export').textContent='Export HD terrain';
        $('export').download=a.id+'-6.png';
        $('export').href=detail.toDataURL();
      }
    }
    else if(a.category==='decals'){
      show('after',decalArt(a.details.tile,a.details.planet),times);
      $('previewLabel').textContent='HD decal';
    }
    else{
      try{
        render??=pipeline(gpu);
        if(!render(original,preferences(),6))throw Error('Lost context');
        show('after',gpu,times);
      }catch{
        show('after',original,times);$('previewLabel').textContent='Pixel preview';
      }
    }
  }catch(e){if(turn===sequence)notify('Preview unavailable. '+e.message,true);}
}
function stop(){
  clearInterval(timer);timer=null;$('rotate').textContent='Rotate';$('rotate').prepend(icon('restore'));
}
function pick(id){
  $('find').value='';$('filter').value='all';category=lookup.get(id).category;
  browse(id);
}
function browse(id,refresh=true){
  stop();
  const query=$('find').value.trim().toLowerCase(),filter=$('filter').value;
  const selection=items.filter(a=>a.category===category && (filter==='all'||status(a)===filter) &&
    (a.name+' '+a.id+' '+(a.details.pose||'')).toLowerCase().includes(query));
  const groups=new Map(selection.map(a=>[key(a),a.name.split(' · ')[0]]));
  const chosen=lookup.get(id);
  const group=chosen&&selection.includes(chosen)?key(chosen):refresh?groups.keys().next().value:$('group').value;
  $('group').replaceChildren();
  for(const [k,v] of groups)if(k!=null)$('group').add(new Option(v,k,false,String(k)===String(group)));
  $('group').hidden=!$('group').options.length;
  list=selection.filter(a=>key(a)==null || String(key(a))===String(group));
  index=Math.max(0,list.indexOf(chosen));
  $('title').textContent=categories[category];
  $('sections').replaceChildren(...Object.entries(categories).map(([cat,text])=>button(text,()=>{
    category=cat;$('find').value='';closeNav();browse();
  },({terrain:'planets',decals:'tracks'})[cat]||cat,cat===category?'active':'')));
  choose();
}
function choose(){
  stop();sequence++;
  active=list[index];
  const a=active,start=Math.floor(index/6)*6;
  if(a?.id!=='frame-096')study=false;
  $('prev').disabled=!start;$('next').disabled=start+6>=list.length;
  $('empty').hidden=!!a;$('empty').textContent='No artwork matches. Change the search or filter.';
  $('work').hidden=!a;$('import').disabled=!a;$('export').hidden=!a;
  $('editPixels').disabled=!a;
  $('strip').replaceChildren();$('info').textContent='';
  if(!a||!terrain(a))track?.(null,entries);
  const reviewed=Object.values(entries).filter(e=>e.reviewed).length;
  $('stats').textContent=fmt(reviewed)+' / '+fmt(items.length);
  $('meter').max=items.length;$('meter').value=reviewed;
  if(!a)return;
  for(const [j,x] of list.slice(start,start+6).entries()){
    const b=button(label(x),()=>{index=start+j;choose();},null,x===a?'selected':'');
    b.title=x.name+' · '+status(x);b.setAttribute('aria-pressed',x===a);
    const thumb=el('img');thumb.alt='';b.prepend(thumb);$('strip').append(b);
    const entry=entries[x.id];
    Promise.all([picture(x,entry?'2':'original'),entry?.masks?picture(x,'mask2'):!entry&&x.mask&&picture(x,'paint')])
      .then(([im,mask])=>{thumb.src=mask?paintCanvas(im,mask).toDataURL():im.src;}).catch(()=>thumb.alt=x.name);
  }
  const e=entries[a.id],hasPaint=a.mask;
  $('study').hidden=a.id!=='frame-096';
  $('study').setAttribute('aria-pressed',study);
  $('study').textContent=study?'Back to frame':'6× study';
  $('rotate').disabled=study;
  const live=/^(frame-|hero-|car-|label-|part-|terrain-|tiles-(1c|68|79|80|82)$|scene-(1a|32|33|3b|63|64|7b|84|2[b-f])$)/.test(a.id);
  $('support').hidden=live&&!study;
  $('support').textContent=study?'One angle in nine colors. The study is separate from the playable frames.':
    'Editor preview only. This sheet has no verified placement in the game yet.';
  $('identity').textContent=a.name+(a.details.pose?' · '+a.details.pose:'');
  $('baseSize').textContent=dims(a,1);$('newSize').textContent=dims(a,6);
  $('previewLabel').textContent=e?e.reviewed?'Reviewed':'Draft':'Enhanced preview';
  $('info').textContent='6× PNG · '+dims(a,6)+' px'+(e?' · Saved locally':'');
  $('export').dataset.asset=a.id;
  $('export').href=path(a,e?'6':'template')+'?download=1';
  $('export').textContent=e?'Export master':'Export template';
  if(!e && a.category==='decals'){
    $('export').textContent='Export HD decal';
    $('export').download=a.id+'-6.png';
    $('export').href=decalArt(a.details.tile,a.details.planet).toDataURL();
  }else $('export').download='';
  if(study){
    $('export').textContent='Export study';
    $('export').download='side-view-study.png';
    $('export').href=vehicleDetail(a.id,paint).toDataURL();
    $('info').textContent='Side view · Preview only';
  }
  $('editPixels').disabled=$('import').disabled=study;
  $('exportMask').hidden=!hasPaint;$('mask').hidden=!hasPaint||!e;$('unmask').hidden=!e?.masks;
  $('editMask').hidden=!hasPaint||!e;
  $('exportMask').href=path(a,e?.masks?'mask6':'paint')+'?download=1';
  $('exportMask').textContent=e?.masks?'Export mask':'Mask template';
  $('review').disabled=!e;$('review').textContent=e?.reviewed?'Reopen draft':'Mark reviewed';
  $('restore').disabled=!e;$('undo').disabled=!undo.includes(a.id);
  $('rotate').hidden=category!=='frames'||a.details.model==null;
  $('swatches').hidden=!hasPaint;
  $('swatches').replaceChildren(...colors.map((color,i)=>{
    const b=button('',()=>{paint=paint===i?-1:i;choose();});
    b.style.backgroundColor=color;b.setAttribute('aria-pressed',paint===i);
    b.title='Preview paint '+(i+1);b.setAttribute('aria-label',b.title);return b;
  }));
  $('repeat').hidden=!terrain(a);$('repeat').setAttribute('aria-pressed',repeat);
  $('trackTools').hidden=!terrain(a);
  if(terrain(a)){
    track??=trackPreview(pick);
    track(a,entries);
  }
  preview(a);
}
async function change(op,data=''){
  if(working||!active)return false;
  working=true;stop();
  const a=active;
  try{
    const result=await request('/graphics/'+op+'/'+a.id,data,{'X-Graphics-Revision':revision});
    ({revision,entries,undo}=result);
    if(active===a)browse(a.id);
    notify(a.name+' · Saved locally');
    return true;
  }catch(e){notify(e.message,true);return false;}
  finally{working=false;}
}
async function edit(mask){
  const a=active,e=entries[a.id];
  stop();
  try{
    const {paintArt}=await import('./paint-art.js');
    let image=mask?await picture(a,e?.masks?'mask6':'paint'):
      !e&&a.category==='decals'?decalArt(a.details.tile,a.details.planet):await picture(a,e?'6':'template');
    if(!mask&&!e)image=layered(a,image)||image;
    if(active===a)paintArt({image,mask,title:a.name,onSave:blob=>change(mask?'mask':'paint',blob)});
  }catch(e){notify(e.message,true);}
}
$('editPixels').onclick=()=>edit(false);
$('editMask').onclick=()=>edit(true);
$('study').onclick=()=>{study=!study;choose();};
function closeNav(){$('categories').classList.remove('open');$('toggle').setAttribute('aria-expanded','false');}
$('toggle').onclick=()=>$('toggle').setAttribute('aria-expanded',$('categories').classList.toggle('open'));
$('group').onchange=()=>browse(null,false);
$('find').oninput=$('filter').onchange=()=>browse();
$('prev').onclick=()=>{index=Math.max(0,index-index%6-6);choose();};
$('next').onclick=()=>{index+=6-index%6;choose();};
$('rotate').onclick=async()=>{
  if(timer){stop();preview(active);return;}
  const a=active;
  try{
    animation=await request('/file/car-'+a.details.model+'/extra1');
    if(active!==a||timer)return;
    orientation=0;$('rotate').textContent='Stop rotation';
    timer=setInterval(()=>{
      const i=orientation++%animation.headings.length;
      const id='frame-'+String(animation.firstFrame+animation.headings[i]).padStart(3,'0');
      preview(lookup.get(id),animation.mirror[i]);
    },125);
  }catch(e){notify(e.message,true);}
};
$('repeat').onclick=()=>{repeat=!repeat;choose();};
for(const [id,step] of [['out',-.25],['in',.25],['resetZoom',0]])$(id).onclick=()=>{
  zoom=step?Math.min(5,Math.max(.5,zoom+step)):1;
  for(const n of ['before','after'])$(n).style.transform='scale('+zoom+')';
};
for(const [id,action,file] of [['import','replace','masterFile'],['mask','mask','maskFile']]){
  $(id).onclick=()=>$(file).click();
  $(file).onchange=()=>{const data=$(file).files[0];$(file).value='';if(data)change(action,data);};
}
$('review').onclick=()=>change(entries[active.id].reviewed?'unreview':'review');
$('restore').onclick=()=>{$('restoreName').textContent=active.name+' will use the original artwork.';$('confirmBox').showModal();};
$('cancel').onclick=()=>$('confirmBox').close();
$('confirm').onclick=()=>{$('confirmBox').close();change('restore');};
$('undo').onclick=()=>change('undo');$('unmask').onclick=()=>change('unmask');
$('play').onclick=()=>play(null,revision);
try{
  ({items,token,revision,entries,undo}=await request('/graphics/catalog'));
  lookup=new Map(items.map(a=>[a.id,a]));
  browse('frame-096');$('play').disabled=false;
}catch(e){$('empty').textContent=e.message;notify(e.message,true);}
