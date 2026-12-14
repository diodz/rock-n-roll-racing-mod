// Smoke-test the staged website, private cartridge-free engine and Worker
// together on loopback. No cartridge, saves, cloud account or network ICE.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {familyEmulator} from './family-emulator.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const {site,token,emulator}=await familyEmulator();
let browser;
try {
  browser = await chromium.launch(process.env.CHROME_CHANNEL ? {channel:process.env.CHROME_CHANNEL} : {});
  const errors = [];
  async function tab(path) {
    const page = await browser.newPage();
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
  const sibling = await tab(link.slice(site.length));
  assert.equal(await sibling.locator('#devices').isVisible(),false);
  assert.equal(await sibling.locator('#select').isVisible(),true);
  const result = await sibling.evaluate(async () => {
    const wasmBinary = await (await fetch('/family/build/rnr.wasm')).arrayBuffer();
    const {default:load} = await import('/family/build/rnr.js');
    const module = await load({wasmBinary:new Uint8Array(wasmBinary)});
    return typeof module._rnr_boot_from_bytes;
  });
  assert.equal(result,'function');
  await sibling.reload();
  await sibling.locator('#select').waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS staged public allowlist, visitor, admin, device approval, reload and private engine startup');
} finally {
  await browser?.close();
  await emulator.dispose();
}
