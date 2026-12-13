// Local graphics are independent of the gameplay pack and the save slot.
// Decoding is asynchronous and bounded. A cache miss falls through to the
// real frame for that tick, even on slow networks and incomplete drafts.
export function createGraphicsPack(load,onReady,onError){
  let entries={},count=0,status,loading=0,bytes=0,queued=false;
  const cache=new Map(),waiting=[],limit=64*1024*1024;
  function ready(){
    if(queued)return;
    queued=true;
    requestAnimationFrame(()=>{queued=false;onReady();});
  }
  function start(){
    return status??=(async()=>{
      const r=await load('/local/graphics');
      if(r.status===204)return 0;
      if(!r.ok)throw Error('Graphics manifest unavailable.');
      const result=await r.json();
      if(result.version!==1||!result.entries)throw Error('Incompatible graphics manifest.');
      entries=result.entries;
      count=Object.keys(entries).length;
      ready();
      return count;
    })().catch(e=>{onError(e);return 0;});
  }
  function pump(){
    while(loading<5&&waiting.length){
      const task=waiting.shift();
      loading++;
      fetchImage(task).catch(e=>{task.failed=true;onError(e);}).finally(()=>{loading--;pump();});
    }
  }
  async function fetchImage(task){
    const r=await load('/local/graphics/'+task.hash);
    if(!r.ok)throw Error('A local PNG is missing or damaged.');
    const image=await createImageBitmap(await r.blob());
    if(image.width!==task.width||image.height!==task.height){
      image.close();throw Error('Unexpected graphics dimensions.');
    }
    task.image=image;bytes+=image.width*image.height*4;
    for(const [hash,item] of cache){
      if(bytes<=limit)break;
      if(!item.image||item===task)continue;
      cache.delete(hash);bytes-=item.width*item.height*4;item.image.close();
    }
    ready();
  }
  function get(id,scale,kind='images'){
    const e=entries[id];
    if(!e)return;
    const hash=kind==='original'?e.original:e[kind]?.[scale];
    if(!hash)return;
    let task=cache.get(hash);
    if(task){
      cache.delete(hash);cache.set(hash,task);
      return task.image;
    }
    if(waiting.length>80)return;
    task={hash,width:e.width*scale,height:e.height*scale};
    cache.set(hash,task);
    waiting.push(task);pump();
  }
  return {start,get,entry:id=>entries[id],get count(){return count;}};
}
