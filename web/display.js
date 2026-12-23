// Presentation only. The 2D source remains available for input, streaming and fallback.
const vertex=`#version 300 es
out vec2 uv;
void main(){
  vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);
  uv=vec2(p.x,1.-p.y);
  gl_Position=vec4(p*2.-1.,0.,1.);
}`;
const fragment=`#version 300 es
precision highp float;
precision highp int;
in vec2 uv;
out vec4 outputColor;
uniform sampler2D picture;
uniform vec3 style;
uniform vec2 sourceSize;
uniform float finishLight;
vec4 pixel(ivec2 pos) {
  return texelFetch(picture,clamp(pos,ivec2(0),ivec2(sourceSize)-1),0);
}
float delta(vec4 a,vec4 b){
  return dot(abs(a-b),vec4(.26,.52,.22,1.));
}
// Interpolate corners only when the two neighbors form a continuous
// diagonal and differ from the opposing edges. Keep isolated glyphs.
vec4 scalePixel(ivec2 pos,vec2 sub){
  vec4 c=pixel(pos);
  if(style.x+style.y==0.)return c;
  vec2 d=sub-.5;
  ivec2 side=ivec2(sign(d));
  vec4 a=pixel(pos+ivec2(side.x,0)),b=pixel(pos+ivec2(0,side.y));
  vec4 l=pixel(pos-ivec2(side.x,0)),t=pixel(pos-ivec2(0,side.y));
  float edge=(1.-smoothstep(.035,.18,delta(a,b)))*
    smoothstep(.045,.22,min(delta(a,l),delta(b,t)));
  float corner=smoothstep(.54,.86,abs(d.x)+abs(d.y));
  vec4 result=mix(c,(a+b)*.5,style.x*edge*corner);
  vec3 detail=clamp(c.rgb-(a+b+l+t).rgb*.25,vec3(-.13),vec3(.13));
  result.rgb=clamp(result.rgb+detail*style.y*(1.-edge),0.,1.);
  return result;
}
CUSTOM_SHADER
void main(){
  vec2 p=uv*sourceSize;
  vec4 c=scalePixel(ivec2(p),fract(p));
  c=compose(c,p);
  c.rgb*=1.-style.z*(.5+.5*cos(p.y*6.2831853));
  c.rgb*=finishLight;
  outputColor=c;
}`;
function shader(gl,type,code){
  const s=gl.createShader(type);
  gl.shaderSource(s,code);
  gl.compileShader(s);
  if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){
    const message=gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw Error(message);
  }
  return s;
}
export function program(gl,vs,fs){
  const p=gl.createProgram();
  try{
    for(const [type,src] of [[gl.VERTEX_SHADER,vs],[gl.FRAGMENT_SHADER,fs]]){
      const s=shader(gl,type,src);
      gl.attachShader(p,s);gl.deleteShader(s);
    }
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
    return p;
  }catch(error){
    gl.deleteProgram(p);
    throw error;
  }
}
export function texture(gl,unit){
  const tex=gl.createTexture();
  gl.activeTexture(gl.TEXTURE0+unit);
  gl.bindTexture(gl.TEXTURE_2D,tex);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  return tex;
}
export function pipeline(canvas,plugin){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,depth:false,stencil:false,
    premultipliedAlpha:false,preserveDrawingBuffer:true});
  if(!gl)throw Error('WebGL 2 unavailable');
  if(plugin?.menu){
    // Compile only the pass in use. A phone that rejects the track shader
    // can still show full-resolution menus and the lighter race program.
    const {menu,fallback,...race}=plugin;
    let drawMenu,drawRace;
    return (source,opt,scale,frame)=>{
      if(gl.isContextLost())return false;
      const view=frame?.view;
      if(!view?.tiles || !(view.owners || view.packed)){
        drawMenu??=pipeline(canvas,menu);
        return drawMenu(source,opt,scale,frame);
      }
      if(!drawRace){
        try{drawRace=pipeline(canvas,race);}
        catch(error){
          if(!fallback || gl.isContextLost())throw error;
          console.warn('Using simpler track surfaces',error.message);
          drawRace=pipeline(canvas,fallback);
        }
      }
      return drawRace(source,opt,scale,frame);
    };
  }
  const extra=plugin?.code || 'vec4 compose(vec4 c,vec2 p){return c;}';
  const p=program(gl,vertex,fragment.replace('CUSTOM_SHADER',extra));
  gl.useProgram(p);
  const uniform=name=>gl.getUniformLocation(p,name);
  const size=uniform('sourceSize'),style=uniform('style'),light=uniform('finishLight');
  const input=texture(gl,0);
  gl.uniform1i(uniform('picture'),0);
  const update=plugin?.init(gl,uniform,p);
  let inputWidth=0,inputHeight=0;
  return (source,opt,scale,frame)=>{
    if(gl.isContextLost())return false;
    gl.useProgram(p);
    const w=source.width===342?Math.round(1024*scale/3):source.width*scale,h=source.height*scale;
    if(canvas.width!==w || canvas.height!==h) {
      canvas.width=w;canvas.height=h;
      gl.viewport(0,0,w,h);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D,input);
    // Race workers already send RGBA. Upload directly instead of round-
    // tripping the 2D canvas. Menus can contain additional browser text.
    if(inputWidth!==source.width || inputHeight!==source.height){
      inputWidth=source.width;inputHeight=source.height;
      gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,inputWidth,inputHeight,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
    }
    if(frame?.pixels && frame.pixels.byteLength===inputWidth*inputHeight*4)
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,inputWidth,inputHeight,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(frame.pixels));
    else gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);
    gl.uniform2f(size,source.width,source.height);
    gl.uniform1f(light,frame?.finishLight??1);
    gl.uniform3f(style,[0,.62,1][opt.smooth],[0,.38,.72][opt.sharp],[0,.11,.24][opt.crt]);
    update?.(source,frame,opt,scale);
    gl.drawArrays(gl.TRIANGLES,0,3);
    return !gl.isContextLost();
  };
}

