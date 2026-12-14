import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {original,validateRules,fromPreset,describe,details,rulePack,fingerprint} from '../web/family/rules.js';
import {exampleSeries,validateSeries,seriesBytes,SERIES} from '../web/track-data.js';
import {parsePreset,serializePreset} from '../web/family/editor-presets.js';
import {manifest,verify} from '../web/family/session.js';

// Compare directly to the gameplay editor's synthetic fixture. The test never
// needs or reads a local cartridge, an extracted asset or a live editor.
function editorFixture() {
  const program=`
import json
from scripts.assetlib import gameplay
from scripts.assetlib.test_gameplay import synthetic_tables
base=gameplay.defaults(synthetic_tables())
presets=gameplay.presets(base)
print(json.dumps({
  'presets':presets,'bounds':gameplay.BOUNDS,
  'encoded':{k:list(gameplay.encode(v)) for k,v in presets.items()}
}))
`;
  for(const binary of ['python','python3']) {
    const r=spawnSync(binary,['-B','-c',program],{cwd:new URL('../',import.meta.url),
      encoding:'utf8',windowsHide:true,timeout:15000});
    if(r.error?.code==='ENOENT')continue;
    assert.equal(r.status,0,r.stderr);
    return JSON.parse(r.stdout);
  }
}
const fixture=editorFixture();
const canUseEditor={skip:fixture?false:'Python is required to test the editor preset ABI.'};
const preset=values=>({version:1,values});

test('six portraits and recordings fit the room and authenticate every byte',async()=>{
  const sample=Buffer.alloc(4095);
  sample[sample.length-9]=1;
  const driver={name:'RIVER',planet:'LUNA',role:1,bonus:[4,24,16,3],
    portrait:Buffer.alloc(2080,2).toString('base64'),voice:sample.toString('base64'),
    hd:Buffer.alloc(8192,33).toString('base64')};
  const drivers=Array.from({length:6},(_,i)=>({...driver,name:'RIVER '+i,role:i+1}));
  const full={...original(),drivers},id=await fingerprint(full);
  assert.deepEqual(describe(original(),drivers.map(d=>d.name)),describe(full));
  assert.equal(describe(full)[0],'Edited rules');
  const m=manifest('a'.repeat(64),full,id);
  assert.ok(JSON.stringify(m).length<124000);
  const tour={...full,circuit:SERIES,series:exampleSeries()};
  const shared=manifest('c'.repeat(64),tour,await fingerprint(tour));
  assert.ok(JSON.stringify(shared).length<124000);
  assert.deepEqual(await verify(shared),tour);
  assert.deepEqual(await verify(m),full);
  const data=Buffer.from(rulePack(full));
  assert.equal(data.readUInt32LE(8),6);
  assert.equal(data[24+25],129);
  assert.deepEqual(data.subarray(24+2110,24+2110+4095),sample);
  assert.equal(data.at(-1),33);
  m.rules.drivers[0].hd=Buffer.alloc(8192).toString('base64');
  await assert.rejects(verify(m));
  for(const change of [{hd:''},{name:' '},{role:9},{bonus:[0,25,0,0]},{portrait:'AA=='},
    {voice:Buffer.alloc(9).toString('base64')},{voice:'AAAA'},{url:'unexpected'}]){
    assert.throws(()=>validateRules({...original(),drivers:[{...driver,...change}]}));
  }
  for(const bad of [[...drivers,driver],[driver,{...driver,name:'ASH'}],[driver,{...driver,role:0}]])
    assert.throws(()=>validateRules({...original(),drivers:bad}));
});

test('rules reproduce both editor presets byte for byte and expose the exact prices to guests',canUseEditor,()=>{
  for(const [name,values] of Object.entries(fixture.presets)) {
    const rules=fromPreset(preset(Object.fromEntries(Object.entries(values).reverse())));
    assert.equal(rules.settings.length,152);
    assert.deepEqual(rules.settings,fixture.encoded[name]);
    const rows=details(rules).split('\n').map(line=>{
      const [field,value]=line.split('  ');
      return [field,Number(value)];
    });
    assert.deepEqual(Object.fromEntries(rows),values);
  }
  const summary=describe(fromPreset(preset(fixture.presets['Family night'])));
  assert.ok(summary.includes('$50,000 starting cash'));
  assert.ok(summary.includes('Prizes $15,000 / $10,000 / $7,000 / $4,000'));
  assert.ok(summary.includes('Opponents · Match game difficulty'));
  assert.equal(fixture.encoded['Family night'][127],0);
});

