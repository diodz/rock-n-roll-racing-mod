import {headers} from './assets.mjs';

const path = '/family/music';
export const musicPath = p => p === path || p.startsWith(path+'/');
const limit = 25 * 1024 * 1024;
const privateHeaders = {...headers, 'Cache-Control':'private, no-store', 'Cross-Origin-Resource-Policy':'same-origin'};
const json = (data,status=200) => Response.json(data,{status,headers:privateHeaders});
const fail = (message,status=400) => json({error:message},status);
const title = value => typeof value === 'string' && value.replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,100);

// Walk complete Layer III frames, including variable bitrate and MPEG 2/2.5.
// An ID3 signature or a client-supplied MIME type alone does not establish audio.
export function mp3Duration(b) {
  const tag = (i,s) => [...s].every((c,k)=>b[i+k]===c.charCodeAt(0));
  let i=0, seconds=0, frames=0, rate;
  if (tag(0,'ID3')) {
    if (b.length<10 || b[3]<2 || b[3]>4 || b.subarray(6,10).some(x=>x>127)) return 0;
    i=10+b.subarray(6,10).reduce((n,x)=>128*n+x,0)+(b[3]===4 && (b[5]&16) ? 10 : 0);
  }
  const high=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
  const low=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
  while (i<b.length) {
    if (b.length-i===128 && tag(i,'TAG')) break;
    if (!b[i] && b.subarray(i).every(x=>x===0)) break;
    const v=(b[i+1]>>3)&3, h=b[i+2], kbps=(v===3?high:low)[h>>4];
    const hz=[44100,48000,32000][(h>>2)&3] / (v===3?1:v===2?2:4);
    if (b[i]!==255 || (b[i+1]&0xe6)!==0xe2 || v===1 || !kbps || !hz || (rate && rate!==hz)) return 0;
    rate=hz;
    i+=Math.floor((v===3?144000:72000)*kbps/hz)+((h>>1)&1);
    if (i>b.length) return 0;
    seconds+=(v===3?1152:576)/hz;
    frames++;
  }
  return frames>=3 ? Math.round(seconds*1000)/1000 : 0;
}

export function musicAPI(lobby,store) {
  let tail=Promise.resolve();
  const serialize = fn => {
    const done=tail.then(fn);
    tail=done.catch(()=>{});
    return done;
  };
  return async request => {
    const {pathname,origin}=new URL(request.url), {method,headers:h}=request;
    const id=pathname.slice(path.length+1), s=lobby.session(request);
    const allowed=()=>lobby.authorized(s) && !s.preview &&
      (lobby.registry.get(s.device.id)?.approved || lobby.roomFor(s.device.id));
    const admin=()=>allowed() && lobby.registry.get(s.device.id)?.admin;
    if (!allowed() || h.get('Sec-Fetch-Site')==='cross-site') return fail('Family access required.',403);
    if (method==='GET' || method==='HEAD') {
      const list=await store.list();
      if (!id) return json({songs:admin()?list:list.filter(t=>t.enabled)});
      const item=list.find(t=>t.id===id && (t.enabled || admin()));
      if (!item) return fail('Song unavailable.',404);
      const {size}=item, range=h.get('range');
      let start=0, end=size-1;
      if (range) {
        const m=/^bytes=(\d*)-(\d*)$/.exec(range);
        if (m) {
          start=m[1]?Number(m[1]):Math.max(0,size-Number(m[2]));
          if (m[1] && m[2]) end=Math.min(end,Number(m[2]));
        }
        if (!m || start>end) return new Response(null,{status:416,headers:{...privateHeaders,'Content-Range':'bytes */'+size}});
      }
      const length=end-start+1;
      const body=method==='HEAD'?null:await store.audio(id,{offset:start,length});
      if (!body && method!=='HEAD') return fail('Song unavailable.',404);
      return new Response(body,{status:range?206:200,headers:{...privateHeaders,'Content-Type':'audio/mpeg',
        'Accept-Ranges':'bytes','Content-Length':String(length),...(range?{'Content-Range':'bytes '+start+'-'+end+'/'+size}:{})}});
    }
    if (!admin() || h.get('Origin')!==origin) return fail('Only the Family admin can edit songs.',403);
    const size=Number(h.get('Content-Length'));
    let change={}, bytes;
    if (!id && method==='POST') {
      if (!size || size>limit) return fail('Choose an MP3 up to 25 MB.',413);
      if (h.get('Content-Type')!=='audio/mpeg') return fail('MP3 only.',415);
      try { change.title=title(decodeURIComponent(h.get('X-Song-Title')||'')); } catch {}
      bytes=new Uint8Array(await request.arrayBuffer());
      change.duration=mp3Duration(bytes);
      if (!change.duration || bytes.length!==size) return fail('Invalid or incomplete MP3.',415);
    } else if (id && method==='PATCH') {
      if (!size || size>1024) return fail('Invalid edit.');
      const edit=await request.json().catch(()=>null);
      if (typeof edit?.enabled==='boolean') change.enabled=edit.enabled;
      if (typeof edit?.title==='string') change.title=title(edit.title);
      if (!Object.keys(change).length) return fail('Invalid edit.');
    } else if (!id || method!=='DELETE') return fail('Unsupported request.',405);
    if ((bytes || 'title' in change) && !change.title) return fail('Enter a title.');
    return serialize(async()=>{
      const list=await store.list(), index=list.findIndex(t=>t.id===id);
      if (!admin()) return fail('Access expired.',403);
      if (bytes) {
        if (list.length>=160) return fail('The library is full (160 songs).',409);
        const song={id:crypto.randomUUID(),enabled:true,size,...change};
        await store.put(song.id,bytes);
        list.push(song);
        try { await store.save(list); } catch(e) { await store.remove(song.id); throw e; }
      } else {
        if (index<0) return fail('Song unavailable.',404);
        if (method==='DELETE') list.splice(index,1);
        else Object.assign(list[index],change);
        await store.save(list);
        if (method==='DELETE') await store.remove(id);
      }
      return json({songs:list});
    });
  };
}
