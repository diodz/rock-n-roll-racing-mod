import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { makeServer } from './server.mjs';

async function fixture(t, options) {
  const root = await mkdtemp(join(tmpdir(), 'rnr-web-'));
  const server = await makeServer({ root, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const clients = [];
  t.after(async () => {
    clients.forEach(ws => ws.terminate());
    await new Promise(resolve => server.close(resolve));
    await rm(root, { recursive: true, force: true });
  });
  const connect = async (customOrigin = origin) => {
    const socket = new WebSocket(origin.replace('http', 'ws') + '/rooms', { origin: customOrigin });
    await once(socket, 'open');
    clients.push(socket);
    return socket;
  };
  return { root, origin, connect };
}

async function receive(socket) {
  const [data] = await once(socket, 'message', { signal: AbortSignal.timeout(2000) });
  return JSON.parse(data);
}
async function sendAndReceive(socket, message, receiver = socket) {
  const response = receive(receiver);
  socket.send(JSON.stringify(message));
  return response;
}

test('serves only public assets and supports WASM requests', async t => {
  const { root, origin } = await fixture(t);
  await writeFile(join(root, 'index.html'), 'test index');
  await writeFile(join(root, 'test.wasm'), 'test');
  await writeFile(join(root, 'private.sfc'), 'example only');
  await writeFile(join(root, '.hidden.js'), 'example only');
  assert.equal(await (await fetch(origin)).text(), 'test index');
  const wasm = await fetch(origin + '/test.wasm?v=1', { method: 'HEAD' });
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  assert.equal(wasm.headers.get('cross-origin-embedder-policy'), 'require-corp');
  for (const path of ['/private.sfc', '/.hidden.js', '/%2e%2e%2fserver%2fserver.mjs', '//test.wasm']) {
    assert.equal((await fetch(origin + path)).status, 404);
  }
  assert.equal((await fetch(origin, { method: 'POST' })).status, 405);
});

test('rejects cross-origin room access', async t => {
  const { connect } = await fixture(t);
  await assert.rejects(connect('https://another-site.example'), /403/);
});

test('one-use invitation, negotiation, and hang up', async t => {
  const { connect } = await fixture(t, { iceServers: [{ urls: 'stun:example.org' }] });
  const host = await connect();
  const { token } = await sendAndReceive(host, { type: 'create' });
  assert.match(token, /^[\w-]{32}$/);
  const guest = await connect();
  const paired = receive(host);
  const joined = await sendAndReceive(guest, { type: 'join', token });
  assert.deepEqual(joined, { type: 'paired', iceServers: [{ urls: 'stun:example.org' }] });
  assert.deepEqual(await paired, joined);
  const third = await connect();
  assert.equal((await sendAndReceive(third, { type: 'join', token })).type, 'error');
  const offer = { type: 'offer', sdp: 'sdp' };
  assert.deepEqual(await sendAndReceive(host, offer, guest), offer);
  const ice = { type: 'ice', candidate: { candidate: 'candidate:ice' } };
  assert.deepEqual(await sendAndReceive(host, ice, guest), ice);
  const answer = { type: 'answer', sdp: 'reply' };
  assert.deepEqual(await sendAndReceive(guest, answer, host), answer);
  const ended = receive(host);
  guest.close();
  assert.deepEqual(await ended, { type: 'ended' });
});

test('unmatched, malformed and repeated messages are rejected', async t => {
  const { connect } = await fixture(t);
  const visitor = await connect();
  assert.equal((await sendAndReceive(visitor, { type: 'join', token: 'unused' })).type, 'error');
  const host = await connect();
  await sendAndReceive(host, { type: 'create' });
  assert.equal((await sendAndReceive(host, { type: 'create' })).type, 'error');
  const bad = await connect();
  const response = receive(bad);
  bad.send('[]');
  assert.equal((await response).type, 'error');
});
