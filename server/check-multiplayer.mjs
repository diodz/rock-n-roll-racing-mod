// Local by default. --online uses an existing idle tunnel and synthetic pictures.
// Run with Playwright and Chromium installed. No game or ROM is involved.
import { createRequire } from 'node:module';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { makeServer } from './server.mjs';
import { createOnline } from './online.mjs';

delete process.env.DEBUG;
delete process.env.PWDEBUG;
const { chromium } = createRequire(import.meta.url)('playwright');
const trusted = 'http://127.0.0.1:8080/';
const fixture = '<!doctype html><link rel="icon" href="data:,"><button>Start</button>';
const errors = [];
let browser, server, online, host, step = 'listener setup';
const guests = new Map();
const live = process.argv.includes('--online');

async function setup() {
  server = await makeServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const local = 'http://127.0.0.1:' + server.address().port;
  if (live) {
    const controlOrigin = 'http://127.0.0.1:8091';
    step = 'checking for an idle online service';
    const info = await (await fetch(controlOrigin + '/status')).json();
    assert(info.service === 'rnr-online-v1' && info.ready && info.state === 'idle');
    assert(info.connected === 0 && info.waiting === 0);
    assert.match(info.guestOrigin, /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/);
    online = {controlOrigin, guestOrigin: info.guestOrigin, stop() {}};
  } else {
    online = await createOnline({ port: 0, tunnelFactory: port => ({
      origin: 'http://127.0.0.1:' + port, stop() {}, closed: new Promise(() => {}),
    }) });
  }
  step = 'creating four separate invitations';
  browser = await chromium.launch({ headless: true });
  const endpoint = online.controlOrigin.replace('http:', 'ws:') + '/host';
  host = await newPage(endpoint);
  // Serve a synthetic host page in the trusted origin.
  await host.route('**/*', async route => {
    const url = route.request().url();
    if (url === trusted) return route.fulfill({ contentType: 'text/html', body: fixture });
    if (!url.startsWith(trusted + 'net/')) return route.abort();
    const path = new URL(url).pathname;
    const response = await fetch(local + path);
    const body = (await response.text()).replaceAll('ws://127.0.0.1:8091/host', endpoint);
    return route.fulfill({ status: response.status, contentType: 'application/javascript', body });
  });
  await host.goto(trusted);
  await host.evaluate(async () => {
    const { hostOnline } = await import('./net/relay.js');
    const canvases = ['red', 'orange', 'lime', 'blue'].map(color => {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 224;
      const context = canvas.getContext('2d');
      context.fillStyle = color;
      context.fillRect(0, 0, 256, 224);
      return canvas;
    });
    window.canvases = canvases;
    window.sessions = {};
    window.states = {};
    window.masks = {};
    window.paused = false;
    window.waiting = false;
    window.inviteSeat = (seat,seats=4) => {
      window.sessions[seat] = hostOnline({
        seat, seats, canvas: canvases[seat - 1],
        getAudioStream: () => null,
        isPaused: () => window.paused,
        waitingForGrid: () => window.waiting,
        inGarage: () => window.shopping,
        onState(state) { window.states[seat] = state; },
        onInput(mask) { window.masks[seat] = mask; },
      });
    };
    document.querySelector('button').onclick = () => [1, 2, 3, 4].forEach(seat=>window.inviteSeat(seat));
  });
  await host.getByRole('button').click();
  await host.waitForFunction(() => [1, 2, 3, 4].every(seat => {
    const state = window.states[seat];
    return state?.status === 'waiting' && state.seat === seat && state.seats === 4;
  }));
  assert.equal(await host.evaluate(() => new Set(Object.values(window.states).map(s => s.invite)).size), 4);
}

async function newPage(socketURL) {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  page.setDefaultTimeout(live ? 20000 : 10000);
  page.on('pageerror', () => errors.push('uncaught browser exception'));
  await page.addInitScript(target => {
    window.WebSocket = class extends window.WebSocket {
      constructor(url, ...args) {
        if (String(url) !== target) throw Error('Unexpected socket URL');
        super(url, ...args);
      }
    };
  }, socketURL);
  return page;
}

