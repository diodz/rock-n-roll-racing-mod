import {hatchDraws,modelDraws} from './coachwork.js';
import {assigned} from './motorsport.js';

// Project the start cell's center, height and facing into the 4:1 course
// view. A tile can appear both at the edge and inside the stripe on Chem VI.
export function finishLine(cell,type,height){
  if(cell>=64 || (type!==21 && type!==22) || height>4)return;
  const col=cell&7,row=cell>>3,sign=type===21?1:-1;
  return {x:1536+192*(col-row)-16*sign,y:88+48*(col+row)-8*height+4*sign,sign};
}

// A replacement silhouette can expose the deck hidden under an original
// car. A 48px patch spans at most seven rows and columns. Resolve the same
// two strip references as rnr_terrain, only for the upper road plane.
const patchCells=7*7*4;
function roadCells(ram,view,buffer,offset){
  const word=at=>at<0x1ffff?ram.getUint16(at,true):0;
  const cells=new Uint16Array(buffer,offset,patchCells);
  cells.fill(0);
  for(const car of view.cars){
    if(!car.bodywork)continue;
    const x0=(view.left+car.x)>>3,y0=(view.top+car.y)>>3;
    for(let j=0;j<7;j++){
      const y=y0+j;
      if(y<0 || y>=114)continue;
      for(let i=0;i<7;i++){
        const x=x0+i;
        if(x<0 || x>=384)continue;
        const cell=192*y+2*(x>>2),tile=0x189c0+2*(x&3);
        const front=word(tile+word(0x15dc0+word(0x3500+cell)));
        // Preserve the native backdrop at overpasses. A raised background
        // can cover any part of an ordinary road tile.
        if(!(front&0x2000) && (word(tile+word(0x15dc0+word(0x10000+cell)))&0x2000))continue;
        cells[car.car*49+j*7+i]=front;
      }
    }
  }
  view.roadCells=cells;
}

// Family has one 16-bit map. Normal terrain uses 0..1023 plus two flip
// bits. Reserve 1024..13311 for the two effect sheets, with the same
// flips. Neither can collide with the five high vehicle/sentinel words.
function packMap(m,maps,n,data){
  const words=new Uint16Array(data,0,n),src=new Uint16Array(m.HEAPU8.buffer,maps,n*2);
  const owners=new Uint8Array(m.HEAPU8.buffer,maps+4*n,n);
  for(let k=0;k<n;k++){
    if(src[k]!==65535)words[k]=src[k]&0xc3ff;
    else {
      const addr=src[n+k];
      words[k]=(addr&0x3fff)<96*128?addr+1024:65535-owners[k];
    }
  }
}

// Request native pixel ownership only on ticks with sprite effects.
// Custom weapons use their own pixel renderer and need no extra map.
function hasEffects(m){
  const base=m._rnr_race_ram?.() || m._rnr_career_ram?.();
  if(!base)return true;
  for(let k=0;k<48;k+=2){
    if(!m.HEAPU8[base+0xf11+k])continue;
    const tile=m.HEAPU8[base+0x11b1+k];
    if(tile<249 || tile>253)return true;
  }
  return false;
}

