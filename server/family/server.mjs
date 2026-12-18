import {createServer} from 'node:http';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {WebSocketServer} from 'ws';
import {asset, headers, fileHeaders, downloadError, validGameSize, sourceFile, recoveryRoute} from './assets.mjs';
import {readPortrait} from './portrait-file.mjs';
import {settingsFile} from './settings-file.mjs';
import {musicAPI,musicPath} from './music.mjs';
import {FamilyCoordinator} from './coordinator.mjs';
import {digest, secret} from './credentials.mjs';
import {verifiedFile,previewDir,primaryPins,compatDir,pins,firstDir,firstPins,
  previousDir,previousPins,awardsDir,awardsPins,skidDir,skidPins} from './compat.mjs';

const fromRoot = path => fileURLToPath(new URL('../../' + path, import.meta.url));
const primary = fileURLToPath(previewDir);
const recovery = new Map([
  ['compat',[compatDir,pins]], ['first',[firstDir,firstPins]], ['previous',[previousDir,previousPins]],
  ['awards',[awardsDir,awardsPins]], ['skid',[skidDir,skidPins]]
]);

// Keep the ordinary browser origin, registry and private files from the first
// local version. Only the engine files come from the frozen release folders.
// Explicit buildDir overrides keep disposable tests and previews isolated.
export async function makeFamilyServer({
  stateDir = fromRoot('.local/family-state'), webDir,
  buildDir, privateDir = buildDir ?? fromRoot('.local/family'), env = process.env, bootstrap = secret()
} = {}) {
  await mkdir(stateDir, {recursive:true, mode:0o700});
  const file = resolve(stateDir, 'devices.json');
  let registry = [];
  try { registry = JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const sharedSettings=settingsFile(privateDir);
  const engineDir = resolve(buildDir ?? primary);
  const paired = engineDir === resolve(primary);
  const diagnostic = engineDir === resolve(fileURLToPath(compatDir));
  const lobby = new FamilyCoordinator({
    env:{...env, FAMILY_ADMIN_HASH:await digest(bootstrap)}, registry,
    sharedSettings, readTeam:sharedSettings.readTeam,
    save:async entries => {
      await writeFile(file + '.tmp', JSON.stringify(entries), {mode:0o600});
      await rename(file + '.tmp', file);
      server.adminToken = null;
      await rm(resolve(stateDir,'bootstrap.url.txt'), {force:true}).catch(() => {});
    }
  });
  const sockets = new WebSocketServer({noServer:true, maxPayload:196608, perMessageDeflate:false});
  const origin = () => 'http://127.0.0.1:' + server.address().port;
  const allowed = req => 'http://' + req.headers.host === origin() && /^\/(?!\/)/.test(req.url) &&
    !req.url.includes('\\') && req.headers['sec-fetch-site'] !== 'cross-site';
  const songs=resolve(stateDir,'music'), index=resolve(songs,'index.json');
  await mkdir(songs,{recursive:true,mode:0o700});
  const key=id=>resolve(songs,id+'.mp3');
  const music=musicAPI(lobby,{
    list:async()=>{ try { return JSON.parse(await readFile(index,'utf8')); }
      catch(e) { if(e.code==='ENOENT') return []; throw e; } },
    save:async list=>{
      await writeFile(index+'.tmp',JSON.stringify(list));
      await rename(index+'.tmp',index);
    },
    put:(id,bytes)=>writeFile(key(id),bytes),
    remove:id=>rm(key(id),{force:true}),
    audio:async(id,{offset,length})=>(await readFile(key(id))).subarray(offset,offset+length)
  });
  const server = createServer(async (req, res) => {
    const refuse = status => res.writeHead(status, headers).end();
    try {
      if (!allowed(req)) return refuse(403);
      const url = new URL(req.url, origin());
      if (musicPath(url.pathname)) {
        const body=['POST','PATCH'].includes(req.method)?req:undefined;
        const response=await music(new Request(url,{method:req.method,headers:req.headers,body,duplex:'half'}));
        res.writeHead(response.status,Object.fromEntries(response.headers));
        return res.end(Buffer.from(await response.arrayBuffer()));
      }
      const route = paired && recoveryRoute(url.pathname);
      const entry = asset(route ? '/family/build/'+route[2] : url.pathname,env);
      if (entry?.game || entry?.portrait) {
        const failure=downloadError(new Request(url,{method:req.method,headers:req.headers}),entry,env);
        if (failure) return refuse(failure);
      }
      if (req.method === 'POST') {
        if (!['/family/challenge', '/family/login', '/family/ice'].includes(url.pathname)) return refuse(404);
        if (req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 2048) return refuse(413);
        const data = [];
        for await (const chunk of req) data.push(chunk);
        const response = await lobby.endpoint(new Request(url, {method:'POST',
          body:Buffer.concat(data), headers:req.headers}), req.socket.remoteAddress);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        return res.end(await response.text());
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return refuse(405);
      if (!entry) return refuse(404);
      if (entry.private && !lobby.authorized(lobby.session(new Request(url, {headers:req.headers})))) return refuse(403);
      let bytes;
      if (entry.private && primaryPins.has(entry.file)) {
        if (route || paired || diagnostic) {
          const [dir,expected] = route ? recovery.get(route[1]) :
            diagnostic ? [compatDir,pins] : [previewDir,primaryPins];
          try { bytes = await verifiedFile(entry.file,new URL(entry.file,dir),expected); }
          catch (error) { return refuse(error.code === 'ENOENT' ? 404 : 502); }
        } else bytes = await readFile(resolve(engineDir,entry.file));
      } else if (entry.portrait) {
        const portrait=await readPortrait(privateDir,entry.file);
        if (portrait.status!==200) return refuse(portrait.status);
        bytes=portrait.bytes;
      } else {
        const root = entry.private ? privateDir : webDir;
        bytes = await readFile(root ? resolve(root, entry.file) : fromRoot(sourceFile(entry.file)));
        if (entry.game && !validGameSize(entry.file,bytes.length)) return refuse(502);
      }
      res.writeHead(200, {...fileHeaders(entry.file, origin()), 'Content-Length':bytes.length});
      res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (e) { refuse(e.code === 'ENOENT' ? 404 : 400); }
  });
  server.adminToken = registry.some(d => d.admin) ? null : bootstrap;
  server.on('upgrade', (req, socket, head) => {
    const reject = () => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    if (!allowed(req) || req.url !== '/family/rooms' || req.headers.origin !== origin() ||
        req.headers['sec-websocket-protocol'] !== 'rnr-family-v1') return reject();
    lobby.tick();
    const session = lobby.session(new Request(origin(), {headers:req.headers}));
    if (!session || session.socket) return reject();
    sockets.handleUpgrade(req, socket, head, ws => {
      lobby.attach(session, ws);
      ws.on('message', (data, binary) => lobby.receive(session, binary ? null : data.toString()));
      ws.on('close', () => lobby.detach(session));
      ws.on('error', () => ws.terminate());
      ws.on('pong', () => { ws.missed = false; });
    });
  });
  const clock = setInterval(() => lobby.tick(), 1000);
  const check = setInterval(() => {
    for (const ws of sockets.clients) {
      if (ws.missed) ws.terminate();
      else { ws.missed = true; ws.ping(); }
    }
  }, 30_000);
  clock.unref();
  check.unref();
  server.once('close', () => { clearInterval(clock); clearInterval(check); sockets.close(); });
  server.closeFamily = () => {
    for (const ws of sockets.clients) ws.terminate();
    server.closeAllConnections();
    server.close();
  };
  return server;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  // Separate the browser origin, approval registry and private settings
  // from the regular game. Never reuse an approved release origin for QA.
  const nativeOnly = process.argv.includes('--native-only');
  const compatOnly = process.argv.includes('--compat-only');
  const migration = process.argv.includes('--migration');
  if(migration && !nativeOnly)throw Error('Use --native-only with --migration.');
  if(compatOnly && nativeOnly)throw Error('Choose only one diagnostic engine.');
  const previewMode = compatOnly ? 'compat-only' : migration ? 'migration' : nativeOnly ? 'native-only' : null;
  const stateDir = fromRoot('.local/'+(previewMode||'family')+'-state');
  const pending = resolve(stateDir,'bootstrap.url.txt');
  if (process.argv.includes('--link')) {
    try { console.log(await readFile(pending,'utf8')); }
    catch { console.log('No pending administrator link. Reopen the site in the approved browser.'); }
    process.exit(0);
  }
  const ports = {
    family:['FAMILY_PORT',8096], 'native-only':['RNR_NATIVE_PORT',8097],
    migration:['RNR_MIGRATION_PORT',8098], 'compat-only':['RNR_COMPAT_PORT',8099]
  };
  const mode = previewMode || 'family';
  const [variable,fallback]=ports[mode];
  const port=Number(process.env[variable] || fallback);
  if(!Number.isInteger(port) || port<1 || port>65535 ||
     Object.entries(ports).some(([name,[key,number]])=>name!==mode &&
       (port===number || port===Number(process.env[key]))))
    throw Error('Choose a separate loopback port for '+variable+'.');
  const address='http://127.0.0.1:'+port+'/';
  const open = process.argv.includes('--open') && process.platform === 'win32';
  const launch = url => spawn('rundll32.exe', ['url.dll,FileProtocolHandler',url],
    {windowsHide:true, detached:true, stdio:'ignore'}).unref();
  if(open){
    // A second double-click reuses the running service and its device keys.
    const reply=await fetch(address,{redirect:'manual',signal:AbortSignal.timeout(1800)}).catch(()=>null);
    if(reply){
      if(!reply.ok || reply.headers.get('X-RNR-Preview')!==previewMode ||
         !(await reply.text()).includes('· Family play</title>'))
        throw Error('Another program is using the family port.');
      if(!previewMode && reply.headers.get('X-RNR-Build')!==primaryPins.get('rnr.wasm'))
        throw Error('An older Family server is running. Close it with Ctrl+C between races and reopen Play family.cmd.');
      const first=(await readFile(pending,'utf8').catch(()=>'')).trim();
      launch(first.startsWith(address) && /^#admin=[\w-]{43}$/.test(first.slice(address.length))?first:address);
      process.exit(0);
    }
  }
  const buildDir = compatOnly ? fileURLToPath(compatDir) :
    migration ? primary : nativeOnly ? (await import('./test-build.mjs')).buildDir : undefined;
  if(!nativeOnly || migration) {
    const required = compatOnly ? [[compatDir,pins]] : [[previewDir,primaryPins], ...recovery.values()];
    try {
      for(const [dir,expected] of required)
        for(const file of expected.keys())await verifiedFile(file,new URL(file,dir),expected);
    } catch(cause) {
      throw Error('Family engine files are missing or incorrect. Run python scripts/family-release.py.',{cause});
    }
  }
  const server = await makeFamilyServer({stateDir,buildDir});
  server.prependListener('request',(_req,res)=>{
    if(previewMode)res.setHeader('X-RNR-Preview',previewMode);
    else res.setHeader('X-RNR-Build',primaryPins.get('rnr.wasm'));
  });
  server.listen(port, '127.0.0.1', async () => {
    const url = 'http://127.0.0.1:' + server.address().port + '/' +
      (server.adminToken ? '#admin=' + server.adminToken : '');
    console.log(compatOnly ? 'Compatibility diagnostic, use a backup copy' : migration ?
      'Family recovery preview, import a backup copy' : nativeOnly ? 'Native-only test, use a new career' : 'Family play',address);
    if(server.adminToken) console.log('First run. To retrieve the private setup link, run node server/family/server.mjs'+(compatOnly?' --compat-only':'')+(nativeOnly?' --native-only':'')+(migration?' --migration':'')+' --link');
    if (server.adminToken) await writeFile(pending, url, {mode:0o600});
    else await rm(pending, {force:true});
    if (open) launch(url);
  });
}
