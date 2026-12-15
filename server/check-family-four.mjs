// Real browser sessions on loopback. Each context imports the user's private
// cartridge itself. Skip the one-time performance probe only, using the same
// build digest a previously qualified device would have cached.
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {makeFamilyServer} from './family/server.mjs';

const {chromium}=createRequire(import.meta.url)('playwright');
const game=await readFile(new URL("../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url));
const build=createHash('sha256').update(await readFile(new URL('../.local/family/rnr.wasm',import.meta.url))).digest('hex');
const temp=await mkdtemp(join(tmpdir(),'family-four-'));
const server=await makeFamilyServer({stateDir:temp,env:{}});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const hosted=process.argv.includes('--worker') ?
  await (await import('./cloudflare/family-emulator.mjs')).familyEmulator(server.adminToken):null;
const url=hosted ? hosted.site+'/' : 'http://127.0.0.1:'+server.address().port+'/';
const pages=[],errors=[];
const mixed=process.argv.includes('--mixed-graphics');
let browser;
async function player(href,seat) {
  const context=await browser.newContext({viewport:{width:1024,height:760}});
  await context.addInitScript(({build,seat,mixed})=>{
    localStorage.setItem('family-tested',build);
    localStorage.setItem('family-name','Driver '+seat);
    const mode=mixed?['original','enhanced','remastered','remastered'][seat-1]:'original';
    localStorage.setItem('family-graphics',JSON.stringify({mode,wide:true,scale:2,
      performance:mode==='original'?'speed':'quality',effects:seat===4?'high':'medium',
      reducedMotion:seat===3,reducedFlash:seat===3}));
  },{build,seat,mixed});
  const page=await context.newPage();
  pages[seat-1]=page;
  page.setDefaultTimeout(30_000);
  page.on('pageerror',error=>errors.push([seat,error.message]));
  page.on('request',req=>{
    if(!req.url().startsWith(url)||req.postDataBuffer()?.length>16384||req.url().includes('/local/'))
      errors.push([seat,'Unexpected request']);
  });
  page.on('response',response=>{
    if(response.status()>=400)errors.push([seat,response.status(),new URL(response.url()).pathname]);
  });
  await page.goto(href);
  await page.locator('#select').waitFor();
  assert.equal(page.url(),url);
  await page.locator('#gameFile').setInputFiles({name:'game.sfc',mimeType:'application/octet-stream',buffer:game});
  if(seat===1)await page.locator('#sound').waitFor();
  else{
    await page.locator('#join').waitFor();
    assert.match(await page.locator('#message').textContent(),new RegExp('P'+seat+' .*4 drivers'));
    await page.locator('#join').click();
    await page.locator('#lobby').waitFor();
  }
  return page;
}
const state=page=>page.evaluate(()=>{
  const text=id=>document.getElementById(id).textContent;
  return {status:text('line'),heading:text('title'),room:text('lobbyNote'),seats:text('players'),
    alert:text('alert'),fps:text('fps'),...document.getElementById('stage').dataset};
});
const states=()=>Promise.all(pages.map(state));
async function tap(page,key){
  await page.keyboard.down(key);await wait(95);await page.keyboard.up(key);
}
async function invite(host,index,button){
  await host.locator('.seat').nth(index).getByText(button,{exact:true}).click();
  await host.getByLabel('Private invitation').waitFor();
  const link=await host.getByLabel('Private invitation').inputValue();
  await host.locator('#close').click();
  assert.ok(link.startsWith(url+'#race='));
  return link;
}
async function synchronize(minimum){
  const host=pages[0];
  await host.locator('#start:enabled').click();
  await Promise.all(pages.map(async (page,index)=>{
    await page.locator('#pause').waitFor();
    await page.waitForFunction(minimum=>Number(document.getElementById('stage').dataset.agreed)>=minimum,minimum);
    assert.match(await page.locator('#line').textContent(),new RegExp('^P'+(index+1)+' .*4 drivers'));
  }));
  const snapshots=await states();
  console.log('Confirmed ticks',snapshots.map(s=>Number(s.agreed)),'simulation rates',snapshots.map(s=>s.fps));
  return Math.max(...snapshots.map(s=>Number(s.agreed)));
}
async function inspectCameras(){
  await Promise.all(pages.map(async(page,index)=>{
    await page.waitForFunction(()=>document.getElementById('stage').dataset.racing==='true');
    const raw=page.locator('#screens canvas:not(.presentation):not([hidden])');
    await raw.first().waitFor();
    assert.equal(await raw.count(),1);
    assert.equal(await raw.getAttribute('aria-label'),'Player '+(index+1));
    assert.equal(await raw.getAttribute('width'),'342');
    const layers=page.locator('#screens canvas.presentation:not([hidden])');
    assert.equal(await layers.count(),mixed && index>0?1:0);
  }));
  console.log('Verified one widescreen camera per player and each local graphics setting');
}
async function inspectLinks(){
  await Promise.all(pages.map(async page=>{
    await page.locator('#network').click();
    await page.waitForFunction(()=>document.querySelector('#stats')?.innerText.match(/ · direct/g)?.length===3);
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('Download report').click()]);
    const report=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(report.devices.length,4);
    assert.equal(report.devices.filter(device=>device.link?.route==='direct').length,3);
    for(const device of report.devices)assert.equal(device.metrics?.mismatches,0);
    await page.locator('#close').click();
  }));
  console.log('Verified 6 direct links in both directions and 0 reported mismatches');
}
try{
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',
    args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling',
      '--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
  const host=await player(url+'#admin='+server.adminToken,1);
  if(process.argv.includes('--tour')){
    await host.locator('#rules').click();
    await host.getByLabel('Game mode',{exact:true}).selectOption('2');
    await host.getByLabel('Circuit',{exact:true}).selectOption('37');
    const click=name=>host.getByRole('button',{name,exact:true}).click();
    await click('Fleet');
    for(const name of ['Kestrel','Atlas','Firefly'])await click('Add '+name);
    await host.getByLabel('P4 vehicle',{exact:true}).selectOption('2');
    await click('Use these rules');
    await host.locator('#panel').waitFor({state:'hidden'});
    await host.locator('#sound').waitFor();
  }
  await wait(550);await tap(host,'g');await wait(1700);await tap(host,'d');
  await wait(1800);await tap(host,'ArrowUp');await wait(550);await tap(host,'d');
  await host.locator('#lobby').waitFor({timeout:9000});
  assert.equal(await host.locator('.seat').count(),4);
  const links=[];
  for(let seat=2;seat<=4;seat++)links.push(await invite(host,seat-1,'Online'));
  assert.equal(new Set(links).size,3);
  await Promise.all(links.map((link,i)=>player(link,i+2)));
  let last=await synchronize(120);
  await inspectLinks();
  if(process.argv.includes('--race')){
    for(let i=0;i<100;i++){
      const reports=await states();
      if(reports.every(s=>s.racing==='true'))break;
      if(i%8===0)console.log('Selecting drivers and cars',reports.map(s=>[s.mode,s.turn,s.agreed]));
      await Promise.all(pages.map(page=>tap(page,'d')));await wait(720);
    }
    for(const s of await states())assert.equal(s.racing,'true');
    for(const page of pages)assert.equal(await page.locator('#gasTouch').getAttribute('aria-pressed'),'true');
    await wait(3500);
    await tap(pages[3],'ArrowRight');
    await tap(pages[2],'ArrowLeft');
    await wait(1900);
    await tap(pages[2],'d'); // Coast briefly, then accelerate again.
    last=Math.max(...(await states()).map(s=>Number(s.agreed)));
    console.log('All drivers racing at',last,'ticks');
    await inspectCameras();
    await inspectLinks();
  }
  await pages.pop().context().close();
  await host.locator('#lobby').waitFor();
  const replacement=await invite(host,3,'Invite');
  await player(replacement,4);
  await synchronize(last+120);
  if(process.argv.includes('--race'))await inspectCameras();
  await inspectLinks();
  await host.locator('#pause').click();
  await host.locator('#exit').click();
  await Promise.all(pages.slice(1).map(page=>page.getByRole('heading',{name:'Session ended'}).waitFor()));
  assert.deepEqual(errors,[]);
  console.log('PASS four active game simulations, full mesh, P4 replacement, resume and orderly exit');
}catch(e){
  console.error('Browser errors',errors);
  for(const page of pages)if(page&&!page.isClosed())console.error(await state(page).catch(()=>null));
  throw e;
}finally{
  await browser?.close();
  server.closeFamily();await hosted?.emulator.dispose();
  await rm(temp,{recursive:true,force:true});
}
