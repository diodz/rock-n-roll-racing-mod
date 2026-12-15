// One outstanding callback, even if a frame, focus and an input event arrive
// together. Keep polling active controllers at the display's full cadence.
export function frameLoop(draw,needed){
  let id=null;
  function tick(t){
    id=null;
    if(!document.hidden)draw(t);
    refresh();
  }
  function refresh(){
    if(!document.hidden && needed()){
      if(id===null)id=requestAnimationFrame(tick);
    }else if(id!==null){
      cancelAnimationFrame(id);
      id=null;
    }
  }
  return refresh;
}

// A silent AudioWorklet still wakes up for every output buffer. Allow a
// brief grace period for queue resets and short dialogs, then stop its clock.
// Only reverse our own suspension. A browser autoplay block still requires
// a gesture, including after an interruption on a phone.
export function idleAudio(ctx,playing){
  let timer=null,sleeping=false;
  function update(){
    if(playing() && !document.hidden){
      clearTimeout(timer);timer=null;
      if(sleeping){
        sleeping=false;
        ctx.resume().catch(()=>{});
      }
    }else if(timer===null && !sleeping && ctx.state==='running'){
      timer=setTimeout(()=>{
        timer=null;
        if((!playing() || document.hidden) && ctx.state==='running'){
          sleeping=true;
          ctx.suspend().catch(()=>{sleeping=false;});
        }
      },750);
    }
  }
  function unlock(){
    if(!sleeping && !document.hidden && ctx.state!=='running')ctx.resume().catch(()=>{});
  }
  update();
  return {update,unlock,get sleeping(){return sleeping;}};
}