test('all 152 field limits, unit restrictions, missing keys and cross-field rules match the editor',canUseEditor,()=>{
  const base=fixture.presets.Original;
  for(const [field,[min,max,step]] of Object.entries(fixture.bounds)) {
    for(const n of [min-step,max+step,min+.5,null,'1',true,...step>1?[min+1]:[]]) {
      assert.throws(()=>fromPreset(preset({...base,[field]:n})),field+' accepted '+n);
    }
    const missing={...base};delete missing[field];
    assert.throws(()=>fromPreset(preset(missing)));
  }
  for(const bad of [null,{version:2,values:base},preset({...base,secret:0}),preset({...base,startingCash:1000}),
    preset({...base,'upgrade.health.1':2}),preset({...base,'upgrade.topSpeed.0':1})])
    assert.throws(()=>fromPreset(bad));
  for(const car of [2,3,4])assert.equal(
    fromPreset(preset({...base,startingCash:1000,['car.'+car+'.price']:1000})).settings[0],1);
});

test('pack contains the specified lap changes and only settings the game accepts',canUseEditor,()=>{
  const rules={...fromPreset(preset(fixture.presets.Original)),laps:[[1,2],[36,8]]};
  const pack=Buffer.from(rulePack(rules));
  assert.equal(pack.toString('ascii',0,8),'RNRPACK1');
  assert.equal(pack.readUInt32LE(8),3);
  const header=i=>[i,i+4,i+8].map(offset=>pack.readUInt32LE(offset));
  assert.deepEqual(header(12),[4,1,1]);
  assert.equal(pack[24],2);
  assert.deepEqual(header(25),[4,36,1]);
  assert.equal(pack[37],8);
  assert.deepEqual(header(38),[5,1,152]);
  assert.deepEqual([...pack.slice(50)],fixture.encoded.Original);
  const copy=validateRules(rules);
  rules.laps[1][0]=12;
  rules.settings[0]=88;
  assert.equal(copy.laps[1][0],36);
  assert.notEqual(copy.settings[0],88);
});

test('Switchback 37 is a separate circuit and its lap count travels in the room manifest and pack',async()=>{
  const stock=original();
  for(let circuit=0;circuit<37;circuit++){
    const rules={...stock,circuit};
    if(circuit<=4)assert.equal(describe(rules)[2],circuit?'Circuit '+circuit:'Original order');
    else assert.throws(()=>validateRules(rules));
  }
  for(const circuit of [256,'37',37.5,null])assert.throws(()=>validateRules({...stock,circuit}));
  const selected={...stock,circuit:37};
  assert.equal(rulePack(selected),null);
  assert.notEqual(await fingerprint(selected),await fingerprint(stock));
  const rules={...selected,laps:[[37,4]]};
  assert.deepEqual(describe(rules),['Edited rules','100% speed','Switchback 37','Track 37 · 4 laps']);
  assert.equal(describe({...selected,laps:[[37,1]]}).at(-1),'Track 37 · 1 lap');
  const room=manifest('a'.repeat(64),rules,await fingerprint(rules));
  assert.deepEqual(await verify(room),rules);
  await assert.rejects(verify({...room,rules:selected}));
  const pack=Buffer.from(rulePack(rules));
  assert.deepEqual([8,12,16,20].map(i=>pack.readUInt32LE(i)),[1,4,37,1]);
  assert.equal(pack[24],4);
  const laps=Array.from({length:37},(_,i)=>[i+1,9]);
  assert.deepEqual(validateRules({...stock,laps}).laps,laps);
  for(const invalid of [[[37,2],[37,3]],[[37,4],[36,3]],[['37',2]],[[36.5,2]],new Array(1)])
    assert.throws(()=>validateRules({...selected,laps:invalid}));
});

