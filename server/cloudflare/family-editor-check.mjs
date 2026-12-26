// Run after family-stage.mjs with the local family engine and game copy.
// Disposable profiles talk only to the local Worker. No production invitations.
import assert from 'node:assert/strict';
import {nativeBuild as build} from '../../web/family/engine-pins.js';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {familyEmulator} from './family-emulator.mjs';
import {teamKey} from '../family/assets.mjs';
import {createEditorModel} from '../../web/family/editor-model.js';
import {familyVehicles} from '../../web/motorsport.js';
import {fields,fingerprint,fromPreset,original} from '../../web/family/rules.js';
import {SERIES,firstSeries,chileSeries} from '../../web/track-data.js';

const {chromium}=createRequire(import.meta.url)('playwright');
const game=await readFile(new URL("../../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url));
const evidence=new URL('../../.cache/family-editor-check/',import.meta.url);
await mkdir(evidence,{recursive:true});
const {site,token,emulator}=await familyEmulator();
const errors=[];
let browser;

async function tab(url,mobile=false) {
  assert.equal(new URL(url).origin,site);
  const p=await browser.newPage({
    viewport:mobile?{width:390,height:844}:{width:1280,height:840},
    isMobile:mobile,hasTouch:mobile,acceptDownloads:true
  });
  p.setDefaultTimeout(12000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error'||m.type()==='warning')errors.push(m.text().slice(0,160));});
  p.on('dialog',d=>d.accept());
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
  await p.route('**/*',route=>{
    const req=route.request(), u=new URL(req.url());
    if(u.origin!==site || (req.postDataBuffer()?.length||0)>16384) {
      errors.push('Unexpected request from editor');
      return route.abort();
    }
    return route.continue();
  });
  await p.addInitScript(build=>{
    // Skip the one-time speed check. Observe the real engine acknowledging
    // the rules it actually loaded, without exposing the local game bytes.
    localStorage.setItem('family-tested',build);
    window.loadedRules=[];
    window.Worker=class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message',({data})=>{
          if(data.type==='loaded')window.loadedRules.push(data.rulesId);
        });
      }
    };
  },build);
  await p.goto(url).catch(()=>{throw Error('Could not open the local test page.');});
  await p.waitForFunction(()=>document.querySelector('#title').textContent!=='Connecting…');
  assert.ok(p.url()===site+'/','Invitation must be cleared from the location');
  assert.equal(await p.evaluate(()=>performance.getEntriesByName(location.origin+'/family/editor.js').length),
    0,'The editor should only load on demand');
  assert.match(await p.title(),/Family play/);
  assert.equal(await p.locator('vite-error-overlay,nextjs-portal').count(),0);
  return p;
}

const button=(p,name)=>p.locator('#panel').getByRole('button',{name,exact:true});
const click=(p,name)=>button(p,name).click();
const field=(p,name)=>p.locator('[id="field-'+name+'"]');
const input=(p,name)=>p.getByLabel(name,{exact:true});
const fill=(p,name,value)=>field(p,name).fill(String(value));

async function ready(p,rules,count=1) {
  await p.waitForFunction(count=>window.loadedRules.length>=count,count,{timeout:35000});
  await p.locator('#sound').waitFor();
  assert.equal(await p.evaluate(()=>window.loadedRules.at(-1)),await fingerprint(rules));
}

async function setup(p) {
  await p.locator('#select').waitFor();
  assert.ok(await p.locator('#rules').isHidden(),'Editor requires the device’s verified game copy');
  await p.locator('#gameFile').setInputFiles({name:'game.sfc',mimeType:'application/octet-stream',buffer:game});
  await ready(p,original());
}

async function open(p) {
  await p.locator('#rules').click();
  await p.getByRole('heading',{name:'Gameplay editor',exact:true}).waitFor();
  await input(p,'Circuit').waitFor();
  await p.evaluate(()=>document.fonts.ready);
}

async function apply(p,rules) {
  const count=await p.evaluate(()=>window.loadedRules.length);
  await click(p,'Use these rules');
  await p.locator('#panel').waitFor({state:'hidden'});
  await ready(p,rules,count+1);
}

