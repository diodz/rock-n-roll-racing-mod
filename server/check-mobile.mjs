// Synthetic, loopback-only test. No real tunnel, existing server, game data,
// controller or audio device is used. Dependency: Playwright with Chromium.
// --iphone runs a WebKit guest using Playwright's iPhone 13 device preset.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join, resolve, sep } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { makeServer } from './server.mjs';
import { createOnline } from './online.mjs';

delete process.env.DEBUG;
delete process.env.PWDEBUG;
const { chromium, webkit, devices } = createRequire(import.meta.url)('playwright');
const iphone = process.argv.includes('--iphone');
const trusted = 'http://127.0.0.1:8080/';
const errors = [];
let server, service, browser, safari, host, guest, step = 'creating isolated listeners';

async function fixture() {
  server = await makeServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const local = 'http://127.0.0.1:' + server.address().port;
  service = await createOnline({ port: 0, tunnelFactory: port => ({
    origin: 'http://127.0.0.1:' + port, stop() {}, closed: new Promise(() => {}),
  }) });
  const ws = service.controlOrigin.replace(/^http/, 'ws') + '/host';
  browser = await chromium.launch({headless:true,executablePath:process.env.RNR_TEST_CHROME});
  host = await browser.newPage({ serviceWorkers: 'block' });
  if (iphone) {
    step = 'launching WebKit';
    safari = await webkit.launch({headless:true, executablePath:process.env.RNR_WEBKIT});
  }
  guest = await (safari || browser).newPage(iphone ? {
    ...devices['iPhone 13'], serviceWorkers:'block',
  } : {
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    deviceScaleFactor: 2, serviceWorkers: 'block',
  });
  for (const page of [host, guest]) {
    page.setDefaultTimeout(8000);
    page.on('pageerror', () => errors.push(page === host ? 'host' : 'guest'));
  }
  // Use the required origin without contacting any process there. Restrict
  // imports to the test server and refuse an unmodified WebSocket target.
  await host.route('**/*', async route => {
    const url = route.request().url();
    if (url === trusted) {
      return route.fulfill({ contentType: 'text/html', body:
        '<!doctype html><link rel="icon" href="data:,"><button>Host</button><canvas width="256" height="224"></canvas>' });
    }
    if (!url.startsWith(trusted + 'net/')) return route.abort();
    const path = new URL(url).pathname;
    const response = await fetch(local + path);
    let body = await response.text();
    if (path === '/net/relay.js') {
      const old = 'ws://127.0.0.1:8091/host';
      if (!body.includes(old)) return route.abort();
      body = body.replaceAll(old, ws);
    }
    return route.fulfill({ status: response.status, contentType: 'application/javascript', body });
  });
  await host.addInitScript(target => {
    const LocalSocket = window.WebSocket;
    window.WebSocket = class extends LocalSocket {
      constructor(url, ...rest) {
        if (String(url) !== target) throw Error('Unexpected host socket');
        super(url, ...rest);
      }
    };
  }, ws);
  await guest.addInitScript(() => {
    // Count only non-silent samples scheduled through the real Web Audio API.
    if (typeof AudioBufferSourceNode === 'function') {
      const start = AudioBufferSourceNode.prototype.start;
      AudioBufferSourceNode.prototype.start = function (...args) {
        if (this.buffer?.getChannelData(0).some(n => Math.abs(n) > .05)) {
          window.toneContext = this.context;
          window.tones = (window.tones || 0) + 1;
        }
        return start.apply(this, args);
      };
    }
    window.pad = null;
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => {
      if (window.blocked) throw new DOMException('Gamepads disabled', 'SecurityError');
      return [window.pad, null, null, null];
    } });
  });
}

