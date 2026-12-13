// Separate listeners. The tunnel only sees the small guest UI and /play.
// Neither listener has a route to the host app, the WASM module, a ROM or a save.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {timingSafeEqual} from 'node:crypto';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {WebSocket,WebSocketServer} from 'ws';
import {startTunnel} from './tunnel.mjs';

const local = '127.0.0.1';
const hostOrigins = new Set(['http://127.0.0.1:8080','http://localhost:8080']);
const guestFiles = ['guest.html','guest.js','guest.css','style.css','input.js','display.js','net/relay.js','net/stream.js',
  'assets/canyon.png','assets/bold.woff2','assets/regular.woff2','assets/title.woff2',
  'assets/BARLOW-LICENSE.txt','assets/BARLOW-CONDENSED-LICENSE.txt'];
const mime = {html:'text/html; charset=utf-8',js:'text/javascript; charset=utf-8',
  css:'text/css; charset=utf-8',png:'image/png',woff2:'font/woff2',txt:'text/plain; charset=utf-8'};
const deny = (res, status=404) => res.writeHead(status,{'Cache-Control':'no-store'}).end();
const reject = socket => socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
const live = socket => socket?.readyState === WebSocket.OPEN;
const tell = (socket,obj) => {if(live(socket)) socket.send(JSON.stringify(obj));};
async function listen(server,port) {
  server.listen(port, local);
  await once(server,'listening');
  return 'http://' + local + ':' + server.address().port;
}

