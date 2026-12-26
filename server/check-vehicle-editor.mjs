// Shared dealer editor in the actual laptop and Family page layouts.
// All browser requests are fulfilled in memory, including the private library.
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {parsePreset} from '../web/family/editor-presets.js';
import {original} from '../web/family/rules.js';
import {dealerPaints,familyVehicles,modelNames,slots,stockVehicles,designs,weaponIds,gearNames,defaultWeaponDamage} from '../web/motorsport.js';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const library=await readFile(new URL('../.local/build/game.rnrlib',import.meta.url));
const root=new URL('../web/',import.meta.url),origin='https://editor.invalid';
const output='.cache/vehicle-editor';
const screenshots=process.argv.includes('--screenshots');
if(screenshots)await mkdir(output,{recursive:true});
const safari=process.argv.includes('--webkit');
const browser=safari?await webkit.launch():await chromium.launch({channel:process.env.CHROME_CHANNEL||'chrome'});

async function run(local){
  const errors=[],p=await browser.newPage({viewport:{width:1280,height:840},hasTouch:true});
  p.setDefaultTimeout(7000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>d.accept());
  await p.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin)return route.abort();
    if(u.pathname==='/library')return route.fulfill({body:library});
    const file=new URL(u.pathname.substring(1),root);
    if(!file.href.startsWith(root.href))return route.abort();
    if(u.pathname.endsWith('/index.html')){
      const body=(await readFile(file,'utf8')).replace(/<script type="module"[^>]*><\/script>/,'');
      return route.fulfill({body,contentType:'text/html'});
    }
    return route.fulfill({path:fileURLToPath(file)});
  });
  await p.goto(origin+(local?'/index.html':'/family/index.html'));
  await p.evaluate(async local=>{
    const {openEditor}=await import('/family/editor.js');
    const {original}=await import('/family/rules.js');
    const panel=document.getElementById('panel'),body=document.getElementById('body');
    panel.querySelector('#heading').textContent='Gameplay editor';
    panel.showModal();
    const gameBytes=new Uint8Array(await (await fetch('/library')).arrayBuffer());
    let shared={revision:'A'.repeat(43),rules:null,team:null};
    openEditor({panel,body,gameBytes,rules:original(),localServer:local,
      async readFamily(){return shared},
      async saveFamily({rules}){return shared={revision:'B'.repeat(43),rules}},
      apply(rules,revision){window.result={rules,revision}}});
    await document.fonts.ready;
  },local);
  const panel=p.locator('#panel');
  const btn=name=>panel.getByRole('button',{name,exact:true});
  const input=name=>panel.getByLabel(name,{exact:true});
  const click=name=>btn(name).click();
  const loadout=()=>panel.locator('.ed-gear-row').evaluateAll(rows=>rows.map(row=>({
    item:+row.querySelector('select').value,
    price:row.querySelector('.ed-gear-price').textContent,
    icon:row.querySelector('canvas').toDataURL()
  })));
  const check=async label=>{
    const overflow=await panel.evaluate(el=>[el,...el.querySelectorAll('.ed-content,.ed-cars,.ed-pick,.ed-car-kit,.ed-gear-row,.ed-gear-label,.ed-paints,.ed-car-armor,.fleet-starters,.fleet-kit,.ed-weapons,.ed-weapon,.ed-damage')]
      .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className));
    assert.deepEqual(overflow,[],label);
    if(screenshots)await panel.screenshot({path:output+'/'+(safari?'webkit-':'')+(local?'local':'family')+'-'+label+'.png'});
  };
  const wheels=panel.getByRole('switch',{name:'Wheeled car upgrades'});
  assert.equal(await wheels.getAttribute('aria-checked'),'false');
  await p.setViewportSize({width:360,height:740});
  await wheels.tap();
  assert.equal(await wheels.getAttribute('aria-checked'),'true');
  assert.ok(await btn('Use these rules').isEnabled());
  await check('wheel-upgrades');
  await wheels.tap();
  assert.ok(await btn('Discard').isDisabled());
  await p.setViewportSize({width:1280,height:840});
  await click('Weapons');
  assert.equal(await panel.getByRole('spinbutton').count(),9);
  assert.equal(await panel.locator('.ed-weapon canvas').count(),9);
  for(const id of weaponIds){
    const field=input(gearNames[id]+' damage');
    assert.equal(+await field.inputValue(),defaultWeaponDamage[id]??0.5);
    assert.equal(await field.getAttribute('step'),'0.5');
  }
  const damage=input('Dynamite damage');
  assert.equal(await damage.inputValue(),'4');
  for(const [width,height] of [[1280,840],[1024,768],[768,1024],[640,320],[390,844],[320,568]]){
    await p.setViewportSize({width,height});
    await check('weapons-'+width);
  }
  await p.setViewportSize({width:1280,height:840});
  assert.ok(await btn('Decrease BF’s Slipsauce damage').isDisabled());
  await click('Increase Dynamite damage');
  assert.equal(await damage.inputValue(),'4.5');
  assert.equal(await panel.locator('.ed-status').textContent(),'1 pending change');
  await click('Decrease Dynamite damage');
  assert.ok(await btn('Discard').isDisabled());
  for(const value of ['','-0.5','0.1','12.5']){
    await damage.fill(value);
    assert.equal(await damage.getAttribute('aria-invalid'),'true');
    assert.ok(await btn('Use these rules').isDisabled());
  }
  await damage.fill('12');
  assert.ok(await btn('Increase Dynamite damage').isDisabled());
  assert.ok(await btn('Use these rules').isEnabled());
  await click('Reset weapon damage');
  assert.equal(await damage.inputValue(),'4');
  assert.ok(await btn('Discard').isDisabled());
  await click('Vehicles');
  for(const [index,model] of modelNames.entries()){
    await click(model);
    const stock=stockVehicles()[index];
    for(const [i,label] of ['X button','B button','Y button'].entries()){
      assert.equal(+await input(label).inputValue(),stock.equipment[i]);
      assert.deepEqual(await input(label).evaluate(s=>Array.from(s.options,o=>+o.value)),slots[i]);
      assert.equal(new Set(slots[i]).size,12);
    }
    const unique=await panel.locator('.ed-paint canvas').evaluateAll(c=>new Set(c.map(a=>a.toDataURL())).size);
    assert.equal(unique,9,model+' paint previews');
    assert.equal(await panel.locator('.ed-paint[aria-pressed=true]').count(),5);
  }
  await click('Marauder');
  const marauderPrice=await input('Dealer price').inputValue();
  const plasma=(await loadout())[0];
  await click('Add Pocket Rocket');
  const rally=await loadout();
  assert.deepEqual(rally.map(x=>x.item),[8,6,7]);
  assert.equal(rally[0].price,plasma.price);
  assert.notEqual(rally[0].icon,plasma.icon);
  assert.equal(await input('Dealer price').inputValue(),marauderPrice);
  assert.equal(await input('Armor level 0 health').inputValue(),'5');
  assert.equal(await panel.locator('.ed-paint canvas').evaluateAll(c=>new Set(c.map(a=>a.toDataURL())).size),9);
  await click('Economy');
  assert.equal(await input('Compare a car').inputValue(),'5');
  await click('Vehicles');
  await click('Remove Pocket Rocket');
  assert.ok(await btn('Discard').isDisabled());
  await click('Dirt Devil');
  await click('Orange');
  await click('Silver');
  await click('Reset Dealer paint');
  assert.ok(await btn('Discard').isDisabled());
  await click('Upgrades');
  await click('Armor');
  await input('Armor level 0 Health').fill('4');
  await click('Vehicles');
  assert.equal(await input('Armor level 0 health').inputValue(),'4');
  await input('Armor level 0 health').fill('5');
  await click('Upgrades');
  await input('Armor level 0 Health').fill('3');
  await click('Vehicles');
  assert.equal(await input('Armor level 0 health').inputValue(),'5');
  await click('Reset Armor HP');
  assert.equal(await input('Armor level 0 health').inputValue(),'3');
  await click('Discard');
  await click('Presets');
  await click('Family');
  await click('Race');
  assert.equal(await input('Shortcuts').inputValue(),'6');
  await input('Shortcuts').selectOption('0');
  await click('Use these rules');
  assert.equal(await p.evaluate(()=>window.result.rules.jetSkips),undefined);
  await click('Presets');
  await click('Family');
  await click('Weapons');
  const weaponDamage=[...defaultWeaponDamage,0,1.5];
  weaponDamage[8]=1;
  weaponDamage[9]=5.5;
  await input('Vulcan Minigun damage').fill('1');
  await input('Inferno Flamethrower damage').fill('1.5');
  await damage.fill('5.5');
  assert.equal(await panel.locator('.ed-active').textContent(),'Custom');
  await click('Use these rules');
  assert.equal(await p.evaluate(()=>window.result.revision),undefined);
  assert.deepEqual(await p.evaluate(()=>window.result.rules.weaponDamage),weaponDamage);
  await click('Vehicles');
  assert.deepEqual((await loadout()).map(x=>x.item),[3,6,7]);
  assert.equal(await panel.locator('.ed-paint[aria-pressed=true]').count(),9);
  await click('Pocket Rocket');
  assert.deepEqual((await loadout()).map(x=>x.item),[8,9,7]);
  assert.ok(await panel.getByText(/Dynamite · Tap B/).isVisible());
  assert.ok(await panel.getByText(/Vulcan Minigun · Tap X.*1 HP.*42\./).isVisible());
  await input('B button').selectOption('8');
  assert.deepEqual((await loadout()).map(x=>x.item),[9,8,7]);
  await input('B charge limit').selectOption('3');
  assert.ok(await panel.getByText(/Vulcan Minigun · Tap B.*18\./).isVisible());
  await input('X button').selectOption('0');
  const mine=(await loadout())[0];
  await input('X button').selectOption({label:'Dynamite'});
  const dynamite=(await loadout())[0];
  assert.equal(dynamite.item,9);
  assert.equal(dynamite.price,mine.price);
  assert.notEqual(dynamite.icon,mine.icon);
  assert.notEqual(dynamite.icon,rally[0].icon);
  assert.ok(await panel.getByText(/Dynamite · Tap X.*2 seconds.*including yours.*5\.5 HP/).isVisible());
  await input('Y button').selectOption('9');
  assert.deepEqual((await loadout())[2],dynamite);
  assert.ok(await panel.getByText(/Dynamite · Tap Y/).isVisible());
  await click('Reset Equipment');
  assert.ok(await panel.getByText(/Dynamite · Tap/).isHidden());
  assert.deepEqual((await loadout()).map(x=>x.item),[8,6,7]);
  await check('rally');
  await click('Dirt Devil');
  for(const [width,height] of [[1280,840],[1024,768],[768,1024],[640,320],[390,844],[320,568]]){
    await p.setViewportSize({width,height});
    await check(width);
    if(width===1280||width===320){
      await panel.locator('.ed-paints').evaluate(n=>n.scrollIntoView({block:'center'}));
      await check(width+'-paint');
      await panel.locator('.ed-car-kit').evaluate(n=>n.scrollIntoView({block:'center'}));
      await check(width+'-kit');
      await panel.locator('.ed-content').evaluate(n=>n.scrollTop=n.scrollHeight);
      await check(width+'-end');
      await panel.locator('.ed-content').evaluate(n=>n.scrollTop=0);
    }
  }
  await click('Upgrades');
  await click('Equipment');
  await input('Lightning Nitro').fill('17000');
  await panel.locator('[id="field-price.plasma"]').fill('19000');
  await panel.locator('[id="field-price.bearClaw"]').fill('23000');
  await panel.locator('[id="field-price.missile"]').fill('27000');
  assert.deepEqual(await panel.locator('.ed-piece strong').allTextContents(),['$19,000','$23,000','$27,000','$20,000']);
  await click('Vehicles');
  await click('Pocket Rocket');
  assert.equal((await loadout())[0].price,'$19,000');
  await input('B button').selectOption('9');
  assert.deepEqual((await loadout())[1],{...dynamite,price:'$23,000'});
  assert.ok(await panel.getByText(/Dynamite · Tap B/).isVisible());
  await check('rally-mobile');
  await click('Dirt Devil');
  const family=await loadout();
  assert.equal(family[1].price,'$17,000');
  assert.equal(new Set(family.map(x=>x.icon)).size,3);
  await input('B button').selectOption({label:'Grappling Hook'});
  const hook=(await loadout())[1];
  assert.equal(hook.item,10);
  assert.equal(hook.price,family[0].price);
  assert.equal(hook.price,'$27,000');
  assert.notEqual(hook.icon,family[0].icon);
  assert.ok(await panel.getByText(/Grappling Hook · Tap B.*straight ahead.*impact/).isVisible());
  assert.ok(await panel.getByText(/turns red.*Jump Jets to cut the corner.*escape/).isVisible());
  await input('X button').selectOption('10');
  assert.deepEqual(await loadout(),[hook,family[0],family[2]]);
  assert.ok(await panel.getByText(/Grappling Hook · Tap X/).isVisible());
  await input('X button').selectOption('3');
  await input('B button').selectOption('6');
  assert.ok(await panel.getByText(/Grappling Hook · Tap/).isHidden());
  for(const [,name] of dealerPaints.slice(0,5))await click(name);
  assert.ok(await btn('Use these rules').isDisabled());
  await click('Black');
  assert.ok(await btn('Use these rules').isEnabled());
  await input('X charge limit').selectOption('3');
  await input('B charge limit').selectOption('6');
  await input('Y charge limit').selectOption('1');
  await input('X button').selectOption('6');
  assert.deepEqual(await loadout(),[family[1],family[0],family[2]],'Swap gear, price and art together');
  await input('Y button').selectOption('3');
  assert.deepEqual(await loadout(),[family[1],family[2],family[0]]);
  assert.equal(await input('B charge limit').inputValue(),'6','Limits stay with the button');
  await input('Armor level 0 health').fill('12');
  assert.ok(await btn('Use these rules').isDisabled());
  await click('Reset Armor HP');
  const vehicles=familyVehicles();
  vehicles[2]={equipment:[6,7,3],capacity:[3,6,1],armor:[3,5,7,12],paints:0x3c4};
  for(const [i,hp] of vehicles[2].armor.entries())await input('Armor level '+i+' health').fill(String(hp));
  await click('Marauder');
  assert.equal(await input('X button').inputValue(),'1');
  await input('Y button').selectOption({label:'Inferno Flamethrower'});
  assert.ok(await panel.getByText(/Inferno Flamethrower · Hold Y.*1.5 HP.*rest of the race/).isVisible());
  await input('Y button').selectOption({label:'Grappling Hook'});
  assert.deepEqual((await loadout())[2],hook);
  assert.ok(await panel.getByText(/Grappling Hook · Tap Y/).isVisible());
  vehicles[3].equipment[2]=10;
  await click('Dirt Devil');
  assert.equal(await input('B button').inputValue(),'7');
  await click('Presets');
  assert.equal(await btn('Family').getAttribute('aria-pressed'),'false');
  const [download]=await Promise.all([p.waitForEvent('download'),click('Export')]);
  const exported=parsePreset(await readFile(await download.path(),'utf8'));
  assert.equal(exported.wheelSkills,true);
  assert.equal(exported.jetSkips,6);
  assert.deepEqual(exported.vehicles,vehicles);
  assert.deepEqual(exported.weaponDamage,weaponDamage);
  await click('Save Family settings');
  await panel.getByText(/Saved\. Choose/).waitFor();
  await click('Use these rules');
  const result=await p.evaluate(()=>window.result);
  assert.equal(result.revision,'B'.repeat(43));
  assert.equal(result.rules.wheelSkills,true);
  assert.equal(result.rules.jetSkips,6);
  assert.deepEqual(result.rules.vehicles,vehicles);
  assert.deepEqual(result.rules.weaponDamage,weaponDamage);
  await click('Original');
  await click('Use these rules');
  assert.deepEqual(await p.evaluate(()=>window.result.rules),original());
  await click('Family');
  await click('Race');
  assert.equal(await input('Shortcuts').inputValue(),'6');
  await click('Vehicles');
  await click('Marauder');
  assert.deepEqual((await loadout())[2],hook);
  await click('Weapons');
  assert.equal(await damage.inputValue(),'5.5');
  await click('Presets');
  await click('Original');
  await click('Save Family settings');
  await panel.getByText(/Saved\. Choose/).waitFor();
  await click('Use these rules');
  assert.deepEqual(await p.evaluate(()=>window.result.rules.vehicles),stockVehicles());
  await click('Vehicles');
  await input('X button').selectOption('3');
  await click('Presets');
  await click('Family');
  await click('Vehicles');
  assert.equal(await input('X button').inputValue(),'1');
  await input('X button').selectOption('3');
  await input('X charge limit').selectOption('4');
  await click('Reset Equipment');
  assert.equal(await input('X button').inputValue(),'1');
  assert.equal(await input('X charge limit').inputValue(),'7');
  await click('Discard');
  assert.ok(await btn('Discard').isDisabled());
  await click('Fleet');
  await click('Add Atlas');
  const atlas=await loadout();
  await input('B button').selectOption('6');
  assert.deepEqual(await loadout(),[atlas[0],atlas[2],atlas[1]]);
  await input('Y button').selectOption('9');
  assert.deepEqual((await loadout())[2],dynamite);
  assert.ok(await panel.getByText(/Dynamite · Tap Y.*4 HP/).isVisible());
  await input('B button').selectOption({label:'Grappling Hook'});
  assert.deepEqual((await loadout())[1],{...hook,price:atlas[0].price});
  assert.ok(await panel.getByText(/Grappling Hook · Tap B/).isVisible());
  assert.ok(await btn('Use these rules').isEnabled());
  for(const [width,height] of [[320,568],[900,800],[1280,840]]){
    await p.setViewportSize({width,height});
    await panel.locator('.fleet-kit').evaluate(n=>n.scrollIntoView({block:'center'}));
    await check('fleet-'+width);
  }
  await click('Use these rules');
  assert.deepEqual(await p.evaluate(()=>window.result.rules.fleet.cars[0].equipment),[3,10,9]);
  await click('Add Pocket Rocket');
  assert.equal(await input('Body').inputValue(),'3');
  assert.equal(await input('Paint').inputValue(),'2');
  assert.ok(await panel.getByRole('img',{name:'Cherry Rally hatch'}).isVisible());
  assert.equal(await input('Armor base').inputValue(),'5');
  assert.equal(await input('Armor gain').inputValue(),'5');
  assert.deepEqual((await loadout()).map(x=>x.item),[8,6,7]);
  await click('Use these rules');
  assert.deepEqual(await p.evaluate(()=>window.result.rules.fleet.cars[1]),designs[3]);
  assert.deepEqual(await p.evaluate(()=>window.result.rules.fleet.seats),[1,2,0,0]);
  assert.deepEqual(errors,[]);
  await p.close();
  console.log('PASS',local?'laptop':'Family','weapon damage, dealer and Fleet gear swaps, prices, caps, paint, armor, presets, narrow and desktop layouts');
}
try{await run(false);await run(true);}finally{await browser.close();}