async function connect(seat = 2) {
  step = 'opening the synthetic host';
  await host.goto(trusted);
  await host.evaluate(async seat => {
    const { hostOnline } = await import('./net/relay.js');
    const canvas = document.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = seat === 2 ? 'orange' : 'lime';
    ctx.fillRect(0, 0, 256, 224);
    window.qa = { mask: 0, status: '', changes: [] };
    document.querySelector('button').onclick = () => {
      const audio = new AudioContext();
      const speaker = audio.createMediaStreamDestination();
      const wave = audio.createOscillator();
      wave.connect(speaker);
      wave.start();
      window.session = hostOnline({
        seat, seats: seat,
        canvas, getAudioStream: () => speaker.stream, isPaused: () => window.qa.paused,
        onState({ status, invite }) {
          window.qa.status = status;
          if (invite) window.qa.invite = invite;
        },
        onInput(mask,auto) {
          window.qa.auto=auto;
          if (window.qa.mask !== mask) window.qa.changes.push(mask);
          window.qa.mask = mask;
        },
      });
    };
  }, seat);
  await host.getByRole('button').click();
  await host.waitForFunction(() => window.qa.status === 'waiting' && !!window.qa.invite);
  const invite = await host.evaluate(() => window.qa.invite);
  if (new URL(invite).origin !== service.guestOrigin) throw Error();
  if (seat === 2) {
    step='keeping the invitation available during a link preview';
    const preview=await (safari || browser).newPage({userAgent:'Slackbot/1.0'});
    preview.setDefaultTimeout(8000);
    await preview.goto(invite);
    await preview.waitForFunction(()=> !location.hash);
    await preview.waitForTimeout(250);
    assert.equal(await host.evaluate(()=>window.qa.status),'waiting');
    await preview.close();
    await guest.bringToFront();
  } else {
    step='staging the invitation in a background tab';
    await guest.evaluate(()=>{
      Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
      Object.defineProperty(document,'prerendering',{configurable:true,value:true});
    });
  }
  step = 'automatic connection from the mobile guest';
  await guest.goto(invite);
  assert.equal(await guest.locator('#join').count(),0);
  if(seat!==2) {
    await guest.waitForFunction(()=> !location.hash);
    await guest.evaluate(()=>{
      delete document.prerendering;
      document.dispatchEvent(new Event('prerenderingchange'));
    });
    await guest.waitForTimeout(250);
    assert.equal(await host.evaluate(()=>window.qa.status),'waiting');
    await guest.evaluate(()=>{
      delete document.visibilityState;
      document.dispatchEvent(new Event('visibilitychange'));
    });
  }
  await host.waitForFunction(() => window.qa.status === 'connected');
  await guest.locator('#game').waitFor({ state: 'visible' });
  await guest.waitForFunction(seat => {
    if (location.hash || document.querySelector('#mode').textContent !== 'Player ' + seat) return false;
    const [r,g,b] = document.querySelector('#game').getContext('2d').getImageData(60, 60, 1, 1).data;
    return seat === 2 ? r > 225 && g > 130 && g < 195 && b < 45 : g > 225 && r < 45 && b < 45;
  }, seat);
  console.log('PASS: P'+seat+' joined and decoded 256×224 video.', guest.viewportSize());
}

async function testSound() {
  step='checking Web Audio support';
  if (!await guest.evaluate(() => typeof AudioContext === 'function')) {
    assert(await guest.locator('#volume').isDisabled());
    console.log('SKIP: This browser build lacks Web Audio. Verified silent fallback.');
    return;
  }
  step='playing guest tone on first tap';
  await guest.locator('#game').tap({position:{x:125,y:30}});
  await guest.waitForFunction(()=>window.tones >= 3 && window.toneContext.state==='running');
  step='resuming sound on the next tap after interruption';
  await guest.evaluate(async () => {
    await window.toneContext.suspend();
    window.tones=0;
  });
  await guest.locator('#game').tap({position:{x:125,y:30}});
  await guest.waitForFunction(()=>window.tones >= 3 && window.toneContext.state==='running');
  console.log('PASS: real Web Audio scheduled a received tone, including after suspend and tap.');
}

