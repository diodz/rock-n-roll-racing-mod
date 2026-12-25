// Private integration run. All state and activation secrets belong to
// disposable contexts. Only --cloudflare-turn uses an external relay.
// --worker --auto-game uses the private library in a disposable R2 bucket.
// --worker --library also tests clearing and restoring it.
// --worker --race --edited --championship tests shared tracks and career recovery.
// --race --compare --relay --handoff tests hot path switches, mobile visibility
// changes and full network recovery on loopback. Add --phones for two
// mobile touch contexts and --lag for a simulated long-distance link.
// --race --field-sample --direct or --relay saves 60s loopback reports from both ends.
// --backup --migration imports a recorded 12A race with a new guest.
// --backup --migration=flow|first|previous|mobile|network|soundtrack|dealer|skid|divisions exercises later release journals.
import {createRequire} from 'node:module';
import {mkdtemp,rm,readFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {build,buildDir} from './family/test-build.mjs';
import {flowBuild,firstBuild,previousBuild,mobile17Build,network19Build,soundtrackBuild,dealer20Build,awardsBuild,skidBuild,twoDivisionBuild} from '../web/family/engine-pins.js';
import {openingBuild} from '../web/family/storage.js';
import {makeFamilyServer} from './family/server.mjs';
import {liveTurnBindings} from './family/test-turn-bindings.mjs';
import {SERIES,FIRST_TRACK,starterTrack} from '../web/track-data.js';
const migration=process.argv.includes('--migration')?'opening':process.argv.find(a=>a.startsWith('--migration='))?.slice(12);
if(migration!==undefined && !['opening','flow','first','previous','mobile','network','soundtrack','dealer','skid','divisions'].includes(migration))throw Error('Unknown migration fixture.');
if(migration && !process.argv.includes('--backup'))throw Error('Use --backup with --migration.');
const env=liveTurnBindings(), cloud=!!env.FAMILY_TURN_KEY_ID;
const library=process.argv.includes('--library');
const autoGame=library || process.argv.includes('--auto-game');
const custom=process.argv.includes('--creator');
const championship=process.argv.includes('--championship');
const edited=process.argv.includes('--edited')||custom||championship;
const racing=process.argv.includes('--race');
const cup={v:1,name:'Loopback Cup',tracks:[{...starterTrack(),name:'High Ridge'}],
  rounds:[{track:FIRST_TRACK,world:8,laps:2},{track:37,world:9,laps:1}]};
const [start,...tail]=cup.tracks[0].route;
cup.tracks[0].route=[start,...tail.reverse()];
if(autoGame && !process.argv.includes('--worker'))throw Error('Use --auto-game with --worker.');
const compare=process.argv.includes('--compare');
const direct=process.argv.includes('--direct');
const field=process.argv.includes('--field-sample');
if(field && (!racing || compare || cloud || (!direct && !process.argv.includes('--relay'))))
  throw Error('Use --field-sample --race with --direct or --relay in a disposable loopback run.');
if(direct&&(compare||cloud))throw Error('Use --direct on its own or with the local --relay fixture.');
const forced=!direct&&!compare && (cloud||process.argv.includes('--relay'));
const search=forced?'?relay=1':direct?'?direct=1':'';
const handoff=process.argv.includes('--handoff')?await import('./family/test-handoff.mjs'):null;
if(handoff && (!racing||!compare||!process.argv.includes('--relay')))throw Error('Use --race --compare --relay with --handoff.');
if(compare && !cloud && !process.argv.includes('--relay'))throw Error('Choose --relay or --cloudflare-turn for the comparison.');
const {chromium}=createRequire(import.meta.url)('playwright');
const temp=await mkdtemp(join(tmpdir(),'family-game-'));
const evidence=join(tmpdir(),'rnr-family-evidence');
await mkdir(evidence,{recursive:true});
const game=await readFile(new URL(autoGame?'../.local/build/game.rnrlib':"../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url));
const server=await makeFamilyServer({stateDir:temp,env,buildDir});
server.listen(0,'127.0.0.1');await once(server,'listening');
const bindings=autoGame?{...env,FAMILY_AUTO_GAME:'library'}:env;
const hosted=process.argv.includes('--worker') ?
  await (await import('./cloudflare/family-emulator.mjs')).familyEmulator(server.adminToken,bindings,autoGame?{game}:undefined):null;
const url=hosted ? hosted.site+'/' : 'http://127.0.0.1:'+server.address().port+'/';
const browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome',args:['--autoplay-policy=no-user-gesture-required','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows']});
const pages=[],errors=[];
const gameRequests=new Map();
const compatResponses=new Map();
async function checkGame(p,expected=1){
  if(!autoGame)return;
  assert.equal(gameRequests.get(p),expected,'Unexpected number of game downloads');
  assert.ok(await p.locator('#select').isHidden(),'File picker shown in automatic setup');
}
async function checkAssetReset(p){
  await p.locator('#options').click();
  const clear=p.getByRole('button',{name:'Clear downloaded game assets',exact:true});
  const [dialog]=await Promise.all([
    p.waitForEvent('dialog').then(async d=>{await d.accept();return d;}),
    clear.click()
  ]);
  assert.equal(dialog.type(),'confirm');
  assert.match(dialog.message(),/careers/i);
  await wait(p,'#downloadGame');
  assert.equal(await p.locator('#downloadGame').innerText(),'Load game');
  assert.equal(gameRequests.get(p),1,'Clearing assets immediately downloaded them again');
  const [response]=await Promise.all([p.waitForResponse(url+'family/game'),p.locator('#downloadGame').click()]);
  assert.ok((await response.body()).equals(game),'Expected the exact private .rnrlib file');
  await wait(p,'#sound',100000);
  await checkGame(p,2);
  assert.ok(await p.locator('#devices').isVisible(),'Clearing assets removed administrator access');
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const lag=process.argv.includes('--lag');
const relay=process.argv.includes('--relay')?await (await import('./family/test-relay.mjs')).localRelay():null;
const state=p=>p.evaluate(()=>[document.querySelector('#line').textContent,document.querySelector('#title').textContent,
  document.querySelector('#lobbyNote').textContent, document.querySelector('#alert').textContent,document.querySelector('#fps').textContent,
  {...document.querySelector('#stage').dataset}]);
async function shot(p,name){await p.screenshot({path:join(evidence,name+'.png')});}
async function checkVenue(p){
  const round=cup.rounds[0];
  // Only visible camera panes count. The other local seats can have hidden canvases.
  const intro=p.locator('.world-fx[data-world="'+round.world+'"]:visible .world-intro').first();
  await intro.waitFor({timeout:10000});
  assert.equal(await intro.locator('span').textContent(),'Round 1/'+cup.rounds.length);
  assert.equal(await intro.locator('strong').textContent(),cup.tracks[0].name);
}
async function wait(p,selector,timeout=40000){
  await p.waitForFunction(s=>document.querySelector(s)?.getClientRects().length>0 ||
    document.querySelector('#title')?.textContent==='Unable to start',selector,{timeout});
  if(await p.locator('#title').textContent()==='Unable to start')
    throw Error('Startup failed. '+await p.locator('#message').innerText());
}
async function player(href,mobile=false,historical=false){
  const ctx=await browser.newContext({viewport:mobile?{width:393,height:852}:{width:1152,height:820},hasTouch:mobile,isMobile:mobile});
  const p=await ctx.newPage();pages.push(p);
  if(handoff)await p.addInitScript(handoff.instrument);
  const guest=new URL(href).hash.startsWith('#race=');
  gameRequests.set(p,0);
  if(migration)ctx.on('response',response=>{
    const prefix=url+'family/build/';
    if(!response.url().startsWith(prefix) || !response.url().slice(prefix.length).includes('/'))return;
    if(!compatResponses.has(p))compatResponses.set(p,[]);
    compatResponses.get(p).push([response.url().slice(prefix.length),response.status()]);
  });
  if(relay)await ctx.route('**/family/ice',async route=>{
    const res=await route.fetch();
    assert.equal(res.status(),200);
    await route.fulfill({response:res,json:{iceServers:relay.iceServers,ttl:3600}});
  });
  // Emulate a 175 ms path with jitter and occasional dropped datagrams
  // at the browser send boundary. Real WebRTC connections stay on loopback.
  if(lag)await ctx.addInitScript(()=>{
    const original=RTCDataChannel.prototype.send;
    let i=0, ordered=0;
    RTCDataChannel.prototype.send=function(data){
      const fast=this.label==='inputs';
      if(fast && ++i%97===0)return;
      const now=performance.now(),delay=fast?87+(i*13%29)-14:87;
      const at=fast?now+delay:(ordered=Math.max(ordered+0.1,now+delay));
      setTimeout(()=>{if(this.readyState==='open')original.call(this,data);},at-now);
    };
  });
  p.on('console',m=>{if(['error','warning'].includes(m.type()))console.log(m.type(),m.text().slice(0,175));});
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',req=>{
    const location=new URL(req.url());
    if(location.pathname==='/family/game'){
      gameRequests.set(p,gameRequests.get(p)+1);
      if(!autoGame || req.url()!==url+'family/game' || req.method()!=='GET')errors.push('Unexpected game request');
    }
    if(location.origin!==new URL(url).origin && ['http:','https:'].includes(location.protocol))
      errors.push('Browser requested an external resource');
    if(req.url().includes('/local/')||req.postDataBuffer()?.length>16384)errors.push('Unexpected private request');
  });
  p.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname);});
  const cold=process.argv.includes('--cold');
  if(!cold)await ctx.addInitScript(build=>localStorage.setItem('family-tested',build),build);
  if(cold || migration){
    // Log timings only, with no input or career data.
    await ctx.addInitScript(()=>{
      window.Worker=class extends Worker{
        constructor(...args){
          super(...args);
          this.addEventListener('message',({data})=>{
            if(data.type==='tested')console.info('Race qualification '+JSON.stringify(data.test));
            if(data.type==='aligned')window.lastAlignment=[data.ticks,data.hash,data.nativeOnly,data.careerBuild];
          });
        }
      };
    });
    p.on('console',m=>{if(m.text().startsWith('Race qualification '))console.log(m.text());});
  }
  const [login]=await Promise.all([p.waitForResponse(url+'family/login'),p.goto(href)]);
  if(championship && guest && !historical){
    const {preview}=await login.json();
    assert.equal(preview.rules.rules.circuit,SERIES);
    assert.deepEqual(preview.rules.rules.series,cup,'Invitation changed the edited championship');
  }
  if(custom && guest && !historical){
    const preview=(await login.json()).preview;
    assert.equal(preview.names[8],'RIVER');
    assert.equal(preview.abilities[8],2);
    assert.deepEqual(preview.rules.rules.hiddenDrivers,[6,15]);
    assert.ok(!JSON.stringify(preview).includes('portrait') && !preview.rules.rules.drivers);
  }
  if(autoGame){
    assert.equal((await login.json()).autoGame,true);
    await wait(p,guest?'#join':'#sound',guest?8000:100000);
    await checkGame(p,guest?0:1);
  }else await wait(p,'#select',8000);
  // Only the first creator forces a route. An approved device starts
  // its own rooms using automatic routing.
  const expectedSearch=!historical && !href.includes('#device=')?search:'';
  assert.ok(p.url()===url+expectedSearch,'Invitation URL was not cleared');
  assert.match(await p.title(),/Family play/);
  await p.evaluate(()=>document.fonts.ready);
  await shot(p,mobile?'guest':'setup');
  if(!autoGame)await p.locator('#gameFile').setInputFiles({name:'game.sfc',mimeType:'application/octet-stream',buffer:game});
  return p;
}
async function tap(p,key){await p.keyboard.down(key);await sleep(85);await p.keyboard.up(key);}
async function importBackup(p,pass,buffer,name){
  await p.getByText('Import backup').click();
  await p.getByLabel('Passphrase').fill(pass);
  const [chooser]=await Promise.all([p.waitForEvent('filechooser'),p.getByText('Select backup').click()]);
  await chooser.setFiles({name:'test.rnrcareer',mimeType:'application/octet-stream',buffer});
  await p.locator('#body section').filter({hasText:name}).getByText('Continue').click();
  await wait(p,'#start:enabled',25000);
}
// P3 chooses NOVA. A voice queue input exercises the 12A transition.
// A later 60-tick held input produces distinct old and updated race hashes.
const fixture={
  divisions:{name:'Two divisions',build:twoDivisionBuild,role:'primary',hash:1135918572,ticks:4920},
  skid:{name:'Skid',build:skidBuild,role:'skid',hash:2571443624,ticks:4920},
  dealer:{name:'Phase 20',build:dealer20Build,role:'awards',hash:4075203308,ticks:4920},
  soundtrack:{name:'Soundtrack',build:soundtrackBuild,role:'awards',hash:3402656941,ticks:4920},
  network:{name:'Phase 19',build:network19Build,role:'awards',hash:3402656941,ticks:4920},
  mobile:{name:'Phase 17',build:mobile17Build,role:'awards',hash:3402656941,ticks:4920},
  opening:{name:'12A',build:openingBuild,role:'compat',hash:3262188057,ticks:4860},
  flow:{name:'12B-13',build:flowBuild,role:'compat',hash:932671019,ticks:4920},
  first:{name:'14A',build:firstBuild,role:'first',hash:932671019,ticks:4920},
  previous:{name:'14B',build:previousBuild,role:previousBuild===build?'primary':'previous',hash:63416984,ticks:4920}
}[migration];
async function historicalBackup(p,pass){
  return Buffer.from(await p.evaluate(async ({pass,race})=>{
    const storage=await import('/family/storage.js');
    const {original}=await import('/family/rules.js');
    const idle=n=>[n,0,0,0,0,0,0,0,0];
    function press(i,key=32768){
      const row=idle(1);
      row[i]=row[4+i]=key;
      return row;
    }
    const log=[idle(72),press(1),idle(356),press(1),idle(355),press(2),
      idle(285),press(3,512),idle(69),press(3),idle(355),press(4),idle(280),press(1),
      idle(440),press(2),idle(411),press(3),idle(341),press(4,512),idle(69),press(4),
      idle(435),press(1),idle(268),press(2),idle(268),press(3),idle(268),press(4),
      idle(306),[207,32768,32768,32768,32768,0,0,0,0],press(1,16384),idle(59)];
    if(race.ticks===4920)log.push([60,32896,32896,32896,32896,0,0,0,0]);
    const driver={name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],portrait:btoa('\x02'.repeat(2080)),voice:''};
    const rules={...original(),laps:[[1,2]],drivers:[driver],opponents:[1,2,9,5]};
    if(race.name==='Phase 20'){
      const {stockVehicles}=await import('/motorsport.js');
      rules.vehicles=stockVehicles();
      for(const v of rules.vehicles)v.paints=0x3fd;
      rules.vehicles[2].equipment=[3,2,7]; // The saved oil charge must still fire.
    }
    const saved=await storage.saveCareer({...race,seats:4,rules,log});
    if(saved.ticks!==race.ticks)throw Error('Historical input fixture changed');
    return [...new Uint8Array(await (await storage.exportCareer(saved.id,pass)).arrayBuffer())];
  },{pass,race:fixture}));
}
async function checkMigration(host,pass,backup){
  await host.locator('#pause').click();
  await host.locator('#exit').click();
  await host.locator('#careers').click();
  await host.getByText(/Back up your career before switching devices/).waitFor();
  await importBackup(host,pass,backup,fixture.name);
  await host.locator('.seat').nth(2).getByText('Online').click();
  const link=await host.getByLabel('Private invitation').inputValue();
  await host.locator('#close').click();
  const guest=await player(link,true,true);
  await guest.locator('#join').click();
  await wait(guest,'#lobby',100000);
  await wait(host,'#start:enabled',18000);
  assert.equal(compatResponses.size,0,'Compatibility code fetched before a historical resume');
  const {role}=fixture;
  const savedBuild=migration==='opening'?build:role==='awards'?awardsBuild:fixture.build;
  async function resume({hash,ticks}){
    await host.locator('#start').click();
    await Promise.all([host,guest].map(async p=>{
      await wait(p,'#pause',100000);
      assert.deepEqual(await p.evaluate(()=>window.lastAlignment),[ticks,hash,role!=='compat',savedBuild]);
      await p.waitForFunction(t=>{
        const view=document.querySelector('#stage').dataset;
        return view.racing==='true' && Number(view.agreed)>=t+60;
      },ticks);
    }));
  }
  await resume(fixture);
  for(const p of [host,guest])assert.deepEqual(compatResponses.get(p)?.sort()??[],
    role==='primary'?[]:[[role+'/rnr.js',200],[role+'/rnr.wasm',200]]);
  await host.locator('#pause').click();
  await wait(host,'#exit:enabled');
  const saved=await host.waitForFunction(async ({name,ticks})=>{
    const {careers}=await import('/family/storage.js');
    const entry=(await careers()).find(c=>c.name===name);
    return entry?.ticks>ticks && entry;
  },fixture);
  const progress=await host.evaluate(async (entry)=>{
    const {exportCareer,importCareer}=await import('/family/storage.js');
    const key=crypto.randomUUID();
    const backup=await importCareer(await exportCareer(entry.id,key),key);
    const {build,hash,ticks,legacyFlow,legacyOpening}=backup;
    return {build,hash,ticks,legacyFlow,legacyOpening};
  },saved);
  assert.equal(progress.build,savedBuild);
  assert.equal(progress.legacyFlow,migration==='opening');
  assert.equal(progress.legacyOpening,false);
  assert.equal(await guest.evaluate(async ()=>{
    const {careers}=await import('/family/storage.js');
    return (await careers()).length;
  }),0,'Guest kept a copy of the creator’s career');
  await host.reload();
  await wait(host,'#start:enabled',30000);
  await resume(progress);
  console.log('PASS',fixture.name,'encrypted backup, authenticated',role,'load, P3 guest and creator reload at',progress.ticks);
}
try{
  if(migration)for(const role of ['compat','first','previous','awards','skid'])for(const file of ['rnr.js','rnr.wasm']){
    const denied=await fetch(url+'family/build/'+role+'/'+file);
    assert.equal(denied.status,403,'Unauthenticated compatibility download');
  }
  const a=await player(url+search+'#admin='+server.adminToken,process.argv.includes('--phones'));
  await wait(a,'#sound',100000);
  console.log('title',await state(a));
  if(edited){
    await a.locator('#rules').click();
    await a.getByRole('button',{name:'Presets',exact:true}).click();
    await a.getByRole('button',{name:'Family',exact:true}).click();
    await a.getByRole('button',{name:'Vehicles',exact:true}).click();
    await a.locator('#panel button[data-index="2"]').click();
    assert.equal(await a.getByLabel('X button',{exact:true}).inputValue(),'3');
    assert.equal(await a.getByLabel('B button',{exact:true}).inputValue(),'6');
    assert.equal(await a.getByLabel('Y button',{exact:true}).inputValue(),'7');
    await a.getByRole('button',{name:'Race',exact:true}).click();
    if(championship){
      await a.getByRole('button',{name:'Track editor',exact:true}).click();
      await a.getByLabel('Championship',{exact:true}).fill(cup.name);
      await a.getByLabel('Track name',{exact:true}).fill(cup.tracks[0].name);
      await a.getByRole('button',{name:'Reverse',exact:true}).click();
      await a.getByLabel('Planet',{exact:true}).selectOption('8');
      await a.getByLabel('Laps',{exact:true}).selectOption('2');
      await shot(a,'championship');
      await a.getByRole('button',{name:'Add round',exact:true}).click();
      await a.getByLabel('Round track',{exact:true}).selectOption('37');
      await a.getByLabel('Planet',{exact:true}).selectOption('9');
      await a.getByLabel('Laps',{exact:true}).selectOption('1');
      await a.getByRole('button',{name:'Use championship',exact:true}).click();
    }else await a.getByLabel('Track laps').fill('1=3');
    if(championship && custom){
      await a.getByLabel('Game mode',{exact:true}).selectOption('1');
      assert.equal(await a.getByLabel('Number of races').inputValue(),'2');
      await a.getByRole('button',{name:'Fleet',exact:true}).click();
      for(const name of ['Kestrel','Atlas'])await a.getByRole('button',{name:'Add '+name}).click();
      await shot(a,'fleet');
    }
    await a.getByRole('button',{name:'Difficulty',exact:true}).click();
    assert.equal(await a.getByLabel('Computer drivers',{exact:true}).inputValue(),'0');
    if(custom){
      await a.getByRole('button',{name:'Drivers',exact:true}).click();
      for(let i=0;i<9;i++){
        await a.getByRole('button',{name:'Add driver',exact:true}).click();
        await a.getByLabel('Driver name',{exact:true}).fill(i===8?'River':'Test '+(i+1));
        await a.getByLabel('Computer role',{exact:true}).selectOption(String((i+1)%9));
        // Keep this boss on the grid while excluding it from player picks.
        if(i===0)await a.locator('.cc-creator').getByLabel('Available for selection').uncheck();
        if(i===8)await a.getByLabel('Driver ability',{exact:true}).selectOption('2');
        // Feed the hand-drawn helmet back through the photo workflow for a
        // full-size roster. This exercises >64 KiB room and backup transfers.
        const face=a.locator('.cc-portrait canvas');
        const png=await face.evaluate(c=>c.toDataURL().split(',')[1]);
        await a.getByLabel('Upload portrait').setInputFiles({
          name:'helmet.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
        await a.locator('.cc-portrait canvas[width="128"]').waitFor();
      }
      await shot(a,'creator');
      await a.locator('.ed-drivers [data-index="6"]').click();
      await a.locator('.ed-profile').getByLabel('Available for selection').uncheck();
    }
    await a.getByText('Use these rules').click();
    await wait(a,'#sound',35000);
    if(championship){
      await a.locator('#panel').waitFor({state:'hidden'});
      const applied=await a.evaluate(()=>JSON.parse(localStorage.getItem('family-applied-rules-v2')));
      assert.equal(applied.circuit,SERIES);
      assert.deepEqual(applied.series,cup,'Editor changed the authored championship');
    }
    if(custom)assert.ok(await a.evaluate(()=>localStorage.getItem('family-applied-rules-v2').length>65536));
  }
  await sleep(550);await tap(a,'g');await sleep(1700);await tap(a,'d');
  await sleep(1800);await tap(a,'ArrowDown');await sleep(550);await tap(a,'d');
  await wait(a,'#lobby',7000);
  assert.ok(await a.locator('#rules').isHidden());
  console.log('host setup',await state(a));
  await a.locator('.seat').nth(1).getByText('Online').click();
  const link=await a.getByLabel('Private invitation').inputValue();
  await a.locator('#close').click();
  await shot(a,'lobby');
  const b=await player(link,true);
  await wait(b,'#join');
  assert.ok(await b.locator('#rules').isHidden());
  if(edited){
    const summary=await b.locator('#preview').innerText();
    assert.match(summary,/Dirt Devil · Rogue Missile, Lightning Nitro, Locust Jump Jets/);
    assert.match(summary,/All nine dealer colors/);
    if(custom){
      assert.match(summary,/RIVER · Reserve/);
      assert.match(summary,/Hidden from selection · Olaf, TEST 1/);
    }
    if(championship){
      if(custom){
        assert.match(summary,/P1 · Kestrel/);
        assert.match(summary,/P2 · Atlas/);
        assert.match(summary,/Points Cup · 2 races/);
      }
      assert.ok(summary.includes(cup.name));
      assert.match(summary,/1\. High Ridge · Helion · 2 laps/);
      assert.match(summary,/2\. Switchback 37 · Vesper · 1 lap/);
    }else assert.match(summary,/Track 1 · 3 laps/);
    assert.match(summary,/\$50,000 starting cash/);
    assert.match(summary,/\$4,000/);
    assert.match(summary,/Opponents · Match game difficulty/);
  }
  await shot(b,'preview');
  await checkGame(b,0);
  await b.locator('#join').click();
  await wait(b,'#lobby',100000);
  await checkGame(b);
  await wait(a,'#start:enabled',18000);
  if(compare){
    await a.locator('#network').click();
    await a.locator('#stats').getByText(/Setup median · Direct .* · Relay /).waitFor({timeout:5000});
    await a.locator('#close').click();
  }
  console.log('paired',await state(b));
  await a.locator('#start').click();
  await wait(b,'#pause',14000);
  await a.waitForFunction(()=>Number(document.querySelector('#stage').dataset.agreed)>=60,null,{timeout:13000});
  console.log('synced',await state(a),await state(b));
  await shot(b,'phone');
  await wait(b,'#touch',2500);
  await b.evaluate(()=>Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>[
    {index:0,id:'Test Xbox',connected:true,mapping:'standard',buttons:Array(17).fill({value:0,pressed:false}),axes:[0,0,0,0]}
  ]}));
  await b.waitForSelector('#touch',{state:'hidden',timeout:2500});
  await b.evaluate(()=>delete navigator.getGamepads);
  await wait(b,'#touch',2500);
  if(racing){
    if(custom){
      for(let i=0;i<16 && (await state(a))[5].mode!=='24';i++){
        await tap(a,'d');await sleep(1100);
      }
      assert.equal((await state(a))[5].mode,'24');
      await sleep(700);await tap(a,'ArrowLeft');await sleep(1500);
      await shot(a,'custom-selection');await shot(b,'custom-guest');
      assert.equal((await state(b))[5].hero,'23');
      await tap(a,'d');
    }
    for(let i=0;i<85;i++){
      const [aa,bb]=await Promise.all(pages.map(state));
      if(aa[0]==='Race paused'||bb[0]==='Race paused')throw Error('Connection interrupted before the start.');
      if(i%5===0)console.log('driving',aa[4],aa[5],bb[4],bb[5]);
      if(aa[5].racing==='true'&&bb[5].racing==='true')break;
      await Promise.all(pages.map(p=>tap(p,'d')));await sleep(1050);
    }
    assert.equal((await state(a))[5].racing,'true');
    if(championship)await Promise.all([checkVenue(a),checkVenue(b)]);
    // The host drives hands-free. The guest switches to manual gas mid-race.
    const guestGas=b.locator('#gasTouch');
    assert.equal(await guestGas.getAttribute('aria-pressed'),'true');
    await guestGas.tap();
    assert.equal(await guestGas.getAttribute('aria-pressed'),'false');
    assert.equal(await a.locator('#gasTouch').getAttribute('aria-pressed'),'true');
    await b.keyboard.down('d');await sleep(1500);
    await b.keyboard.down('ArrowRight');await sleep(300);await b.keyboard.up('ArrowRight');
    const start=performance.now();
    for(let n=0;n<32 || (field && performance.now()-start<62000);n++){
      if(n%8===0)assert.ok(await a.locator('#pause').isVisible(),'Interrupted during steering');
      await Promise.all([tap(a,n%2?'ArrowLeft':'ArrowRight'),tap(b,n%2?'ArrowRight':'ArrowLeft')]);
      await sleep(305);
    }
    await sleep(2000);await b.keyboard.up('d');
    await guestGas.tap();
    assert.equal(await guestGas.getAttribute('aria-pressed'),'true');
    await shot(a,'race');await shot(b,'guest-race');
    if(handoff)await handoff.check(a,b,()=>shot(b,'phone-recovery'));
  }
  await a.locator('#network').click();
  await sleep(1200);console.log('stats',await a.locator('#stats').innerText());
  const report=await a.locator('#stats').innerText();
  assert.match(report,compare?/ · (direct|relay)/:forced?/ · relay/:/ · direct/);
  if(direct)assert.match(report,/Direct-only mode/);
  if(handoff)assert.match(report,/6 recoveries/);
  if(compare)assert.match(report,/Setup median · Direct .* · Relay /);
  if(field || handoff){
    const [download]=await Promise.all([a.waitForEvent('download'),a.getByText('Download report').click()]);
    const result=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(result.version,2);
    assert.equal(result.sessionDevicesSampled,2);
    assert.equal(result.session.mismatches,0);
    assert.equal(result.session.recovery.resumed,handoff?6:0);
    if(handoff){
      const events=result.session.events.map(e=>e.reason);
      for(const reason of ['switch-direct','switch-relay','peer-away','resumed'])
        assert.ok(events.includes(reason),'Missing network report event '+reason);
    }
    if(field){
      const {summarize}=await import('../web/family/compare-network.js');
      const {route,localMask}=summarize(result);
      assert.equal(route,direct?'direct':'relay');
      assert.equal(localMask,1);
      await b.locator('#network').click();
      const [peerFile]=await Promise.all([b.waitForEvent('download'),b.getByText('Download report').click()]);
      const other=summarize(JSON.parse(await readFile(await peerFile.path(),'utf8')));
      assert.equal(other.route,route);
      assert.equal(other.localMask,2);
      await b.locator('#close').click();
      await download.saveAs(join(evidence,'loopback-'+route+'.json'));
      await peerFile.saveAs(join(evidence,'loopback-peer-'+route+'.json'));
      console.log('PASS loopback samples on both screens via',route);
    }
  }
  await shot(a,'stats');await a.locator('#close').click();
  if(handoff){
    await handoff.manualOverride(a,b);
    await a.locator('#start').click();await wait(b,'#pause',12000);
    await a.waitForFunction(()=>Number(document.querySelector('#stage').dataset.agreed)>
      window.handoff.aligned.at(-1)[1],null,{timeout:10000});
    console.log('PASS manual recovery override, then explicit resume');
  }
  if(await a.locator('#pause').isVisible())await a.locator('#pause').click();
  else throw Error('Unexpected pause before the recovery test.');
  await wait(b,'#lobby',5000);await wait(a,'#start:enabled',7000);
  await a.locator('#start').click();await wait(b,'#pause',12000);await sleep(2300);
  console.log('resumed',await state(a),await state(b));
  await b.reload();
  await wait(a,'#lobby',8000);await wait(b,'#lobby',15000);await wait(a,'#start:enabled',12000);
  await checkGame(b);
  await a.locator('#start').click();await wait(b,'#pause',100000);
  await sleep(2200);console.log('rejoined',await state(a),await state(b));
  if(championship&&racing)await checkVenue(b);
  await a.locator('#pause').click();await wait(a,'#exit:enabled');
  await a.reload();await wait(a,'#start:enabled',30000);
  await checkGame(a);
  assert.equal(await a.locator('#start').innerText(),'Resume');
  await a.locator('#start').click();await wait(b,'#pause',100000);
  await sleep(2300);console.log('creator reloaded',await state(a),await state(b));
  await a.locator('#pause').click();await wait(a,'#lobby');
  await a.locator('#exit').click();await wait(a,'#careers');
  // The same saved career must still resume after the library has been replaced.
  if(library)await checkAssetReset(a);
  await a.locator('#careers').click();await wait(a,'#body section');
  await shot(a,'career');
  assert.match(await a.locator('#body').innerText(),/Family race/);
  await a.locator('#body section').first().getByText('Continue').click();
  await wait(a,'#start:enabled',10000);
  await a.locator('#start').click();
  await wait(a,'#pause',40000);
  await sleep(2500);
  console.log('resumed career on one screen',await state(a));
  if(racing)assert.equal(await a.locator('#screens').getAttribute('data-count'),'2');
  if(championship&&racing){
    await checkVenue(a);
    console.log('PASS edited championship, guest preview, racing on both devices, reconnect and local career');
  }
  if(process.argv.includes('--backup')){
    await a.locator('#pause').click();await a.locator('#exit').click();
    await a.locator('#careers').click();
    await a.getByText('Export latest').click();
    const pass=crypto.randomUUID();
    await a.getByLabel('Passphrase').fill(pass);
    const [download]=await Promise.all([a.waitForEvent('download'),a.getByText('Download backup').click()]);
    const backup=await readFile(await download.path());
    assert.equal(backup.includes(game),false);
    const historical=migration && await historicalBackup(a,pass);
    await a.locator('#devices').click();
    await a.getByText('Create approval link').click();
    const approval=await a.getByLabel('Private invitation').inputValue();
    await a.close();await b.close();
    const c=await player(approval);
    await wait(c,'#sound',100000);
    await c.locator('#careers').click();
    await c.getByText('Import backup').waitFor();
    assert.equal(await c.locator('#body section').count(),0);
    await importBackup(c,pass,backup,'Family race');
    await c.locator('#start').click();
    await wait(c,'#pause',100000);
    if(racing)await c.waitForFunction(()=>document.getElementById('stage').dataset.racing==='true');
    console.log('PASS approved browser hosted and restored the encrypted backup with the first two browsers closed');
    if(migration)await checkMigration(c,pass,historical);
  }
  assert.deepEqual(errors,[]);
  if(autoGame){
    for(const p of pages)assert.equal(gameRequests.get(p),library && p===a?2:1);
    console.log('PASS one initial download per browser, guest waits for Join, reload uses the cached copy');
    if(library)console.log('PASS explicit library reload preserved administrator access and the playable career');
  }
  console.log('PASS real game, '+(compare?'automatic':direct?'direct only':cloud?'Cloudflare TURN':relay?'TURN':'direct')+' WebRTC, pause, refresh, career',evidence);
}catch(e){
  console.log('Browser errors',errors);
  for(const [i,p] of pages.entries()){
    if(p.isClosed())continue;
    console.log('At failure',i,await state(p).catch(()=>null));
    await shot(p,'failure-'+i).catch(()=>{});
  }
  throw e;
}finally{
  await browser.close();await relay?.close();await server.closeFamily();await hosted?.emulator.dispose();await rm(temp,{recursive:true,force:true});
}
