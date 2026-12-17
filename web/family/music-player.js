// Audio belongs to the listener. Never put media or playback state in an
// input packet, game save or hash. An unavailable song leaves stock audio on.
export const endpoint='/family/music';
// The grid, race and awards share one playback clock and mixer setting.
export const raceMusic=scene=>scene===1 || scene===2;
export const originals=['Highway Star','Peter Gunn','Born to Be Wild','Bad to the Bone','Paranoid']
  .map((title,i)=>({id:'snes'+(i+3),bank:i+3,title}));

export function musicPlayer({audio,library,post,error}){
  let track,media,worker,bus,source,playing=false,requested=0,volume=1,muted=false;
  let lastGain;
  function nativeLevel(){
    const gain=live && !muted ? playing?0:Math.round(volume*100) : 100;
    if(lastGain!==gain){lastGain=gain;post('musicVolume',{gain});}
  }
  let position=0,next=0,duck=0,live=false,active=false,tick=0,paused=false;
  let lastTick=0,pauseTicks=0;
  const chunks=new Map(), scheduled=new Set();
  function mix(){
    if(bus)bus.gain.setTargetAtTime(volume*(1-duck/4096)*(track?.bank?1:0.56),bus.context.currentTime,0.015);
  }
  function stop(){
    playing=false;nativeLevel();
    media?.pause();
    for(const s of scheduled)s.stop();
    scheduled.clear();
  }
  function dispose(){
    stop();
    if(worker){worker.onmessage=worker.onerror=null;worker.terminate();worker=null;}
    source?.disconnect();source=null;
    bus?.disconnect();bus=null;
    if(media){media.onerror=media.onloadedmetadata=null;media.removeAttribute('src');media.load();media=null;}
    track=null;chunks.clear();requested=0;
  }
  function fail(){
    dispose();
    error('Song unavailable. Playing the game soundtrack.');
  }
  function fill(){
    // Schedule contiguous seconds on the audio clock. Keep only a small
    // look-ahead and resume from the game tick after a pause or recovery.
    const {ctx}=audio();
    if(next<ctx.currentTime-0.1){next=ctx.currentTime;position=tick;}
    while(chunks.has(Math.floor(position)) && next<ctx.currentTime+2){
      const i=Math.floor(position),offset=position-i;
      const s=ctx.createBufferSource();
      s.buffer=chunks.get(i);s.connect(bus);scheduled.add(s);
      s.onended=()=>scheduled.delete(s);
      s.start(next,offset);next+=1-offset;position=i+1;
    }
    const end=Math.floor(tick)+4;
    if(requested<end){
      worker.postMessage({count:end-requested});requested=end;
    }
    for(const i of chunks.keys())if(i<tick-3)chunks.delete(i);
  }
  function sync(){
    const {ctx,gain}=audio();
    if(!live || !track || paused || muted || !active || ctx?.state!=='running' || !gain){
      if(playing)stop();
      return;
    }
    if(!bus){bus=ctx.createGain();bus.connect(gain);}
    mix();
    if(playing){if(worker)fill();return;}
    if(worker && !chunks.has(Math.floor(tick))){
      if(requested<=Math.floor(tick)){
        worker.postMessage({count:Math.floor(tick)+3-requested});
        requested=Math.floor(tick)+3;
      }
      return;
    }
    playing=true;
    nativeLevel();
    if(worker){
      next=ctx.currentTime;position=tick;fill();
    }else{
      if(!source){source=ctx.createMediaElementSource(media);source.connect(bus);}
      const current=media;
      const seek=()=>{
        if(current===media && playing && isFinite(media.duration))media.currentTime=tick%media.duration;
      };
      if(media.readyState)seek();else media.onloadedmetadata=seek;
      media.play().catch(e=>{
        if(current===media && playing && e.name!=='AbortError')fail();
      });
    }
  }
  function prepare(song){
    if(track?.id===song?.id)return;
    dispose();track=song;
    if(!song)return;
    if(song.bank){
      worker=new Worker('/family/song-worker.js',{type:'module'});
      worker.onerror=fail;
      worker.onmessage=({data})=>{
        if(data.error)return fail();
        const {ctx}=audio();
        if(!ctx)return fail();
        const b=ctx.createBuffer(2,32040,32040);
        for(let i=0;i<2;i++){
          const channel=b.getChannelData(i);
          for(let j=0;j<channel.length;j++)channel[j]=data.pcm[2*j+i]/32768;
        }
        if(data.position>=tick-3)chunks.set(data.position,b);
        sync();
      };
      requested=3;
      worker.postMessage({bank:song.bank,library:library(),count:requested});
    }else{
      media=new Audio();media.preload='auto';media.loop=true;
      media.onerror=()=>{if(media?.error)fail();};
      media.src=endpoint+'/'+song.id;
    }
    sync();
  }
  return {
    prepare, dispose,
    volume(value){volume=value;mix();nativeLevel();},
    route(on){active=on;sync();},
    frame(view){
      const was=live;
      live=raceMusic(view.scene);
      if(was && !live)dispose();
      if(!was || !live || view.tick<lastTick-60)pauseTicks=0;
      else if(paused)pauseTicks+=Math.max(0,view.tick-lastTick);
      lastTick=view.tick;
      tick=Math.max(0,view.tick-pauseTicks)*655171/39375000;
      paused=!!view.paused;duck=view.duck;muted=!!view.off;
      nativeLevel();
      if(live && playing && media && media.readyState>=2 && media.duration){
        const target=tick%media.duration;
        if(Math.abs(target-media.currentTime)>0.75)media.currentTime=target;
      }
      sync();
    }
  };
}
