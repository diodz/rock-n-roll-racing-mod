// Stage the Family shell first. Exercise both browser apps in a disposable
// phone-sized profile on loopback. Deliberately keep Chrome's timers active
// while simulating the tab becoming hidden so throttling can't mask a leak.
import assert from 'node:assert/strict';
import {nativeBuild as build} from '../../web/family/engine-pins.js';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {makeServer} from '../server.mjs';
import {familyEmulator} from './family-emulator.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const local=file=>readFile(new URL('../../.local/'+file,import.meta.url));
const game=await local('build/game.rnrlib');
const {site,token,emulator}=await familyEmulator(undefined,{FAMILY_AUTO_GAME:'library'},{game});
const server=await makeServer();
const errors=[];
let browser;
try{
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']});
  const page=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    if(new URL(route.request().url()).hostname==='127.0.0.1')return route.continue();
    errors.push('Unexpected external request');
    return route.abort();
  });
  await page.addInitScript(build=>{
    localStorage.setItem('family-tested',build);
    const stats=window.stats={frames:0,draws:0,last:0,polls:0,epoch:null,mask:0};
    const raf=window.requestAnimationFrame;
    window.requestAnimationFrame=fn=>raf.call(window,t=>{
      if(fn.name==='tick')stats.draws++;
      fn(t);
    });
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type!=='frame')return;
          stats.frames++;
          stats.last=data.frame;
        });
      }
      postMessage(data,...rest){
        if(data.type==='audio')stats.epoch=data.epoch;
        if(data.type==='input')stats.mask=data.masks[0];
        return super.postMessage(data,...rest);
      }
    };
    window.AudioContext=class extends AudioContext{
      constructor(...args){super(...args);window.clock=this;}
    };
    window.pad=null;
    Object.defineProperty(navigator,'getGamepads',{value:()=>{
      stats.polls++;return pad?[pad]:[];
    }});
    window.hide=hidden=>{
      Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
      document.dispatchEvent(new Event('visibilitychange'));
    };
  },build);
  const tap=selector=>page.locator(selector).tap();
  const hidden=h=>page.evaluate(v=>hide(v),h);
  const idle=async label=>{
    await page.waitForFunction(()=>window.clock?.state==='suspended');
    await page.waitForTimeout(120);
    const before=await page.evaluate(()=>({...stats,time:clock.currentTime}));
    await page.waitForTimeout(500);
    const after=await page.evaluate(()=>({...stats,time:clock.currentTime}));
    assert.deepEqual(after,before,label);
    assert.equal(before.mask,0);
    assert.equal(before.epoch,null);
    console.log('PASS',label,'zero game frames, screen callbacks, controller polls and audio-clock advance over 500 ms');
    return before;
  };
  const resumed=async(before,family=true)=>{
    await page.waitForFunction(({n,family})=>stats.frames>=n+5 && clock.state==='running' &&
      (!family || (stats.epoch!==null && stats.mask===8)),{n:before.frames,family});
    const {frames,last}=await page.evaluate(()=>stats);
    // A resumed game must continue from the same tick, never reset to title.
    assert.equal(last-before.last,frames-before.frames);
  };
  await page.goto('http://127.0.0.1:'+server.address().port);
  await page.locator('#game').waitFor();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(()=>stats.frames>=10 && window.clock?.state==='running');
  await hidden(true);
  let before=await idle('offline hidden');
  await hidden(false);
  await page.locator('#resume').waitFor();
  await idle('offline paused');
  await tap('#resume');
  await resumed(before,false);
  await page.goto(site+'/#admin='+token);
  await tap('#sound');
  await page.waitForFunction(()=>stats.frames>=10 && window.clock?.state==='suspended' && stats.epoch===null);
  const muted=await page.evaluate(()=>({time:clock.currentTime,frames:stats.frames}));
  await page.waitForFunction(n=>stats.frames>=n+12,muted.frames);
  assert.equal(await page.evaluate(()=>clock.currentTime),muted.time);
  await tap('#sound');
  await page.waitForFunction(()=>clock.state==='running' && stats.epoch!==null);
  console.log('PASS muted title keeps running with no audio clock or output route, then resumes');
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(()=>stats.mask===264);
  await hidden(true);
  before=await idle('Family title hidden');
  await page.keyboard.up('ArrowRight');
  await hidden(false);
  await resumed(before);
  await tap('#options');
  before=await idle('Family settings');
  await hidden(true);await hidden(false);
  await idle('Family settings after tab switch');
  await tap('#close');
  await resumed(before);
  const press=key=>page.keyboard.press(key,{delay:90});
  await press('g');await page.waitForTimeout(1700);await press('d');
  await page.waitForTimeout(1800);await press('ArrowDown');await page.waitForTimeout(550);await press('d');
  await page.locator('#lobby').waitFor();
  await idle('Family lobby');
  await page.evaluate(()=>{
    window.pad={mapping:'standard',index:0,id:'Test pad',connected:true,buttons:Array(17).fill(0),axes:[]};
    dispatchEvent(new Event('gamepadconnected'));
    pad.buttons[9]=1;
  });
  await page.locator('#pause').waitFor();
  await page.evaluate(()=>{window.pad=null;dispatchEvent(new Event('gamepaddisconnected'));});
  await page.waitForFunction(()=>clock.state==='running' && stats.epoch!==null);
  await hidden(true);
  await page.locator('#lobby').waitFor();
  await idle('Family room paused');
  await hidden(false);
  await page.locator('#start:enabled').waitFor();
  await idle('Family room awaiting Resume');
  await tap('#start');
  await page.locator('#pause').waitFor();
  await page.waitForFunction(()=>clock.state==='running' && stats.epoch!==null);
  await tap('#pause');await tap('#exit');
  assert.deepEqual(errors,[]);
  console.log('PASS title continuity, fresh audio, neutral input, lobby gamepad Start and explicit room Resume');
}finally{
  await browser?.close();
  server.close();
  await emulator.dispose();
}