const defaults={mode:'original',scale:0,smooth:1,sharp:1,crt:0,performance:'auto',wide:false,
  effects:'medium',reducedMotion:false,reducedFlash:false};
const options={
  mode:[['original','Original'],['enhanced','Enhanced'],['remastered','Remastered']],
  scale:[[0,'Automatic'],[2,'2×'],[4,'4×'],[6,'6×']],
  smooth:[[0,'Off'],[1,'Light'],[2,'Strong']],
  sharp:[[0,'Off'],[1,'Low'],[2,'Medium']],
  crt:[[0,'Off'],[1,'Light'],[2,'Medium']],
  performance:[['auto','Automatic'],['quality','Quality'],['speed','Performance']],
  effects:[['off','Off'],['low','Low'],['medium','Medium'],['high','High']]
};
export function preferences(raw={},guest=false){
  const prefs={...defaults};
  for(const [k,v] of Object.entries(raw||{})){
    if(!Object.hasOwn(defaults,k))continue;
    if(options[k]?.some(([n])=>n===v) || typeof defaults[k]==='boolean' && typeof v==='boolean') prefs[k]=v;
  }
  if(guest){prefs.wide=false;if(prefs.mode==='remastered')prefs.mode='enhanced';}
  return prefs;
}

// A high pixel ratio can turn a small phone into a 6× render target.
// Use the short screen edge so rotation, fullscreen and a paired controller
// don't change the budget. Leave menus and explicit resolutions alone.
const phone=globalThis.navigator?.maxTouchPoints>0 &&
  Math.min(globalThis.screen?.width,globalThis.screen?.height)<=600;
export function racePreferences(prefs){
  if(!phone || prefs.performance!=='auto' || prefs.scale || prefs.mode==='original')return prefs;
  return {...prefs,scale:2,effects:prefs.effects==='off'?'off':'low'};
}

