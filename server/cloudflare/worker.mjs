import { DurableObject } from 'cloudflare:workers';

function randomToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_');
}

export default {
  fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname !== '/rooms') return env.ASSETS.fetch(req);
    const protocols = req.headers.get('sec-websocket-protocol')?.split(/,\s*/) || [];
    if (req.headers.get('origin') !== url.origin ||
        req.headers.get('upgrade')?.toLowerCase() !== 'websocket' ||
        protocols[0] !== 'rnr-v1' || protocols.length > 2 ||
        (protocols.length === 2 && !/^join-[\w-]{12}$/.test(protocols[1]))) {
      return new Response('Invalid game connection.', { status: 403 });
    }
    const token = protocols[1] ? null : randomToken();
    const route = token ? token.slice(0, 12) : protocols[1].slice(5);
    const target = env.ROOMS.get(env.ROOMS.idFromName(route));
    const headers = new Headers({ Upgrade: 'websocket', 'Sec-WebSocket-Protocol': 'rnr-v1' });
    if (token) headers.set('X-New-Invite', token);
    return target.fetch('https://room.internal/', { headers });
  }
};

const open = ws => ws?.readyState === WebSocket.OPEN;
const send = (ws, message) => ws.send(JSON.stringify(message));

function reject(ws, message) {
  if (!open(ws)) return;
  send(ws, { type: 'error', message });
  ws.close(1008, 'Room unavailable');
}

// One hibernating Durable Object per room. Signaling state stays attached to
// the two live sockets. No snapshots, video, ROM files or player accounts.
export class Room extends DurableObject {
  peer(role) {
    return this.ctx.getWebSockets(role).find(open);
  }

  async fetch(req) {
    const token = req.headers.get('X-New-Invite');
    const host = this.peer('host');
    if (token ? host : !host || host.deserializeAttachment().paired || this.peer('guest')) {
      return new Response('Game unavailable.', { status: 404 });
    }
    const [client, socket] = Object.values(new WebSocketPair());
    const role = token ? 'host' : 'guest';
    this.ctx.acceptWebSocket(socket, [role]);
    socket.serializeAttachment({ role, token, expires: Date.now() + 10000, remaining: 128 });
    await this.schedule();
    return new Response(null, {
      status: 101, webSocket: client, headers: { 'Sec-WebSocket-Protocol': 'rnr-v1' },
    });
  }

  schedule() {
    const times = this.ctx.getWebSockets().filter(open)
      .map(ws => ws.deserializeAttachment().expires).filter(Boolean);
    return times.length ? this.ctx.storage.setAlarm(Math.min(...times)) : this.ctx.storage.deleteAlarm();
  }

  async alarm() {
    for (const socket of this.ctx.getWebSockets()) {
      const { expires } = socket.deserializeAttachment();
      if (expires && Date.now() >= expires) reject(socket, 'Room timed out. Create a new invitation.');
    }
    await this.schedule();
  }

  async webSocketMessage(ws, text) {
    if (!open(ws)) return;
    const info = ws.deserializeAttachment();
    if (typeof text !== 'string' || text.length > 65536 || !info.remaining-- ||
        (info.expires && Date.now() >= info.expires)) {
      return reject(ws, 'Invalid or expired room message.');
    }
    let msg;
    try { msg = JSON.parse(text); } catch { return reject(ws, 'Invalid room message.'); }
    const isHost = info.role === 'host';
    const peer = this.peer(isHost ? 'guest' : 'host');
    if (!info.paired) {
      if (isHost && msg?.type === 'create' && !info.created) {
        info.created = true;
        info.expires = Date.now() + 15 * 60 * 1000;
        ws.serializeAttachment(info);
        send(ws, { type: 'created', token: info.token });
        await this.schedule();
        return;
      }
      const host = peer?.deserializeAttachment();
      if (isHost || msg?.type !== 'join' || !host?.created || host.paired ||
          host.token !== msg.token || Date.now() >= host.expires) {
        return reject(ws, 'This invitation is unavailable. Ask for a new link.');
      }
      const iceServers = JSON.parse(this.env.RNR_ICE_SERVERS || '[]');
      for (const [socket, state] of [[peer, host], [ws, info]]) {
        socket.serializeAttachment({ ...state, paired: true, expires: null, token: null });
        send(socket, { type: 'paired', iceServers });
      }
      await this.schedule();
      return;
    }
    if (!peer) return reject(ws, 'The other player disconnected.');
    if (!info.described && msg?.type === (isHost ? 'offer' : 'answer') && typeof msg.sdp === 'string') {
      send(peer, { type: msg.type, sdp: msg.sdp });
      info.described = true;
    } else if (msg?.type === 'ice' && typeof msg.candidate?.candidate === 'string' && text.length < 4096) {
      send(peer, { type: 'ice', candidate: msg.candidate });
    } else {
      return reject(ws, 'Invalid negotiation.');
    }
    ws.serializeAttachment(info);
  }

  async webSocketClose(ws) {
    const { role, paired } = ws.deserializeAttachment();
    if (role === 'host' || paired) {
      const peer = this.peer(role === 'host' ? 'guest' : 'host');
      if (peer) {
        send(peer, { type: 'ended' });
        peer.close(1000, 'Room closed');
      }
    }
    await this.schedule();
  }

  webSocketError(ws) {
    return this.webSocketClose(ws);
  }
}
