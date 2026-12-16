import { createServer, get } from 'node:http';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { basename, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { attachRooms } from './signal.mjs';
import { createOnline } from './online.mjs';
import { graphicsLoader } from './graphics.mjs';
import { maxTeamBytes, teamKey, validTeam, portraitKey } from './family/assets.mjs';
import { readPortrait } from './family/portrait-file.mjs';
import { settingsFile } from './family/settings-file.mjs';
import { maxSharedBytes, SharedError } from './family/shared-settings.mjs';

const webRoot = fileURLToPath(new URL('../web', import.meta.url));
const engine = fileURLToPath(new URL('../.local/build/native/rnr.wasm', import.meta.url));
const recovery = fileURLToPath(new URL('../.local/build/rnr.wasm', import.meta.url));
const loader = resolve(webRoot, 'build/native/rnr.js');
const recoveryLoader = resolve(webRoot, 'build/rnr.js');
const pack = fileURLToPath(new URL('../.local/mods/active.rnrpack', import.meta.url));
const familyRoot = fileURLToPath(new URL('../.local/family/', import.meta.url));
const privateHeaders = {
  'Cache-Control':'no-store', 'Cross-Origin-Resource-Policy':'same-origin',
  'X-Content-Type-Options':'nosniff', 'X-Frame-Options':'DENY',
};
const types = {
  html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', txt: 'text/plain; charset=utf-8',
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm', svg: 'image/svg+xml', png: 'image/png',
  webp: 'image/webp', jpg: 'image/jpeg', ico: 'image/x-icon',
  woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf',
};

async function staticFile(req, res, root) {
  const path = req.url.split('?')[0];
  const name = path === '/' ? 'index.html' : path.slice(1);
  const ext = name.slice(name.lastIndexOf('.') + 1);
  // Never accept arbitrary local paths, hidden files, or game/save data.
  if (!/^\/(?!\/)/.test(path) || !Object.hasOwn(types, ext) ||
      !name.split('/').every(part => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part))) {
    return res.writeHead(404).end();
  }
  try {
    const file = await fs.realpath(resolve(root, name));
    // A stale build in web/build must never bypass the private POST route.
    if (!file.startsWith(root + sep) || /^rnr\.(wasm|js)$/i.test(basename(file)))
      return res.writeHead(404).end();
    const data = await fs.readFile(file);
    res.writeHead(200, {
      'Content-Type': types[ext], 'Content-Length': data.length,
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404).end();
  }
}

function localCommand(req, server, publicOrigin, command) {
  const address=server.address(), h=req.headers;
  return !publicOrigin && address?.address==='127.0.0.1' &&
    req.socket.remoteAddress==='127.0.0.1' && req.socket.localAddress==='127.0.0.1' &&
    req.headersDistinct.host?.length===1 &&
    ['127.0.0.1:'+address.port,'localhost:'+address.port].includes(h.host) &&
    h.origin==='http://'+h.host && h['sec-fetch-site']==='same-origin' &&
    h['x-rnr-command']===command &&
    !Object.keys(h).some(name=>/^(?:forwarded$|x-forwarded-|x-real-ip$|cf-connecting-ip$|via$)/.test(name));
}

// The optional boot state is tied to the exact local engine build. Missing
// or stale files simply let the worker run the intro without displaying it.
async function loadTitle(res,wasm) {
  try {
    const [snapshot,checksum]=await Promise.all([
      fs.readFile(new URL('../.cache/native-title.scsnap',import.meta.url)),
      fs.readFile(new URL('../.cache/native-title.sha256',import.meta.url),'utf8'),
    ]);
    if(createHash('sha256').update(wasm).update(snapshot).digest('hex')===checksum)
      return res.writeHead(200,{...privateHeaders,'Content-Type':'application/octet-stream',
        'Content-Length':snapshot.length}).end(snapshot);
  } catch { /* The cache is optional. */ }
  return res.writeHead(204,privateHeaders).end();
}

async function loadLocalFile(res,reply,route,portrait,buildDir) {
  if (portrait) {
    const {status,bytes}=await readPortrait(buildDir,portrait);
    if (status>=400) return reply(status,{error:'Could not load the local portrait.'});
    const headers={...privateHeaders,'Cache-Control':'private, no-store'};
    if (status===204) return res.writeHead(status,headers).end();
    return res.writeHead(200,{...headers,'Content-Type':'image/png','Content-Length':bytes.length}).end(bytes);
  }
  // No URL, request body or environment value can select another file.
  const mods=route==='/local/mods',team=route==='/local/team';
  const script=route==='/local/loader'?loader:route==='/local/recovery-loader'?recoveryLoader:null;
  const path=script??(team?resolve(buildDir,teamKey):mods?pack:route==='/local/recovery'?recovery:engine);
  const label=team?'family preset':mods?'asset pack':'game build';
  try {
    const invalid=()=>reply(422,{error:'The local '+label+' is invalid. Rebuild it and try again.'});
    const info=await fs.lstat(path);
    if(!info.isFile() || await fs.realpath(path)!==path) return invalid();
    if(script && (!info.size || info.size>2*1024*1024)) return invalid();
    if(mods && (info.size<12 || info.size>2*1024*1024)) return invalid();
    if(team && (!info.size || info.size>maxTeamBytes)) return invalid();
    const data=await fs.readFile(path);
    if(script) return res.writeHead(200,{...privateHeaders,'Content-Type':types.js,
      'Content-Length':data.length}).end(data);
    if(team) {
      if(data.length!==info.size || !validTeam(data)) return invalid();
      return res.writeHead(200,{...privateHeaders,'Content-Type':'application/json',
        'Content-Length':data.length}).end(data);
    }
    if(mods) {
      if(data.length!==info.size || data.toString('latin1',0,8)!=='RNRPACK1') return invalid();
    } else if(!WebAssembly.validate(data)) return invalid();
    if(route==='/local/title') return loadTitle(res,data);
    res.writeHead(200,{...privateHeaders,'Content-Type':mods?'application/octet-stream':'application/wasm',
      'Content-Length':data.length}).end(data);
  } catch(error) {
    if(team && error.code==='ENOENT') return res.writeHead(204,privateHeaders).end();
    if(error.code==='ENOENT') return reply(404,{error:'The local '+label+' is missing.'});
    return reply(503,{error:'Could not read the local '+label+'.'});
  }
}

async function localSettings(req,reply,store,save) {
  try {
    if(!save) return reply(200,await store.read());
    if(req.headersDistinct['content-type']?.length!==1 ||
       !/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type']))
      return reply(415,{error:'Family settings require JSON.'});
    const size=Number(req.headers['content-length']);
    if(!size || req.headers['transfer-encoding'])return reply(400,{error:'Expected a JSON body with a known size.'});
    if(size>maxSharedBytes)return reply(413,{error:'Family settings are too large.'});
    const bytes=Buffer.alloc(size);
    let used=0,data;
    try {
      for await(const chunk of req){
        bytes.set(chunk,used);
        used+=chunk.length;
      }
      data=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    } catch { return reply(400,{error:'Invalid Family settings.'}); }
    return reply(200,await store.save(data));
  } catch(e) {
    if(e instanceof SharedError)return reply(e.status,{error:e.message});
    return reply(503,{error:'Family settings unavailable. Try again.'});
  }
}

// Play online.cmd may already own this listener. Probe loopback directly,
// without following redirects or revealing the helper's guest URL.
function helperStatus(port) {
  return new Promise((resolve, reject) => {
    const req = get({ hostname:'127.0.0.1', port, path:'/status', agent:false,
      signal:AbortSignal.timeout(1500) }, res => {
      let body='';
      res.on('error',reject);
      res.on('data', chunk => {
        body+=chunk;
        if(body.length>4096) res.destroy(Error('Invalid helper status'));
      });
      res.on('end', () => {
        try {
          const data=JSON.parse(body);
          if(res.statusCode!==200 || data?.service!=='rnr-online-v1' || typeof data.ready!=='boolean')
            throw Error('Unknown helper');
          resolve(data.ready ? 'ready' : 'starting');
        } catch(error) { reject(error); }
      });
    });
    req.on('error',error=>error.code==='ECONNREFUSED' ? resolve('absent') : reject(error));
  });
}

function onlineStartup(server, {port=8091,tunnelFactory}={}) {
  let pending, owned;
  server.once('close',()=>owned?.stop());
  async function start() {
    let status=await helperStatus(port);
    if(status==='absent' && server.listening) {
      try {
        const helper=await createOnline({port,tunnelFactory});
        if(!server.listening) {
          await helper.stop();
          throw Error('Host closed');
        }
        owned=helper;
        helper.closed.then(()=>{ if(owned===helper) owned=undefined; });
        return;
      } catch(error) {
        // A separate launcher may have acquired the port since our probe.
        if(error?.code!=='EADDRINUSE') throw error;
        status=await helperStatus(port);
      }
    }
    const deadline=Date.now()+60_000;
    while(status==='starting' && server.listening && Date.now()<deadline) {
      await wait(250);
      status=await helperStatus(port);
    }
    if(status!=='ready') throw Error('Online play unavailable');
  }
  // Each online seat can be selected independently while the helper starts.
  return () => pending ??= start().finally(()=>{pending=undefined;});
}

export async function makeServer({ root = webRoot, publicOrigin, iceServers = [], online, graphicsRoot, buildDir = familyRoot } = {}) {
  root = await fs.realpath(root);
  const loadGraphics=graphicsLoader(graphicsRoot);
  const settings=settingsFile(buildDir);
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (url.protocol !== 'https:' || url.origin !== publicOrigin) {
      throw Error('RNR_PUBLIC_ORIGIN must be a single HTTPS origin with no path or trailing slash.');
    }
  }
  if (!Array.isArray(iceServers) || iceServers.some(server =>
      !server?.urls || ![server.urls].flat().every(url => /^(stun|turn|turns):/.test(url)))) {
    throw Error('RNR_ICE_SERVERS must be a JSON array of WebRTC ICE server objects.');
  }
  const allowed = (req, websocket) => {
    const local = ['127.0.0.1', 'localhost'].map(host => host + ':' + server.address().port);
    const host = req.headers.host;
    const origin = req.headers.origin;
    if (publicOrigin && host === new URL(publicOrigin).host) {
      return !websocket || origin === publicOrigin;
    }
    return local.includes(host) && (!websocket || origin === 'http://' + host ||
      (publicOrigin && origin === publicOrigin));
  };
  const server = createServer((req, res) => {
    const portrait=req.url.startsWith('/local/portraits/') && portraitKey(req.url.slice('/local/portraits/'.length));
    const graphics=/^\/local\/graphics(?:\/([0-9a-f]{64}))?$/.exec(req.url);
    const family=req.url==='/local/family-settings';
    const localFile=family || graphics || portrait || req.url==='/local/engine' || req.url==='/local/title' ||
      req.url==='/local/loader' || req.url==='/local/recovery' || req.url==='/local/recovery-loader' ||
      req.url==='/local/mods' || req.url==='/local/team';
    if(req.url==='/online/start' || localFile) {
      const reply=(status,body)=>res.writeHead(status,{...privateHeaders,
        'Content-Type':'application/json'}).end(JSON.stringify(body));
      if(req.method!=='POST') return reply(405,{error:'POST required.'});
      if(localFile) {
        const save=family && req.headers['x-rnr-command']==='save';
        if(root!==webRoot || !localCommand(req,server,publicOrigin,save?'save':'load'))
          return reply(403,{error:'This build is only available to the local game.'});
        if(!save && (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0)!==0))
          return reply(400,{error:'No request body is accepted.'});
        if(family) return localSettings(req,reply,settings,save);
        if(graphics) return loadGraphics(res,reply,privateHeaders,graphics[1]);
        return loadLocalFile(res,reply,req.url,portrait,buildDir);
      }
      if(server.address()?.port!==8080 || !localCommand(req,server,publicOrigin,'start'))
        return reply(403,{error:'Start online play from the local game on port 8080.'});
      return startOnline().then(
        ()=>reply(200,{ready:true}),
        ()=>reply(503,{error:'Could not start online play. Check your connection and the local helper on port 8091, then try again.'}));
    }
    if (!allowed(req, false)) return res.writeHead(403).end();
    if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
    return staticFile(req, res, root);
  });
  const startOnline=onlineStartup(server,online);
  attachRooms(server, allowed, iceServers);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values } = parseArgs({ options: { port: { type: 'string' } } });
  const port = Number(values.port ?? process.env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port');
  const server = await makeServer({
    publicOrigin: process.env.RNR_PUBLIC_ORIGIN,
    iceServers: JSON.parse(process.env.RNR_ICE_SERVERS || '[]'),
  });
  server.listen(port, '127.0.0.1', () => console.log('Open http://127.0.0.1:' + port + '/'));
}