async function testDisplay() {
  step='setting a local guest filter';
  await guest.locator('#controls').tap();
  await guest.locator('#visuals summary').tap();
  assert.equal(await guest.locator('#graphics-mode option[value="remastered"], #graphics-wide').count(),0);
  await guest.selectOption('#graphics-mode','enhanced');
  await guest.selectOption('#graphics-performance','speed');
  await guest.getByRole('button',{name:'Close',exact:true}).tap();
  const gpu=await guest.evaluate(()=>!!document.createElement('canvas').getContext('webgl2'));
  if (!gpu) {
    assert.match(await guest.locator('.display-status').textContent(),/unavailable/i);
    console.log('SKIP: no WebGL 2 in guest browser. Verified source fallback.');
  }
  for(const wide of [true,false]) {
    step=wide?'guest widescreen race':'guest return to classic menu';
    await host.evaluate(wide=>{
      document.querySelector('canvas').dataset.aspect=wide?'wide':'classic';
    },wide);
    await guest.waitForFunction(({wide,gpu})=>{
      const game=document.getElementById('game');
      if(game.parentElement.dataset.aspect!==(wide?'wide':'classic')) return false;
      if(!wide && (game.width!==256 || game.height!==224)) return false;
      const box=game.getBoundingClientRect();
      if(Math.abs(box.width/box.height-(wide?16/9:4/3))>.01) return false;
      const layer=document.querySelector('.presentation:not([hidden])');
      if(!gpu) return !layer && getComputedStyle(game).opacity==='1';
      if(!layer || layer.width!==game.width*2 || layer.height!==game.height*2) return false;
      const target=layer.getBoundingClientRect();
      return ['x','y','width','height'].every(k=>Math.abs(target[k]-box[k])<1);
    },{wide,gpu});
    await expectTouch(true,step+' keeps touch controls');
  }
  await guest.locator('#controls').tap();
  await guest.selectOption('#graphics-mode','original');
  await guest.getByRole('button',{name:'Close',exact:true}).tap();
  assert.equal(await guest.locator('.presentation:visible').count(),0);
  console.log('PASS: guest filter follows 16:9 and 4:3 frames while preserving touch controls.');
}

async function expectMask(expected, label) {
  step = label + ' (expected 0x' + expected.toString(16) + ')';
  await host.waitForFunction(value => window.qa.status === 'connected' &&
    window.qa.mask === value, expected);
}

async function setPad(mapping, buttons, x = 0) {
  await guest.evaluate(({ mapping, buttons, x }) => {
    window.pad = buttons === null ? null : {
      id: 'Xbox Wireless Controller (Vendor: 045e Product: 0b13)',
      connected: true, index: 0, mapping, timestamp: performance.now(),
      buttons: Array.from({ length: 17 }, (_, i) => ({
        pressed: buttons.includes(i), touched: buttons.includes(i), value: +buttons.includes(i),
      })),
      axes: [x, 0, 0, 0],
    };
  }, { mapping, buttons, x });
}

async function expectTouch(showing, label) {
  step = label;
  await guest.waitForFunction(show => {
    const toggle = document.querySelector('#toggleTouch');
    const key = document.querySelector('[data-key="gas"]');
    return toggle.getAttribute('aria-pressed') === String(show) &&
      !!key.getClientRects().length === show;
  }, showing);
}

