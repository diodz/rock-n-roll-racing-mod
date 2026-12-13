// Local host only. Graphics objects are immutable and addressed by SHA-256.
// Recheck the active manifest when serving a hash so backups stay private.
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const graphics=fileURLToPath(new URL('../.local/graphics',import.meta.url));
const library=fileURLToPath(new URL('../.local/assets/manifest.json',import.meta.url));
const hex=value=>typeof value==='string' && /^[0-9a-f]{64}$/.test(value);
const sha=data=>createHash('sha256').update(data).digest('hex');
const size=n=>Number.isInteger(n) && n>0 && n<=512;
const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
const mb=1024*1024;
function check(ok) {
  if(!ok) throw Error('Invalid private graphics pack.');
}

async function checkedFile(file,limit) {
  const stat=await fs.lstat(file);
  check(stat.isFile() && stat.size>0 && stat.size<=limit && await fs.realpath(file)===file);
  return stat;
}

function parseManifest(bytes,assets) {
  const {revision,...state}=JSON.parse(bytes);
  // The Python producer serializes sorted ASCII keys and integer values.
  check(state.version===1 && hex(state.cartridge) && state.cartridge===assets.cartridge &&
    assets.version===1 && hex(revision) && sha(JSON.stringify(state))===revision);
  const entries=state.entries, objects=new Map();
  check(entries && typeof entries==='object' && !Array.isArray(entries));
  for(const [id,entry] of Object.entries(entries)) {
    const {width,height,category,reviewed,source,original,images,masks}=entry;
    check(/^[a-z0-9][a-z0-9-]{0,63}$/.test(id) && size(width) && size(height) &&
      typeof category==='string' && /^[a-z]{1,24}$/.test(category) &&
      typeof reviewed==='boolean' && hex(source) && hex(original) &&
      Object.keys(entry).every(key=>['width','height','category','reviewed','source','original','images','masks'].includes(key)));
    objects.set(original,[width,height]);
    for(const group of masks===undefined?[images]:[images,masks]) {
      check(group && Object.keys(group).length===3);
      for(const scale of [2,4,6]) {
        check(hex(group[scale]));
        objects.set(group[scale],[width*scale,height*scale]);
      }
    }
  }
  return {objects,view:{version:1,revision,entries}};
}

export function graphicsLoader(root=graphics) {
  const manifest=resolve(root,'manifest.json');
  let cache;
  return async function loadGraphics(res,reply,headers,hash) {
    try {
      const index=await checkedFile(manifest,12*mb);
      const source=await checkedFile(library,8*mb);
      // Atomic replacement changes the file ID even for same-size edits.
      const key=[index,source].map(s=>[s.ino,s.mtimeMs,s.ctimeMs,s.size]).join('/');
      if(!cache || cache.key!==key) {
        const [bytes,assets]=await Promise.all([fs.readFile(manifest),fs.readFile(library)]);
        check(bytes.length===index.size && assets.length===source.size);
        cache={key,...parseManifest(bytes,JSON.parse(assets))};
      }
      if(!hash) return cache.objects.size?reply(200,cache.view):res.writeHead(204,headers).end();
      const dimensions=cache.objects.get(hash);
      if(!dimensions || !hex(hash)) return reply(404,{error:'Unknown graphics image.'});
      const file=resolve(root,'objects',hash+'.png');
      const stat=await checkedFile(file,40*mb);
      const bytes=await fs.readFile(file);
      check(bytes.length===stat.size && bytes.subarray(0,png.length).equals(png) &&
        bytes.readUInt32BE(16)===dimensions[0] && bytes.readUInt32BE(20)===dimensions[1] &&
        sha(bytes)===hash);
      return res.writeHead(200,{...headers,'Content-Type':'image/png','Content-Length':bytes.length}).end(bytes);
    } catch(error) {
      if(error.code==='ENOENT') return hash?reply(404,{error:'Missing graphics image.'}):res.writeHead(204,headers).end();
      return reply(422,{error:'The local graphics pack could not be verified.'});
    }
  };
}