export function displaySettings(panel,{guest=false,hd=false,change}={}){
  const key='rnr.visuals.v1.'+(guest?'guest':'host');
  let value;
  try{value=JSON.parse(localStorage.getItem(key));}catch{}
  const prefs=preferences(value,guest);
  if(!value)prefs.reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  const items=[['mode',guest?'Display filter':'Graphics mode'],['scale','Resolution'],['smooth','Pixel smoothing'],
    ['sharp','Sharpening'],['crt','CRT scanlines'],['performance','Performance']];
  if(hd)items.push(['wide','Widescreen racing'],['effects','Effects'],['reducedMotion','Reduced motion'],['reducedFlash','Reduced flashes']);
  const fields={};
  const rows=document.createElement('div');
  rows.className='display-fields';
  const readout=document.createElement('p');
  readout.className='display-status';
  readout.setAttribute('role','status');
  const compare=document.createElement('button');
  compare.type='button';compare.textContent='Hold for original';
  compare.className='compare';
  let held=false;
  function update(){
    const off=prefs.mode==='original';
    for(const k of ['scale','smooth','sharp','crt','performance'])fields[k].disabled=off;
    if(hd){
      fields.effects.disabled=prefs.mode!=='remastered';
      fields.reducedFlash.disabled=fields.reducedMotion.disabled=fields.effects.disabled;
    }
    compare.disabled=off;
    change(prefs,held);
  }
  for(const [k,label] of items){
    const row=document.createElement('label');
    row.textContent=label;
    const f=document.createElement(options[k]?'select':'input');
    if(options[k]) {
      for(const [v,text] of options[k])if(hd || v!=='remastered')f.add(new Option(text,v));
      f.value=prefs[k];
    } else {f.type='checkbox';f.checked=prefs[k];}
    fields[k]=f;
    f.id='graphics-'+k;
    f.onchange=()=>{
      prefs[k]=f.type==='checkbox'?f.checked:typeof defaults[k]==='number'?Number(f.value):f.value;
      try{localStorage.setItem(key,JSON.stringify(prefs));}catch{}
      update();
    };
    row.append(f);rows.append(row);
  }
  function hold(on){
    if(held===on || on && compare.disabled)return;
    held=on;compare.setAttribute('aria-pressed',String(held));
    panel.closest('dialog')?.classList.toggle('comparing',held);
    update();
  }
  compare.onpointerdown=e=>{if(e.button===0){compare.setPointerCapture(e.pointerId);hold(true);}};
  compare.onpointerup=compare.onpointercancel=compare.onlostpointercapture=compare.onblur=()=>hold(false);
  compare.onkeydown=e=>{if(e.key===' ' || e.key==='Enter'){e.preventDefault();hold(true);}};
  compare.onkeyup=()=>hold(false);
  window.addEventListener('blur',()=>hold(false));
  panel.closest('dialog')?.addEventListener('close',()=>hold(false));
  panel.append(rows,readout,compare);
  return {prefs,update,readout,fields,get comparing(){return held;}};
}