async function testPad(mapping) {
  const label = mapping ? 'standard' : 'unmapped Xbox';
  const set = (buttons, x) => setPad(mapping, buttons, x);
  await expectTouch(true, 'phone defaults to touch');
  await set([]);
  await expectTouch(false, label + ' hides touch when connected and idle');
  await expectMask(0, label + ' remains idle');
  await set([0]);
  await expectMask(0x8000, label + ' coast');
  await host.waitForFunction(()=>window.qa.auto===true);
  await guest.waitForFunction(()=>document.querySelector('#padState').textContent==='A / Coast');
  await expectTouch(false, label + ' hides touch while driving');
  await guest.locator('#controls').tap();
  await expectMask(0, 'help releases controller');
  await host.waitForFunction(()=>window.qa.auto===false);
  await guest.waitForFunction(()=>document.querySelector('#padTest').textContent==='A / Coast');
  assert.equal(await guest.locator('#autoGas').isChecked(),true);
  if(mapping)await guest.locator('#autoGas').uncheck();
  await set([]);
  await guest.getByRole('button',{name:'Close',exact:true}).tap();
  await expectTouch(false, label + ' stays hidden when idle after help');
  if(mapping){
    await set([0]);
    await expectMask(0x8000,'manual throttle');
    assert.equal(await host.evaluate(()=>window.qa.auto),false);
    await set([10]);
    await host.waitForFunction(()=>window.qa.auto===true && !window.qa.mask);
    await guest.waitForTimeout(150);
    assert.equal(await host.evaluate(()=>window.qa.auto),true);
    await set([]);
  }
  await guest.locator('#toggleTouch').tap();
  await expectTouch(true, label + ' manual touch override');
  await set([0], 0.95);
  await expectMask(0x8100, label + ' accelerator and right stick');
  await set([14]);
  await expectMask(0x0200, label + ' D-pad left');
  await set([]);
  await expectMask(0, label + ' release');
  await guest.waitForTimeout(200);
  await expectTouch(true, label + ' manual override survives polling and release');
  await guest.locator('#toggleTouch').tap();
  await expectTouch(false, label + ' manual hide');
  await set([15]);
  await expectMask(0x0100, label + ' D-pad right');
  await set(null);
  await expectMask(0, label + ' disconnect release');
  await host.waitForFunction(()=>window.qa.auto===false);
  await expectTouch(true, label + ' automatically restores touch after disconnect');
  console.log('PASS: ' + label + ' controls, automatic hiding, override and disconnect.');
}

async function testTouch() {
  step = 'locating the touch controls';
  const control = key => guest.locator('[data-key="' + key + '"]');
  await control('gas').scrollIntoViewIfNeeded();
  const center = async (key, id) => {
    const b = await control(key).boundingBox();
    if (!b) throw Error();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, id };
  };
  const gas = await center('gas', 1);
  const right = await center('right', 2);
  const driver = await guest.context().newCDPSession(guest);
  const touch = (type, ...touchPoints) => driver.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', gas);
  await expectMask(0x8000, 'touch accelerator');
  await touch('touchStart', gas, right);
  await expectMask(0x8100, 'two simultaneous touches');
  // Check that normal polling sustains the held mask beyond the relay watchdog.
  await guest.waitForTimeout(500);
  await expectMask(0x8100, 'sustained two-finger hold');
  if (process.env.RNR_QA && process.env.LOCALAPPDATA) {
    const qa = resolve(process.env.LOCALAPPDATA, 'RockNRollRacingMod', 'qa');
    const dir = resolve(process.env.RNR_QA);
    if (dir === qa || dir.startsWith(qa + sep)) {
      await mkdir(dir, { recursive: true });
      await guest.screenshot({ path: join(dir, 'mobile-guest.png') });
    }
  }
  await touch('touchEnd');
  await expectMask(0, 'multitouch release');
  await touch('touchStart', gas);
  await expectMask(0x8000, 'gas held before a controller connects');
  await setPad('standard', []);
  await expectTouch(false, 'connection hides held touch buttons');
  await expectMask(0, 'held touch released before finger lifts');
  await setPad('standard', [15]);
  await expectMask(0x0100, 'controller steers without stale gas');
  await setPad('standard', null);
  await expectTouch(true, 'controller disconnected while finger still down');
  await expectMask(0, 'no stale gas on touch restoration');
  await guest.waitForTimeout(160);
  assert.equal(await host.evaluate(() => window.qa.mask), 0);
  assert.equal(await guest.locator('#touch .held').count(), 0);
  await touch('touchEnd');
  await expectMask(0, 'finger lifted after controller handoff');
  await guest.evaluate(() => { window.blocked = true; });
  await touch('touchStart', right);
  await expectMask(0x0100, 'touch with Gamepad API unavailable');
  await touch('touchCancel');
  await expectMask(0, 'cancelled touch release');
  await guest.evaluate(()=>window.blocked=false);
  step='host pause';
  await host.evaluate(()=>window.qa.paused=true);
  await guest.locator('#paused').waitFor({state:'visible'});
  await touch('touchStart',gas);
  await guest.waitForTimeout(150);
  assert.equal(await host.evaluate(()=>window.qa.mask),0);
  await touch('touchEnd');
  await host.evaluate(()=>window.qa.paused=false);
  await guest.locator('#paused').waitFor({state:'hidden'});
  await touch('touchStart',gas);
  await expectMask(0x8000,'input after resume');
  await touch('touchEnd');
  await expectMask(0,'release after resume');
  await driver.detach();
  console.log('PASS: simultaneous touches, hold, release, blocked API, cancel, pause and resume.');
}

