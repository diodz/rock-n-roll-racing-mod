import { randomBytes } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

// A room is a single host and a single guest. It expires with either socket.
// Only SDP and ICE negotiation use this relay. Video and controls use WebRTC.
export function attachRooms(server, allowed, iceServers) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 65536, perMessageDeflate: false });
  const waiting = new Map();
  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/rooms' || !allowed(req, true) || wss.clients.size >= 64) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws));
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false;
      ws.ping();
    }
  }, 20000).unref();
  server.on('close', () => {
    clearInterval(beat);
    for (const ws of wss.clients) ws.terminate();
    wss.close();
  });

  wss.on('connection', ws => {
    ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    ws.on('error', () => ws.terminate());
    const fail = message => {
      if (ws.readyState !== WebSocket.OPEN) return;
      ws.send(JSON.stringify({ type: 'error', message }));
      ws.close(1008);
    };
    ws.timer = setTimeout(() => fail('Room request timed out.'), 10000).unref();
    ws.on('close', () => {
      clearTimeout(ws.timer);
      if (ws.token) waiting.delete(ws.token);
      if (ws.peer?.readyState === WebSocket.OPEN) {
        ws.peer.send(JSON.stringify({ type: 'ended' }));
        ws.peer.close();
      }
    });

    // This is a one-shot negotiation, so cap total messages per peer.
    let remaining = 128;
    let described = false;
    ws.on('message', (bytes, binary) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      if (binary || !remaining--) return fail('Invalid room message.');
      let msg;
      try { msg = JSON.parse(bytes); } catch { return fail('Invalid room message.'); }
      if (!msg || typeof msg.type !== 'string') return fail('Invalid room message.');
      if (!ws.peer && !ws.token && msg.type === 'create') {
        clearTimeout(ws.timer);
        ws.timer = setTimeout(() => fail('This invitation expired. Create another room.'), 15 * 60 * 1000).unref();
        ws.token = randomBytes(24).toString('base64url');
        waiting.set(ws.token, ws);
        ws.send(JSON.stringify({ type: 'created', token: ws.token }));
        return;
      }
      if (!ws.peer && !ws.token && msg.type === 'join') {
        const host = waiting.get(msg.token);
        if (host?.readyState !== WebSocket.OPEN) return fail('This room is unavailable. Ask for a new link.');
        waiting.delete(msg.token);
        clearTimeout(ws.timer);
        clearTimeout(host.timer);
        ws.peer = host;
        host.peer = ws;
        // The stream is always host-to-guest. Only the host creates an offer.
        for (const client of [ws, host]) client.send(JSON.stringify({ type: 'paired', iceServers }));
        return;
      }
      if (ws.peer?.readyState !== WebSocket.OPEN || ws.peer.bufferedAmount > 262144) {
        return fail('The other player is unavailable.');
      }
      if (!described && msg.type === (ws.token ? 'offer' : 'answer') && typeof msg.sdp === 'string') {
        described = true;
        ws.peer.send(JSON.stringify({ type: msg.type, sdp: msg.sdp }));
      } else if (msg.type === 'ice' && typeof msg.candidate?.candidate === 'string' && bytes.length < 4096) {
        ws.peer.send(JSON.stringify({ type: 'ice', candidate: msg.candidate }));
      } else {
        fail('Invalid room negotiation.');
      }
    });
  });
}