// rnr_views.h publishes a read-only scene. The same native scratch memory
// is reused for the next camera, so copy just the active display rectangle
// and transfer its HD maps as a single buffer. Never transfer the heap.
function scene(m,w,extras,effectMap,take,dealer,fleet){
  const [car,left,top,width,height,x,y,planet,track,carCount,spriteCount,lights,
    ,maps,visible,light,laps,place,hp,maxHp,l,middle,r,a,b,c,seats,grid,player]=w;
  const view={car,left,top,width,height,x,y,planet,track,cars:[],sprites:[],
    hud:{laps,place,hp,maxHp,charges:[l,middle,r],equipment:[a,b,c],seats,grid:!!grid,player}};
  for(let i=0,j=29;i<carCount;i++,j+=12){
    view.cars.push({car:w[j],x:w[j+1],y:w[j+2],model:w[j+3],heading:w[j+4],
      flip:!!w[j+5],frame:w[j+6],paint:w[j+7],hp:w[j+8],jump:w[j+9],boost:w[j+10],speed:w[j+11]});
  }
  for(let i=0,j=77;i<spriteCount;i++,j+=6){
    view.sprites.push({slot:w[j],x:w[j+1],y:w[j+2],size:w[j+3],tile:w[j+4],attr:w[j+5]});
  }
  if(maps){
    const pickup=m._rnr_event?.(6+car);
    if(pickup)view.hud.pickup=pickup;
    const base=m._rnr_race_ram?.() || m._rnr_career_ram?.();
    const ram=base && new DataView(m.HEAPU8.buffer,base,0x20000);
    if(ram){
      if(m._rnr_race_active?.() && ram.getUint8(0xbeb))view.hud.rank=ram.getUint8(0xc4d+car);
      // A tether can cross the camera after its tip leaves the sprite list.
      for(let k=0;k<48;k+=2){
        if(ram.getUint8(0xf11+k) && ram.getUint8(0x11b1+k)===249 &&
           !view.sprites.some(s=>s.slot===k/2)){
          view.offscreenHook=true;
          break;
        }
      }
      const cell=ram.getUint8(0x1f42),at=0x1b00+16*cell;
      view.finishLine=finishLine(cell,ram.getUint8(at)&31,ram.getUint8(at+3));
    }
    if(dealer){
      for(const {car,heading,pitch,paint} of hatchDraws(m)??[]){
        const shown=view.cars.find(c=>c.car===car && c.frame===-1);
        if(shown && dealer[paint])shown.hatch={heading,pitch,paint,colors:dealer[paint]};
      }
    }
    const n=width*height;
    // Both supported rectangles have a multiple of four pixels. Pack
    // visibility and light commands after the maps in the same transfer.
    // Old workers always provided a visibility table. New Family scenes
    // encode the winning car in a reserved tile word and omit that table.
    const packed=!visible || !effectMap;
    const owners=n*(effectMap?4:2),visibility=owners+n,commands=packed?n*2:visibility+1024;
    const models=modelDraws(m),roadOffset=commands+lights*4;
    const data=take(roadOffset+(models?4*48*48*4+patchCells*2:0));
    if(models){
      for(const {model,heading,pitch,paint,pose,colors} of models.draws){
        const shown=view.cars.find(c=>c.car===pose);
        if(!shown||shown.hatch)continue;
        if(model<5)shown.bodywork={model,heading,pitch,paint,colors};
        else{
          const design=assigned(fleet,model-5);
          if(design?.body<3)shown.bodywork={model:5+design.body,heading,pitch,paint,colors,custom:design.color};
        }
      }
      view.road=new Uint32Array(data,roadOffset,4*48*48);
      view.road.set(new Uint32Array(m.HEAPU8.buffer,models.background,view.road.length));
      if(ram)roadCells(ram,view,data,roadOffset+view.road.byteLength);
    }
    const bytes=new Uint8Array(data);
    if(packed){
      if(visible)packMap(m,maps,n,data);
      else bytes.set(m.HEAPU8.subarray(maps,maps+n*2));
      view.packed=true;
    }else{
      bytes.set(m.HEAPU8.subarray(maps,maps+n*5));
      view.effects=new Uint16Array(data,n*2,n);
      bytes.set(m.HEAPU8.subarray(visible,visible+1024),visibility);
      view.owners=new Uint8Array(data,owners,n);
      view.visible=new Uint8Array(data,visibility,1024);
    }
    view.tiles=new Uint16Array(data,0,n);
    extras.push(data);
    if(lights){
      bytes.set(m.HEAPU8.subarray(light,light+lights*4),commands);
      view.light=new Float32Array(data,commands,lights);
      // jump is absolute elevation, including the deck of a bridge. A
      // falling car or a jet crossing open space has no receiver below it.
      if(ram)for(const shown of view.cars){
        const id=shown.car;
        shown.clearance=ram.getUint8(0xc82+id) || ram.getUint8(0xc35+id)===23 ?
          -1 : Math.max(0,shown.jump-ram.getUint8(0xa4b+id));
      }
    }
  }
  return view;
}

export function createRaceViews(m,dealer,fleet){
  if(!m._rnr_camera_begin)throw Error('Graphics build mismatch. Reload the site or rebuild the local game with python scripts/web.py build.');
  m._rnr_camera_reset();
  let active=false;
  // Only Family returns the disposable arrays after presentation. Match
  // exact lengths because the light list varies from frame to frame.
  // Bound idle scratch even after changing the number of local screens.
  const spare=[];
  function take(size){
    for(let i=spare.length-1;i>=0;i--)if(spare[i].byteLength===size)return spare.splice(i,1)[0];
    return new ArrayBuffer(size);
  }
  function copy(start,size){
    if(!spare.length)return m.HEAPU8.slice(start,start+size).buffer;
    const data=take(size);
    new Uint8Array(data).set(m.HEAPU8.subarray(start,start+size));
    return data;
  }
  return {
    copy,take,
    recycle(buffers){
      for(const data of buffers){
        if(!(data instanceof ArrayBuffer) || !data.byteLength || data.byteLength>342*224*4 ||
           data===m.HEAPU8.buffer || spare.includes(data))continue;
        if(spare.length===12)spare.shift();
        spare.push(data);
      }
    },
    reset(){
      if(active)m._rnr_camera_reset();
      active=false;
    },
    render(mask,{wide,hd,light=1,effectMap=true},extras){
      const count=m._rnr_camera_begin(+wide,hd?(effectMap||hasEffects(m)?1:2):0,light);
      if(!count)return;
      active=true;
      const cameras=[],views=wide||hd?[]:undefined;
      for(let i=0;i<count;i++){
        if(!(mask & (1<<i)))continue;
        const p=m._rnr_camera_draw(i);
        if(!p)throw Error('Could not render this race view.');
        const w=new Int32Array(m.HEAPU8.buffer,p,221);
        cameras.push(copy(w[12],w[3]*w[4]*4));
        if(views)views.push(scene(m,w,extras,effectMap,take,dealer,fleet));
      }
      return {cameras,views};
    }
  };
}