test('championship rules bind the route, features, worlds and schedule to an invitation',async()=>{
  const rules={...original(),circuit:SERIES,series:exampleSeries()};
  const full=manifest('a'.repeat(64),rules,await fingerprint(rules));
  assert.deepEqual(await verify(full),rules);
  assert.deepEqual(describe(rules).slice(2),['Frontier Cup','1. Skyline · Aurelia · 3 laps',
    '2. Solar Bend · Helion · 2 laps','3. Switchback 37 · Vesper · 3 laps']);
  for(const change of [
    s=>s.rounds.reverse(),s=>s.rounds[1].world=4,s=>s.rounds[2].laps=1,
    s=>s.tracks[0].pickups[0].kind='repair',s=>s.tracks[1].hazards.pop(),
    s=>s.tracks[1].route=[s.tracks[1].route[0],...s.tracks[1].route.slice(1).reverse()]
  ]){
    const copy=structuredClone(full);
    change(copy.rules.series);
    assert.notDeepEqual(seriesBytes(copy.rules.series),seriesBytes(rules.series));
    await assert.rejects(verify(copy));
  }
  rules.series.tracks[0].route.pop();
  assert.deepEqual(full.rules.series,exampleSeries());
  assert.throws(()=>validateRules({...full.rules,laps:[[37,1]]}));
  assert.throws(()=>validateRules({...full.rules,circuit:0}));
  assert.throws(()=>validateRules({...original(),circuit:SERIES}));
});

test('malformed or unsupported tracks are rejected before touching the engine',()=>{
  for(const change of [
    s=>s.v=2, s=>s.name=' ',s=>s.tracks[0].name='A'.repeat(32),
    s=>s.tracks[0].name=s.tracks[1].name,s=>s.tracks[0].url='unexpected',
    s=>s.rounds.length=0,s=>s.rounds=Array(13).fill(s.rounds[0]),
    s=>s.rounds[0].track=242,s=>s.rounds[0].track=0,s=>s.rounds[0].track=38,
    s=>s.rounds[0].world=10,s=>s.rounds[0].laps=0,s=>s.rounds[0].laps=10,
    s=>s.tracks[0].route.pop(),s=>s.tracks[0].route[2]=58,
    s=>s.tracks[0].route[0]=64,s=>s.tracks[0].route[3]=55,
    s=>s.tracks[0].hills.push(58),s=>s.tracks[0].hazards.push(40),
    s=>s.tracks[0].pickups.push({kind:'cash',cell:56}),
    s=>s.tracks[0].pickups[0].kind='unknown',s=>s.tracks[0].pickups[0].cell='24'
  ]){
    const s=exampleSeries();change(s);
    assert.throws(()=>validateSeries(s),String(change));
    assert.throws(()=>seriesBytes(s),String(change));
  }
});

test('championships round-trip through gameplay preset files',canUseEditor,()=>{
  const values=fixture.presets.Original;
  const rules={...fromPreset(preset(values)),series:exampleSeries(),circuit:SERIES};
  const text=serializePreset({original:values},rules);
  assert.deepEqual(parsePreset(text),rules);
  assert.deepEqual(parsePreset(JSON.stringify(preset(values)),rules),rules);
  const broken=JSON.parse(text);
  broken.race.series.rounds[0].track=255;
  assert.throws(()=>parsePreset(JSON.stringify(broken)));
});

