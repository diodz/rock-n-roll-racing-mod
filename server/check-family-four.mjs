// Real browser sessions on loopback. Each context imports the user's private
// cartridge itself. Skip the one-time performance probe only, using the same
// build digest a previously qualified device would have cached.
import {createRequire} from 'node:module';
import {build,buildDir} from './family/test-build.mjs';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {makeFamilyServer} from './family/server.mjs';

const distant=process.argv.includes('--distant-pair');
const longHistory=process.argv.includes('--long-history');
const dynamite=process.argv.includes('--dynamite');
const customDamage=process.argv.includes('--custom-damage');
if(customDamage)assert.ok(dynamite,'Use --custom-damage with --dynamite');
const blastDamage=customDamage?2:4;
if(dynamite)assert.ok(process.argv.includes('--race') && !longHistory && !process.argv.includes('--tour'),
  'Use --dynamite with --race and a fresh career');
const historyTicks=longHistory?218100:0;
if(longHistory && process.argv.includes('--tour'))throw Error('The long history uses Original rules.');
const duration=Number(process.argv.find(a=>a.startsWith('--endurance='))?.slice(12)??(distant?90:0));
if(!Number.isInteger(duration)||duration<0||duration>21600)throw Error('Use --endurance=3600 for a one-hour run.');
const handoff=process.argv.includes('--handoff')?await import('./family/test-handoff.mjs'):null;
const {chromium}=createRequire(import.meta.url)('playwright');
const game=await readFile(new URL("../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url));
const temp=await mkdtemp(join(tmpdir(),'family-four-'));
const server=await makeFamilyServer({stateDir:temp,env:{},buildDir});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const hosted=process.argv.includes('--worker') ?
  await (await import('./cloudflare/family-emulator.mjs')).familyEmulator(server.adminToken):null;
const url=hosted ? hosted.site+'/' : 'http://127.0.0.1:'+server.address().port+'/';
const pages=[],errors=[];
const mixed=process.argv.includes('--mixed-graphics');
let browser;
// Put P3 and P4 on the far side of a synthetic path. Learn the peer's
// seat from the first input on its paired channel. Keep setup at loopback
// speed so adaptation has to respond to the delay after play starts.
function distantPair(seat){
  const decoder=new TextDecoder(),send=RTCDataChannel.prototype.send;
  window.RTCPeerConnection=class extends RTCPeerConnection{
    createDataChannel(name,options){
      const ch=super.createDataChannel(name,options),fast=name==='inputs';
      let seq=0,ordered=0;
      if(fast){
        const identify=({data})=>{
          if(!(data instanceof ArrayBuffer))return;
          const {mask,type}=JSON.parse(decoder.decode(data));
          if(type!=='input'||!mask)return;
          this.far=(mask>=4)!==(seat>2);
          ch.removeEventListener('message',identify);
        };
        ch.addEventListener('message',identify);
      }
      ch.send=data=>{
        if(!this.far)return send.call(ch,data);
        if(fast && ++seq%97===0)return;
        const now=performance.now();
        const at=fast?now+87+((seq*13+seat*7)%29)-14:(ordered=Math.max(ordered+.1,now+87));
        setTimeout(()=>{if(ch.readyState==='open')send.call(ch,data);},at-now);
      };
      return ch;
    }
  };
}
async function player(href,seat) {
  const context=await browser.newContext({viewport:{width:1024,height:760}});
  if(distant)await context.addInitScript(distantPair,seat);
  if(handoff)await context.addInitScript(handoff.instrument,true);
  if(dynamite)await context.addInitScript(()=>{
    // Inspect normal camera messages before the screen recycles their buffers.
    const trap=window.trap={};
    window.Worker=class extends Worker{
      constructor(...args){
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type!=='frame' || !data.views?.length)return;
          const {sprites,hud}=data.views[0];
          if(!hud.grid)trap.ready=true;
          if(sprites.some(s=>s.tile===250))trap.lit=true;
          if(sprites.some(s=>s.tile===251)){
            trap.blast=true;
            trap.damage=hud.maxHp-hud.hp;
          }
        });
      }
    };
  });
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
    if(customDamage)assert.match(await page.locator('#preview').textContent(),/Dynamite · 2 HP per hit/);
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
  const start=performance.now();
  await host.locator('#start:enabled').click();
  if(longHistory){
    await host.locator('.seat').nth(3).getByText(/Restoring \d+%/).waitFor();
    console.log('Creator sees replay progress for P4');
  }
  await Promise.all(pages.map(async (page,index)=>{
    // A fresh replacement may replay an hour of confirmed inputs. The
    // session itself stops recovery if no progress arrives for 30 seconds.
    await page.locator('#pause').waitFor({timeout:30000+Math.min(600000,(duration+historyTicks/60)*100)});
    await page.waitForFunction(minimum=>Number(document.getElementById('stage').dataset.agreed)>=minimum,minimum);
    assert.match(await page.locator('#line').textContent(),new RegExp('^P'+(index+1)+' .*4 drivers'));
  }));
  const snapshots=await states();
  console.log('Confirmed ticks',snapshots.map(s=>Number(s.agreed)),'simulation rates',snapshots.map(s=>s.fps),
    'resume ms',Math.round(performance.now()-start));
  return Math.max(...snapshots.map(s=>Number(s.agreed)));
}
// Exercise cold replacement after an hour without waiting an hour to run
// this regression. Generate actual inputs against the pinned engine. Only
// the creator gets the journal. Every browser computes its own state.
async function prepareHistory(host){
  const {loadFamilyModule}=await import('../scripts/fixtures/family-module.mjs');
  const {atCount,prepare}=await import('../web/family/game.js');
  const {original}=await import('../web/family/rules.js');
  const {packLibrary}=await import('../web/library.js');
  const {InputLog}=await import('../web/family/storage.js');
  const rules=original(),log=new InputLog();
  const m=await loadFamilyModule(false,pathToFileURL(join(buildDir,'rnr.js')));
  const simulation=prepare(m,packLibrary(game),rules);
  atCount(simulation,4);
  let driving=0;
  function run(n,held,taps){
    const row=[...held,...taps];
    log.appendRuns([[n,...row]],4);
    for(let i=0;i<n;i+=32)simulation.replayRun(row,Math.min(n-i,32));
  }
  const idle=[0,0,0,0],gas=idle.map(()=>8);
  for(let t=0;t<historyTicks;t+=60){
    const race=simulation.racing();
    if(race)driving+=60;
    const keys=idle.map((_,i)=>race?((i+t/60)%2?512:256):32768);
    const held=keys.map(k=>k|8);
    run(1,held,keys);
    run(5,held,idle);
    run(54,gas,idle);
  }
  assert.ok(driving>historyTicks*.8,'Long journal did not reach sustained driving');
  console.log('Generated history',log.ticks,'ticks, racing',driving,'rows',log.rows.length);
  await host.evaluate(async save=>{
    const {saveCareer}=await import('/family/storage.js');
    await saveCareer(save);
  },{build,hash:simulation.hash(),name:'Long race',rules,seats:4,log:log.rows});
  await host.locator('#careers').click();
  await host.locator('#body section').filter({hasText:'Long race'}).getByText('Continue').click();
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
  const reports=await Promise.all(pages.map(async page=>{
    await page.locator('#network').click();
    await page.waitForFunction(()=>document.querySelector('#stats')?.innerText.match(/ · direct/g)?.length===3);
    const [download]=await Promise.all([page.waitForEvent('download'),page.getByText('Download report').click()]);
    const report=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(report.devices.length,4);
    assert.equal(report.session.mismatches,0);
    assert.equal(report.devices.filter(device=>device.link?.route==='direct').length,3);
    for(const device of report.devices)assert.equal(device.metrics?.mismatches,0);
    await page.locator('#close').click();
    return report;
  }));
  console.log('Verified 6 direct links in both directions and 0 reported mismatches');
  return reports;
}
// Keep the four real browser windows steering, advancing menus and checking
// progress. Time spent blocked on a screen is not evidence of sustained play.
async function endurance(seconds){
  const start=performance.now(),initial=(await states()).map(s=>Number(s.agreed));
  let progress=Math.min(...initial),changed=start,next=start+60000,drivingMs=0,previous=start;
  let step=0,peakSkew=0;
  while(performance.now()-start<seconds*1000){
    const snapshots=await states(),now=performance.now(),ticks=snapshots.map(s=>Number(s.agreed));
    const least=Math.min(...ticks);
    assert.ok(Number.isFinite(least));
    if(least>progress){progress=least;changed=now;}
    assert.ok(now-changed<15000,'A confirmed timeline stopped for 15 seconds');
    assert.deepEqual(errors,[]);
    // Each page publishes confirmed ticks independently. This is the largest
    // sampled spread between displays, not a comparison of simulation hashes.
    peakSkew=Math.max(peakSkew,Math.max(...ticks)-least);
    const racing=snapshots.every(s=>s.racing==='true');
    if(racing)drivingMs+=Math.min(2000,now-previous);
    previous=now;
    if(now>=next){
      console.log('Endurance',Math.round((now-start)/1000),'s, driving',Math.round(drivingMs/1000),'s, agreed',ticks,
        'mode',snapshots.map(s=>s.mode),'rates',snapshots.map(s=>s.fps));
      next=now+60000;
    }
    await Promise.all(pages.map((page,i)=>tap(page,racing?(step+i)%2?'ArrowRight':'ArrowLeft':'d')));
    step++;
    await wait(700);
  }
  const elapsed=(performance.now()-start)/1000,rate=(progress-Math.min(...initial))/elapsed;
  const reports=await inspectLinks();
  const {summarize}=await import('../web/family/compare-network.js');
  if(seconds>=75 && !handoff){
    const results=reports.map(summarize);
    console.log('Sustained race',distant?'two distant seats (synthetic)':'loopback',JSON.stringify(results));
    if(distant){
      for(const r of reports){
        assert.ok(r.session.totals.peakDelay>=3,'Long link did not trigger adaptation');
        assert.ok(r.session.totals.peakPrediction>=3,'Did the long link add delay?');
      }
    }
  }
  console.log('Loopback results',JSON.stringify({elapsed,drivingSeconds:drivingMs/1000,peakSkew,
    peakSkewUnits:'sampled confirmed ticks',confirmedHz:rate,
    drivers:reports.map(r=>r.devices.find(d=>d.local).metrics)}));
  assert.ok(rate>=45,'Confirmed progress below 45 Hz');
  assert.ok(drivingMs>=seconds*500,'Less than half of the run was spent racing');
  return progress;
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
  if(dynamite){
    await host.locator('#rules').click();
    const editor=host.locator('#panel');
    await editor.getByRole('button',{name:'Vehicles',exact:true}).click();
    await editor.getByRole('button',{name:'Dirt Devil',exact:true}).click();
    await editor.getByLabel('B button',{exact:true}).selectOption({label:'Dynamite'});
    await editor.getByRole('button',{name:'Weapons',exact:true}).click();
    const damage=editor.getByLabel('Dynamite damage',{exact:true});
    assert.equal(await damage.inputValue(),'4');
    if(customDamage)await damage.fill(String(blastDamage));
    await editor.getByRole('button',{name:'Use these rules',exact:true}).click();
    await editor.waitFor({state:'hidden'});
    await host.locator('#sound').waitFor();
  }
  if(longHistory)await prepareHistory(host);
  else {
    await wait(550);await tap(host,'g');await wait(1700);await tap(host,'d');
    await wait(1800);await tap(host,'ArrowUp');await wait(550);await tap(host,'d');
  }
  await host.locator('#lobby').waitFor({timeout:9000});
  assert.equal(await host.locator('.seat').count(),4);
  const links=[];
  for(let seat=2;seat<=4;seat++)links.push(await invite(host,seat-1,'Online'));
  assert.equal(new Set(links).size,3);
  await Promise.all(links.map((link,i)=>player(link,i+2)));
  let last=await synchronize(historyTicks+120);
  await inspectLinks();
  if(process.argv.includes('--race')||duration||handoff||longHistory){
    for(let i=0;i<100;i++){
      const reports=await states();
      if(reports.every(s=>s.racing==='true'))break;
      if(i%8===0)console.log('Selecting drivers and cars',reports.map(s=>[s.mode,s.turn,s.agreed]));
      await Promise.all(pages.map(page=>tap(page,'d')));await wait(720);
    }
    for(const s of await states())assert.equal(s.racing,'true');
    for(const page of pages)assert.equal(await page.locator('#gasTouch').getAttribute('aria-pressed'),'true');
    if(dynamite){
      // Coast together on the grid. Trigger the rear item from a guest.
      await Promise.all(pages.map(page=>page.keyboard.down('d')));
      await Promise.all(pages.map(page=>page.waitForFunction(()=>window.trap.ready)));
      await tap(pages[3],'f');
      await Promise.all(pages.map(page=>page.waitForFunction(()=>window.trap.blast,null,{timeout:8000})));
      const traps=await Promise.all(pages.map(page=>page.evaluate(()=>window.trap)));
      assert.ok(traps.every(t=>t.lit && t.blast));
      assert.equal(traps[3].damage,blastDamage);
      assert.ok(traps.slice(0,3).some(t=>t.damage===blastDamage));
      console.log('Verified P4 Dynamite on four live cameras, damage',traps.map(t=>t.damage));
      await Promise.all(pages.map(page=>page.keyboard.up('d')));
    }else await wait(3500);
    await tap(pages[3],'ArrowRight');
    await tap(pages[2],'ArrowLeft');
    await wait(1900);
    await tap(pages[2],'d'); // Coast briefly, then accelerate again.
    last=Math.max(...(await states()).map(s=>Number(s.agreed)));
    console.log('All drivers racing at',last,'ticks');
    await inspectCameras();
    await inspectLinks();
    if(handoff){
      await handoff.checkFour(pages);
      await inspectCameras();
      const reports=await inspectLinks();
      for(const {session} of reports){
        assert.equal(session.recovery.resumed,2);
        assert.equal(session.recovery.pending,false);
        assert.equal(session.mismatches,0);
      }
      last=Math.max(...(await states()).map(s=>Number(s.agreed)));
    }
    if(duration)last=await endurance(duration);
  }
  await pages.pop().context().close();
  // A dropped P4 now waits in automatic recovery. The host explicitly
  // cancels that wait before reassigning the disconnected seat.
  await host.locator('#pauseRecovery').click();
  await host.locator('#lobby').waitFor();
  const replacement=await invite(host,3,'Invite');
  await player(replacement,4);
  await synchronize(last+120);
  if(duration? (await states()).every(s=>s.racing==='true'):process.argv.includes('--race')||handoff||longHistory)await inspectCameras();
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
