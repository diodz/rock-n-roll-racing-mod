// Exercise the built game on a random loopback port, with cartridge access
// disabled for this process. No tunnel, live game or user profile is used.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {mock} from 'node:test';
import {makeServer} from './server.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const forbidden=[], modules=[], titles=[];
function checkRequest(method,url) {
  const path=decodeURIComponent(new URL(url,'http://127.0.0.1').pathname);
  if(/\.(sfc|smc|rnrlib)$/i.test(path) || path==='/local/cartridge' ||
     method==='GET' && /\.wasm$/i.test(path)) forbidden.push(method+' '+path);
}
// Make even a silent fallback to the original ROM fail this check. Avoid
// renaming or deleting the owner's import to simulate an absent file.
for(const method of ['access','lstat','stat','realpath','open','readFile']) {
  const original=fs[method];
  mock.method(fs,method,async (file,...args)=>{
    const path=file instanceof URL?file.pathname:String(file);
    if(/\.(sfc|smc|rnrlib)$/i.test(path)) {
      forbidden.push('fs.'+method);
      throw Object.assign(Error('Cartridge access is disabled.'),{code:'ENOENT'});
    }
    return original(file,...args);
  });
}
const service=await makeServer();
service.on('request',req=>checkRequest(req.method,req.url));
service.listen(0,'127.0.0.1');
await once(service,'listening');
const url='http://127.0.0.1:'+service.address().port;
const errors=[];
let browser, starts=0;
try {
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL || undefined,executablePath:process.env.RNR_TEST_CHROME,
    args:['--autoplay-policy=user-gesture-required']});
  const host=await browser.newPage({serviceWorkers:'block'});
  host.setDefaultTimeout(8000);
  host.on('pageerror',e=>errors.push(e.message));
  // Cover the worker's own requests as well as those from the document.
  host.context().on('request',req=>checkRequest(req.method(),req.url()));
  host.context().on('response',res=>{
    const path=new URL(res.url()).pathname;
    if(path==='/local/engine' || path==='/local/title') {
      const records=path==='/local/engine'?modules:titles;
      records.push({method:res.request().method(),status:res.status(),mime:res.headers()['content-type']});
    }
  });
  // Enable the Online selector on the test port only. Server startup cannot
  // succeed on this port even if the simulated failure handler is removed.
  await host.route('**/players.js',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,body:(await response.text()).replace('http://127.0.0.1:8080',url)});
  });
  await host.route('**/online/start',route=>{
    assert.equal(route.request().method(),'POST');
    assert.equal(route.request().headers()['x-rnr-command'],'start');
    ++starts;
    return route.fulfill({status:503,json:{error:'Offline test.'}});
  });
  await host.addInitScript(()=>{
    window.pad={index:3,id:'Test pad',mapping:'standard',connected:true,axes:[0,0],
      buttons:Array.from({length:17},()=>({pressed:false}))};
    Object.defineProperty(navigator,'getGamepads',{value:()=>{
      window.sampled=window.pad.buttons.map(b=>b.pressed);
      return [window.pad];
    }});
    const Audio=window.AudioContext;
    window.AudioContext=class extends Audio {
      constructor(...args) {super(...args);window.sound=this;}
    };
    const Base=window.Worker;
    window.Worker=class extends Base {
      constructor(...args) {
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type==='frame') {
            if(window.firstFrame===undefined) {
              window.firstFrame=data.frame;
              window.introAudio=data.audio.byteLength;
              // Match the BGRA title digest from the native replay test.
              const pixels=new Uint8Array(data.pixels);
              let hash=2166136261;
              for(let i=0;i<pixels.length;i+=4) {
                for(const channel of [2,1,0,3]) hash=Math.imul(hash^pixels[i+channel],16777619);
              }
              window.titleDigest=hash>>>0;
            }
            if(!window.hasAudio && window.sound?.state==='running' &&
               new Int16Array(data.audio).some(sample=>sample!==0)) window.hasAudio=true;
            window.frame=data.frame;
          }
          if(data.type==='saved') window.savedFrame=window.frame;
          if(data.type==='restored') window.restoredFrame=window.frame;
          if(data.type==='solo') window.solo=true;
          if(data.type==='error') throw Error(data.message);
        });
      }
    };
  });
  // One failed module request must be recoverable by using Retry.
  await host.route('**/local/engine',route=>{
    assert.equal(route.request().method(),'POST');
    return route.fulfill({status:503,json:{error:'Engine temporarily unavailable.'}});
  },{times:1});
  await host.goto(url+'/?track=37');
  await host.waitForSelector('#retry:visible');
  assert.equal(modules.length,1);
  assert.equal(modules.shift().status,503);
  assert.equal(await host.locator('#join,#host,#online,#leave,#joinDialog,#file,#load,input[type=file]').count(),0);
  const boot=async number=>{
    await host.waitForSelector('#game:visible',{timeout:30000});
    await host.waitForFunction(()=>window.frame>1045);
    assert.equal(await host.evaluate(()=>window.firstFrame),1045);
    assert.equal(await host.evaluate(()=>window.titleDigest),0xbc863448);
    assert.equal(await host.evaluate(()=>window.introAudio),0);
    assert.equal(modules.length,number);
    assert.deepEqual(modules.at(-1),{method:'POST',status:200,mime:'application/wasm'});
    assert.ok(titles.length>=number && titles.every(t=>t.method==='POST' && [200,204].includes(t.status)));
    assert.deepEqual(forbidden,[]);
    assert.equal(await host.locator('#startup:visible').count(),0);
    assert.equal(starts,0);
  };
  await host.click('#retry');
  await boot(1);
  await host.reload();
  await boot(2);
  const waitFrames=async count=>{
    const target=await host.evaluate(n=>window.frame+n,count);
    await host.waitForFunction(f=>window.frame>=f,target);
  };
  const restore=async()=>{
    await host.click('#garage');
    await host.click('#restore');
    await host.getByText('Save loaded.',{exact:true}).waitFor();
    assert.ok(await host.evaluate(()=>window.savedFrame>1045 && window.restoredFrame===window.savedFrame));
    assert.equal(await host.inputValue('#track'),'37');
    assert.ok(await host.locator('.course-preview').isVisible());
    await host.click('#settings form button:last-child');
    await waitFrames(10);
  };
  const press=async key=>{
    await host.keyboard.press(key,{delay:50});
    await host.waitForTimeout(100);
  };
  const pad=async (n,hold=80)=>{
    await host.evaluate(n=>window.pad.buttons[n].pressed=true,n);
    await host.waitForFunction(n=>window.sampled?.[n]===true,n);
    await host.waitForTimeout(hold);
    await host.evaluate(n=>window.pad.buttons[n].pressed=false,n);
    // The next key is distinct from a simultaneous pad + keyboard chord.
    // Chrome can skip gamepad polls during a fullscreen or dialog transition.
    await host.waitForFunction(n=>window.sampled?.[n]===false,n);
  };
  const setup=async n=>{
    await host.waitForSelector('#drivers[open]');
    assert.equal(await host.locator('#seatList .seat').count(),n);
    assert.equal(await host.locator('.modes button[aria-pressed="true"]').count(),n);
    assert.equal(await host.locator('#setupDone').isEnabled(),true);
  };
  await press('g');
  await host.waitForFunction(()=>window.sound?.state==='running' && window.hasAudio);
  await waitFrames(145);
  await host.click('#garage');
  assert.equal(await host.inputValue('#track'),'37');
  assert.ok(await host.getByRole('img',{name:/Switchback 37/}).isVisible());
  await host.click('#save');
  await host.getByText('Game saved in this browser.',{exact:true}).waitFor();
  await host.selectOption('#track','0');
  assert.ok(await host.locator('.course-preview').isHidden());
  await host.click('#settings form button:last-child');
  await waitFrames(10);
  await press('d');
  await waitFrames(64);
  await press('ArrowDown');
  await pad(0,340);
  await setup(2);
  await pad(1);
  await host.waitForSelector('#drivers',{state:'hidden'});
  await press('ArrowDown');
  await press('d');
  await setup(3);
  await press('f');
  await host.waitForSelector('#drivers',{state:'hidden'});
  await host.click('#full');
  await host.waitForFunction(()=>!!document.fullscreenElement);
  await press('ArrowDown');
  await press('d');
  await setup(4);
  await pad(13);
  await pad(13);
  assert.equal(await host.evaluate(()=>document.activeElement.id),'online2');
  assert.equal(starts,0);
  await pad(0);
  await host.waitForSelector('#retry2');
  assert.equal(starts,1);
  assert.equal(await host.locator('#setupDone').isDisabled(),true);
  await host.click('#retry2');
  await host.waitForSelector('#retry2');
  assert.equal(starts,2);
  await host.click('#local2');
  await setup(4);
  await host.evaluate(()=>document.exitFullscreen());
  await host.setViewportSize({width:360,height:640});
  assert(await host.evaluate(()=>{
    const panel=document.querySelector('#drivers');
    return panel.scrollWidth<=panel.clientWidth;
  }));
  await pad(9,300);
  await host.waitForSelector('#players:visible');
  await host.click('#players');
  await setup(4);
  assert.equal(await host.locator('#setupBack').isVisible(),false);
  await host.click('#setupDone');
  await restore();
  await press('d');
  await waitFrames(64);
  await press('d');
  await host.waitForFunction(()=>window.solo);
  assert.equal(await host.locator('#drivers[open],#players:visible').count(),0);
  assert.deepEqual(forbidden,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: embedded WASM, no cartridge access, native title, failed module retry, reload, keyboard audio, solo, 2–4 players, Back, gamepad, fullscreen, offline retry, local fallback and Switchback 37 restore.');
} finally {
  await browser?.close();
  service.closeAllConnections();
  await new Promise(resolve=>service.close(resolve));
  mock.restoreAll();
}