async function measureLayout(label, showing) {
  await expectTouch(showing, label + (showing ? ' with touch' : ' without touch'));
  const result = await guest.evaluate(async show => {
    await document.fonts.ready;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const stage = document.querySelector('#stage');
    const overlay = document.querySelector('#touch');
    const game = document.querySelector('#game');
    const area = stage.getBoundingClientRect();
    const picture = game.getBoundingClientRect();
    const viewport = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
    const inside = (box, bounds) => box.left >= bounds.left - 1 && box.top >= bounds.top - 1 &&
      box.right <= bounds.right + 1 && box.bottom <= bounds.bottom + 1;
    const issues = [];
    if (!inside(area, viewport)) issues.push('stage cropped');
    if (!inside(picture, area) || !inside(picture, game.parentElement.getBoundingClientRect())) {
      issues.push('game cropped');
    }
    const maxWidth = Math.min(area.width, area.height * 4 / 3);
    if (maxWidth < 100 || Math.abs(picture.width - maxWidth) > 2 ||
        Math.abs(picture.height - maxWidth * 3 / 4) > 2 ||
        Math.abs(picture.width / picture.height - 4 / 3) >= .01) issues.push('game size');
    if (show) {
      if (!stage.contains(overlay) || !['absolute', 'fixed'].includes(getComputedStyle(overlay).position)) {
        issues.push('touch layer');
      }
      const keys = [...overlay.querySelectorAll('[data-key]')];
      if (keys.length !== 12) issues.push('missing controls');
      for (const key of keys) {
        const box = key.getBoundingClientRect();
        const name = key.dataset.key;
        const style = getComputedStyle(key);
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
        if (!inside(box, area) || !inside(box, viewport)) issues.push(name + ' cropped');
        if (hit?.closest('[data-key]') !== key) issues.push(name + ' unreachable');
        if (box.width < 28 || box.height < 28) issues.push(name + ' too small');
        const icon = key.querySelector('svg')?.getBoundingClientRect();
        if (icon ? icon.width < 10 || icon.height < 10 || !inside(icon, box) :
            !key.textContent.trim() || parseFloat(style.fontSize) < 11 ||
            key.scrollWidth > key.clientWidth + 2 || key.scrollHeight > key.clientHeight + 2) {
          issues.push(name + ' label');
        }
      }
    }
    return {
      stage: [area.width, area.height].map(Math.round),
      game: [picture.left, picture.top, picture.width, picture.height],
      issues,
    };
  }, showing);
  if (showing || result.issues.length) console.log(step, result);
  assert.deepEqual(result.issues, []);
  return result.game;
}

