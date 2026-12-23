import {decalArt} from '/decal-art.js';
import {landmarkArt} from '/landmark-art.js';
import {surfaceArt,surfaces} from '/surface-art.js';

// Shared by the tile editor and the magnified map. These transparent
// canvases must stay separate from the base image and its palette variants.
let details;
export function terrainDetail(planet,tile){
  if(details?.planet!==planet){
    const tiles=landmarkArt(planet);
    for(const n of surfaces[planet])tiles.set(n,surfaceArt(planet,n));
    details={planet,tiles};
  }
  return details.tiles.get(tile);
}

// The extractor resolves both 384 × 114 planes at the initial grid. The
// low 10 bits select a tile, bits 13–15 encode priority and orientation.
const cols=384, rows=114, width=cols*8, height=rows*8;
const idFor=(planet,tile)=>'terrain-'+planet+'-'+tile;
const bound=(n,max)=>Math.max(0,Math.min(max,n));

async function cells(url) {
  const response=await fetch(url);
  if(!response.ok)throw Error('Missing map layer.');
  const bytes=await response.arrayBuffer();
  if(bytes.byteLength!==2*cols*rows)throw Error('Invalid map size.');
  const view=new DataView(bytes);
  return Uint16Array.from({length:cols*rows},(_,i)=>view.getUint16(2*i,true));
}
async function picture(url) {
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
}
async function load(track) {
  const [back,front,terrain,foreground,map]=await Promise.all([
    cells(track.back),cells(track.front),picture(track.terrain),
    picture(track.foreground),picture('/file/'+track.id+'/preview')
  ]);
  const positions=new Map();
  for(let i=0;i<back.length;i++){
    for(const tile of [back[i]&1023,front[i]&1023]){
      if(!positions.has(tile))positions.set(tile,[]);
      const indices=positions.get(tile);
      if(indices.at(-1)!==i)indices.push(i);
    }
  }
  return {track,back,front,terrain,foreground,map,positions};
}

function layers(course,index){
  const back=course.back[index],front=course.front[index];
  return back&0x2000 && !(front&0x2000)
    ? [[front,course.foreground],[back,course.terrain]]
    : [[back,course.terrain],[front,course.foreground]];
}
function drawLayer(ctx,planet,index,[cell,plane],replacements,x,y,size){
  // Replacement alpha blends over the source pixel in the GPU compositor.
  // Only include the new fine detail in the magnified seam view.
  const hd=replacements.get(cell&1023) || (size===48 && terrainDetail(planet,cell&1023));
  ctx.drawImage(plane,index%cols*8,Math.floor(index/cols)*8,8,8,x,y,size,size);
  if(!hd)return;
  ctx.save();
  ctx.translate(x+(cell&0x4000?size:0),y+(cell&0x8000?size:0));
  ctx.scale(cell&0x4000?-1:1,cell&0x8000?-1:1);
  ctx.drawImage(hd,0,0,size,size);
  ctx.restore();
}

