// Disposable loopback tests with mobile browser profiles and simulated pads.
// The private library stays on this machine. Never use a live device grant.
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {build,buildDir} from './family/test-build.mjs';
import {makeFamilyServer} from './family/server.mjs';

const {chromium,webkit,devices}=createRequire(import.meta.url)('playwright');
const library=await readFile(new URL('../.local/build/game.rnrlib',import.meta.url));

async function batterySetting(page,before,after=before,selector='#options'){
  await page.locator(selector).tap();
  const box=page.getByRole('checkbox',{name:'Battery saver'});
  assert.equal(await box.isChecked(),before);
  if(before!==after){
    await box.tap();
    assert.equal(await box.isChecked(),after);
    assert.equal(await page.evaluate(()=>localStorage.getItem('family-power-saver')),after?'1':'0');
  }
  await page.locator('#close').tap();
}

async function openBatteryCheck(page,online){
  const panel=page.locator('#panel');
  await page.getByRole('button',{name:online?'Network':'Performance',exact:true}).tap();
  await panel.getByText('Battery check',{exact:true}).tap();
  return panel;
}

async function beginReading(page,online){
  const panel=await openBatteryCheck(page,online);
  const field=panel.getByLabel('Starting battery %'),start=panel.getByRole('button',{name:'Start check'});
  for(const invalid of ['','0','101','45.5']){
    await field.fill(invalid);
    await start.tap();
    assert.equal(await field.evaluate(el=>el.validity.valid),false);
    assert.equal(await panel.getByLabel('Current battery %').count(),0);
  }
  await field.fill('83');await field.press('Enter');
  await panel.getByText(/Started at 83%/).waitFor();
  await page.locator('#close').tap();
}

async function finishReading(page,online,download){
  const panel=await openBatteryCheck(page,online);
  await panel.getByText(/Started at 83%/).waitFor();
  const field=panel.getByLabel('Current battery %'),finish=panel.getByRole('button',{name:'Finish check'});
  await field.fill('84');await finish.tap();
  assert.equal(await field.evaluate(el=>el.validity.rangeOverflow),true);
  await field.fill('78');await finish.tap();
  await panel.getByText(/5 percentage points used/).waitFor();
  await panel.getByText(online?/Battery saver changed during the race/:/For an hourly estimate/).waitFor();
  if(download){
    const [file]=await Promise.all([
      page.waitForEvent('download'),
      panel.getByRole('button',{name:'Download report'}).tap()
    ]);
    assert.equal(file.suggestedFilename(),'family-race-network.json');
    const {session:{battery}}=JSON.parse(await readFile(await file.path(),'utf8'));
    assert.equal(battery.startPercent,83);
    assert.equal(battery.endPercent,78);
    assert.equal(battery.usedPoints,5);
    assert.equal(battery.pointsPerHour,undefined);
    assert.ok(battery.elapsedMs>0);
    if(online){
      assert.ok(battery.drivingMs>=4000);
      assert.ok(battery.saverMs>0 && battery.saverMs<battery.drivingMs);
    }else{
      assert.equal(battery.drivingMs,0);
      assert.equal(battery.saverMs,0);
    }
    await file.delete();
  }
  await panel.getByRole('button',{name:'Clear reading'}).tap();
  await panel.getByLabel('Starting battery %').waitFor();
  assert.equal(await panel.getByText(/percentage points used/).count(),0);
  await page.locator('#close').tap();
  console.log('PASS',online?'Network':'Performance','battery check, validation, reopen, finish and clear',
    download?'with verified JSON download':'');
}

async function backupKeyboard(page){
  const original=page.viewportSize();
  await page.setViewportSize({width:667,height:320});
  await page.locator('#careers').tap();
  await page.getByText('Import backup',{exact:true}).tap();
  const input=page.getByLabel('Passphrase');
  assert.equal(await input.evaluate(el=>el.enterKeyHint),'go');
  await input.tap();
  await page.setViewportSize({width:667,height:165});
  await input.fill('short');
  await input.press('Enter');
  assert.equal(await input.evaluate(el=>el.validity.valid),false);
  await input.fill('test passphrase');
  const [picker]=await Promise.all([page.waitForEvent('filechooser'),input.press('Enter')]);
  assert.equal(await picker.element().getAttribute('id'),'careerFile');
  assert.equal(await input.evaluate(el=>el===document.activeElement),false);
  await picker.setFiles([]);
  await page.setViewportSize(original);
  await page.locator('#close').tap();
  console.log('PASS landscape career import from the keyboard with a reduced viewport');
}