// Keep the raw canvas in the layout so existing aspect, input, and capture
// behavior survive a failed context. Never route the comparison to a guest.
export function presenter(source,{plugin,guest=false,onFailure=()=>{},onRestore=()=>{}}={}){
  let layer,render,hd=false,broken=false,showing=false,fit=2;
  const programs=new Map();
  // Race frames already arrive as RGBA. Keep the latest buffer until the
  // raw picture is needed. Menus and video guests draw to 2D themselves.
  let pendingPixels,pendingLight;
  function raw(){
    if(pendingPixels && pendingPixels.byteLength===source.width*source.height*4){
      const image=new ImageData(new Uint8ClampedArray(pendingPixels),source.width,source.height);
      const ctx=source.getContext('2d');
      ctx.putImageData(image,0,0);
      if(pendingLight<1){
        ctx.save();
        ctx.fillStyle='rgba(0,0,0,'+(1-pendingLight)+')';
        ctx.fillRect(0,0,source.width,source.height);
        ctx.restore();
      }
      pendingPixels=undefined;
    }
    return source;
  }
  // The car cameras and menu artwork have different rendering costs. Keep
  // each limit across transitions without counting a screen change as lag.
  const history=()=>({last:0,slow:0,quick:0,limit:6});
  const race=history(),menu=history();
  let active;
  function adaptiveScale(state){
    if(active!==state){active=state;state.last=0;}
    const now=performance.now(),elapsed=now-state.last;
    if(state.last && elapsed>(guest?47:22) && elapsed<150){state.slow++;state.quick=0;}
    else if(state.last && elapsed<=(guest?40:20)){state.quick++;state.slow=Math.max(0,state.slow-1);}
    state.last=now;
    if(state.slow>18){state.limit=Math.max(2,state.limit-2);state.slow=0;}
    if(state.quick>300){state.limit=Math.min(6,state.limit+2);state.quick=0;}
    return state.limit;
  }
  function position(){
    if(!layer || source.hidden)return;
    const a=source.getBoundingClientRect(),b=source.parentElement.getBoundingClientRect();
    const ratio=a.width*(window.devicePixelRatio||1)/source.width;
    fit=ratio<=2.3?2:ratio<=4.3?4:6;
    Object.assign(layer.style,{left:(a.x-b.x)+'px',top:(a.y-b.y)+'px',width:a.width+'px',height:a.height+'px'});
  }
  function hide(streaming=false){
    if(!source.hidden)raw();
    else if(!streaming)pendingPixels=undefined;
    if(layer)layer.hidden=true;
    source.style.opacity='';
    showing=false;
  }
  function create(useHD){
    if(!layer){
      layer=document.createElement('canvas');
      layer.className='presentation';layer.hidden=true;layer.setAttribute('aria-hidden','true');
      source.parentElement.append(layer);
      const observer=new ResizeObserver(position);
      observer.observe(source);observer.observe(source.parentElement);
      layer.addEventListener('webglcontextlost',e=>{e.preventDefault();hide();broken=true;onFailure();});
      layer.addEventListener('webglcontextrestored',()=>{broken=false;render=null;programs.clear();onRestore();});
      position();
    }
    hd=useHD;
    if(!programs.has(hd))programs.set(hd,pipeline(layer,useHD?plugin:null));
    render=programs.get(hd);
  }
  function paint(opt,frame,compare=false){
    pendingPixels=frame?.pixels;
    pendingLight=frame?.finishLight??1;
    // A hidden laptop camera can still feed a guest. Keep only its newest
    // frame for raw() on demand. An explicit hide() releases idle seats.
    if(source.hidden){hide(true);return;}
    if(opt.mode==='original' || broken || compare){hide();return;}
    try{
      const useHD=opt.mode==='remastered' && !!plugin;
      if(!render || hd!==useHD)create(useHD);
      if(!showing)position();
      // Menu cadence can be capped by the phone or by the scene itself.
      // It is not a measure of the cost of a cached HD portrait or car.
      const hdMenu=useHD && !frame?.pixels;
      if(hdMenu)active=undefined;
      const limit=hdMenu?6:adaptiveScale(frame?.pixels?race:menu);
      const cap=opt.performance==='speed'?2:opt.performance==='quality'?6:limit;
      const scale=Math.min(cap,opt.scale||fit,Math.max(1,Math.floor(3072/source.width)));
      if(!render(source,opt,scale,frame)){hide();return;}
      if(!showing){source.style.opacity='0';layer.hidden=false;showing=true;}
    }catch(err){
      hide();broken=true;console.warn('Display disabled',err.message);onFailure();
    }
  }
  return {paint,hide,raw,position,get failed(){return broken;}};
}
