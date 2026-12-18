// Smoke-test the staged website, private cartridge-free engine and Worker
// together on loopback. No cartridge, saves, cloud account or network ICE.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {familyEmulator} from './family-emulator.mjs';
import {libraryKey,librarySize} from '../family/assets.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const {site,token,emulator}=await familyEmulator();
let browser;
try {
  browser = await chromium.launch(process.env.CHROME_CHANNEL ? {channel:process.env.CHROME_CHANNEL} : {});
  const errors = [];
  async function tab(path,options) {
    const page = await browser.newPage(options);
    page.setDefaultTimeout(7000);
    page.on('pageerror', e=>errors.push(e.message));
    page.on('response', response=>{
      if (response.status() >= 400) errors.push(response.status() + ' ' + new URL(response.url()).pathname);
    });
    await page.goto(site + path);
    await page.waitForFunction(()=>document.getElementById('title').textContent !== 'Connecting…');
    assert.equal(page.url(),site+'/');
    return page;
  }
  const visitor = await tab('/');
  assert.equal(await visitor.locator('#title').textContent(),'Invitation required');
  const host = await tab('/#admin=' + token);
  await host.locator('#devices').click();
  await host.getByRole('button',{name:'Create approval link'}).click();
  const link = await host.getByLabel('Private invitation').inputValue();
  assert.ok(link.startsWith(site + '/#device='));
  await host.locator('#close').click();
  await host.locator('#devices').click();
  await host.locator('.device-list').getByText(/This browser/).waitFor();
  const sibling = await tab(link.slice(site.length),{userAgent:'Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile',
    viewport:{width:390,height:844},hasTouch:true});
  assert.equal(await sibling.locator('#devices').isVisible(),false);
  assert.equal(await sibling.locator('#select').isVisible(),true);
  await sibling.locator('#options').click();
  const code=(await sibling.getByText(/^Device code/).innerText()).split(' · ')[1];
  assert.match(code,/^[\w-]{6}$/);
  await sibling.locator('#close').click();
  const row=host.locator('.device-list .row').filter({hasText:code});
  await row.getByText('Android · Online').waitFor();
  const result = await sibling.evaluate(async () => {
    const wasmBinary = await (await fetch('/family/build/rnr.wasm')).arrayBuffer();
    const {default:load} = await import('/family/build/rnr.js');
    const module = await load({wasmBinary:new Uint8Array(wasmBinary)});
    return typeof module._rnr_boot_from_bytes;
  });
  assert.equal(result,'function');
  await sibling.reload();
  await sibling.locator('#select').waitFor();
  // A damaged local record must not strand a manual-only device on Retry.
  await sibling.evaluate(()=>new Promise((resolve,reject)=>{
    const req=indexedDB.open('rnr-family',1);
    req.onsuccess=()=>{
      const db=req.result,tx=db.transaction('game','readwrite');
      tx.objectStore('game').put(new Uint8Array(11),'usa');
      tx.oncomplete=()=>{db.close();resolve();};
      tx.onabort=()=>reject(tx.error);
    };
    req.onerror=()=>reject(req.error);
  }));
  await sibling.reload();
  await sibling.locator('#select').waitFor();
  assert.match(await sibling.locator('#title').textContent(),/read the saved game files/);
  const disabled=await sibling.evaluate(async()=> (await fetch('/family/game')).status);
  assert.equal(disabled,404);
  assert.deepEqual(errors.splice(0),['404 /family/game']);
  await sibling.close();
  await row.getByText('Offline',{exact:true}).waitFor();

  // Even a full-sized corrupt file must not enter IndexedDB. Retry in the
  // same live session, without having to re-use a one-time invitation.
  const auto=await familyEmulator(undefined,{FAMILY_AUTO_GAME:'library'},{game:new Uint8Array(librarySize)});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    const results=[];
    page.on('response',r=>{if(r.url()===auto.site+'/family/game')results.push(r.status());});
    await page.goto(auto.site+'/#admin='+auto.token);
    const retry=page.getByRole('button',{name:'Try again'});
    await retry.waitFor();
    assert.equal(await page.locator('#select').isVisible(),true);
    assert.ok(await page.evaluate(async()=> (await (await import('/family/storage.js')).readGame())===null));
    const bucket=await auto.emulator.getR2Bucket('FAMILY_BUILD');
    await bucket.delete(libraryKey);
    await Promise.all([page.waitForResponse(auto.site+'/family/game'),retry.click()]);
    await retry.waitFor();
    assert.deepEqual(results,[200,404]);
    await page.close();
  }finally{await auto.emulator.dispose();}
  assert.deepEqual(errors,[]);
  console.log('PASS staged public allowlist, device approval, reload, private engine, corrupt or missing game recovery');
} finally {
  await browser?.close();
  await emulator.dispose();
}
