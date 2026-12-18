// Use a new browser profile and a loopback server. No production accounts,
// local saves, hosted invitations or private files are changed.
import {createRequire} from 'node:module';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {makeServer} from './server.mjs';
import {chileSeries,validateSeries} from '../web/track-data.js';

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
const server=await makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port+'/?editor=tracks';
const errors=[];
async function run(phone){
  const p=await browser.newPage({viewport:phone?{width:390,height:844}:{width:1152,height:820},
    hasTouch:phone,isMobile:phone,serviceWorkers:'block'});
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
  p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type==='frame')window.tick=data.frame;
          if(data.type==='modsFailed' && window.expectRaceLock){
            window.expectRaceLock=false;
          }else if(data.type==='error'||data.type==='modsFailed')throw Error(data.message);
        });
      }
    };
  });
  const editor=p.getByRole('dialog',{name:'Track editor',exact:true});
  const click=async name=>editor.getByRole('button',{name,exact:true}).click();
  const input=name=>editor.getByLabel(name,{exact:true});
  await p.goto(url);
  await editor.waitFor();
  assert.equal(await editor.evaluate(e=>e.scrollWidth<=e.clientWidth),true);
  if(!phone)assert.equal(await p.locator('.te-main').evaluate(e=>e.scrollHeight<=e.clientHeight),true);
  await input('Load cup').selectOption('chile');
  assert.equal(await input('Championship').inputValue(),'Chile Central');
  const chile=chileSeries();
  for(const [i,track] of chile.tracks.entries()){
    await editor.locator('.te-pick').nth(i).click();
    assert.equal(await input('Track name').inputValue(),track.name);
    assert.equal(await input('Planet').inputValue(),'10');
    assert.equal(await input('Laps').inputValue(),String(chile.rounds[i].laps));
    assert.equal(await editor.locator('.te-sky').count(),1);
  }
  const [tour]=await Promise.all([p.waitForEvent('download'),click('Export cup')]);
  assert.deepEqual(JSON.parse(await readFile(await tour.path())),chile);
  await input('Load cup').selectOption('new');
  await input('Track name').fill('Bay Loop');
  await click('Use championship');
  assert.match(await editor.getByRole('status').last().textContent(),/16 squares/);
  const cell=id=>editor.getByRole('gridcell').nth(id);
  const points=[1,2,3,4,5,6,14,22,30,38,46,54,53,52,51,43,35,34,33,32,24,16,8,0];
  if(phone){
    for(const id of points)await cell(id).tap();
  }else{
    for(const id of points){
      const {x,y,width,height}=await cell(id).boundingBox();
      await p.mouse.move(x+width/2,y+height/2);
      if(id===1)await p.mouse.down();
    }
    await p.mouse.up();
  }
  await click('Hill');await cell(3).click();
  await click('Hazard');await cell(43).click();
  await click('Pickup');await click('Repair');await cell(30).click();
  await click('Undo');await click('Redo');
  await input('Championship').fill('Test Cup');
  await input('Planet').selectOption('9');
  await input('Laps').selectOption('2');
  await click('Add round');await input('Round track').selectOption('36');
  await click('Move round up');await click('Move round down');
  await click('Save cup');
  assert.equal(await p.locator('.te-status').textContent(),'Saved on this device.');
  const [download]=await Promise.all([p.waitForEvent('download'),click('Export cup')]);
  const data=await readFile(await download.path());
  const saved=validateSeries(JSON.parse(data));
  assert.deepEqual(saved.tracks,[{name:'Bay Loop',route:points,hills:[3],hazards:[43],pickups:[{cell:30,kind:'repair'}]}]);
  assert.deepEqual(saved.rounds,[{track:240,world:9,laps:2},{track:36,world:9,laps:2}]);
  await p.reload();await editor.waitFor();
  assert.equal(await input('Championship').inputValue(),'Test Cup');
  await click('Delete saved cup');
  await input('Load cup').selectOption('sample');
  await editor.locator('input[type=file]').setInputFiles({name:'test.cup.json',mimeType:'application/json',buffer:data});
  await p.waitForFunction(()=>document.querySelector('.te-editor [aria-label="Track name"]')?.value==='Bay Loop');
  await click('Use championship');
  await p.locator('#save').click();
  await p.getByText('Game saved in this browser.',{exact:true}).waitFor();
  await p.selectOption('#track','0');
  await p.locator('#restore').click();
  await p.getByText('Save loaded.',{exact:true}).waitFor();
  assert.equal(await p.inputValue('#track'),'255');
  assert.match(await p.locator('#cupInfo').textContent(),/Test Cup · 2 rounds/);
  for(const [label,rounds] of [['Skyline Cup',1],['Chile Central',4],['Test Cup',2]]){
    await p.selectOption('#track',{label});
    assert.equal(await p.inputValue('#track'),'255');
    assert.equal(await p.locator('#track option:checked').textContent(),label);
    assert.equal(await p.locator('#cupInfo').textContent(),label+' · '+rounds+(rounds===1?' round':' rounds'));
  }
  console.log('PASS',phone?'Touch':'Desktop','drawing, validation, features, reordering, export, library, import, quicksave');
  if(!phone){
    await p.click('#settings form button:last-child');
    const press=key=>p.keyboard.press(key,{delay:80});
    const frames=async n=>{
      const target=await p.evaluate(n=>window.tick+n,n);
      await p.waitForFunction(n=>window.tick>=n,target);
    };
    await frames(6);await press('g');await frames(155);await press('d');await frames(75);
    await press('ArrowDown');await frames(10);await press('d');await p.click('#setupDone');
    for(let i=0;i<48&&!await p.locator('.world-fx').count();i++){
      await Promise.all([press('d'),press('z')]);await p.waitForTimeout(780);
    }
    await p.locator('.world-fx[data-world="9"]:visible').first().waitFor();
    assert.equal(await p.locator('.world-fx:visible').count(),2);
    await p.click('#garage');
    await p.evaluate(()=>window.expectRaceLock=true);
    await p.selectOption('#track','0');
    await p.getByText('Finish this race before changing championships.',{exact:true}).waitFor();
    assert.equal(await p.inputValue('#track'),'255');
    await p.click('#editTracks');
    assert.ok(await editor.getByRole('button',{name:'Use championship'}).isDisabled());
    await click('Close track editor');
    await p.click('#save');await p.getByText('Game saved in this browser.',{exact:true}).waitFor();
    await p.reload();await editor.waitFor();await click('Close track editor');
    await p.click('#restore');await p.getByText('Save loaded.',{exact:true}).waitFor();
    await p.locator('.world-fx[data-world="9"]:visible').first().waitFor();
    assert.equal(await p.locator('.world-fx:visible').count(),2);
    assert.match(await p.locator('#cupInfo').textContent(),/Test Cup/);
    console.log('PASS local two-player race and mid-race reload on Vesper');
  }
  await p.close();
}
try{
  await run(true);await run(false);
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();server.close();
}
