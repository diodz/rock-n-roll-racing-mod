// Run explicitly with the host and room service already running. The test uses
// only an orange canvas, a generated tone and simulated keyboard events.
import { createRequire } from 'node:module';
import { dirname, extname, join } from 'node:path';
import { mkdir } from 'node:fs/promises';

// Avoid Playwright diagnostics containing navigation URLs or arguments.
delete process.env.DEBUG;
delete process.env.PWDEBUG;
const { chromium } = createRequire(import.meta.url)('playwright');
const HOST = 'http://127.0.0.1:8080/';
const TIMEOUT = 30000;
let step = 'opening Chromium';
let browser, host;
const pageErrors = [];

async function newPage(name) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(TIMEOUT);
  page.on('pageerror', () => pageErrors.push(name));
  return page;
}

async function guestPage(name, invitation) {
  const page = await newPage(name);
  const response = await page.goto(invitation, { waitUntil: 'domcontentloaded' });
  if (!response?.ok() || new URL(page.url()).origin !== new URL(invitation).origin) {
    throw Error();
  }
  if (await page.locator('#join').count()) throw Error();
  return page;
}

async function run() {
  browser = await chromium.launch({ headless: true });
  step = 'starting the synthetic host';
  host = await newPage('host');
  // An empty fixture at the real host origin avoids initializing any game
  // state. The relay module and its imports come from the running web server.
  await host.route(HOST, route => route.fulfill({ contentType: 'text/html',
    body: '<!doctype html><button>Host</button><canvas width="256" height="224"></canvas>' }));
  await host.goto(HOST);
  await host.evaluate(async () => {
    const { hostOnline } = await import('./net/relay.js');
    const canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'orange';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    window.qa = { status: '', mask: 0 };
    document.querySelector('button').onclick = () => {
      const ac = new AudioContext();
      const tone = ac.createOscillator();
      const output = ac.createMediaStreamDestination();
      tone.connect(output);
      tone.start();
      ac.resume();
      window.cleanup = () => {
        window.session?.leave();
        tone.stop();
        ac.close();
      };
      window.session = hostOnline({
        canvas,
        getAudioStream: () => output.stream,
        onInput(mask) { window.qa.mask = mask; },
        onState({ status, invite }) {
          window.qa.status = status;
          if (invite) window.qa.invite = invite;
        },
      });
    };
  });
  await host.getByRole('button').click();
  step = 'waiting for the host invitation';
  await host.waitForFunction(() => ['closed', 'error'].includes(window.qa.status) ||
    (window.qa.status === 'waiting' && window.qa.invite));
  const invite = await host.evaluate(() => window.qa.invite);
  const url = new URL(invite);
  if (url.pathname !== '/' || !url.hash.startsWith('#play=') || url.hash.length <= 6 ||
      url.username || url.password || url.search ||
      !((url.protocol === 'https:' && /^[a-z0-9-]+\.trycloudflare\.com$/.test(url.hostname)) ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) {
    throw Error();
  }
  console.log('Guest origin', url.origin);
  step = 'opening the guest page';
  const guest = await guestPage('guest', invite);
  step = 'joining and decoding the first frame';
  await guest.locator('#game').waitFor({ state: 'visible' });
  await guest.waitForFunction(() => {
    const canvas = document.querySelector('#game');
    const [r, g, b] = canvas.getContext('2d').getImageData(75, 75, 1, 1).data;
    return r > 225 && g > 130 && g < 200 && b < 45;
  });
  console.log('PASS: guest decoded the orange canvas.');
  if (process.env.RNR_QA) {
    step = 'saving the guest canvas screenshot';
    let path = process.env.RNR_QA;
    if (!['.png', '.jpg', '.jpeg'].includes(extname(path).toLowerCase())) {
      path = join(path, 'online-guest.png');
    }
    await mkdir(dirname(path), { recursive: true });
    await guest.locator('#game').screenshot({ path });
  }
  step = 'checking the remote accelerator';
  await guest.keyboard.down('d');
  await host.waitForFunction(() => window.qa.mask === 0x8000);
  step = 'checking simultaneous steering';
  await guest.keyboard.down('ArrowRight');
  await host.waitForFunction(() => window.qa.mask === 0x8100);
  step = 'checking key release';
  await guest.keyboard.up('d');
  await host.waitForFunction(() => window.qa.mask === 0x0100);
  await guest.keyboard.up('ArrowRight');
  await host.waitForFunction(() => window.qa.mask === 0);
  console.log('PASS: host observed accelerate, accelerate + right, right and release.');
  step = 'checking guest disconnect';
  await guest.locator('#leave').click();
  await host.waitForFunction(() => ['closed', 'error'].includes(window.qa.status) && window.qa.mask === 0);
  console.log('PASS: guest left and host released controls.');

  step = 'checking one-time invitation';
  const replay = await guestPage('replay', invite);
  await replay.waitForFunction(() => document.querySelector('#mode').textContent === 'Connection failed');
  const replayed = await replay.evaluate(() => {
    const canvas = document.querySelector('#game');
    if (!canvas) return false;
    const [r, g, b] = canvas.getContext('2d').getImageData(75, 75, 1, 1).data;
    return r > 225 && g > 130 && b < 45;
  });
  if (replayed || pageErrors.length) throw Error();
  console.log('PASS: reused invitation rejected. No uncaught page errors.');
}

try {
  await run();
} catch {
  // Never print an exception, URL, page text, raw transport messages or token.
  console.error('FAIL during ' + step + '. Browser errors: ' + pageErrors.length);
  process.exitCode = 1;
} finally {
  await host?.evaluate(() => window.cleanup?.()).catch(() => {});
  await browser?.close().catch(() => {});
}
