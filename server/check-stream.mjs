// Loopback-only synthetic media test. No ROM, display capture or microphone.
import { createRequire } from 'node:module';
import { once } from 'node:events';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { makeServer } from './server.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const root = await mkdtemp(join(tmpdir(), 'rnr-relay-'));
await copyFile(new URL('../web/net/stream.js', import.meta.url), join(root, 'stream.js'));
await writeFile(join(root, 'index.html'), [
  '<!doctype html><button>Connect</button><link rel="icon" href="data:,">',
  '<canvas width="256" height="224"></canvas><canvas width="256" height="224"></canvas>',
  '<script type="module">',
  'import {createStreamGuest, createStreamHost} from "./stream.js";',
  'const [from, to] = document.querySelectorAll("canvas");',
  'const ctx = from.getContext("2d");',
  'const errors = []; window.errors=errors;',
  'const onError = e => errors.push(e);',
  'document.querySelector("button").onclick = () => {',
  '  const generator = new AudioContext();',
  '  const destination = generator.createMediaStreamDestination();',
  '  const tone = generator.createOscillator(); tone.connect(destination); tone.start();',
  '  ctx.fillStyle = "orange"; ctx.fillRect(0,0,256,224);',
  '  window.framesReceived = 0; window.nonzero = false; window.audioPackets=0;',
  '  const guest = createStreamGuest({ canvas:to, onError, sendPacket: bytes => {',
  '    setTimeout(() => host.receive(bytes), 10); return true;',
  '  }});',
  '  guest.setMuted(true); guest.resume();',
  '  let drop = true;',
  '  const host = createStreamHost({ canvas:from, getAudioStream:() => destination.stream, onError,',
  '    sendPacket: bytes => {',
  '      if (bytes[0]===1 && drop) { drop = false; return false; }',
  '      if (bytes[0]===1) window.framesReceived++;',
  '      if (bytes[0]===2) {',
  '        window.audioPackets++;',
  '        if(bytes.subarray(1).some(v=>v)) window.nonzero = true;',
  '      }',
  '      setTimeout(() => guest.receive(bytes), 10); return true;',
  '    }',
  '  });',
  '  window.hangup = () => { host.close(); guest.close(); generator.close(); };',
  '};',
  '</script>'
].join('\n'));
const server = await makeServer({ root });
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let browser;
try {
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto('http://127.0.0.1:' + server.address().port);
  await page.getByRole('button').click();
  await page.waitForFunction(() => window.errors.length || (window.framesReceived > 10 && window.nonzero),
    null, { timeout: 10000 });
  const result = await page.evaluate(() => {
    const ctx = document.querySelectorAll('canvas')[1].getContext('2d');
    const rgb = [...ctx.getImageData(20, 20, 1, 1).data];
    window.hangup();
    return { rgb, nonzero: window.nonzero, audio: window.audioPackets,
      video: window.framesReceived, errors: window.errors };
  });
  console.log(result);
  assert.deepEqual([...errors, ...result.errors], []);
  assert.ok(result.rgb[0] > 230 && result.rgb[1] > 130 && result.rgb[2] < 35);
  assert.ok(result.nonzero);
  assert.ok(result.video > 10);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(() => window.framesReceived), result.video);
  assert.equal(await page.evaluate(() => window.audioPackets), result.audio);
  console.log('PASS: decoded JPEG, PCM, congestion, clean shutdown.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
