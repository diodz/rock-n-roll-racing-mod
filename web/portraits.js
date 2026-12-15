// Optional artwork is keyed only by the two original portrait fields. This
// makes it safe to reorder or rename drivers and to resume older careers.
// The 384px PNGs never enter the room, native pack, hash or save.
export async function portraitId(face,hd){
  if(face?.length!==2080 || hd?.length!==8192)throw Error('Incomplete portrait.');
  const bytes=new Uint8Array(2080+8192);
  bytes.set(face);bytes.set(hd,2080);
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),
    b=>b.toString(16).padStart(2,'0')).join('');
}

async function loadPortrait(load,face,hd){
  const id=await portraitId(face,hd);
  const response=await load(id);
  if(response.status!==200 || response.headers.get('content-type')!=='image/png')return;
  const blob=await response.blob();
  if(blob.size>512*1024)return;
  const image=await createImageBitmap(blob);
  if(image.width===384 && image.height===384)return image;
  image.close();
}

export function familyPortrait(id){
  return fetch('/family/portraits/'+id,{cache:'no-store',mode:'same-origin',redirect:'error'});
}

// The same cache serves every camera and the legacy guest video compositor.
// A playable, indexed 2x copy is immediately available even when offline.
export function createPortraits(surface,{load,onReady}={}){
  const faces=new Map();
  async function set(drivers){
    for(const entry of faces.values())entry.master?.close();
    faces.clear();
    const pending=[];
    drivers.forEach(({face,hd,colors},slot)=>{
      if(!hd)return;
      const ctx=surface(128,128),image=ctx.createImageData(128,128);
      for(let i=0;i<16384;i++){
        const n=(hd[i>>1]>>(i%2?0:4))&15;
        if(!n)continue;
        image.data.set(colors[n],i*4);
        image.data[i*4+3]=255;
      }
      ctx.putImageData(image,0,0);
      const id='hero-'+(15+slot),entry={source:ctx.canvas,scaled:new Map()};
      faces.set(id,entry);
      if(load && face)pending.push({entry,id,face,hd});
    });
    // Keep image decoding bounded on phones. Never let an old request
    // replace a different driver's portrait after a preset or career change.
    async function next(){
      while(pending.length){
        const {entry,id,face,hd}=pending.shift();
        if(faces.get(id)!==entry)return;
        let master;
        try{master=await loadPortrait(load,face,hd);}
        catch{continue;} // Offline, expired or undecodable. Keep the 2x copy.
        if(!master)continue;
        if(faces.get(id)!==entry){master.close();return;}
        entry.master=master;
        entry.scaled.clear();
        onReady?.();
      }
    }
    await Promise.all([next(),next()]);
  }
  function get(id,scale){
    const entry=faces.get(id);
    if(!entry)return;
    const source=entry.master||entry.source,size=64*scale;
    if(source.width===size)return source;
    if(!entry.scaled.has(scale)){
      const ctx=surface(size,size);
      // Resample from the largest available image exactly once per scale.
      // Retain crisp pixels when only the smaller indexed copy is present.
      ctx.imageSmoothingEnabled=size<source.width;
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(source,0,0,size,size);
      entry.scaled.set(scale,ctx.canvas);
    }
    return entry.scaled.get(scale);
  }
  return {set,get};
}