export function trackPreview(select) {
  const tools=$('trackTools'),choice=$('track'),map=$('map');
  const status=el('p'),seams=el('canvas'),actions=el('div',undefined,'row');
  const previous=button('Previous',()=>move(-1)),next=button('Next',()=>move(1));
  const label=el('span');
  const probe=el('canvas').getContext('2d',{willReadFrequently:true});
  const ctx=map.getContext('2d'),detail=seams.getContext('2d');
  map.width=width;map.height=height;
  map.style.maxHeight='none';
  seams.id='seams';
  seams.width=17*48;seams.height=5*48;
  seams.style.cssText='width:100%;max-width:100%;margin:10px 0;cursor:crosshair;image-rendering:pixelated';
  seams.setAttribute('aria-label','Enlarged tile neighborhood');
  map.setAttribute('aria-label','Course map. Click to select a tile.');
  status.setAttribute('role','status');
  status.style.color='var(--soft)';
  actions.style.flexWrap='wrap';
  actions.append(previous,next,label);
  tools.insertBefore(status,map);
  tools.append(actions,seams);
  const courses=request('/graphics/tracks').then(tracks=>{
    for(const track of tracks)choice.add(new Option(track.name,track.id));
    return tracks;
  });
  let requestId=0,active,loading,course,images=new Map(),hits=[],focus=-1,left=0,top=0;
  function paint(){
    const {back,front}=course;
    const col=focus%cols,row=Math.floor(focus/cols);
    left=bound(col-8,cols-17);top=bound(row-2,rows-5);
    // The overview uses the extracted composition. Only changed cells
    // need both layers redrawn. The inset always draws both at full 6×.
    ctx.drawImage(course.map,0,0);
    for(let i=0;i<back.length;i++){
      if(!images.has(back[i]&1023) && !images.has(front[i]&1023))continue;
      const x=i%cols*8,y=Math.floor(i/cols)*8;
      ctx.fillStyle='#000';ctx.fillRect(x,y,8,8);
      for(const layer of layers(course,i))drawLayer(ctx,course.track.planet,i,layer,images,x,y,8);
    }
    ctx.lineWidth=2;ctx.strokeStyle='#ffbf42';
    if(hits.length<=150)for(const hit of hits)ctx.strokeRect(hit%cols*8,Math.floor(hit/cols)*8,8,8);
    ctx.lineWidth=4;ctx.strokeStyle='#fff';
    ctx.strokeRect(left*8,top*8,136,40);
    detail.fillStyle='#000';detail.fillRect(0,0,seams.width,seams.height);
    detail.imageSmoothingEnabled=false;
    for(let y=0;y<5;y++)for(let x=0;x<17;x++){
      const i=(top+y)*cols+left+x;
      for(const layer of layers(course,i))drawLayer(detail,course.track.planet,i,layer,images,x*48,y*48,48);
    }
    // Only short edge marks on the inset. The actual seams stay visible.
    detail.fillStyle='#ffbf42';
    const x=(col-left)*48,y=(row-top)*48;
    for(const p of [0,seams.height-4])detail.fillRect(x,p,48,4);
    for(const p of [0,seams.width-4])detail.fillRect(p,y,4,48);
    const at=hits.indexOf(focus);
    label.textContent=(at<0?'Tile absent on this track':fmt(at+1)+' of '+fmt(hits.length))+
      ' · Column '+(col+1)+' · Row '+(row+1);
    previous.disabled=next.disabled=hits.length<2;
    status.textContent='Click the map or the enlarged area to select a tile and check its edges.';
    map.hidden=seams.hidden=actions.hidden=false;
    map.dataset.track=course.track.id;
  }
  function move(delta){
    if(!hits.length)return;
    focus=hits[(hits.indexOf(focus)+delta+hits.length)%hits.length];
    paint();
  }
  function pick(event){
    if(!course)return;
    const inset=event.currentTarget===seams;
    const box=event.currentTarget.getBoundingClientRect();
    const x=(event.clientX-box.left)/box.width*(inset?17:cols)+(inset?left:0);
    const y=(event.clientY-box.top)/box.height*(inset?5:rows)+(inset?top:0);
    const i=bound(Math.floor(y),rows-1)*cols+bound(Math.floor(x),cols-1);
    // Select the visible layer at this exact pixel. Transparent holes
    // must expose the lower tile even when the foreground has priority.
    const ordered=layers(course,i);
    probe.canvas.width=probe.canvas.height=48;
    probe.imageSmoothingEnabled=false;
    drawLayer(probe,course.track.planet,i,ordered[1],images,0,0,48);
    const opaque=probe.getImageData(Math.floor((x%1)*48),Math.floor((y%1)*48),1,1).data[3];
    const tile=ordered[opaque?1:0][0]&1023;
    focus=i;
    select(idFor(course.track.planet,tile));
  }
  map.onclick=seams.onclick=pick;
  choice.onchange=async()=>{
    const track=(await courses).find(t=>t.id===choice.value);
    if(!track || !active)return;
    const tile=active.details.tile;
    select(idFor(track.planet,tile<track.tiles || tile>=1014?tile:0));
  };
  return async (item,entries)=>{
    const serial=++requestId;
    active=item;
    tools.hidden=!item;
    if(!item)return;
    try{
      const tracks=await courses;
      if(serial!==requestId)return;
      const {planet,tile}=item.details;
      const track=tracks.find(t=>t.planet===planet && t.id===choice.value) ||
                  tracks.find(t=>t.planet===planet);
      if(!track)throw Error('Refresh the library with the private browser build for track previews.');
      choice.value=track.id;
      status.textContent='Loading course…';
      map.hidden=seams.hidden=actions.hidden=true;
      if(loading?.id!==track.id)loading={id:track.id,data:load(track)};
      const current=await loading.data;
      if(serial!==requestId)return;
      const nextImages=new Map();
      for(let n=1014;n<=1023;n++)nextImages.set(n,decalArt(n,planet));
      const pending=[...current.positions.keys()].filter(n=>entries[idFor(planet,n)]);
      async function worker(){
        while(pending.length && serial===requestId){
          const n=pending.pop(),id=idFor(planet,n);
          nextImages.set(n,await picture('/graphics/'+id+'/6?v='+entries[id].images[6]));
        }
      }
      await Promise.all(Array.from({length:6},worker));
      if(serial!==requestId)return;
      hits=current.positions.get(tile)||[];
      if(course!==current || !hits.includes(focus))focus=hits[0]??(57*cols+192);
      course=current;images=nextImages;
      paint();
    } catch(error) {
      if(serial!==requestId)return;
      loading=null;
      map.hidden=seams.hidden=actions.hidden=true;
      status.textContent=error.message;
    }
  };
}
