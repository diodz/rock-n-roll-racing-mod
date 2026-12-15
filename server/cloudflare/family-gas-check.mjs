// Run after family-stage.mjs. The local Worker, device and saved preferences
// are disposable. Observe the actual input words sent to the game worker.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {familyEmulator} from './family-emulator.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const local=file=>readFile(new URL('../../.local/'+file,import.meta.url));
const build=createHash('sha256').update(await local('family/rnr.wasm')).digest('hex');
const game=await local('build/game.rnrlib');
const {site,token,emulator}=await familyEmulator(undefined,
  {FAMILY_AUTO_GAME:'library',FAMILY_ENGINE_SHA256:build},{game});
const errors=[];
let browser;
try{
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--mute-audio']});
  const page=await browser.newPage({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    if(new URL(route.request().url()).origin===site)return route.continue();
    errors.push('Unexpected external request');
    return route.abort();
  });
  await page.addInitScript(build=>{
    localStorage.setItem('family-tested',build);
    window.inputs=[];
    window.Worker=class extends Worker {
      postMessage(data,...rest){
        if(data.type==='input')inputs.push([...data.masks]);
        return super.postMessage(data,...rest);
      }
    };
    // Chrome exposes a standard controller's left-stick click on button 10.
    // Avoid relying on physical controllers already paired to this computer.
    window.pad=null;
    Object.defineProperty(navigator,'getGamepads',{value:()=>pad?[pad]:[]});
  },build);
  await page.goto(site+'/#admin='+token);
  const options=page.locator('#options'),close=page.locator('#close'),touch=page.locator('#gasTouch');
  const p1=page.locator('#panel button.auto-gas').filter({hasText:/^P1\b/});
  async function checkSettings(on){
    await p1.waitFor();
    assert.equal(await p1.getAttribute('aria-pressed'),String(on));
    assert.equal(await p1.innerText(),'P1 · Auto gas '+(on?'on':'off'));
  }
  async function checkInput(enabled){
    // The held preference must never synthesize a menu confirm button.
    await page.waitForFunction(word=>inputs.at(-1)?.[0]===word,enabled?8:0);
    assert.deepEqual(await page.evaluate(async()=>{
      const {autoGas}=await import('/input.js');
      return [autoGas(0),autoGas(1)];
    }),[enabled,true]);
  }
  await page.locator('#sound').waitFor();
  assert.equal(page.url(),site+'/');
  await checkInput(true);
  await options.tap();
  await checkSettings(true);
  await p1.tap();
  await checkSettings(false);
  await close.tap();
  await checkInput(false);

  await page.reload();
  await page.locator('#sound').waitFor();
  await checkInput(false);
  await options.tap();
  await checkSettings(false);
  await close.tap();
  await touch.tap();
  await checkInput(true);
  await page.setViewportSize({width:844,height:390});
  await touch.tap();
  await checkInput(false);
  console.log('PASS default, saved per-seat setting and portrait/landscape touch toggles');

  await page.evaluate(()=>{
    window.pad={mapping:'standard',index:0,id:'Test pad',connected:true,buttons:Array(17).fill(0),axes:[]};
  });
  await touch.waitFor({state:'hidden'});
  const before=await page.evaluate(()=>{pad.buttons[10]=1;return inputs.length;});
  await checkInput(true);
  // Keep L3 down across multiple input polls. A held stick toggles only once.
  await page.evaluate(async()=>{
    for(let i=0;i<8;i++)await new Promise(requestAnimationFrame);
    pad.buttons[10]=0;
  });
  assert.deepEqual(await page.evaluate(n=>inputs.slice(n).map(m=>m[0]),before),[8]);
  await page.evaluate(()=>{window.pad=null;});
  await touch.waitFor();
  await page.setViewportSize({width:390,height:844});
  await options.tap();
  await checkSettings(true);
  await close.tap();
  await checkInput(true);
  console.log('PASS simulated L3 edge and automatic overlay hiding and recovery');

  // Preference bits must still allow the worker to detect neutral input
  // after loading. Navigate through the native title and count menus.
  const tap=key=>page.keyboard.press(key,{delay:90});
  await tap('g');await page.waitForTimeout(1700);await tap('d');
  await page.waitForTimeout(1800);await tap('ArrowDown');await page.waitForTimeout(550);await tap('d');
  await page.locator('#lobby').waitFor();
  assert.equal(await page.locator('.seat').count(),2);
  assert.ok(await page.evaluate(()=>inputs.some(m=>m[0]===(32768|8))));
  await page.locator('#exit').tap();
  assert.deepEqual(errors,[]);
  console.log('PASS real game inputs reach player setup with auto gas enabled');
}finally{
  await browser?.close();
  await emulator.dispose();
}
