import {createServer} from 'node:http';
import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {spawn} from 'node:child_process';
import {WebSocketServer} from 'ws';
import {asset, headers, fileHeaders, downloadError, validGameSize, sourceFile} from './assets.mjs';
import {readPortrait} from './portrait-file.mjs';
import {settingsFile} from './settings-file.mjs';
import {FamilyCoordinator} from './coordinator.mjs';
import {digest, secret} from './credentials.mjs';
import {verifiedFile,previewDir,primaryPins} from './compat.mjs';

const fromRoot = path => fileURLToPath(new URL('../../' + path, import.meta.url));
export async function makeFamilyServer({
  stateDir = fromRoot('.local/family-state'), webDir,
  buildDir = fromRoot('.local/family'), env = process.env, bootstrap = secret()
} = {}) {
  await mkdir(stateDir, {recursive:true, mode:0o700});
  const file = resolve(stateDir, 'devices.json');
  let registry = [];
  try { registry = JSON.parse(await readFile(file, 'utf8')); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  const sharedSettings=settingsFile(buildDir);
  // Only the local native preview can recover older journals with the
  // release engine. Do not add these paths to the shared asset manifest.
  const preview = resolve(buildDir) === resolve(fileURLToPath(previewDir));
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
  const server = createServer(async (req, res) => {
    const refuse = status => res.writeHead(status, headers).end();
    try {
      if (!allowed(req)) return refuse(403);
      const url = new URL(req.url, origin());
      const compat = preview && (url.pathname === '/family/build/compat/rnr.js' ||
                                    url.pathname === '/family/build/compat/rnr.wasm');
      const entry = asset(compat ? url.pathname.replace('/compat/', '/') : url.pathname,env);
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
      if (compat) {
        bytes = await verifiedFile(entry.file);
      } else if (preview && entry.private && primaryPins.has(entry.file)) {
        bytes = await verifiedFile(entry.file,new URL(entry.file,previewDir),primaryPins);
      } else if (entry.portrait) {
        const portrait=await readPortrait(buildDir,entry.file);
        if (portrait.status!==200) return refuse(portrait.status);
        bytes=portrait.bytes;
      } else {
        const root = entry.private ? buildDir : webDir;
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
  const migration = process.argv.includes('--migration');
  if(migration && !nativeOnly)throw Error('Use --native-only with --migration.');
  const previewMode = migration ? 'migration' : nativeOnly ? 'native-only' : null;
  const stateDir = fromRoot('.local/'+(previewMode||'family')+'-state');
  const pending = resolve(stateDir,'bootstrap.url.txt');
  if (process.argv.includes('--link')) {
    try { console.log(await readFile(pending,'utf8')); }
    catch { console.log('No pending administrator link. Reopen the site in the approved browser.'); }
    process.exit(0);
  }
  const port=Number(migration ? process.env.RNR_MIGRATION_PORT || 8098 :
    nativeOnly ? process.env.RNR_NATIVE_PORT || 8097 : process.env.FAMILY_PORT || 8096);
  if(migration && (port===8097 || port===Number(process.env.RNR_NATIVE_PORT)))
    throw Error('Choose an RNR_MIGRATION_PORT separate from the build preview.');
  if(nativeOnly && !migration && (port===8098 || port===Number(process.env.RNR_MIGRATION_PORT)))
    throw Error('Choose an RNR_NATIVE_PORT separate from the recovery preview.');
  if (nativeOnly && (port===8096 || port===Number(process.env.FAMILY_PORT)))
    throw Error('Choose an RNR_NATIVE_PORT separate from the usual Family game.');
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
      const first=(await readFile(pending,'utf8').catch(()=>'')).trim();
      launch(first.startsWith(address) && /^#admin=[\w-]{43}$/.test(first.slice(address.length))?first:address);
      process.exit(0);
    }
  }
  const buildDir = nativeOnly ? (await import('./test-build.mjs')).buildDir : undefined;
  const server = await makeFamilyServer({stateDir,buildDir});
  if(nativeOnly)server.prependListener('request',(_req,res)=>res.setHeader('X-RNR-Preview',previewMode));
  server.listen(port, '127.0.0.1', async () => {
    const url = 'http://127.0.0.1:' + server.address().port + '/' +
      (server.adminToken ? '#admin=' + server.adminToken : '');
    console.log(migration ? 'Family recovery preview, import a backup copy' : nativeOnly ? 'Native-only test, use a new career' : 'Family play',address);
    if(server.adminToken) console.log('First run. To retrieve the private setup link, run node server/family/server.mjs'+(nativeOnly?' --native-only':'')+(migration?' --migration':'')+' --link');
    if (server.adminToken) await writeFile(pending, url, {mode:0o600});
    else await rm(pending, {force:true});
    if (open) launch(url);
  });
}
