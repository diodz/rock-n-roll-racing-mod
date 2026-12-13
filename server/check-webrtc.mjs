// Optional real-transport smoke test. Run with Playwright and Chromium installed.
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { makeServer } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = await mkdtemp(join(tmpdir(), 'rnr-stream-'));
const html = [
  '<!doctype html><meta charset="utf-8"><title>Private room check</title>',
  '<link rel="icon" href="data:,">',
  '<button>Connect</button><output></output><canvas width="256" height="224"></canvas>',
  '<video autoplay playsinline></video>',
  '<script type="module">',
  'import {createRoomClient} from "./rooms.js";',
  'const canvas = document.querySelector("canvas"), video = document.querySelector("video");',
  'const output = document.querySelector("output");',
  'let audio, destination;',
  'window.client = createRoomClient({canvas, video, getAudioStream:() => destination.stream,',
  '  onInput(mask) { window.input = mask },',
  '  onState(state) { window.state = state; output.innerText = state.message; console.log(state.status) }',
  '});',
  'document.querySelector("button").onclick = () => {',
  '  if(client.hasInvite) return client.join();',
  '  audio = new AudioContext();',
  '  destination = audio.createMediaStreamDestination();',
  '  const tone = audio.createOscillator(); tone.connect(destination); tone.start();',
  '  const ctx = canvas.getContext("2d");',
  '  ctx.fillStyle = "orange";',
  '  setInterval(() => ctx.fillRect(0, 0, 256, 224), 30);',
  '  client.host();',
  '};',
  '</script>'
].join('\n');
await copyFile(new URL('../web/net/rooms.js', import.meta.url), join(root, 'rooms.js'));
await writeFile(join(root, 'index.html'), html);
const server = await makeServer({ root });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let url = 'http://127.0.0.1:' + server.address().port;
let worker;
if (process.argv.includes('--worker')) {
  const { Miniflare, convertV4MiniflareOptions } = createRequire(import.meta.url)('miniflare');
  const assets = url;
  worker = new Miniflare(convertV4MiniflareOptions({
    cf: false,
    host: '127.0.0.1',
    modules: true,
    scriptPath: fileURLToPath(new URL('./cloudflare/worker.mjs', import.meta.url)),
    compatibilityDate: '2026-10-01',
    durableObjects: { ROOMS: { className: 'Room', useSQLite: true } },
    serviceBindings: { ASSETS: request => fetch(assets + new URL(request.url).pathname) },
  }));
  url = (await worker.ready).origin;
}
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const host = await browser.newPage();
  const guest = await browser.newPage();
  const errors = [];
  for (const page of [host, guest]) {
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', e => {
      if (e.type() === 'error') errors.push(e.text());
      else console.log(page === guest ? 'guest' : 'host', e.text());
    });
  }
  await host.goto(url);
  await host.getByRole('button').click();
  await host.waitForFunction(() => window.state?.invite);
  const invite = await host.evaluate(() => window.state.invite);
  assert.ok(invite.startsWith(url + '/#join='));
  await guest.goto(invite);
  await guest.getByRole('button').click();
  await guest.waitForFunction(() => document.querySelector('video').videoWidth === 256);
  await host.waitForFunction(() => window.state?.status === 'connected');
  await guest.waitForFunction(() => document.querySelector('video').currentTime > 0.1);
  const media = await guest.evaluate(() => {
    const video = document.querySelector('video');
    const c = document.querySelector('canvas').getContext('2d');
    c.drawImage(video, 0, 0);
    return {
      pixel: [...c.getImageData(0, 0, 1, 1).data],
      audio: video.srcObject.getAudioTracks().map(t => t.readyState),
      muted: video.muted
    };
  });
  console.log('guest media', media);
  assert.ok(media.pixel[0] > 230 && media.pixel[1] > 130 && media.pixel[2] < 32);
  assert.deepEqual(media.audio, ['live']);
  if (media.muted) {
    await guest.locator('video').click();
    await guest.waitForFunction(() => !document.querySelector('video').muted);
  }
  await guest.evaluate(async () => {
    const context = new AudioContext();
    const video = document.querySelector('video');
    const source = context.createMediaStreamSource(video.srcObject);
    const meter = context.createAnalyser();
    source.connect(meter);
    await context.resume();
    const data = new Float32Array(meter.fftSize);
    window.hasSignal = () => {
      meter.getFloatTimeDomainData(data);
      return data.some(v => Math.abs(v) > 0.001);
    };
  });
  await guest.waitForFunction(() => window.hasSignal());
  await guest.evaluate(() => window.client.sendInput(0x804f));
  await host.waitForFunction(() => window.input === 0x8040);
  await host.waitForFunction(() => window.input === 0);
  await guest.evaluate(() => window.client.leave());
  await host.waitForFunction(() => window.state?.role === 'none');
  assert.deepEqual(errors, []);
  console.log('PASS: live picture, audible samples, controls, timeout, hang up.');
} finally {
  await browser?.close();
  await worker?.dispose();
  await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