async function join(seat,seats=4) {
  step = 'joining player ' + seat;
  const page = await newPage(online.guestOrigin.replace(/^http/, 'ws') + '/play');
  const invite = await host.evaluate(i => window.states[i].invite, seat);
  if (new URL(invite).origin !== online.guestOrigin) throw Error();
  await page.route(online.guestOrigin + '/', route => route.fulfill({
    contentType: 'text/html', body: fixture + '<canvas width="256" height="224"></canvas>',
  }));
  // Older guests send only READY. Suppress just the new capability for one
  // loopback seat so encrypted input, audio and video keep their real counters.
  if (!live && seat === 4) await page.route(online.guestOrigin + '/net/relay.js', async route => {
    const response = await route.fetch();
    const body = (await response.text()).replace('sendPacket(Uint8Array.of(ADAPTIVE_VIDEO,1));', '');
    await route.fulfill({ response, body });
  });
  await page.goto(invite);
  await page.evaluate(async () => {
    const { joinOnline } = await import('./net/relay.js');
    const canvas = document.querySelector('canvas');
    // A busy machine can switch tiers faster than Playwright polls.
    // Remember actual draws, including the first negotiated picture.
    window.pictures = new Set();
    canvas.addEventListener('rnr-frame', () => {
      window.pictures.add([canvas.width,canvas.height,canvas.dataset.aspect].join('/'));
    });
    const secret = location.hash.slice('#play='.length);
    history.replaceState(null, '', '/');
    window.mask = 0;
    document.querySelector('button').onclick = () => {
      window.session = joinOnline({
        canvas, secret,
        // An intentionally bogus client choice must never override the host.
        seat: 1, seats: 1,
        onPause(value) { window.paused = value; },
        onGridWait(value, shopping) { window.waiting = value; window.shopping = shopping; },
        onState({ status, seat, seats }) { window.received = { status, seat, seats }; },
      });
      window.poll = setInterval(() => window.session.sendInput(window.mask), 35);
    };
  });
  await page.getByRole('button').click();
  await page.waitForFunction(([i,total]) => {
    const s = window.received;
    if (s?.status !== 'connected' || s.seat !== i || s.seats !== total) return false;
    const [r, g, b] = document.querySelector('canvas').getContext('2d').getImageData(40, 40, 1, 1).data;
    if (i === 1) return r > 225 && b < 35 && g < 35;
    if (i === 4) return b > 225 && r < 35 && g < 35;
    return b < 35 && (i === 2 ? r > 230 && g > 140 && g < 190 : r < 35 && g > 230);
  }, [seat,seats]);
  guests.set(seat, page);
}

async function controls(values) {
  await Promise.all([...guests].map(([seat, page]) =>
    page.evaluate(value => { window.mask = value; }, values[seat])));
  await host.waitForFunction(masks => Object.keys(masks).every(seat => window.masks[seat] === masks[seat]), values);
}

