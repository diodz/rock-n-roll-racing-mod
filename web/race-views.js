import {hatchDraws,modelDraws} from './coachwork.js';
import {assigned} from './motorsport.js';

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
    const packed=!visible;
    const owners=n*(effectMap?4:2),visibility=owners+n,commands=packed?n*2:visibility+1024;
    const models=modelDraws(m),roadOffset=commands+lights*4;
    const data=take(roadOffset+(models?4*48*48*4:0));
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
    }
    const bytes=new Uint8Array(data);
    if(packed){
      bytes.set(m.HEAPU8.subarray(maps,maps+n*2));
      view.packed=true;
    }else if(effectMap){
      bytes.set(m.HEAPU8.subarray(maps,maps+n*5));
      view.effects=new Uint16Array(data,n*2,n);
    }else{
      // Previous Family builds used the full layout too.
      bytes.set(m.HEAPU8.subarray(maps,maps+n*2));
      bytes.set(m.HEAPU8.subarray(maps+n*4,maps+n*5),owners);
    }
    if(!packed){
      bytes.set(m.HEAPU8.subarray(visible,visible+1024),visibility);
      view.owners=new Uint8Array(data,owners,n);
      view.visible=new Uint8Array(data,visibility,1024);
    }
    view.tiles=new Uint16Array(data,0,n);
    extras.push(data);
    if(lights){
      bytes.set(m.HEAPU8.subarray(light,light+lights*4),commands);
      view.light=new Float32Array(data,commands,lights);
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
      const count=m._rnr_camera_begin(+wide,hd?(effectMap?1:2):0,light);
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
