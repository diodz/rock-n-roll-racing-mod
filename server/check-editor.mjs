// Run with the private build and a local asset library. Both HTTP servers
// use temporary loopback ports. No changes are made to the user's mod pack.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {makeServer} from './server.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const server=await makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const gamePort=server.address().port;
const helper=spawn('python',['-u','-c',`
import sys, threading, json
sys.path.insert(0,'scripts')
import assets, web
from assetlib.explorer import create
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
rom,_ = assets.validated_rom(assets.LOCAL_ROM)
launch = web.open_game
def open_test_game(port, **kwargs):
    return launch(${gamePort}, **kwargs)
with TemporaryDirectory() as tmp, patch.object(web,'open_game',open_test_game):
    with create(rom,assets.load(),0,mods=Path(tmp)) as editor:
        threading.Thread(target=editor.serve_forever,daemon=True).start()
        print(json.dumps([editor.server_port,tmp]))
        sys.stdin.readline()
        editor.shutdown()
`],{cwd:new URL('../',import.meta.url),stdio:['pipe','pipe','inherit'],windowsHide:true});
const closed=once(helper,'close');
let browser;
try {
  const lines=createInterface({input:helper.stdout});
  const first=await lines[Symbol.asyncIterator]().next();
  assert(!first.done,'Could not start the test editor. Check the imported cartridge and extracted library.');
  const [port,dir]=JSON.parse(first.value);
  const pack=()=>readFile(join(dir,'active.rnrpack'));
  browser=await chromium.launch({executablePath:process.env.RNR_TEST_CHROME});
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  const errors=[];
  ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
  // Only this disposable context sees the pack from the temporary library.
  await ctx.route('http://127.0.0.1:'+gamePort+'/local/mods',async route=>{
    assert.equal(route.request().method(),'POST');
    await route.fulfill({body:await pack(),contentType:'application/octet-stream'});
  });
  await ctx.addInitScript(()=>{
    window.Worker=class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type==='ready') window.activePack=data.packId;
        });
      }
    };
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(10000);
  const button=name=>page.getByRole('button',{name,exact:true});
  const click=name=>button(name).click();
  const set=(name,value)=>page.getByLabel(name,{exact:true}).fill(String(value));
  const active=name=>page.waitForFunction(value=>document.getElementById('active').textContent===value,name);
  const confirmed=async()=>{
    await page.click('#confirm');
    await page.locator('#dialog').waitFor({state:'hidden'});
  };
  await page.goto('http://127.0.0.1:'+port+'/');
  await page.getByRole('link',{name:'Gameplay editor'}).click();
  await active('Original settings');
  await click('Family night');
  await active('Preview · Family night');
  await click('Difficulty');
  const rivals=page.getByLabel('Computer drivers',{exact:true});
  assert.equal(await rivals.inputValue(),'0');
  await click('Discard');
  await rivals.selectOption('2');
  await click('Family night');
  await confirmed();
  await active('Preview · Family night');
  assert.equal(await rivals.inputValue(),'2');
  await click('Economy');
  assert.equal(await page.getByLabel('Starting cash').inputValue(),'50000');
  await set('Starting cash',1000);
  assert(await button('Apply changes').isDisabled());
  await click('Vehicles');
  await click('Air Blade');
  await set('Dealer price',1000);
  assert(await button('Apply changes').isEnabled());
  await click('Reset');
  await click('Economy');
  await set('Starting cash',60000);
  await click('Vehicles');
  await click('Dirt Devil');
  await set('Top speed',42);
  await set('Dealer price','');
  await click('Economy');
  assert(await button('Apply changes').isDisabled());
  await click('Vehicles');
  await set('Dealer price',16000);
  await click('Drivers');
  await click('Viper Mackay');
  await set('Acceleration',20);
  await click('Upgrades');
  await set('Engine level 1 price',12000);
  await set('Engine level 1 Top speed',5);
  assert(await button('Apply changes').isDisabled());
  await set('Engine level 1 Top speed',2);
  await click('Armor');
  await set('Armor level 0 Health',5);
  await click('Difficulty');
  await rivals.selectOption('3');
  await set('Chem VI multiplayer points',800);
  await click('New preset');
  await page.fill('#presetName','Test drive');
  await confirmed();
  const download=page.waitForEvent('download');
  await click('Export');
  const exported=await (await download).path();
  const {values}=JSON.parse(await readFile(exported,'utf8'));
  assert.equal(values['driver.7.acceleration'],20);
  assert.equal(values['prize.4'],4000);
  assert.equal(values['car.2.topSpeed'],42);
  assert.equal(values['upgrade.health.0'],5);
  assert.equal(values['price.engine.1'],12000);
  assert.equal(values.difficulty,3);
  assert.equal(values['points.multi.0'],800);
  await click('Discard');
  await active('Original settings');
  await click('Test drive');
  await active('Preview · Test drive');
  assert.equal(await rivals.inputValue(),'0');
  await click('Discard');
  await rivals.selectOption('2');
  await click('Test drive');
  await confirmed();
  assert.equal(await rivals.inputValue(),'2');
  await click('Discard');
  await page.setInputFiles('#source',exported);
  await active('Preview · Test drive');
  assert.equal(await rivals.inputValue(),'0');
  await rivals.selectOption('3');
  assert.equal(await rivals.inputValue(),'3');
  const stale=await ctx.newPage();
  await stale.goto(page.url());
  await stale.waitForSelector('.stage');
  await click('Apply changes');
  await active('Active · Test drive');
  await page.reload();
  await active('Active · Test drive');
  const buf=await pack();
  assert.equal(buf.readUInt32LE(12),5);
  assert.equal(buf.readUInt32LE(20),152);
  assert.equal(buf[24],60);
  await stale.getByRole('button',{name:'Family night',exact:true}).click();
  await stale.locator('#apply').click();
  await stale.locator('#notice.error').waitFor();
  assert.match(await stale.innerText('#notice'),/another window/);
  assert.deepEqual(await pack(),buf);
  await stale.close();
  const popup=ctx.waitForEvent('page');
  await page.click('#play');
  const game=await popup;
  await game.waitForSelector('#game:visible',{timeout:90000});
  assert.equal(game.url(),'http://127.0.0.1:'+gamePort+'/?mods=1');
  assert.equal(await game.evaluate(()=>window.activePack),createHash('sha256').update(buf).digest('hex'));
  await game.click('#garage');
  assert.match(await game.innerText('#saveInfo'),/asset pack has its own save/);
  await game.close();
  await click('Original');
  await click('Difficulty');
  assert.equal(await rivals.inputValue(),'0');
  await click('Apply changes');
  await active('Original settings');
  assert.equal((await pack()).length,12);
  await click('Delete Test drive');
  await confirmed();
  assert.equal(await button('Test drive').count(),0);
  await page.setViewportSize({width:390,height:844});
  await page.click('#toggle');
  await click('Drivers');
  await click('Shred');
  const pos=await button('Shred').boundingBox();
  assert(pos.x>0 && pos.x+pos.width<=390);
  assert.deepEqual(errors,[]);
  console.log('PASS: gameplay editor, validation, presets, stale tabs, active pack identity, save isolation, restore and mobile selection.');
} finally {
  helper.stdin.end();
  await browser?.close();
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await closed;
}
