// Isolated workerd test. No Cloudflare account, deployment or public URL.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('miniflare');
const mf = new Miniflare(convertV4MiniflareOptions({
  cf: false,
  workers: [{
    name: 'rnr-rooms-test',
    modules: true,
    scriptPath: fileURLToPath(new URL('./worker.mjs', import.meta.url)),
    compatibilityDate: '2026-10-01',
    durableObjects: { ROOMS: { className: 'Room', useSQLite: true } },
    bindings: { RNR_ICE_SERVERS: '[{"urls":"stun:example.org"}]' },
  }],
}));
const url = 'https://example.test';
const connect = (token, origin = url) => mf.dispatchFetch(url + '/rooms', { headers: {
  Upgrade: 'websocket', Origin: origin,
  'Sec-WebSocket-Protocol': token ? 'rnr-v1, join-' + token.slice(0, 12) : 'rnr-v1',
} });
const sockets = [];
async function open(token) {
  const response = await connect(token);
  assert.equal(response.status, 101);
  const ws = response.webSocket;
  ws.accept();
  sockets.push(ws);
  return ws;
}
function receive(ws) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Message timed out')), 5000);
    ws.addEventListener('message', event => {
      clearTimeout(timer);
      resolve(JSON.parse(event.data));
    }, { once: true });
  });
}
async function exchange(sender, receiver, message) {
  const incoming = receive(receiver);
  sender.send(JSON.stringify(message));
  return incoming;
}

try {
  assert.equal((await connect(null, 'https://wrong.example')).status, 403);
  const host = await open();
  const { token } = await exchange(host, host, { type: 'create' });
  assert.match(token, /^[\w-]{32}$/);
  const bad = await open(token);
  assert.equal((await exchange(bad, bad, { type: 'join', token: token.slice(0, 12) })).type, 'error');
  const guest = await open(token);
  const paired = receive(host);
  const result = await exchange(guest, guest, { type: 'join', token });
  assert.deepEqual(result, { type: 'paired', iceServers: [{ urls: 'stun:example.org' }] });
  assert.deepEqual(await paired, result);
  assert.equal((await connect(token)).status, 404);
  const offer = { type: 'offer', sdp: 'offer' };
  assert.deepEqual(await exchange(host, guest, offer), offer);
  const answer = { type: 'answer', sdp: 'answer' };
  assert.deepEqual(await exchange(guest, host, answer), answer);
  const ice = { type: 'ice', candidate: { candidate: 'candidate:ice' } };
  assert.deepEqual(await exchange(host, guest, ice), ice);
  const ended = receive(host);
  guest.close();
  assert.deepEqual(await ended, { type: 'ended' });
  console.log('PASS: local Worker origin check, invitation, one guest, SDP/ICE, disconnect.');
} finally {
  for (const ws of sockets) if (ws.readyState === 1) ws.close();
  await mf.dispose();
}