export async function createOnline({port=8091, tunnelFactory=startTunnel,
    lifetime=2*60*60*1000, inviteTTL=15*60*1000, until=Infinity}={}) {
  if(!(until>Date.now())) throw Error('Online session expired.');
  // Snapshot only this explicit allowlist before any connection can be made.
  const files=new Map();
  for(const name of guestFiles) {
    const data=await readFile(new URL('../web/'+name,import.meta.url));
    files.set(name==='guest.html'?'/':'/'+name,{data,type:mime[name.split('.').pop()]});
  }
  // Each remote seat has its own host socket, invitation and guest. The
  // browser chooses the seat on the trusted host listener only. Guests
  // present a verifier and never get to select a seat or another socket.
  const seats=new Map();
  let tunnel, guestOrigin, controlOrigin, expiry, timer, stopping=false, finish;
  const closed = new Promise(resolve=>{finish=resolve;});
  const ws = new WebSocketServer({noServer:true,perMessageDeflate:false,maxPayload:64*1024});
  const guest = createServer((req,res)=>{
    if (!guestOrigin || req.headers.host!==new URL(guestOrigin).host) return deny(res,403);
    if (req.method!=='GET' && req.method!=='HEAD') return deny(res,405);
    const asset=files.get(req.url.split('?')[0]);
    if (!asset) return deny(res);
    res.writeHead(200,{
      'Content-Type':asset.type, 'Content-Length':asset.data.length,
      'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
      'Referrer-Policy':'no-referrer', 'Cache-Control':'no-store',
      'Permissions-Policy':'camera=(), microphone=(), geolocation=(), display-capture=()',
      'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self' "+guestOrigin.replace(/^http/,'ws')+"; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
    });
    res.end(req.method==='HEAD'?undefined:asset.data);
  });
  function isLocal(req) {
    return controlOrigin && req.headers.host===new URL(controlOrigin).host;
  }
  const controller = createServer((req,res)=>{
    if(!isLocal(req)) return deny(res,403);
    if(req.url==='/status' && req.method==='GET') {
      const active=[...seats.values()];
      const connected=active.filter(r=>live(r.guest)).length;
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify({service:'rnr-online-v1', ready:!!guestOrigin, guestOrigin,
        expires:expiry, state:connected?'playing':active.length?'waiting':'idle',
        seats:active[0]?.total ?? 0, connected, waiting:active.length-connected}));
    }
    if(req.url==='/stop' && req.method==='POST') {
      if(req.headers.origin || req.headers['x-rnr-command']!=='stop') return deny(res,403);
      res.writeHead(200,{'Connection':'close'}).end('Stopping online play.');
      setImmediate(stop);
      return;
    }
    deny(res);
  });
  function drop(socket, message) {
    tell(socket,{type:'error',message});
    socket.close(1008);
  }
  function end(r, message) {
    if(!r || seats.get(r.seat)!==r) return;
    seats.delete(r.seat);
    r.proof.fill(0);
    clearTimeout(r.expire);
    for(const socket of [r.host,r.guest]) if(live(socket)){
      tell(socket,{type:'ended',message});
      socket.close(1000);
    }
  }
  function register(socket, hosting) {
    let mine;
    socket.alive=true;
    socket.on('pong',()=>socket.alive=true);
    socket.on('error',()=>socket.terminate());
    const deadline=setTimeout(()=>drop(socket,'Timed out.'),8000);
    socket.on('close',()=>{
      clearTimeout(deadline);
      end(mine,hosting?'The host disconnected.':'Player '+mine?.seat+' disconnected.');
    });
    socket.on('message',(data,binary)=>{
      if(!live(socket)) return;
      if(!mine) {
        clearTimeout(deadline);
        if(binary || data.length>128) return drop(socket,'Invalid invitation.');
        let seat=2, total=2, proof=data.toString();
        // Legacy hosts use the 43-character verifier for the original P2 slot.
        if(hosting && proof.startsWith('{')) {
          try {
            ({seat,seats:total,proof}=JSON.parse(proof));
          } catch { return drop(socket,'Invalid invitation.'); }
        }
        if(typeof proof!=='string' || !/^[\w-]{43}$/.test(proof))
          return drop(socket,'Invalid invitation.');
        const verifier=Buffer.from(proof);
        if(hosting){
          if(!Number.isInteger(seat) || !Number.isInteger(total) ||
              total<2 || total>4 || seat<1 || seat>total) return drop(socket,'Invalid player seat.');
          if(seats.has(seat) || [...seats.values()].some(r=>
              r.total!==total || timingSafeEqual(verifier,r.proof))) {
            return drop(socket,'This player seat conflicts with an existing invitation.');
          }
          const expires=Math.min(expiry,Date.now()+inviteTTL);
          mine={seat,total,host:socket,proof:verifier,expires};
          seats.set(seat,mine);
          mine.expire=setTimeout(()=>end(mine,'This invitation expired. Create a new link.'),expires-Date.now());
          return tell(socket,{type:'waiting',origin:guestOrigin,expires});
        }
        const match=[...seats.values()].find(r=>!r.guest && live(r.host) &&
          Date.now()<r.expires && timingSafeEqual(verifier,r.proof));
        if(!match) return drop(socket,'Invitation unavailable. Ask the host for a new link.');
        mine=match;
        clearTimeout(mine.expire);
        mine.guest=socket;
        for(const client of [mine.host,socket]) tell(client,{type:'paired'});
        return;
      }
      if(seats.get(mine.seat)!==mine || !mine.guest || !binary || data.length<18 ||
          (!hosting && data.length>19)) return end(mine,'Invalid game packet.');
      const peer=hosting?mine.guest:mine.host;
      // AES-GCM packet counters are implicit. Never drop an encrypted frame
      // silently or accumulate seconds of outdated video on a slow connection.
      if(!live(peer) || peer.bufferedAmount>512*1024) return end(mine,'Connection stalled. Create a fresh link.');
      peer.send(data,{binary:true});
    });
  }
  function upgrade(server,hosting) {
    server.on('upgrade',(req,socket,head)=>{
      if(!guestOrigin || stopping) return reject(socket);
      const origin=req.headers.origin;
      const valid=hosting ? isLocal(req) && hostOrigins.has(origin) && req.url==='/host'
        : origin===guestOrigin && req.headers.host===new URL(guestOrigin).host && req.url==='/play';
      if(!valid || ws.clients.size>=(hosting?18:16))
        return reject(socket);
      ws.handleUpgrade(req,socket,head,s=>register(s,hosting));
    });
  }
  upgrade(controller,true);
  upgrade(guest,false);
  const heartbeat=setInterval(()=>{
    for(const s of ws.clients) {
      if(!s.alive) { s.terminate(); continue; }
      s.alive=false;
      if(live(s)) s.ping();
    }
  },15000);
  function stop() {
    if(stopping) return closed;
    stopping=true;
    clearInterval(heartbeat);
    clearTimeout(timer);
    for(const room of seats.values()) end(room,'Online play stopped.');
    for(const s of ws.clients) s.terminate();
    ws.close();
    for(const server of [guest,controller]) {
      server.close();
      server.closeAllConnections();
    }
    Promise.resolve().then(()=>tunnel?.stop()).then(finish,finish);
    return closed;
  }
  try {
    controlOrigin=await listen(controller,port);
    const origin=await listen(guest,0);
    tunnel=await tunnelFactory(guest.address().port);
    if(stopping) { await tunnel.stop(); throw Error('Stopped.'); }
    guestOrigin=tunnel.origin;
    if(guestOrigin!==origin && !/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(guestOrigin))
      throw Error('Unexpected guest origin.');
    tunnel.closed.then(stop,stop);
    // A guest update must count the tunnel startup time against the original deadline.
    const now=Date.now();
    expiry=Math.min(now+lifetime,until);
    if(expiry<=now) throw Error('Online session expired.');
    timer=setTimeout(stop,expiry-now);
    return {controlOrigin,guestOrigin,expiry,stop,closed};
  } catch(e) {
    await stop();
    throw e;
  }
}

async function main() {
  if(process.argv.includes('--stop')) {
    const response=await fetch('http://127.0.0.1:8091/stop',{method:'POST',headers:{'X-RNR-Command':'stop'}});
    if(!response.ok) throw Error('Could not stop the local room.');
    console.log(await response.text());
    return;
  }
  // An in-place guest update can restart the helper without extending its expiry.
  const until=Number(process.env.RNR_ONLINE_UNTIL || Infinity);
  const online=await createOnline({until});
  process.once('SIGINT',online.stop);
  process.once('SIGTERM',online.stop);
  console.log('Guest service ready until '+new Date(online.expiry).toLocaleTimeString()+
    '. Open http://127.0.0.1:8080/ and choose Online for a player in the game menu.');
  await online.closed;
}
if(process.argv[1] && pathToFileURL(resolve(process.argv[1])).href===import.meta.url)
  main().catch(e=>{ console.error(e.message); process.exitCode=1; });
