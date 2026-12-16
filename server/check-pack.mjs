// Use a disposable browser profile and a private loopback port. Supply a
// synthetic palette in memory without touching the owner's active pack.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import fs from 'node:fs/promises';
import {createRequire} from 'node:module';
import {mock} from 'node:test';
import {fileURLToPath} from 'node:url';
import {makeServer} from './server.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const path=fileURLToPath(new URL('../.local/mods/active.rnrpack',import.meta.url));
const bytes=Buffer.alloc(12+12+32);
bytes.write('RNRPACK1');
for(const [i,value] of [1,1,0x46,32].entries()) bytes.writeUInt32LE(value,8+4*i);
bytes.writeUInt16LE(0x7c1f,26);
const id=createHash('sha256').update(bytes).digest('hex');
for(const [method,result] of Object.entries({
  lstat:{size:bytes.length,isFile:()=>true},realpath:path,readFile:bytes
})) {
  const original=fs[method];
  mock.method(fs,method,(file,...args)=>file===path?result:original(file,...args));
}
const server=await makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({executablePath:process.env.RNR_TEST_CHROME});
  const page=await browser.newPage();
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.context().on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(path.startsWith('/local/')) requests.push(request.method()+' '+path);
  });
  await page.addInitScript(()=>{
    const WorkerClass=window.Worker;
    window.Worker=class extends WorkerClass {
      constructor(...args) {
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type==='ready') {
            window.activePack=data.packId;
            window.color=data.showroom.drivers[0].colors[1];
          }
        });
      }
    };
  });
  async function open(mods) {
    requests.length=0;
    await page.goto(url+(mods?'/?mods=1':'/'));
    await page.waitForSelector('#game:visible',{timeout:60000});
    assert.deepEqual(requests,['POST /local/engine','POST /local/'+(mods?'mods':'title'),'POST /local/loader']);
    assert.equal(await page.evaluate(()=>window.activePack),mods?id:undefined);
    if(mods) assert.deepEqual(await page.evaluate(()=>window.color),[255,0,255]);
    await page.click('#garage');
  }
  async function save() {
    await page.click('#save');
    await page.getByText('Game saved in this browser.',{exact:true}).waitFor();
  }
  async function restore() {
    await page.click('#restore');
    await page.getByText('Save loaded.',{exact:true}).waitFor();
  }
  await open(false);
  await save();
  await open(true);
  assert.equal(await page.locator('#restore').isEnabled(),false);
  await save();
  await restore();
  await open(false);
  await restore();
  assert.deepEqual(errors,[]);
  console.log('PASS: private asset pack, modded showroom and independent browser saves.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  mock.restoreAll();
}
