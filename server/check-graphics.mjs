// Exercise the real private graphics endpoints and a disposable host browser.
// Run from a checkout with the local build, imported ROM and asset library.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {makeServer} from './server.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const helper=spawn('python',['-B','-u','-c',`
import json, sys, threading
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
sys.path.insert(0,'scripts')
import assets, web
from assetlib.explorer import create
rom,_ = assets.validated_rom(assets.LOCAL_ROM)
launch = web.open_game
def open_test_game(port, **kwargs):
    return launch(game_port, **kwargs)
with TemporaryDirectory() as tmp, patch.object(web,'open_game',open_test_game):
    with create(rom,assets.load(),0,mods=Path(tmp)/'mods',graphics_root=Path(tmp)/'graphics') as editor:
        print(json.dumps([editor.server_port,tmp]))
        game_port = int(sys.stdin.readline())
        threading.Thread(target=editor.serve_forever,daemon=True).start()
        sys.stdin.readline()
        editor.shutdown()
`],{cwd:new URL('../',import.meta.url),stdio:['pipe','pipe','inherit'],windowsHide:true});
const closed=once(helper,'close');
let server,browser;
try {
  const lines=createInterface({input:helper.stdout});
  const first=await lines[Symbol.asyncIterator]().next();
  assert(!first.done,'Check the extracted library and the imported cartridge.');
  const [port,dir]=JSON.parse(first.value);
  server=await makeServer({graphicsRoot:join(dir,'graphics')});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const gamePort=server.address().port;
  helper.stdin.write(gamePort+'\n');
  const host='http://127.0.0.1:'+gamePort;
  const editor='http://127.0.0.1:'+port;
  const load=async (suffix='',status=200)=>{
    const res=await fetch(host+'/local/graphics'+suffix,{method:'POST',headers:{
      Origin:host,'X-Rnr-Command':'load','Sec-Fetch-Site':'same-origin'
    }});
    assert.equal(res.status,status,suffix);
    return Buffer.from(await res.arrayBuffer());
  };
  const manifest=async()=>JSON.parse(await load());
  const key='frame-096';
  const png=async (id,mode)=>{
    const res=await fetch(editor+'/graphics/'+id+'/'+mode);
    assert.equal(res.status,200,id+' '+mode);
    return Buffer.from(await res.arrayBuffer());
  };
  const catalog=async()=>(await fetch(editor+'/graphics/catalog')).json();
  const initial=await catalog();
  assert.deepEqual(initial.entries,{});
  assert.equal(initial.items.filter(item=>item.id.startsWith('frame-')).length,230);
  assert.equal(initial.items.filter(item=>item.category==='characters').length,15);
  assert.equal(initial.items.filter(item=>item.category==='decals').length,60);
  const template=await png(key,'template'),mask=await png(key,'paint');
  await load('',204);
  async function edit(op,id,data) {
    const {token,revision}=await catalog();
    const response=await fetch(editor+'/graphics/'+op+'/'+id,{method:'POST',body:data,headers:{
      Origin:editor,'X-Asset-Token':token,'X-Graphics-Revision':revision
    }});
    const result=await response.json();
    assert.equal(response.status,200,result.error);
    return result;
  }
  const samples=['hero-0','car-0','scene-7b','part-25','terrain-0-1','terrain-5-1023'];
  for(const id of samples) {
    const result=await edit('replace',id,await png(id,'template'));
    const active=await manifest();
    assert.equal(active.revision,result.revision);
    const e=active.entries[id];
    assert.equal(e.original,hash(await png(id,'original')));
    for(const scale of [1,2,4,6]) {
      const digest=scale===1?e.original:e.images[scale];
      const image=await load('/'+digest);
      assert.equal(hash(image),digest);
      assert.equal(image.readUInt32BE(16),scale*e.width);
      assert.equal(image.readUInt32BE(20),scale*e.height);
    }
  }
  const portrait=(await manifest()).entries['hero-0'].original;
  await edit('restore','hero-0');
  await load('/'+portrait,404);
  await edit('undo','hero-0');
  assert.equal(hash(await load('/'+portrait)),portrait);
  console.log('PASS: isolated graphics manifest, references, scale hashes, backup isolation and undo.');
  if(!process.argv.includes('--api-only')) {
    const {chromium}=createRequire(import.meta.url)('playwright');
    browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
    const ctx=await browser.newContext({viewport:{width:1440,height:900}});
    const errors=[],requests=[];
    ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));
    ctx.on('response',r=>{
      if(r.url().startsWith(host+'/local/graphics'))requests.push([r.request().method(),r.status(),r.url()]);
    });
    // All graphics use the production server. Only the separate gameplay
    // pack is intercepted so the user's own enabled mods remain private.
    await ctx.route(host+'/local/mods',async route=>route.fulfill({
      body:await readFile(join(dir,'mods','active.rnrpack')),contentType:'application/octet-stream'
    }));
    const page=await ctx.newPage();
    page.setDefaultTimeout(12000);
    await page.goto(editor+'/graphics');
    await page.waitForSelector('#work:visible');
    await page.click('#study');
    await page.getByText('Hand-drawn study',{exact:true}).waitFor();
    assert(await page.locator('#editPixels').isDisabled());
    assert.match(await page.locator('#export').getAttribute('href'),/^data:image\/png/);
    await page.click('#study');
    const upload=(selector,buffer)=>page.setInputFiles(selector,{name:'test.png',mimeType:'image/png',buffer});
    const action=async (op,change,id=key)=>{
      const pending=page.waitForResponse(editor+'/graphics/'+op+'/'+id);
      await change();
      const response=await pending;
      const result=await response.json();
      assert.equal(response.status(),200,result.error);
      return result.entries[id];
    };
    const master=await action('replace',()=>upload('#masterFile',template));
    assert.equal(master.reviewed,false);
    const painted=await action('mask',()=>upload('#maskFile',mask));
    assert(painted.masks[6]);
    const reviewed=await action('review',()=>page.click('#review'));
    assert.equal(reviewed.reviewed,true);
    await page.reload();
    await page.getByText('Reopen draft',{exact:true}).waitFor();
    const download=page.waitForEvent('download');
    await page.click('#export');
    assert.equal(hash(await readFile(await (await download).path())),reviewed.images[6]);
    await action('restore',async()=>{
      await page.click('#restore');
      await page.click('#confirm');
    });
    assert.equal((await manifest()).entries[key],undefined);
    const restored=await action('undo',()=>page.click('#undo'));
    assert.deepEqual(restored,reviewed);
    console.log('PASS: private graphics editor, import, mask, review, export, restore and undo.');
    const canvas=page.locator('#paintCanvas');
    const pixel=()=>canvas.evaluate(c=>Array.from(c.getContext('2d').getImageData(c.width/2,c.height/2,1,1).data));
    const frame=()=>canvas.evaluate(c=>c.toDataURL());
    const stroke=async()=>{
      const {x,y,width,height}=await canvas.boundingBox();
      await page.mouse.move(x+width*.4,y+height*.5+1);
      await page.mouse.down();
      await page.mouse.move(x+width*.6,y+height*.5+1,{steps:3});
      await page.mouse.up();
    };
    await page.click('#editPixels');
    await canvas.waitFor();
    const originalFrame=await frame();
    assert(await page.isDisabled('#paintSave'));
    await page.fill('#paintColor','#0ebcc9');
    await stroke();
    assert.deepEqual(await pixel(),[14,188,201,255]);
    await page.click('#paintUndo');
    assert.equal(await frame(),originalFrame);
    await page.click('#paintRedo');
    assert.deepEqual(await pixel(),[14,188,201,255]);
    await page.fill('#paintColor','#ffffff');
    await page.click('#paintPick');
    const sample=await canvas.boundingBox();
    await page.mouse.click(sample.x+sample.width*.5+1,sample.y+sample.height*.5+1);
    assert.equal(await page.inputValue('#paintColor'),'#0ebcc9');
    await page.click('#paintErase');
    await stroke();
    assert.equal((await pixel())[3],0);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await pixel(),[14,188,201,255]);
    const fitted=await canvas.boundingBox();
    await page.click('#paintIn');
    const zoomed=await canvas.boundingBox();
    assert(zoomed.width>fitted.width);
    await page.click('#paintPan');
    await stroke();
    assert((await canvas.boundingBox()).x>zoomed.x);
    await page.click('#paintFit');
    assert.deepEqual(await canvas.boundingBox(),fitted);
    await page.keyboard.press('Escape');
    assert(await page.isVisible('#paintArt'));
    await page.click('#paintCancel');
    await canvas.waitFor({state:'detached'});
    assert.deepEqual((await manifest()).entries[key],reviewed);
    await page.click('#editPixels');
    await canvas.waitFor();
    assert.equal(await frame(),originalFrame);
    await stroke();
    const draft=await action('paint',()=>page.click('#paintSave'));
    await canvas.waitFor({state:'detached'});
    assert.equal(draft.reviewed,false);
    assert.deepEqual(draft.masks,reviewed.masks);
    assert.notEqual(draft.images[6],reviewed.images[6]);
    await page.click('#editMask');
    await canvas.waitFor();
    const center=await pixel();
    if(center[3])await page.click('#paintErase');
    await stroke();
    const repainted=await action('mask',()=>page.click('#paintSave'));
    await canvas.waitFor({state:'detached'});
    assert.notEqual(repainted.masks[6],draft.masks[6]);
    assert.deepEqual(repainted.images,draft.images);
    console.log('PASS: 6× pixel and mask painting, stroke undo/redo, pan, zoom, discard and draft save.');
    await page.getByRole('button',{name:'Terrain',exact:true}).click();
    await page.waitForSelector('#map[data-track="track-01"]:visible');
    assert.equal(await page.locator('#track option').count(),36);
    for(let i=2;i<=36;i++){
      const id='track-'+String(i).padStart(2,'0');
      await page.selectOption('#track',id);
      await page.waitForSelector('#map[data-track="'+id+'"]:visible');
    }
    await page.click('#map');
    await page.waitForSelector('#seams:visible');
    assert.match(await page.locator('#identity').innerText(),/Inferno/);
    assert.match(await page.locator('#export').getAttribute('data-asset'),/^terrain-5-\d+$/);
    // A built-in landmark is exported as a composed PNG. The seam grid
    // repeats the tile visually, but the export and paint source stay 48×48.
    await page.fill('#find','terrain-5-681');
    const link=page.locator('#export[data-asset="terrain-5-681"][href^="data:image/png"]');
    await link.waitFor();
    const tile=await link.getAttribute('data-asset');
    const png=await link.getAttribute('href');
    assert.equal(png,await page.locator('#after').evaluate(c=>c.toDataURL()));
    await page.click('#repeat');
    await page.waitForSelector('#after[width="144"]');
    assert.equal(await link.getAttribute('href'),png);
    await page.click('#editPixels');
    await canvas.waitFor();
    assert.equal(await frame(),png);
    await page.keyboard.press('Escape');
    await canvas.waitFor({state:'detached'});
    assert(await page.evaluate(async()=>{
      const {landmarkArt}=await import('/landmark-art.js');
      const {terrainDetail}=await import('/track-art.js');
      return landmarkArt(5).get(681).toDataURL()===terrainDetail(5,681).toDataURL();
    }),'The editor must leave the cached overlay transparent.');
    console.log('PASS: landmark preview, export, tiled view, paint source and reusable overlay.');
    // A conspicuous synthetic color in a real terrain slot must become
    // visible in the enlarged neighborhood.
    const png64=await page.evaluate(()=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=48;
      const c=canvas.getContext('2d');
      c.fillStyle='#fe04a1';
      c.fillRect(0,0,48,48);
      return canvas.toDataURL().split(',')[1];
    });
    await action('replace',()=>upload('#masterFile',Buffer.from(png64,'base64')),tile);
    await page.waitForFunction(()=>{
      const canvas=document.querySelector('#seams');
      const pixels=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
      for(let i=0;i<pixels.length;i+=4){
        if(pixels[i]===254 && pixels[i+1]===4 && pixels[i+2]===161)return true;
      }
      return false;
    });
    await page.click('#seams');
    await page.waitForSelector('#seams:visible');
    console.log('PASS: all 36 track maps, tile selection and visible replacement in seam preview.');
    if(!process.argv.includes('--editor-only')) {
      const popup=ctx.waitForEvent('page');
      await page.click('#play');
      const game=await popup;
      await game.waitForSelector('#game:visible',{timeout:90000});
      assert.equal(game.url(),host+'/?mods=1&graphics=remastered');
      assert.equal(await game.locator('#graphics-mode').inputValue(),'remastered');
      assert(requests.some(([,status,url])=>status===200 && url===host+'/local/graphics'));
      assert(requests.every(([method,status])=>method==='POST' && status===200));
      console.log('PASS: Remastered host launch with a temporary pack.');
    }
    assert.deepEqual(errors,[]);
  }
} finally {
  await browser?.close();
  if(server?.listening) {
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
  helper.stdin.end();
  await closed;
}