async function resetComputers(p,level) {
  await click(p,'Difficulty');
  assert.equal(await input(p,'Computer drivers').inputValue(),String(level));
  await click(p,'Reset computer drivers');
  assert.equal(await input(p,'Computer drivers').inputValue(),'0');
  for(let i=1;i<=4;i++){
    assert.equal(await input(p,'P'+i+' driving style').inputValue(),'0');
    assert.ok(await input(p,'P'+i+' skill').isDisabled());
  }
}

async function shot(p,name) {
  const panel=p.locator('#panel');
  const fit=await panel.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=-1 && r.top>=-1 && r.right<=innerWidth+1 && r.bottom<=innerHeight+1 &&
      el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth+1;
  });
  assert.ok(fit,'Editor overflows at '+name);
  await panel.screenshot({path:fileURLToPath(new URL(name+'.png',evidence))});
}

async function importPreset(p,buffer) {
  const [picker]=await Promise.all([p.waitForEvent('filechooser'),click(p,'Import')]);
  const previous=p.locator('#panel input[type=file]');
  const control=await previous.elementHandle();
  await picker.setFiles({name:'gameplay.json',mimeType:'application/json',buffer});
  // A valid import re-renders Presets, an invalid one shows an alert.
  await p.waitForFunction(el=>!el.isConnected||el.closest('dialog').querySelector('[role=alert]')?.textContent,control);
  await control.dispose();
}

