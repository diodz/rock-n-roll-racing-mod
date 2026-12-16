// Requires the optional private recovery build. Use a fresh browser profile
// and synthetic saves on an ephemeral port. Never touch a player's browser.
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {makeServer} from './server.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const bytes=await readFile(new URL('../.cache/title.scsnap',import.meta.url));
const service=await makeServer();
const loads=[];
service.on('request',req=>{
  if(req.url.startsWith('/local/recovery'))loads.push(req.method+' '+req.url);
});
service.listen(0,'127.0.0.1');
await once(service,'listening');
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.RNR_TEST_CHROME});
  const page=await browser.newPage({serviceWorkers:'block'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',d=>d.accept());
  const text=async s=>page.getByText(s,{exact:true}).waitFor();
  const run=async action=>page.evaluate(async ({action,encoded})=>{
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('rnr-snes',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('slots');
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>resolve(req.result);
    });
    const tx=db.transaction('slots','readwrite'),slots=tx.objectStore('slots');
    if(encoded) {
      const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));
      if(action==='bad')bytes.fill(255);
      slots.put({bytes,seats:2,speed:75,circuit:2,choice:0},'v1');
    }
    const reads=['v1','native15:v1','recovery15:v1'].map(key=>slots.get(key));
    await new Promise((resolve,reject)=>{tx.oncomplete=resolve;tx.onabort=()=>reject(tx.error);});
    db.close();
    return Promise.all(reads.map(async req=>{
      if(!req.result)return null;
      const digest=await crypto.subtle.digest('SHA-256',req.result.bytes);
      return [req.result.engine,Array.from(new Uint8Array(digest))];
    }));
  },{action,encoded:action?bytes.toString('base64'):null});
  const open=async()=>{
    await page.goto('http://127.0.0.1:'+service.address().port+'/');
    await page.click('#garage');
  };
  await open();
  await page.click('#save');
  await text('Game saved in this browser.');
  assert.ok(await page.locator('#recover').isHidden());
  await run('bad');
  await open();
  await page.waitForSelector('#recover:visible');
  assert.deepEqual(loads,[],'Recovery build fetched without a request');
  await page.click('#recover');
  await page.locator('#saveInfo').filter({hasText:/Invalid legacy save/}).waitFor();
  assert.deepEqual(loads,['POST /local/recovery','POST /local/recovery-loader']);
  await page.click('#restore');
  await text('Save loaded.');
  const [original,native]=await run('good');
  assert.equal(native[0],'native15');
  await page.click('#recover');
  await text('Older save loaded. Restart to return to the current game.');
  assert.equal(await page.inputValue('#speed'),'75');
  await page.selectOption('#speed','110');
  await page.click('#save');
  await text('Saved separately from the original quicksave.');
  const [old,now,continued]=await run();
  assert.deepEqual([old,now],[original,native]);
  assert.ok(continued);
  assert.notDeepEqual(continued,original);
  loads.length=0;
  await Promise.all([page.waitForEvent('load'),page.click('#reset')]);
  await page.click('#garage');
  await page.click('#restore');
  await text('Save loaded.');
  assert.deepEqual(loads,[]);
  assert.equal(await page.inputValue('#speed'),'100');
  await page.click('#recover');
  await text('Older save loaded. Restart to return to the current game.');
  assert.equal(await page.inputValue('#speed'),'110');
  assert.deepEqual(errors,[]);
  console.log('PASS laptop recovery on demand, non-destructive rejection, continuation, native restart and save isolation');
} finally {
  await browser?.close();
  service.closeAllConnections();
  await new Promise(resolve=>service.close(resolve));
}