async function testLayouts() {
  const sizes = iphone ? [[390,664], [750,342], [375,548], [667,320], [320,568], [568,320]] :
    [[360,640], [390,844], [412,732], [844,390], [740,360], [667,320]];
  for (const [width, height] of sizes) {
    await guest.setViewportSize({ width, height });
    await guest.evaluate(() => scrollTo(0, 0));
    for (const full of iphone ? [false] : [false, true]) {
      const label = width + 'x' + height + (full ? ' fullscreen' : ' windowed');
      step = 'entering ' + label;
      if (full) {
        await guest.locator('#full').tap();
        await guest.waitForFunction(() => document.fullscreenElement === document.querySelector('#stage'));
      }
      const visible = await measureLayout(label, true);
      if (process.env.RNR_QA && process.env.LOCALAPPDATA && (width === 844 || width === 750 || width === 390) &&
          resolve(process.env.RNR_QA) === resolve(process.env.LOCALAPPDATA, 'RockNRollRacingMod', 'qa')) {
        const name = (iphone ? 'iphone' : 'mobile') + (width > height ? '-landscape' : '-portrait');
        await guest.screenshot({ path: join(process.env.RNR_QA, name + (full ? '-full' : '') + '.png'), scale: 'css' });
      }
      // Fullscreen excludes the toolbar. Connect an idle pad to test the same
      // overlay visibility change without bypassing any fullscreen controls.
      if (full) await setPad('standard', []);
      else await guest.locator('#toggleTouch').tap();
      const hidden = await measureLayout(label, false);
      step = 'game stays in place while toggling at ' + label;
      assert.ok(visible.every((v, i) => Math.abs(v - hidden[i]) <= 2));
      if (full) {
        await setPad('standard', null);
        await expectTouch(true, label + ' restores touch after disconnect');
        await guest.evaluate(() => document.exitFullscreen());
        await guest.waitForFunction(() => !document.fullscreenElement);
      } else {
        await guest.locator('#toggleTouch').tap();
        await expectTouch(true, label + ' manual restoration');
      }
      if (iphone) {
        // Playwright's CDP multitouch dispatch only works in Chromium.
        // In WebKit observe each native touch tap and release at the host.
        step='checking WebKit taps at ' + label;
        await host.evaluate(()=>{ window.qa.changes=[]; });
        await guest.locator('[data-key=gas]').tap();
        await host.waitForFunction(()=>window.qa.changes.length >= 2);
        await guest.locator('[data-key=left]').tap();
        await host.waitForFunction(()=>window.qa.changes.length >= 4);
        assert.deepEqual(await host.evaluate(()=>window.qa.changes),[0x8000,0,0x200,0]);
      }
    }
  }
  await guest.setViewportSize(iphone ? devices['iPhone 13'].viewport : { width: 390, height: 844 });
}

async function disconnect() {
  step = 'disconnect and browser errors';
  await guest.getByRole('button',{name:'Disconnect',exact:true}).tap();
  await host.waitForFunction(() => ['closed', 'error'].includes(window.qa.status) && window.qa.mask === 0);
  if (errors.length) throw Error();
}

try {
  await fixture();
  await connect();
  await testSound();
  await testDisplay();
  await testPad('standard');
  await testPad('');
  if (!iphone) await testTouch();
  await testLayouts();
  await disconnect();
  // Reuse the same guest page with a fresh private invitation.
  await connect(4);
  await measureLayout('second invitation, P4', true);
  step = 'P4 touch controls for the native menus';
  for (const key of ['start','select','gas']) await guest.locator('[data-key="'+key+'"]').tap();
  await host.waitForFunction(()=>window.qa.changes.length >= 6);
  assert.deepEqual(await host.evaluate(()=>window.qa.changes),[0x1000,0,0x2000,0,0x8000,0]);
  await disconnect();
  step='checking an already used invitation';
  await guest.goto(await host.evaluate(()=>window.qa.invite));
  await guest.waitForFunction(()=> !location.hash && document.querySelector('#mode').textContent==='Connection failed');
  assert(await guest.locator('#game').isHidden());
  assert.equal(errors.length,0);
  console.log('PASS: previews and background pages waited, visible guests auto-connected, spent links rejected.');
  console.log('PASS: clean disconnect with no uncaught browser errors.');
} catch {
  // No exception text, URL or invitation is logged.
  console.error('FAIL: ' + step + '. Page errors: ' + errors.length);
  process.exitCode = 1;
} finally {
  await safari?.close().catch(() => {});
  await browser?.close().catch(() => {});
  await service?.stop();
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
}