test('stock settings produce no asset pack, canonical hashes lock all simulation options',async()=>{
  const v=original();
  assert.equal(rulePack(v),null);
  assert.equal(details(v),'');
  for(const patch of [{v:2},{circuit:-1},{circuit:5},{speed:95},{pack:[1]}, {laps:[[2,1],[1,1]]},
    {laps:[[2,2],[2,1]]},{laps:[[0,1]]},{laps:[[256,1]]},{laps:[[1,0]]},{laps:[[1,10]]},
    {laps:[[3,1.5]]},{laps:[[1,1,1]]},{laps:['x']},{settings:[]},{settings:Array(152).fill(0)}])
    assert.throws(()=>validateRules({...v,...patch}));
  const digest=await fingerprint(v);
  assert.match(digest,/^[a-f0-9]{64}$/);
  assert.equal(await fingerprint(Object.fromEntries(Object.entries(v).reverse())),digest);
  const claim=manifest('1'.repeat(64),v,digest);
  assert.deepEqual(await verify(claim),v);
  for(const patch of [{speed:110},{circuit:2},{laps:[[36,9]]}]) {
    const rules={...v,...patch};
    assert.notEqual(await fingerprint(rules),digest);
    await assert.rejects(verify({...claim,rules}));
  }
  for(const patch of [{build:'invalid'},{state:0},{game:'wrong'},{protocol:'wrong'},{wide:false}])
    await assert.rejects(verify({...claim,...patch}));
});

let chromium;
try { ({chromium}=createRequire(import.meta.url)('playwright')); } catch {}
const executablePath=process.env.RNR_TEST_CHROME??chromium?.executablePath();
const browserReady=fixture && chromium && existsSync(executablePath);
test('Play online carries only the current valid draft in a private fragment, without writing the editor',
  {skip:browserReady?false:'Set up Python, Playwright and RNR_TEST_CHROME.'},async t=>{
    const browser=await chromium.launch({headless:true,executablePath});
    t.after(()=>browser.close());
    const context=await browser.newContext({serviceWorkers:'block'});
    const origin='http://127.0.0.1:54322';
    const errors=[],unexpected=[];
    const files=['editor.html','common.js','editor.js','app.css','editor.css'];
    const cars=Array.from({length:5},(_,id)=>({id:'car-'+id,name:'Model '+id}));
    await context.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url());
      if(req.method()!=='GET')unexpected.push(req.method());
      if(url.origin!==origin) {
        if(url.href!=='http://127.0.0.1:8096/')unexpected.push('unexpected destination');
        return route.fulfill({contentType:'text/html',body:'<!DOCTYPE html><title>Family test</title>'});
      }
      const file=url.pathname.slice(1);
      if(['creator.js','creator.css','characters.js'].includes(file))return route.fulfill({
        path:fileURLToPath(new URL('../web/'+file,import.meta.url))
      });
      if(files.includes(file))return route.fulfill({
        path:fileURLToPath(new URL('../scripts/assetlib/explorer/'+file,import.meta.url))
      });
      if(file==='gameplay')return route.fulfill({json:{
        ...fixture,values:fixture.presets.Original,token:'local-only-key',saved:{},
        planets:['Starter'],availability:cars.map(()=>['Starter'])
      }});
      if(file==='catalog')return route.fulfill({json:{modified:[],items:cars}});
      return route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/editor.html');
    await page.locator('[data-preset="Family night"]').click();
    await page.locator('[data-page="economy"]').click();
    const start=page.getByLabel('Starting cash');
    await start.fill('1000');
    assert.ok(await page.locator('#family').isDisabled());
    await start.fill('78000');
    const opened=context.waitForEvent('page',{timeout:6000});
    await page.locator('#family').click();
    const guest=await opened;
    await guest.waitForLoadState();
    const hash=new URL(guest.url()).hash;
    assert.ok(hash.startsWith('#preset='));
    const values={...fixture.presets['Family night'],startingCash:78000};
    const payload=JSON.parse(decodeURIComponent(hash.slice(8)));
    assert.deepEqual(payload,preset(values));
    assert.equal(fromPreset(payload).settings[0],78);
    await page.locator('#familySite').click();
    const site=page.locator('#presetName');
    await site.fill('https://race.example.org/#race=example');
    await page.locator('#confirm').click();
    assert.match(await page.locator('#problem').innerText(),/without an invitation/);
    await site.fill('https://race.example.org/');
    await page.locator('#confirm').click();
    assert.equal(await page.evaluate(()=>localStorage.getItem('rnr-family-site')),'https://race.example.org/');
    assert.deepEqual(unexpected,[]);
    assert.deepEqual(errors,[]);
  });
