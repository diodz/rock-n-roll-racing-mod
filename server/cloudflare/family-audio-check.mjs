// Run after family-stage.mjs with the local Family engine and library.
// Exercise the site's actual graph in a fresh Chrome profile on loopback.
import assert from 'node:assert/strict';
import {nativeBuild as build} from '../../web/family/engine-pins.js';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {familyEmulator} from './family-emulator.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const local=file=>readFile(new URL('../../.local/'+file,import.meta.url));
const game=await local('build/game.rnrlib');
const {site,token,emulator}=await familyEmulator(undefined,{FAMILY_AUTO_GAME:'library'},{game});
const errors=[];
let browser;
try{
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']});
  const page=await browser.newPage();
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    if(new URL(route.request().url()).origin===site)return route.continue();
    errors.push('Unexpected external request');
    return route.abort();
  });
  await page.addInitScript(build=>{
    localStorage.setItem('family-tested',build);
    const probe=window.probe={routes:[],fallback:false,failed:0,plain:0,tagged:0,embedded:0};
    window.Worker=class extends Worker {
      constructor(...args){
        super(...args);
        probe.starve=()=>this.postMessage({type:'audio',epoch:null});
        this.addEventListener('message',({data})=>{
          if(data.type==='frame' && data.audio?.byteLength)probe.embedded++;
          if(data.type==='sound'){
            if(data.packet?.audio?.byteLength)probe.tagged++;
            if(data.packet instanceof ArrayBuffer)probe.plain++;
          }
        });
      }
      postMessage(data,...rest){
        if(data.type==='audio')probe.routes.push({epoch:data.epoch,direct:!!data.source});
        return super.postMessage(data,...rest);
      }
    };
    window.AudioWorkletNode=class extends AudioWorkletNode {
      constructor(ctx,name,options){
        super(ctx,name,options);
        if(name!=='race-audio')return;
        // Tap both channels before the app's mute control. Keep the processor,
        // samples, resampling clock and message transfers entirely real.
        const split=ctx.createChannelSplitter(2);
        this.connect(split);
        const taps=[0,1].map(channel=>{
          const tap=ctx.createAnalyser();
          tap.fftSize=1024;
          split.connect(tap,channel);
          return tap;
        });
        const samples=new Float32Array(1024);
        probe.peaks=()=>taps.map(tap=>{
          tap.getFloatTimeDomainData(samples);
          return samples.reduce((max,v)=>Math.max(max,Math.abs(v)),0);
        });
        const send=this.port.postMessage.bind(this.port);
        this.port.postMessage=(packet,...rest)=>{
          if(packet?.source && probe.fallback){
            probe.failed++;
            throw new DOMException('Port transfer unavailable','DataCloneError');
          }
          return send(packet,...rest);
        };
        this.onprocessorerror=()=>probe.processorError=true;
      }
    };
  },build);
  await page.goto(site+'/#admin='+token);
  await page.locator('#sound').waitFor();
  await page.keyboard.press('ArrowRight');
  assert.equal(page.url(),site+'/');
  // Stop the source while leaving the worklet running. A normal pause
  // explicitly clears it and should never appear as a dropout.
  await page.waitForFunction(()=>probe.routes.at(-1)?.direct && probe.peaks?.().every(x=>x>.001));
  await page.evaluate(()=>probe.starve());
  await page.waitForTimeout(350);
  await page.locator('#network').click();
  await page.locator('#stats').getByText(/[1-9]\d* audio gaps/).waitFor();
  await page.locator('#close').click();
  await page.waitForFunction(()=>probe.peaks().every(x=>x>.001));
  console.log('PASS solo PCM starvation registered before pause and audio recovered');
  const tap=key=>page.keyboard.press(key,{delay:90});
  await tap('g');await page.waitForTimeout(1700);await tap('d');
  await page.waitForTimeout(1800);await tap('ArrowDown');await page.waitForTimeout(550);await tap('d');
  await page.locator('#lobby').waitFor();
  assert.equal(await page.locator('.seat').count(),2);

  let epoch=0;
  for(const fallback of [false,true,false]){
    const before=await page.evaluate(fallback=>{
      probe.fallback=fallback;
      return {tagged:probe.tagged,failed:probe.failed};
    },fallback);
    await page.locator('#start:enabled').click();
    await page.locator('#pause').waitFor();
    const peak=await page.waitForFunction(()=>{
      const values=probe.peaks();
      return values.every(x=>x>.001) && values;
    });
    const {routes,failed,tagged,plain,embedded,processorError}=await page.evaluate(()=>({...probe,peaks:undefined}));
    const route=routes.at(-1);
    assert.ok(route.epoch>epoch);
    epoch=route.epoch;
    assert.equal(route.direct,!fallback);
    assert.equal(failed-before.failed,fallback?1:0);
    assert.equal(tagged>before.tagged,fallback);
    assert.equal(embedded,0);
    assert.equal(plain,0);
    assert.ok(!processorError);
    console.log('PASS',fallback?'forwarded':'direct','epoch',epoch,'stereo peaks',await peak.jsonValue());
    await page.locator('#pause').click();
    await page.locator('#lobby').waitFor();
    await page.waitForFunction(()=>probe.routes.at(-1).epoch===null && probe.peaks().every(x=>x===0));
  }
  await page.locator('#exit').click();
  assert.deepEqual(errors,[]);
  console.log('PASS paused audio clears and resumed audio uses a fresh route');
}finally{
  await browser?.close();
  await emulator.dispose();
}