try {
  await setup();
  for (const seat of [4, 1, 2, 3]) await join(seat);
  console.log('PASS: four independent links, authenticated seat numbers and four distinct pictures.');
  if (!live) {
    step = 'reconfiguring encrypted streams for HD, wide and older guests';
    await host.evaluate(() => {
      window.canvases[1].dataset.hd = '1';
      window.canvases[2].dataset.aspect = window.canvases[3].dataset.aspect = 'wide';
    });
    await Promise.all([...guests].map(([seat,page]) => page.waitForFunction(i => {
      const c = document.querySelector('canvas');
      const seen = size => window.pictures.has(size);
      if (i === 3) return seen('480/270/wide') || seen('640/360/wide');
      if (c.dataset.aspect !== 'classic') return false;
      if (i === 2) return seen('384/336/classic') || seen('512/448/classic');
      if (c.width !== 256 || c.height !== 224) return false;
      const ctx = c.getContext('2d');
      const edge = ctx.getImageData(8,8,1,1).data;
      if (i === 1) return edge[0] > 225;
      return edge[2] < 20 && ctx.getImageData(8,50,1,1).data[2] > 225;
    }, seat)));
    console.log('PASS: negotiated HD and wide streams, unchanged classic and letterboxed legacy views.');
    await host.evaluate(() => {
      delete window.canvases[1].dataset.hd;
      for (const c of window.canvases) delete c.dataset.aspect;
    });
  }
  step = 'telling P3 and P4 when to take control';
  for (const waiting of [true, false]) {
    await host.evaluate(value => { window.waiting = value; }, waiting);
    await Promise.all([3,4].map(seat => guests.get(seat).waitForFunction(value => window.waiting === value, waiting)));
    for (const seat of [1,2]) assert.equal(await guests.get(seat).evaluate(() => window.waiting), undefined);
  }
  step = 'switching P3 and P4 between garage and race controls';
  for (const shopping of [true, false]) {
    await host.evaluate(value => { window.shopping = value; }, shopping);
    await Promise.all([3, 4].map(seat => guests.get(seat).waitForFunction(value => window.shopping === value, shopping)));
    for (const seat of [1,2]) assert.equal(await guests.get(seat).evaluate(() => window.shopping), undefined);
  }
  console.log('PASS: P3 and P4 receive wait and garage transitions independently of P1 and P2.');
  step = 'routing distinct guest input';
  await controls({ 1: 0x0400, 2: 0x8000, 3: 0x0100, 4: 0x0200 });
  for (const paused of [true, false]) {
    await host.evaluate(value => { window.paused = value; }, paused);
    await Promise.all([...guests.values()].map(page =>
      page.waitForFunction(value => window.paused === value, paused)));
  }
  step = 'independent disconnect';
  const third = guests.get(3);
  await third.evaluate(() => { clearInterval(window.poll); window.session.leave(); });
  await third.close();
  guests.delete(3);
  await host.waitForFunction(() => window.states[3].role === 'none' && window.masks[3] === 0);
  await controls({ 1: 0x8200, 2: 0x8100, 3: 0, 4: 0x8000 });
  await host.evaluate(() => window.inviteSeat(3));
  await host.waitForFunction(() => window.states[3].status === 'waiting');
  await join(3);
  await controls({ 1: 0x8000, 2: 0x200, 3: 0x8100, 4: 0x100 });
  await controls({ 1: 0, 2: 0, 3: 0, 4: 0 });
  assert.equal(errors.length, 0);
  console.log('PASS: concurrent controls, pause, player 3 replacement, key release and no page errors.');
  step = 'switching to two remote players';
  await Promise.all([...guests.values()].map(page=>page.close()));
  guests.clear();
  await host.waitForFunction(()=>Object.values(window.states).every(s=>s.role==='none'));
  await host.evaluate(()=>{window.inviteSeat(2,2);window.inviteSeat(1,2);});
  await host.waitForFunction(()=>[1,2].every(seat=>window.states[seat].status==='waiting'));
  await join(2,2);
  await join(1,2);
  await controls({1:0x8000,2:0x0400});
  await controls({1:0,2:0});
  assert.equal(errors.length,0);
  console.log('PASS: explicit P1 and legacy P2 handshakes coexist in a two-player game.');
  step = 'reconnecting P1 in the actual guest interface';
  await guests.get(1).close();
  await host.waitForFunction(()=>window.states[1].role==='none');
  await host.evaluate(()=>window.inviteSeat(1,2));
  await host.waitForFunction(()=>window.states[1].status==='waiting');
  const playerOne = await newPage(online.guestOrigin.replace(/^http/, 'ws') + '/play');
  const invite = await host.evaluate(()=>window.states[1].invite);
  if (new URL(invite).origin !== online.guestOrigin) throw Error();
  await playerOne.goto(invite);
  await playerOne.waitForFunction(()=>!location.hash &&
    document.querySelector('#mode').textContent==='Player 1' &&
    document.querySelector('#seatHelp').textContent.includes('difficulty'));
  await playerOne.keyboard.down('d');
  await host.waitForFunction(()=>window.masks[1]===0x8000 && window.masks[2]===0);
  await playerOne.keyboard.up('d');
  await host.waitForFunction(()=>window.masks[1]===0);
  await playerOne.getByRole('button',{name:'Disconnect'}).click();
  await host.waitForFunction(()=>window.states[1].role==='none' && window.states[2].status==='connected');
  assert.equal(errors.length,0);
  console.log('PASS: a fresh P1 link auto-connects, shows difficulty help and controls P1 alone.');
} catch {
  console.error('FAIL during ' + step + '. Page errors: ' + errors.length);
  if (!live) for (const [seat,page] of guests) {
    if (page.isClosed()) continue;
    console.error('Guest',seat,await page.evaluate(()=>{
      const c = document.querySelector('canvas');
      return [c.width,c.height,c.dataset.aspect,window.received?.status,[...window.pictures],
        [...c.getContext('2d').getImageData(8,8,1,1).data]];
    }).catch(()=>null));
  }
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  await online?.stop();
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