async function compareReports(page){
  const sample=(route,p95Ms)=>({version:2,devices:[
    {local:true,players:'P1',driving:{presses:45,p95Ms:44}},
    {local:false,players:'P2',driving:{presses:60,p95Ms},
      metrics:{sessionRacePresses:60,sessionRaceP95Ms:p95Ms,sessionDrivingMs:70000,sessionSaverMs:0}}],
    session:{segments:1,mismatches:0,recovery:{interruptions:0},
      totals:{durationMs:90000,drivingMs:70000,simHz:60,drawFps:60,stalls:1,saverMs:0,
        replayed:30,peakPrediction:4,underruns:0,frameGaps:0},
      routes:[{players:'P2',changes:0,direct:0,relay:0,[route]:60}]}});
  await page.getByRole('button',{name:'Performance',exact:true}).tap();
  await page.getByText('Compare direct and relay').tap();
  const tool=page.locator('details').filter({hasText:'Compare direct and relay'});
  const select=async(title,value)=>{
    const [file]=await Promise.all([page.waitForEvent('filechooser'),tool.getByRole('button',{name:title}).tap()]);
    await file.setFiles({name:'private.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  };
  await select(/Direct report/,sample('relay',60));
  await tool.getByText(/Choose the direct report/).waitFor();
  await select(/Direct report/,sample('direct',76));
  await select(/Relay report/,sample('relay',61));
  await tool.getByText(/Relay was 15 ms faster/).waitFor();
  assert.equal(await tool.locator('table tr').count(),7);
  await page.setViewportSize({width:320,height:465});
  assert.ok(await tool.evaluate(el=>el.scrollWidth<=el.clientWidth),'Route comparison overflows a narrow screen');
  await select(/Relay · 61/,sample('relay',92));
  await tool.getByText(/Direct was 16 ms faster/).waitFor();
  await page.locator('#close').tap();
  await page.setViewportSize({width:390,height:844});
  console.log('PASS browser compares two local reports on a small screen');
}

async function batteryRace(page,peer){
  const screens=[page,peer];
  const driving=p=>p.locator('#stage[data-racing="true"]').isVisible();
  // Confirm through the real driver and shop menus, one seat per browser.
  for(let i=0;i<80 && !(await Promise.all(screens.map(driving))).every(Boolean);i++){
    await Promise.all(screens.map(p=>p.keyboard.press('d',{delay:85})));
    await page.waitForTimeout(700);
  }
  for(const p of screens)await p.locator('#stage[data-racing="true"]').waitFor();
  await page.waitForFunction(()=>Number.isInteger(window.cameraTick));
  const sample=async enabled=>{
    // Measure the worker's actual one-camera transfers by simulation tick.
    // rAF alone may skip pictures on a loaded laptop. Allow 30 warm-up ticks
    // after a display change for transfers that were already queued.
    const start=await page.evaluate(()=>window.cameraTick+30);
    await page.waitForFunction(t=>window.cameraTick>=t,start+150);
    const result=await page.evaluate(start=>{
      const frames=window.cameras.filter(([tick])=>tick>=start && tick<start+150);
      return {pictures:frames.length,odd:frames.filter(([tick])=>tick%2).length,
        single:frames.every(([,count])=>count===1),
        hz:window.raceHz.filter(([tick])=>tick>=start && tick<start+150).map(([,hz])=>Math.round(hz))};
    },start);
    console.log('Battery saver',enabled?'on':'off',result);
    assert.ok(result.single);
    assert.ok(result.hz.length>=1 && result.hz.every(hz=>hz>=54 && hz<=66),'Simulation lost its 60 Hz cadence');
    assert.ok(enabled?result.odd===0:result.odd>45,'Unexpected camera tick parity');
    assert.ok(enabled?result.pictures>=60 && result.pictures<=75:result.pictures>=115 && result.pictures<=150);
    return result.pictures;
  };
  const agreed=()=>page.evaluate(()=>Number(document.getElementById('stage').dataset.agreed));
  const before=await agreed();
  await page.evaluate(()=>window.raceCommands=[]);
  await beginReading(page,true);
  const saved=await sample(true);
  const portrait=page.viewportSize();
  await page.setViewportSize({width:844,height:390});
  await batterySetting(page,true,false,'#network');
  await page.setViewportSize(portrait);
  const full=await sample(false);
  await finishReading(page,true,true);
  assert.ok(saved/full>=.4 && saved/full<=.61,'Unexpected ratio between reduced and full picture rates');
  assert.deepEqual(await page.evaluate(()=>window.raceCommands),[],'Display change interrupted the simulation');
  assert.ok(await agreed()>=before+240,'Peers stopped confirming inputs');
  assert.equal(await peer.evaluate(()=>localStorage.getItem('family-power-saver')),null);
  console.log('PASS one camera, Battery saver halves race pictures and returns to full while both peers advance');
}

async function layout(page){
  for(const [width,height,side=0,bottom=0,top=0] of [
    [320,465],[320,568],[360,640],[390,844,0,34,47],[568,260],[568,320],[667,375],[844,390,47,21],[844,290,47,21]
  ]){
    await page.setViewportSize({width,height});
    const issues=await page.evaluate(async({side,bottom,top})=>{
      const issues=[],style=document.documentElement.style;
      for(const [name,n] of Object.entries({left:side,right:side,bottom,top}))
        style.setProperty('--safe-'+name,n+'px');
      const stage=document.getElementById('stage'),exit=document.getElementById('unfull');
      // Also exercise the CSS fallback on browsers without element fullscreen.
      for(const expanded of [false,true]){
        stage.classList.toggle('expanded',expanded);exit.hidden=!expanded;
        await new Promise(requestAnimationFrame);
        const buttons=[...document.querySelectorAll('#touch button,'+(expanded?'#unfull':'footer button:not([hidden])'))];
        const seen=[];
        for(const button of buttons){
          const r=button.getBoundingClientRect(),label=button.innerText;
          if(r.width<30 || r.height<30 || r.left<side-1 || r.right>innerWidth-side+1 ||
              r.top<top-1 || r.bottom>innerHeight-bottom+1 ||
              document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)!==button)
            issues.push([expanded,label,'outside or covered',r.x,r.y,r.width,r.height]);
          for(const [other,a] of seen)if(r.left<a.right-.5 && r.right>a.left+.5 && r.top<a.bottom-.5 && r.bottom>a.top+.5)
            issues.push([expanded,label,'overlaps',other]);
          seen.push([label,r]);
        }
        const screen=document.querySelector('#screens canvas').getBoundingClientRect();
        if(screen.height<100 || screen.width<140 || innerHeight>innerWidth &&
            screen.bottom>Math.min(...seen.map(([,r])=>r.top).filter(y=>y>screen.top+50))+1)
          issues.push([expanded,'screen fit',screen.x,screen.y,screen.width,screen.height]);
      }
      stage.classList.remove('expanded');exit.hidden=true;
      return issues;
    },{side,bottom,top});
    assert.deepEqual(issues,[],width+'x'+height+' '+JSON.stringify(issues));
  }
  await page.evaluate(()=>{
    for(const edge of ['left','right','bottom','top'])document.documentElement.style.removeProperty('--safe-'+edge);
  });
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(async()=>{
    for(let i=0;i<3;i++)await new Promise(requestAnimationFrame);
  });
}

async function check(engine,profile,launch){
  const temp=await mkdtemp(join(tmpdir(),'family-controls-'));
  const server=await makeFamilyServer({stateDir:temp,privateDir:temp,buildDir,env:{}});
  let browser;
  try{
    server.listen(0,'127.0.0.1');await once(server,'listening');
    const site='http://127.0.0.1:'+server.address().port;
    browser=await engine.launch(launch);
    const page=await browser.newPage({...devices[profile],serviceWorkers:'block'});
    page.setDefaultTimeout(10000);
    const errors=[];
    const routeLocal=route=>{
      if(new URL(route.request().url()).origin===site)return route.continue();
      errors.push('Unexpected external request');
      return route.abort();
    };
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',routeLocal);
    await page.addInitScript(build=>{
      localStorage.setItem('family-tested',build);
      window.cameras=[];window.raceHz=[];
      window.Worker=class extends Worker{
        constructor(...args){
          super(...args);
          this.addEventListener('message',({data})=>{
            if(data.type==='frame'){
              window.gameFrame=data.frame;
              if(data.cameras){
                window.cameraTick=data.tick;
                window.cameras.push([data.tick,data.cameras.length]);
              }
            }
            if(data.type==='metrics' && data.stats && data.status.driving)window.raceHz.push([data.stats.tick,data.fps]);
          });
        }
        postMessage(message,...rest){
          if(['hold','align','load','local','run'].includes(message.type))window.raceCommands?.push(message.type);
          if(message.type==='input'){
            window.masks=message.masks;
            if(window.track)window.track.push([window.gameFrame,window.masks[0]]);
          }
          return super.postMessage(message,...rest);
        }
      };
      window.pad=(index,button)=>({index,id:'Simulated Xbox',mapping:'standard',connected:true,
        axes:[0,0],buttons:Array.from({length:17},(_,i)=>({pressed:i===button}))});
      window.pads=[];
      Object.defineProperty(navigator,'getGamepads',{value:()=>{
        if(!window.pads)throw Error('Blocked');
        return window.pads;
      }});
    },build);
    const input=word=>page.waitForFunction(n=>window.masks?.[0]===n,word===null?0:word|8);
    const held=()=>page.locator('#touch .held').count();
    const overlay=page.locator('#touch');
    const button=bit=>page.locator('#touch [data-bit="'+bit+'"]');
    const expand=async()=>{
      await page.evaluate(()=>{document.getElementById('stage').requestFullscreen=undefined;});
      await page.locator('#full').tap();
      await page.locator('#stage.expanded').waitFor();
    };
    await page.goto(site+'/#admin='+server.adminToken);
    await page.locator('#select').waitFor();
    await page.locator('#gameFile').setInputFiles({name:'game.rnrlib',mimeType:'application/octet-stream',buffer:library});
    await overlay.waitFor().catch(async error=>{
      console.log(profile,errors,await page.locator('#message').textContent(),await page.locator('#alert').textContent());
      throw error;
    });
    await page.locator('#screens canvas').first().waitFor();
    await page.evaluate(()=>document.fonts.ready);
    await input(0);
    await layout(page);
    console.log('PASS',profile,'portrait, landscape, safe areas and fullscreen fallback');

    const pointer=(type,id,bit)=>page.evaluate(({type,id,bit})=>{
      const target=document.querySelector('#touch [data-bit="'+bit+'"]');
      const {x,y,width,height}=target.getBoundingClientRect();
      target.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:id,pointerType:'touch',
        button:0,clientX:x+width/2,clientY:y+height/2}));
    },{type,id,bit});
    await pointer('pointerdown',40,512);await pointer('pointerdown',41,128);
    await input(512|128);
    await pointer('pointermove',40,256);await input(256|128);
    await pointer('pointerdown',42,128);await pointer('pointerup',41,128);
    assert.equal(await held(),2);
    await pointer('pointercancel',40,512);await input(128);
    await pointer('lostpointercapture',42,128);await input(0);
    assert.equal(await held(),0);
    await pointer('pointerdown',43,256);
    await page.locator('#touchToggle').tap();
    await input(0);assert.equal(await held(),0);
    await page.locator('#touchToggle').tap();
    await pointer('pointerdown',44,512);
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await input(null);
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await input(0);
    assert.equal(await held(),0);
    await page.keyboard.down('ArrowLeft');await input(512);
    await page.evaluate(()=>{
      const field=document.createElement('input');
      field.id='focus-field';document.body.append(field);
      field.focus({preventScroll:true});
    });
    await page.keyboard.up('ArrowLeft');await input(0);
    await page.evaluate(()=>document.getElementById('focus-field').remove());
    await pointer('pointerdown',47,512);await input(512);
    await page.setViewportSize({width:844,height:390});await input(0);
    await pointer('pointerdown',48,256);await input(256);
    // The same path is used on browsers without element fullscreen.
    await expand();await input(0);
    await page.locator('#unfull').tap();
    await page.setViewportSize({width:390,height:844});
    await button(256).tap();await input(0);
    console.log('PASS',profile,'multi-touch, slide, cancel, hide, blur and tap');

    await pointer('pointerdown',45,256);
    await page.evaluate(()=>{window.pads=[pad(0),null,pad(2,14)];});
    await overlay.waitFor({state:'hidden'});await input(512);assert.equal(await held(),0);
    await page.evaluate(()=>{window.pads=null;});
    await overlay.waitFor();await input(0);
    await page.evaluate(()=>{window.pads=[null,null,null,pad(3,15)];});
    await overlay.waitFor({state:'hidden'});await input(256);
    await page.evaluate(()=>{window.pads[3]=pad(3,10);});
    await input(null);
    await page.waitForFunction(()=>document.getElementById('gasTouch').getAttribute('aria-pressed')==='false');
    await page.evaluate(()=>{window.pads[3]=pad(3,15);});
    await page.waitForFunction(()=>window.masks[0]===256);
    await page.evaluate(()=>{window.pads[3]=pad(3,10);});
    await input(0);
    await page.evaluate(()=>{window.pads=[];});
    await overlay.waitFor();await input(0);
    console.log('PASS',profile,'gamepad takeover, blocked API, reconnect and touch fallback');

    await batterySetting(page,false,true);
    await page.reload();
    await overlay.waitFor();await input(0);
    await batterySetting(page,true);
    console.log('PASS',profile,'Battery saver defaults off and persists after reload');
    await beginReading(page,false);
    await finishReading(page,false,engine===chromium);
    await backupKeyboard(page);
    await compareReports(page);
    await page.evaluate(()=>window.track=[]);
    const press=async (bit,frames)=>{
      await button(bit).tap();
      if(frames)await page.waitForFunction(until=>window.gameFrame>=until,await page.evaluate(()=>window.gameFrame)+frames);
    };
    await press(4096,105);await press(32768,104);
    await press(1024,34);await press(32768);
    await page.locator('#start:enabled').waitFor().catch(async error=>{
      console.log(await page.evaluate(()=>[window.track,window.gameFrame,document.getElementById('stage').dataset.mode]),errors);
      throw error;
    });
    let peer;
    if(engine===chromium){
      // The phone hosts one seat. A separate profile takes the other seat
      // over a real loopback WebRTC connection without STUN or TURN.
      await page.locator('.seat').nth(1).getByText('Online').tap();
      const invitation=await page.getByLabel('Private invitation').inputValue();
      await page.locator('#close').tap();
      peer=await browser.newPage({serviceWorkers:'block'});
      peer.setDefaultTimeout(15000);
      peer.on('pageerror',e=>errors.push(e.message));
      await peer.route('**/*',routeLocal);
      await peer.addInitScript(key=>localStorage.setItem('family-tested',key),build);
      await peer.goto(invitation);
      await peer.locator('#select').waitFor();
      await peer.locator('#gameFile').setInputFiles({name:'game.rnrlib',mimeType:'application/octet-stream',buffer:library});
      await peer.locator('#join').click();
      await page.locator('#start:enabled').waitFor();
    }
    await page.evaluate(()=>{
      window.pads=[null,null,pad(2,9)];
      dispatchEvent(new Event('gamepadconnected'));
    });
    await page.locator('#pause').waitFor();
    await page.evaluate(()=>{window.pads=[];dispatchEvent(new Event('gamepaddisconnected'));});
    await overlay.waitFor();
    if(peer){
      await peer.waitForFunction(()=>Number(document.getElementById('stage').dataset.agreed)>=60);
      await layout(page);
      const cdp=await page.context().newCDPSession(page);
      const press=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
      const center=async (bit,id)=>{
        const {x,y,width,height}=await button(bit).boundingBox();
        return {x:x+width/2,y:y+height/2,id};
      };
      const left=await center(512,1),right=await center(256,1),gas=await center(32768,2);
      await press('touchStart',left);await input(512);
      await press('touchStart',left,gas);await input(512|32768);
      await press('touchMove',right,gas);await input(256|32768);
      assert.deepEqual(await page.evaluate(()=>window.masks),[256|32768|8,0,0,0]);
      await press('touchCancel');await input(0);
      assert.equal(await held(),0);
      await batteryRace(page,peer);
      await expand();
      await peer.locator('#pause').click();
      await page.locator('#lobby').waitFor();
      await page.locator('#unfull').waitFor({state:'hidden'});
      assert.equal(await page.locator('#stage.expanded').count(),0);
      console.log('PASS',profile,'one local seat online, two browser touches, steering slide and cancellation');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',profile,'title to lobby by touch, sparse controller Start, disconnected controller');
  }finally{
    await browser?.close();
    server.closeFamily();
    await rm(temp,{recursive:true,force:true});
  }
}

if(!process.argv.includes('--webkit'))await check(chromium,'Pixel 7',{channel:process.env.CHROME_CHANNEL||'chrome'});
if(!process.argv.includes('--chrome'))await check(webkit,'iPhone 13',{executablePath:process.env.RNR_WEBKIT});