try {
  browser=await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});
  const visitor=await tab(site+'/');
  assert.equal(await visitor.locator('#title').textContent(),'Invitation required');
  assert.ok(await visitor.locator('#rules').isHidden());
  await visitor.close();

  const p=await tab(site+'/#admin='+token);
  await setup(p);
  await open(p);
  await shot(p,'desktop-race');
  const course=p.locator('.course-preview');
  assert.ok(await course.isHidden());
  await input(p,'Circuit').selectOption({label:'Switchback 37'});
  assert.ok(await course.getByRole('img',{name:/Switchback 37/}).isVisible());
  assert.match(await course.innerText(),/3 laps\s*3 hills · 9 pickups/);
  await input(p,'Track laps').fill('256=4');
  assert.ok(await button(p,'Use these rules').isDisabled(),'Unknown track IDs must be blocked');
  await input(p,'Track laps').fill('37=4');
  assert.equal(await course.locator('strong').innerText(),'4 laps');
  const extra={...original(),circuit:37,laps:[[37,4]]};
  await apply(p,extra);
  await p.reload();
  await ready(p,extra);
  await open(p);
  assert.equal(await input(p,'Circuit').inputValue(),'37');
  assert.equal(await input(p,'Track laps').inputValue(),'37=4');
  assert.equal(await course.locator('strong').innerText(),'4 laps');
  await input(p,'Speed').selectOption('110');
  await input(p,'Circuit').selectOption('3');
  assert.ok(await course.isHidden());
  await input(p,'Track laps').fill('1=3, 1=9');
  assert.ok(await button(p,'Use these rules').isDisabled(),'Duplicate track IDs must be blocked');
  await input(p,'Track laps').fill('1=3, 36=5');
  await click(p,'Presets');
  await click(p,'Family');
  assert.equal(await button(p,'Family').getAttribute('aria-pressed'),'true');
  await click(p,'Race');
  assert.equal(await input(p,'Shortcuts').inputValue(),'6');
  await click(p,'Difficulty');
  assert.equal(await input(p,'Computer drivers').inputValue(),'0');
  await input(p,'Computer drivers').selectOption('3');
  assert.ok(await input(p,'P3 skill').isDisabled());
  await input(p,'P3 driving style').selectOption({label:'Aggressive'});
  assert.equal(await input(p,'P3 skill').inputValue(),'1');
  await input(p,'P3 skill').selectOption({label:'Expert'});
  await click(p,'Presets');
  await click(p,'Family');
  await click(p,'Difficulty');
  assert.equal(await input(p,'Computer drivers').inputValue(),'3');
  assert.equal(await input(p,'P3 driving style').inputValue(),'3');
  assert.equal(await input(p,'P3 skill').inputValue(),'2');
  await resetComputers(p,3);

  // Visit every tunable including every car, driver and equipment group.
  const seen=new Set();
  async function collect() {
    const keys=await p.locator('#panel [id^="field-"]:visible').evaluateAll(inputs=>
      inputs.map(el=>el.id.slice(6)));
    for(const key of keys)seen.add(key);
  }
  await click(p,'Economy');
  await collect();
  assert.equal(await field(p,'startingCash').inputValue(),'50000');
  await fill(p,'startingCash',1000);
  assert.ok(await button(p,'Use these rules').isDisabled(),'Must be able to afford a starting car');
  await fill(p,'startingCash',62000);
  await fill(p,'prize.4',6500);
  assert.ok(await button(p,'Use these rules').isDisabled(),'Money must use $1,000 steps');
  await fill(p,'prize.4',6000);
  await click(p,'Reset Race rewards');
  assert.equal(await field(p,'prize.4').inputValue(),'0');
  assert.equal(await field(p,'startingCash').inputValue(),'62000');
  await fill(p,'prize.4',6000);
  await shot(p,'desktop-economy');
  for(const [section,count] of [['Vehicles',6],['Drivers',15]]) {
    await click(p,section);
    for(let i=0;i<count;i++) {
      const pick=p.locator('#panel button[data-index="'+i+'"]');
      await pick.click();
      assert.equal(await pick.getAttribute('aria-pressed'),'true');
      await collect();
      if(section==='Vehicles' && i===2) {
        assert.equal(await input(p,'X button').inputValue(),'3');
        assert.equal(await input(p,'B button').inputValue(),'6');
        assert.equal(await input(p,'Y button').inputValue(),'7');
        await fill(p,'car.2.price',25000);
        await fill(p,'car.2.topSpeed',39);
        await shot(p,'desktop-vehicles');
      }
      if(section==='Vehicles' && i===5){
        assert.equal(await pick.getAttribute('aria-label'),'Pocket Rocket');
        assert.equal(await input(p,'X button').inputValue(),'8');
        assert.equal(await input(p,'B button').inputValue(),'9');
        assert.equal(await input(p,'Y button').inputValue(),'7');
        assert.equal(await field(p,'car.3.price').inputValue(),'18000');
        assert.equal(await input(p,'Armor level 0 health').inputValue(),'5');
      }
    }
  }
  await fill(p,'driver.14.topSpeed',4);
  assert.equal(await field(p,'driver.14.acceleration').inputValue(),'1');
  assert.equal(await field(p,'driver.14.jump').getAttribute('step'),'0.125');
  await fill(p,'driver.14.jump',0.1);
  assert.ok(await button(p,'Use these rules').isDisabled());
  assert.match(await p.locator('.ed-status').textContent(),/0–2 in steps of 0\.125/);
  await input(p,'Jump slider').fill('1.125');
  assert.equal(await field(p,'driver.14.jump').inputValue(),'1.125');
  await shot(p,'desktop-drivers');
  await click(p,'Upgrades');
  for(const part of ['Engine','Tires','Armor','Suspension','Equipment']) {
    await click(p,part);
    await collect();
    if(part==='Armor') {
      await fill(p,'upgrade.health.1',12);
      assert.ok(await button(p,'Use these rules').isDisabled(),'Armor cannot weaken at the next level');
      await fill(p,'upgrade.health.1',9);
    }
  }
  await fill(p,'price.nitro',17000);
  await click(p,'Difficulty');
  await collect();
  await input(p,'Computer drivers').selectOption('2');
  await input(p,'P4 driving style').selectOption({label:'Cautious'});
  await input(p,'P4 skill').selectOption({label:'Beginner'});
  const opponents=[0,0,0,4];
  await shot(p,'desktop-computer-drivers');
  await fill(p,'points.multi.0',1200);
  const missing=fields.filter(([key,lo,hi])=>lo!==hi&&!seen.has(key)).map(([key])=>key);
  assert.deepEqual(missing,[],'Missing editable controls');

  await click(p,'Presets');
  const name='Friday league';
  await click(p,'New preset');
  await input(p,'Preset name').fill(name);
  await click(p,'Save preset');
  await button(p,name).waitFor();
  await shot(p,'desktop-presets');
  await click(p,'New preset');
  await input(p,'Preset name').fill(name.toUpperCase());
  await click(p,'Save preset');
  await p.getByText(/already in use/).waitFor();
  await click(p,'Cancel');
  const [download]=await Promise.all([p.waitForEvent('download'),click(p,'Export')]);
  const data=await readFile(await download.path());
  assert.ok(data.length<65536 && !data.includes(game) && !data.includes(token));
  const preset=JSON.parse(data);
  assert.deepEqual(Object.keys(preset).sort(),['race','values','version']);
  const vehicles=familyVehicles();
  const familyDefaults={wheelSkills:true,jetSkips:6};
  assert.deepEqual(preset.race,{speed:110,circuit:3,laps:[[1,3],[36,5]],opponents,vehicles,...familyDefaults});
  assert.equal(Object.keys(preset.values).length,152);
  for(const [key,value] of Object.entries({startingCash:62000,'prize.4':6000,'car.2.price':25000,
    'car.2.topSpeed':39,'driver.14.topSpeed':4,'driver.14.jump':9,'upgrade.health.1':9,'price.nitro':17000,
    'points.multi.0':1200,difficulty:2}))assert.equal(preset.values[key],value,key);
  const edited={...fromPreset(preset),...preset.race};
  await apply(p,edited);
  await p.reload();
  await ready(p,edited);
  await open(p);
  assert.equal(await input(p,'Speed').inputValue(),'110');
  assert.equal(await input(p,'Circuit').inputValue(),'3');
  await click(p,'Presets');
  await click(p,'Original');
  await click(p,'Difficulty');
  assert.equal(await input(p,'P4 driving style').inputValue(),'2');
  assert.equal(await input(p,'P4 skill').inputValue(),'0');
  await resetComputers(p,2);
  await apply(p,original());
  await open(p);
  await click(p,'Presets');
  await click(p,name);
  assert.equal(await button(p,name).getAttribute('aria-pressed'),'true');
  await click(p,'Difficulty');
  assert.equal(await input(p,'Computer drivers').inputValue(),'0');
  assert.ok(await input(p,'P4 skill').isDisabled(),'Personal presets must keep the host profiles');
  const follow={...fromPreset({version:1,values:{...preset.values,difficulty:0}}),speed:110,circuit:3,laps:[[1,3],[36,5]],vehicles,...familyDefaults};
  await apply(p,follow);

  await open(p);
  await click(p,'Presets');
  await click(p,'Delete '+name);
  await click(p,'Delete preset');
  assert.equal(await button(p,name).count(),0);
  await p.reload();
  await ready(p,follow);
  await open(p);
  await click(p,'Presets');
  assert.equal(await button(p,name).count(),0);
  await importPreset(p,Buffer.from('{"version":1,"values":{}}'));
  await p.getByText(/preset exported by/).waitFor();
  await click(p,'Original');
  await importPreset(p,data);
  await click(p,'Difficulty');
  assert.equal(await input(p,'Computer drivers').inputValue(),'0');
  assert.equal(await input(p,'P4 driving style').inputValue(),'2');
  assert.equal(await input(p,'P4 skill').inputValue(),'0');
  await click(p,'Race');
  assert.equal(await input(p,'Speed').inputValue(),'110');
  assert.equal(await input(p,'Circuit').inputValue(),'3');
  assert.equal((await input(p,'Track laps').inputValue()).replaceAll(' ',''),'1=3,36=5');
  await click(p,'Drivers');
  await p.locator('#panel button[data-index="14"]').click();
  assert.equal(await field(p,'driver.14.topSpeed').inputValue(),'4');
  assert.equal(await field(p,'driver.14.jump').inputValue(),'1.125');
  await p.locator('#close').click();

  // A custom-only draft has no scalar settings. The engine should accept it
  // on apply and reload, and the preset should keep its own copy of the data.
  await open(p);
  await click(p,'Presets');
  await click(p,'Original');
  await click(p,'Drivers');
  await click(p,'Add driver');
  await input(p,'Driver name').fill('Áster');
  await input(p,'Home planet').fill('Luna');
  await input(p,'Computer role').selectOption('1');
  await p.locator('.cc-creator').getByLabel('Jump',{exact:true}).fill('13');
  assert.deepEqual(await p.locator('.cc-bonuses span').allTextContents(),['+1','+1','+0','+1.625']);
  await shot(p,'desktop-creator');
  // One-pixel accents in the upload must survive independently at 2×.
  // Start with the generated helmet so no game assets enter the preset.
  const face=p.locator('.cc-portrait canvas');
  const upload=await face.evaluate(helmet=>{
    const image=document.createElement('canvas');
    image.width=image.height=128;
    const ctx=image.getContext('2d');
    ctx.imageSmoothingEnabled=false;
    ctx.drawImage(helmet,0,0,128,128);
    ctx.fillStyle='#ff5020';
    ctx.fillRect(0,0,1,1);ctx.fillRect(3,0,1,1);
    return image.toDataURL().split(',')[1];
  });
  await input(p,'Upload portrait').setInputFiles({
    name:'helmet.png',mimeType:'image/png',buffer:Buffer.from(upload,'base64')});
  await input(p,'Zoom').waitFor();
  assert.equal(await face.getAttribute('width'),'128');
  await click(p,'Add driver');
  assert.ok(await input(p,'Computer role').evaluate(select=>select.options[1].disabled));
  await input(p,'Driver name').fill('ASTER');
  assert.ok(await button(p,'Use these rules').isDisabled());
  await click(p,'Remove driver');
  await click(p,'Presets');
  await click(p,'New preset');
  await input(p,'Preset name').fill('Lunar League');
  await click(p,'Save preset');
  const [rosterFile]=await Promise.all([p.waitForEvent('download'),click(p,'Export')]);
  const json=await readFile(await rosterFile.path());
  const {drivers}=JSON.parse(json);
  assert.equal(drivers.length,1);
  const [first]=drivers;
  assert.deepEqual([first.name,first.planet,first.role,first.bonus],['ASTER','LUNA',1,[1,16,13,0]]);
  assert.equal(Buffer.from(first.portrait,'base64').length,2080);
  const detail=Buffer.from(first.hd,'base64');
  assert.equal(detail.length,8192);
  assert.ok(detail[1]>0 && detail[1]<16);
  assert.equal(detail[0],detail[1]<<4);
  const custom={...original(),drivers};
  await apply(p,custom);
  await p.reload();
  await ready(p,custom);
  await open(p);
  await click(p,'Drivers');
  await click(p,'ASTER');
  await input(p,'Driver name').fill('TEAL');
  await click(p,'Presets');
  await click(p,'Lunar League');
  await click(p,'Drivers');
  await click(p,'ASTER');
  assert.equal(await input(p,'Driver name').inputValue(),'ASTER');
  await p.locator('#close').click();

  // A different approved device starts fresh. Desktop JSON does not override
  // race choices. A family preset can also transfer its custom roster.
  await p.locator('#devices').click();
  await click(p,'Create approval link');
  const link=await input(p,'Private invitation').inputValue();
  assert.ok(link.startsWith(site+'/#device='));
  await p.locator('#close').click();
  const phone=await tab(link,true);
  assert.ok(await phone.locator('#devices').isHidden());
  await setup(phone);
  await open(phone);
  await shot(phone,'phone-race');
  // A hidden driver stays editable after the new rules survive a page reload.
  const withoutOlaf={...original(),hiddenDrivers:[6]};
  const available=phone.locator('.ed-profile').getByRole('checkbox',{name:'Available for selection',exact:true});
  await click(phone,'Drivers');
  await button(phone,'Olaf').tap();
  assert.ok(await available.isChecked());
  await available.tap();
  assert.ok(!await available.isChecked());
  assert.equal(await phone.locator('.ed-roster-count').textContent(),'14 of 15 drivers available');
  await apply(phone,withoutOlaf);
  await phone.reload();await ready(phone,withoutOlaf);await open(phone);
  await click(phone,'Drivers');
  await button(phone,'Olaf').tap();
  assert.ok(!await available.isChecked());
  await shot(phone,'phone-olaf-hidden');
  await available.tap();
  assert.ok(await available.isChecked());
  assert.equal(await phone.locator('.ed-roster-count').textContent(),'15 of 15 drivers available');
  await apply(phone,original());await open(phone);
  console.log('PASS mobile driver visibility, apply, reload and restore Olaf');
  // A saved Skyline Cup used to displace Chile Central on the next visit.
  const circuit=input(phone,'Circuit');
  const selectedCup=()=>circuit.locator('option:checked').textContent();
  const skyline={...original(),circuit:SERIES,series:firstSeries()};
  const chile={...original(),circuit:SERIES,series:chileSeries()};
  await circuit.selectOption({label:'Skyline Cup'});
  await apply(phone,skyline);
  await phone.reload();await ready(phone,skyline);await open(phone);
  assert.equal(await selectedCup(),'Skyline Cup');
  assert.equal(await circuit.getByRole('option',{name:'Chile Central',exact:true}).count(),1);
  await circuit.selectOption({label:'Chile Central'});
  assert.equal(await selectedCup(),'Chile Central');
  assert.equal(await phone.locator('.te-launch .ed-hint').textContent(),'Chile Central · 4 rounds');
  await apply(phone,chile);
  await phone.reload();await ready(phone,chile);await open(phone);
  assert.equal(await selectedCup(),'Chile Central');
  await circuit.selectOption({label:'Skyline Cup'});
  assert.equal(await selectedCup(),'Skyline Cup');
  await circuit.selectOption('0');
  await apply(phone,original());await open(phone);
  console.log('PASS mobile Skyline Cup → Chile Central, apply and reload');
  await click(phone,'Track editor');
  const editor=phone.getByRole('dialog',{name:'Track editor',exact:true});
  await editor.getByLabel('Load cup').selectOption('sample');
  await editor.getByRole('button',{name:'Reverse',exact:true}).tap();
  await editor.getByLabel('Planet',{exact:true}).selectOption('9');
  assert.equal(await editor.evaluate(d=>d.clientWidth===d.scrollWidth),true);
  assert.equal(await editor.getByRole('gridcell').count(),64);
  await editor.getByRole('button',{name:'Use championship',exact:true}).tap();
  assert.equal(await input(phone,'Circuit').inputValue(),'255');
  assert.ok(await input(phone,'Track laps').isHidden());
  assert.equal(await selectedCup(),'Frontier Cup (custom)');
  await circuit.selectOption({label:'Chile Central'});
  await circuit.selectOption({label:'Frontier Cup (custom)'});
  await click(phone,'Track editor');
  assert.equal(await editor.getByLabel('Planet',{exact:true}).inputValue(),'9');
  await editor.getByRole('button',{name:'Use championship',exact:true}).tap();
  await click(phone,'Discard');
  await input(phone,'Circuit').selectOption('37');
  await shot(phone,'phone-switchback');
  assert.ok((await phone.locator('.course-preview svg').boundingBox()).width>=78);
  await input(phone,'Circuit').selectOption('0');
  await click(phone,'Presets');
  await importPreset(phone,json);
  await click(phone,'Drivers');
  await click(phone,'ASTER');
  assert.deepEqual(await phone.locator('.cc-bonuses span').allTextContents(),['+1','+1','+0','+1.625']);
  const mobileFace=phone.locator('.cc-portrait canvas');
  assert.equal(await mobileFace.getAttribute('width'),'128');
  await shot(phone,'phone-creator');
  await click(phone,'Use helmet');
  assert.equal(await mobileFace.getAttribute('width'),'64');
  await click(phone,'Presets');
  const [resetFile]=await Promise.all([phone.waitForEvent('download'),click(phone,'Export')]);
  const reset=JSON.parse(await readFile(await resetFile.path()));
  assert.ok(!Object.hasOwn(reset.drivers[0],'hd'));
  await click(phone,'Drivers');
  await click(phone,'Discard');
  assert.equal(await button(phone,'ASTER').count(),0);
  await click(phone,'Race');
  await input(phone,'Speed').selectOption('75');
  await click(phone,'Presets');
  await importPreset(phone,Buffer.from(JSON.stringify({version:1,values:preset.values})));
  await click(phone,'Economy');
  assert.equal(await field(phone,'startingCash').inputValue(),'62000');
  await shot(phone,'phone-economy');
  await click(phone,'Upgrades');
  await shot(phone,'phone-upgrades');
  await apply(phone,{...original(),settings:follow.settings,speed:75});
  await open(phone);
  await click(phone,'Economy');
  await fill(phone,'startingCash',40000);
  await click(phone,'Discard');
  await click(phone,'Economy');
  assert.equal(await field(phone,'startingCash').inputValue(),'62000');
  await phone.setViewportSize({width:844,height:390});
  await click(phone,'Drivers');
  await shot(phone,'phone-landscape');
  await phone.locator('#close').click();
  await open(phone);
  await phone.setViewportSize({width:320,height:640});
  await click(phone,'Difficulty');
  await input(phone,'P2 driving style').selectOption({label:'Balanced'});
  await input(phone,'P2 skill').selectOption({label:'Expert'});
  assert.ok(await phone.locator('.ed-opponents').evaluate(el=>el.scrollWidth===el.clientWidth));
  await shot(phone,'phone-compact');
  await fill(phone,'points.multi.5',1400);
  await click(phone,'Discard');
  await phone.locator('#close').click();

  // Install a synthetic shared team on this disposable Worker. A fresh
  // browser must still start without the names or the private media.
  const shared={version:1,values:createEditorModel(game).presets.Family,
    drivers:Array.from({length:6},(_,i)=>({...first,role:0,name:'PILOT '+(i+1)}))};
  const bucket=await emulator.getR2Bucket('FAMILY_BUILD');
  await bucket.put(teamKey,JSON.stringify(shared));
  let requests=0;
  phone.on('websocket',ws=>ws.on('framesent',({payload})=>{
    if(JSON.parse(payload).type==='familyRead')requests++;
  }));
  await phone.evaluate(()=>localStorage.removeItem('family-applied-rules-v2'));
  await phone.reload();
  await ready(phone,original());
  await open(phone);
  await click(phone,'Drivers');
  await button(phone,'Add driver').waitFor();
  assert.equal(requests,0);
  await click(phone,'Presets');
  await button(phone,'Family').waitFor();
  assert.equal(requests,1);
  assert.deepEqual(await phone.locator('#panel .ed-load').allTextContents(),['Original','Family']);
  assert.equal(await button(phone,'Original').getAttribute('aria-pressed'),'true');
  await shot(phone,'phone-shared-presets');
  await click(phone,'Family');
  assert.equal(await button(phone,'Family').getAttribute('aria-pressed'),'true');
  await click(phone,'Discard');
  const trio={...shared,drivers:shared.drivers.slice(0,3)};
  await importPreset(phone,Buffer.from(JSON.stringify(trio)));
  await click(phone,'Race');
  await input(phone,'Speed').selectOption('75');
  await click(phone,'Difficulty');
  await input(phone,'Computer drivers').selectOption('2');
  await click(phone,'Presets');
  assert.equal(await button(phone,'Family').getAttribute('aria-pressed'),'false');
  await click(phone,'Family');
  assert.equal(await button(phone,'Family').getAttribute('aria-pressed'),'true');
  const teamRules={...fromPreset({...shared,values:{...shared.values,difficulty:2}}),speed:75,vehicles,...familyDefaults};
  await apply(phone,teamRules);
  await phone.evaluate(rules=>localStorage.setItem('family-gameplay-presets-v1',
    JSON.stringify([{name:'Family',rules}])),fromPreset(trio));
  await phone.reload();
  await ready(phone,teamRules);
  await open(phone);
  await click(phone,'Presets');
  await button(phone,'Family (saved)').waitFor();
  assert.equal(await button(phone,'Family').getAttribute('aria-pressed'),'true');
  await click(phone,'Family (saved)');
  assert.equal(await button(phone,'Family (saved)').getAttribute('aria-pressed'),'true');
  assert.equal(await button(phone,'Family').getAttribute('aria-pressed'),'false');
  await click(phone,'Original');
  await resetComputers(phone,2);
  await apply(phone,original());
  await phone.reload();
  await ready(phone,original());
  assert.equal(requests,3,'one read per Presets visit and one refresh on Family startup');
  console.log('PASS stock startup, Family preset, saved rosters, difficulty, Original reset and reload');
  // Two approved devices edit independently. A shared save leaves the
  // publisher's active game alone and the other device's draft intact.
  for(const device of [p,phone]){
    await open(device);
    await click(device,'Presets');
    await click(device,'Family');
    await click(device,'Economy');
  }
  await fill(p,'startingCash',71000);
  await click(p,'Vehicles');
  await p.locator('#panel button[data-index="3"]').click();
  await input(p,'X button').selectOption('4');
  await input(p,'B button').selectOption('7');
  assert.equal(await input(p,'Y button').inputValue(),'2');
  await input(p,'Y button').selectOption({label:'Dynamite'});
  await input(p,'B charge limit').selectOption('4');
  const sharedVehicles=familyVehicles();
  sharedVehicles[3].equipment=[4,7,9];
  sharedVehicles[3].capacity[1]=4;
  await click(p,'Race');
  await input(p,'Speed').selectOption('110');
  await click(p,'Difficulty');
  await input(p,'Computer drivers').selectOption('3');
  await click(p,'Drivers');
  await click(p,'PILOT 1');
  await input(p,'Driver name').fill('Nova');
  await click(p,'Presets');
  await fill(phone,'startingCash',82000);
  await click(p,'Save Family settings');
  const saved=page=>page.locator('.ed-sharing').filter({hasText:'Saved.'}).waitFor();
  await saved(p);
  await ready(p,custom);
  await phone.locator('.ed-notice').filter({hasText:'changed'}).waitFor();
  assert.equal(await field(phone,'startingCash').inputValue(),'82000');
  await click(phone,'Race');
  await input(phone,'Speed').selectOption('75');
  await click(phone,'Difficulty');
  await input(phone,'Computer drivers').selectOption('2');
  await click(phone,'Presets');
  await shot(phone,'phone-family-conflict');
  await click(phone,'Reload Family');
  await button(phone,'Save Family settings').waitFor();
  await click(phone,'Economy');
  assert.equal(await field(phone,'startingCash').inputValue(),'71000');
  const updated={...shared,drivers:shared.drivers.map((d,i)=>i?d:{...d,name:'NOVA'})};
  const expected=(startingCash,difficulty,speed)=>({...fromPreset({...updated,
    values:{...shared.values,startingCash,difficulty}}),speed,vehicles:sharedVehicles,...familyDefaults});
  await apply(phone,expected(71000,2,75));
  await apply(p,expected(71000,3,110));
  // Save from a non-administrator. A device following Family automatically
  // refreshes on launch and keeps its own race and difficulty preferences.
  await open(phone);
  await click(phone,'Economy');
  await fill(phone,'startingCash',79000);
  await click(phone,'Presets');
  await click(phone,'Save Family settings');
  await saved(phone);
  await shot(phone,'phone-family-saved');
  // The host already has the title screen open. Ensure the next room
  // picks up the edit and gets a matching native rules fingerprint.
  await p.bringToFront();
  await p.locator('#tip').filter({hasText:'Family settings updated'}).waitFor();
  const tap=async key=>{await p.keyboard.press(key,{delay:85});};
  await tap('g');await p.waitForTimeout(1700);await tap('d');
  await p.waitForTimeout(1800);await tap('ArrowDown');await p.waitForTimeout(550);await tap('d');
  await p.locator('#lobby').waitFor();
  assert.equal(await p.evaluate(()=>window.loadedRules.at(-1)),await fingerprint(expected(79000,3,110)));
  assert.equal(await p.locator('.seat').count(),2);
  await p.locator('#exit').click();
  await p.locator('#rules').waitFor();
  await apply(phone,expected(79000,2,75));
  await phone.reload();
  await ready(phone,expected(79000,2,75));
  await open(p);
  await click(p,'Presets');
  await click(p,'Original');
  await resetComputers(p,3);
  await apply(p,original());
  await p.reload();
  await ready(p,original());
  await open(p);
  await click(p,'Presets');
  await click(p,'Family');
  await apply(p,expected(79000,0,100));
  await p.close();
  console.log('PASS shared save on both devices, preserved draft, refresh, local race settings and Original isolation');
  await phone.close();
  assert.deepEqual(errors,[]);
  console.log('PASS isolated Worker, invitation gate, all editable fields, creator, limits, presets, export/import, game reload and phone layouts');
} finally {
  await browser?.close();
  await emulator.dispose();
}
