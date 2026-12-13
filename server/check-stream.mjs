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

  // Control only transport delay and encoder pressure. All delivered images
  // go through the browser's real canvas encoder and JPEG decoder.
  await page.evaluate(async () => {
    const {createStreamHost,createStreamGuest}=await import('./stream.js');
    const [from,to]=document.querySelectorAll('canvas');
    const scene=document.createElement('canvas');
    scene.width=1024;
    scene.height=896;
    const ctx=scene.getContext('2d');
    ctx.fillStyle='lime';
    ctx.fillRect(0,0,scene.width,scene.height);
    const state=window.media={draws:0, maxBytes:0, lag:0, captures:0, retries:0};
    const onError=error=>window.errors.push(error);
    from.rnrStreamSource=()=>{
      state.captures++;
      if (state.fallback) throw Error('Scene unavailable');
      return scene;
    };
    const encode=HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob=function(callback,type,quality) {
      if (state.oversize) {
        state.oversize--;
        state.retries++;
        if (state.retries===1) state.firstCapture=state.captures;
        if (state.retries===2) state.secondCapture=state.captures;
        callback(new Blob([new Uint8Array(60*1024)],{type}));
      } else encode.call(this,callback,type,quality);
    };
    to.addEventListener('rnr-frame',()=>{
      const data=to.getContext('2d').getImageData(16,16,1,1).data;
      state.frame=[to.width,to.height,to.dataset.aspect];
      state.green=data[1]>230 && data[0]<30;
      state.orange=data[0]>230 && data[1]>130 && data[1]<190;
      state.draws++;
    });
    const guest=createStreamGuest({canvas:to,onError,sendPacket:bytes=>{
      setTimeout(()=>host.receive(bytes),state.lag);
      return true;
    }});
    const host=createStreamHost({canvas:from,onError,sendPacket:bytes=>{
      state.maxBytes=Math.max(state.maxBytes,bytes.length);
      guest.receive(bytes);
      return true;
    }});
    state.adapt=()=>host.enableAdaptive();
    state.close=()=>{
      host.close();
      guest.close();
      HTMLCanvasElement.prototype.toBlob=encode;
    };
    state.config=(hd,aspect)=>{
      from.dataset.hd=hd;
      from.dataset.aspect=aspect;
    };
  });
  async function picture(width,height,aspect,flag='green') {
    await page.waitForFunction(([w,h,a,key])=>{
      const s=window.media;
      return window.errors.length || (s[key] && s.frame?.[0]===w && s.frame[1]===h && s.frame[2]===a);
    },[width,height,aspect,flag],{timeout:10000});
    assert.deepEqual([...errors,...await page.evaluate(()=>window.errors)],[]);
  }
  await picture(256,224,'classic');
  await page.evaluate(()=>{window.media.adapt();window.media.config('1','classic');});
  await picture(384,336,'classic');
  await picture(512,448,'classic');
  await page.evaluate(()=>window.media.config('0','wide'));
  await picture(640,360,'wide');
  await page.evaluate(()=>{window.media.oversize=2;});
  await picture(480,270,'wide');
  const retry=await page.evaluate(()=>[window.media.retries,window.media.firstCapture,window.media.secondCapture]);
  assert.equal(retry[0],2);
  assert.equal(retry[1],retry[2],'JPEG retry must reuse its source capture');
  await page.evaluate(()=>{window.media.lag=220;});
  await picture(256,168,'wide');
  await page.evaluate(()=>{window.media.lag=0;});
  await picture(480,270,'wide');
  await page.evaluate(()=>{window.media.config('0','classic');window.media.fallback=true;});
  await picture(256,224,'classic','orange');
  const bytes=await page.evaluate(()=>{window.media.close();return window.media.maxBytes;});
  assert(bytes>0 && bytes<=60*1024);
  console.log('PASS: six stream sizes, bounded retries, delayed ACK recovery, custom frame events and scene fallback.');

  const rejected=await page.evaluate(async()=>{
    const {createStreamGuest}=await import('./stream.js');
    const canvas=document.createElement('canvas');
    const seen={decoded:0,ack:0,drawn:0};
    const decode=window.createImageBitmap;
    window.createImageBitmap=(...args)=>{seen.decoded++;return decode(...args);};
    canvas.addEventListener('rnr-frame',()=>seen.drawn++);
    const guest=createStreamGuest({canvas,sendPacket:()=>seen.ack++,onError:e=>window.errors.push(e)});
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
    const packet=new Uint8Array(blob.size+2);
    packet.set([1,7]);
    packet.set(new Uint8Array(await blob.arrayBuffer()),2);
    guest.receive(packet); // Valid JPEG, unsupported 300 × 150 dimensions.
    guest.receive(Uint8Array.of(1,8,0xff,0xd8,0xff,0xc0,0,0));
    guest.receive(new Uint8Array(60*1024+1));
    guest.close();
    window.createImageBitmap=decode;
    return seen;
  });
  assert.deepEqual(rejected,{decoded:0,ack:0,drawn:0});
  assert.deepEqual([...errors,...await page.evaluate(()=>window.errors)],[]);
  console.log('PASS: invalid and oversized frames rejected before bitmap allocation.');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
  await rm(root, { recursive: true, force: true });
}
