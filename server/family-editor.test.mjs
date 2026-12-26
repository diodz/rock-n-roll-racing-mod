import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {createEditorModel, exportPreset, familyRules, familySettings, useFamily, presetName, presetRules, toRules, valuesFor} from '../web/family/editor-model.js';
import {readApplied, setApplied, listPresets, savePreset, deletePreset, savedLabel, readChoice, refreshChoice,
  familySnapshot,parseTeam, parsePreset, serializePreset} from '../web/family/editor-presets.js';
import {fromPreset, original, rulePack,validateRules,describe,details,fingerprint} from '../web/family/rules.js';
import {exampleSeries,SERIES} from '../web/track-data.js';
import {designs,familyVehicles,stockVehicles,validateVehicles,fleetBytes,dealerPaints,gearNames,defaultWeaponDamage} from '../web/motorsport.js';
import {partList} from '../web/career.js';
import {manifest,verify} from '../web/family/session.js';

// Compare against the independent desktop reader. By default no private game
// file is read. The synthetic fixture is sparse, so transmit only nonzero rows.
function desktop(useGame=false) {
  const program = `
from pathlib import Path
import json, sys
from scripts.assetlib import gameplay
from scripts.assetlib.test_gameplay import synthetic_tables
game = len(sys.argv) > 1
data = Path(sys.argv[1]).read_bytes() if game else synthetic_tables()
values = gameplay.defaults(data)
presets = gameplay.presets(values)
_,stock = gameplay.dealer(data)
print(json.dumps(dict(
    rows=[] if game else [(i,n) for i,n in enumerate(data) if n],
    encoded={key:list(gameplay.encode(v)) for key,v in presets.items()},
    model=dict(original=values,presets=presets,bounds=gameplay.BOUNDS,planets=gameplay.PLANETS,
        availability=[[p for p in gameplay.PLANETS if car in stock[p]] for car in gameplay.MODELS])
)))
`;
  const file = ".local/rom/Rock n' Roll Racing (USA).sfc";
  const root = new URL('../',import.meta.url);
  for (const bin of ['python','python3']) {
    const result = spawnSync(bin,['-B','-c',program,...(useGame ? [file] : [])],
      {cwd:root,encoding:'utf8',windowsHide:true,timeout:15000});
    if (result.error?.code === 'ENOENT') continue;
    assert.equal(result.status,0,result.stderr);
    const {rows,encoded,model} = JSON.parse(result.stdout);
    const bytes = useGame ? readFileSync(new URL(file,root)) : new Uint8Array(1048576);
    for (const [offset,value] of rows) bytes[offset] = value;
    return {bytes,encoded,model};
  }
}

const fixture = desktop();
const synthetic = {skip:fixture ? false : 'The desktop fixture requires Python.'};
test('weapon HP stays in half steps and only overrides change the invitation',async()=>{
  const base=original(),defaults=[2,2,0,3,1,1,0,0,0.5,4];
  assert.deepEqual(defaultWeaponDamage,defaults);
  assert.deepEqual(validateRules({...base,weaponDamage:defaults}),base);
  assert.equal(await fingerprint({...base,weaponDamage:defaults}),await fingerprint(base));
  assert.deepEqual(validateRules({...base,weaponDamage:[...defaults,0,0.5]}),base);
  const fire={...base,weaponDamage:[...defaults,0,1.5]};
  assert.deepEqual(await verify(manifest('b'.repeat(64),fire,await fingerprint(fire))),fire);
  assert.ok(describe(fire).includes('Inferno Flamethrower · 1.5 HP per hit'));
  assert.throws(()=>validateRules({...base,weaponDamage:[...defaults,1,0.5]}),/damage/);
  const edited={...base,weaponDamage:[0,1,2,3.5,4,5,0,0,1.5,12]};
  assert.equal(rulePack(edited),null);
  assert.notEqual(await fingerprint(edited),await fingerprint(base));
  const room=manifest('a'.repeat(64),edited,await fingerprint(edited));
  assert.deepEqual(await verify(room),edited);
  assert.ok(describe(edited).includes('Dynamite · 12 HP per hit'));
  room.rules.weaponDamage[9]=3;
  assert.equal(edited.weaponDamage[9],12);
  await assert.rejects(verify(room),/Incompatible/);
  for(const weaponDamage of [null,{},[],defaults.slice(1),[...defaults,0],new Array(10),
    defaults.with(6,1),defaults.with(7,1),...[-1,0.25,12.5,'4',null,NaN,Infinity].map(v=>defaults.with(9,v))])
    assert.throws(()=>validateRules({...base,weaponDamage}),/damage/);
});
test('weapon overrides survive export and Family refresh without changing the host race',synthetic,async()=>{
  const model=createEditorModel(fixture.bytes);
  const race={...original(),speed:75,circuit:2,laps:[[1,5]],opponents:[1,0,0,0]};
  const tuned={...race,weaponDamage:defaultWeaponDamage.with(8,1.5)};
  const imported=parsePreset(serializePreset(model,tuned));
  assert.deepEqual(imported.weaponDamage,tuned.weaponDamage);
  const rules=familySettings(model,tuned);
  assert.deepEqual(rules,{...original(),vehicles:stockVehicles(),weaponDamage:tuned.weaponDamage});
  const choice={rules:race,revision:'A'.repeat(43)};
  const updated=await refreshChoice(fixture.bytes,choice,async()=>({rules,revision:'B'.repeat(43)}));
  assert.deepEqual(updated.rules,{...tuned,vehicles:stockVehicles()});
  const reset=await refreshChoice(fixture.bytes,updated,async()=>({rules:original(),revision:'C'.repeat(43)}));
  assert.deepEqual(reset.rules,{...race,vehicles:familyVehicles()});
  assert.equal(familyRules(model,tuned,0).weaponDamage,undefined);
});
test('dealer vehicles travel with rules, not seat designs or the legacy pack',synthetic,async()=>{
  const model=createEditorModel(fixture.bytes);
  const old=toRules(model,{...model.presets.Family,startingCash:91000});
  const revision='F'.repeat(43);
  const snapshot=familySnapshot(model,{revision,rules:old});
  const v=snapshot.rules.vehicles;
  assert.deepEqual(v.map(c=>c.equipment),[[3,5,6],[4,5,6],[3,6,7],[1,2,7],[3,0,6],[8,9,7]]);
  assert.deepEqual(stockVehicles()[2].equipment,[1,2,7]);
  assert.equal(dealerPaints.length,9);
  for(const c of v)assert.equal(c.paints,0x3fd);
  const choice={rules:{...old,opponents:[4,1,0,3],speed:75},revision};
  const read=async()=>({revision,rules:old});
  const next=await refreshChoice(fixture.bytes,choice,read);
  assert.deepEqual(next.rules,{...choice.rules,vehicles:v});
  assert.equal(await refreshChoice(fixture.bytes,next,read),next);
  assert.equal(choice.rules.vehicles,undefined);
  assert.equal(validateRules(old).vehicles,undefined);
  assert.deepEqual(rulePack(old),rulePack(snapshot.rules));
  assert.notEqual(await fingerprint(old),await fingerprint(snapshot.rules));
  assert.ok(describe(snapshot.rules).includes('Dirt Devil · Rogue Missile, Lightning Nitro, Locust Jump Jets'));
  assert.ok(describe(snapshot.rules).includes('Pocket Rocket · Vulcan Minigun, Dynamite, Locust Jump Jets, custom armor'));
  const reset=familySettings(model,original());
  assert.deepEqual(familySnapshot(model,{revision,rules:reset}).rules.vehicles,stockVehicles());
  const preset={...next.rules,fleet:{seats:[1,0,0,0],cars:[designs[0]]}};
  preset.vehicles[2].capacity=[3,4,5];
  preset.vehicles[2].armor=[1,2,5,8];
  const parsed=parsePreset(serializePreset(model,preset));
  assert.deepEqual(parsed,preset);
  const dealer=fleetBytes(parsed.fleet,parsed.vehicles);
  assert.deepEqual([...dealer.slice(0,5)],[82,78,70,51,1]);
  assert.equal(dealer.length,9+15+6*12);
  assert.deepEqual([...dealer.slice(-12)],[8,9,7,5,6,8,10,7,7,7,253,3]);
  assert.deepEqual(Array.from(fleetBytes(parsed.fleet,parsed.vehicles).slice(48,60)),
    [3,6,7,1,2,5,8,3,4,5,253,3]);
  const parts=partList({model:2,levels:[0,0,0,0,2,1,0],...parsed.vehicles[2]});
  assert.deepEqual(parts[4],{i:4,name:'Rogue Missile',level:2,max:2,price:null});
  assert.deepEqual(parts[5],{i:5,name:'Lightning Nitro',level:1,max:3,price:24000});
  assert.equal(parts[6].price,6000);
  assert.equal(parts[6].max,4);
});

test('sixth chassis is optional and independent of Fleet seats, Original and earlier dealer rows',async()=>{
  const vehicles=familyVehicles();
  const previous={...original(),vehicles:vehicles.slice(0,5)};
  const current={...original(),vehicles};
  assert.equal(stockVehicles().length,5);
  assert.equal(validateRules(original()).vehicles,undefined);
  assert.equal(validateRules(current).fleet,undefined);
  assert.deepEqual(validateRules(previous),previous);
  const v2=fleetBytes(null,previous.vehicles),v3=fleetBytes(null,vehicles);
  assert.equal(v2[3],50);
  assert.equal(v3[3],51);
  assert.equal(v2.length,69);
  assert.deepEqual(v2.slice(4),v3.slice(4,-12));
  assert.notEqual(await fingerprint(previous),await fingerprint(current));
  vehicles[5].capacity[0]=2;
  assert.equal(familyVehicles()[5].capacity[0],7);
  const fleet={cars:[designs[3]],seats:[0,1,0,0]};
  assert.deepEqual(validateRules({...original(),fleet}).fleet,fleet);
  assert.deepEqual([...fleetBytes(fleet).slice(19,22)],[8,6,7]);
  assert.throws(()=>validateVehicles([...vehicles,vehicles[5]]));
  const rules={...current,fleet};
  const invite=manifest('a'.repeat(64),rules,await fingerprint(rules));
  assert.deepEqual(await verify(invite),rules);
  invite.rules.vehicles[5].equipment=[1,6,7];
  await assert.rejects(verify(invite),/Incompatible game or rules/);
});

test('dealer and Fleet allow every ordered trio of distinct items and reject duplicates',()=>{
  const vehicles=stockVehicles(),fleet={cars:[{...designs[0]}],seats:[0,1,0,0]};
  let accepted=0;
  for(const x of gearNames.keys())for(const b of gearNames.keys())for(const y of gearNames.keys()){
    const equipment=[x,b,y];
    vehicles[2].equipment=fleet.cars[0].equipment=equipment;
    if(new Set(equipment).size!==3){
      assert.throws(()=>fleetBytes(fleet));
      assert.throws(()=>fleetBytes(undefined,vehicles));
      continue;
    }
    accepted++;
    const a=fleetBytes(fleet),v=fleetBytes(undefined,vehicles);
    assert.deepEqual(Array.from(a.slice(19,22)),equipment);
    assert.deepEqual(Array.from(v.slice(33,36)),equipment);
    const classic=[1,3,4].includes(x)&&[0,2,5].includes(b)&&[6,7].includes(y);
    assert.equal(a[3],classic?49:50);
  }
  assert.equal(accepted,1320);
});

test('Family defaults to six jet skips while race overrides survive refresh and reload',synthetic,async t=>{
  const {data}=storage(t),model=createEditorModel(fixture.bytes);
  const revision='A'.repeat(43);
  const base={...original(),speed:75,circuit:3,laps:[[4,2]]};
  const seed=familyRules(model,base,3);
  assert.equal(seed.jetSkips,6);
  const shared=familySettings(model,seed);
  assert.equal(shared.jetSkips,undefined);
  for(const rules of [null,shared]){
    const snapshot=familySnapshot(model,{revision,rules,team:null});
    const applied=useFamily(model,base,3,snapshot);
    assert.deepEqual(applied,seed);
    assert.deepEqual(await verify(manifest('a'.repeat(64),applied,await fingerprint(applied))),applied);
  }
  const {jetSkips,...prior}=seed;
  data.set('family-applied-rules-v2',JSON.stringify({...prior,familyRevision:revision}));
  assert.deepEqual(readChoice(fixture.bytes),{rules:seed,revision});
  for(const rules of [prior,{...prior,jetSkips:3},seed]){
    setApplied(rules,revision);
    const saved=readChoice(fixture.bytes);
    assert.deepEqual(saved,{rules,revision});
    const refreshed=await refreshChoice(fixture.bytes,saved,async()=>({rules:shared,revision:'B'.repeat(43)}));
    assert.deepEqual(refreshed.rules,rules);
  }
  setApplied(prior);
  assert.deepEqual(readApplied(fixture.bytes),prior);
  setApplied(original());
  assert.deepEqual(readApplied(fixture.bytes),original());
});

test('Grappling Hook shares through dealer settings and Fleet without adding a damage entry',synthetic,async()=>{
  const model=createEditorModel(fixture.bytes);
  const shared=familyRules(model,original(),0);
  shared.vehicles[2].equipment=[10,6,7];
  const fleet={cars:[{...designs[0],equipment:[8,9,10]}],seats:[1,0,0,0]};
  const weaponDamage=defaultWeaponDamage.with(3,5);
  const rules={...shared,fleet,weaponDamage};
  const parsed=parsePreset(serializePreset(model,rules));
  assert.deepEqual(parsed,rules);
  const {jetSkips,...tuning}=shared;
  assert.deepEqual(familySettings(model,parsed),{...tuning,weaponDamage});
  assert.ok(describe(parsed).includes('Dirt Devil · Grappling Hook, Lightning Nitro, Locust Jump Jets'));
  assert.ok(describe(parsed).includes('P1 · Kestrel · Vulcan / Dynamite / Grapple'));
  assert.match(details(parsed),/X · Grappling Hook · max 7/);
  assert.equal(parsed.weaponDamage.length,10);
  assert.deepEqual(await verify(manifest('a'.repeat(64),parsed,await fingerprint(parsed))),parsed);
  const bytes=fleetBytes(parsed.fleet,parsed.vehicles);
  assert.deepEqual([...bytes.slice(19,22)],[8,9,10]);
  assert.deepEqual([...bytes.slice(48,51)],[10,6,7]);
});

test('invalid model edits cannot enter a preset or room',()=>{
  for(const change of [{equipment:[2,2,6]},{equipment:[1,3,1]},{equipment:[1,0,12]},
    {armor:[0,1,2,3]},{armor:[3,5,4,6]},{armor:[1,3,5,13]},{armor:[]},
    {capacity:[1,0,3]},{capacity:[1,2,8]},{capacity:[3,4]},{paints:0x3ff},
    {paints:0x10000003d},{paints:0x1d},{paints:0x3d,extra:1}]){
    const vehicles=familyVehicles();
    Object.assign(vehicles[2],change);
    assert.throws(()=>validateRules({...original(),vehicles}));
    assert.throws(()=>fleetBytes(undefined,vehicles));
  }
  assert.throws(()=>validateVehicles(new Array(5)));
  assert.throws(()=>validateVehicles(stockVehicles().slice(1)));
});
function compare({bytes,model,encoded}) {
  const editor = createEditorModel(bytes);
  assert.deepEqual(editor,model);
  assert.deepEqual(Object.keys(editor.presets),['Original','Family']);
  assert.deepEqual(Object.keys(editor.original),Object.keys(model.bounds));
  assert.equal(Object.keys(editor.bounds).length,152);
  for (const [name,values] of Object.entries(editor.presets)) {
    const file = JSON.parse(JSON.stringify(exportPreset(values)));
    assert.deepEqual(file,{version:1,values:model.presets[name]});
    assert.deepEqual(fromPreset(file).settings,encoded[name]);
    assert.deepEqual(valuesFor(editor,fromPreset(file)),values);
  }
}
test('online editor matches all local preset fields, prices, bounds and dealer stock',synthetic,()=>compare(fixture));
test('online editor matches desktop for the optional verified local copy',
  {skip:process.env.RNR_FAMILY_TEST_GAME !== '1' || !fixture},()=>compare(desktop(true)));

test('applying and reverting tuning preserves track choices and leaves presets untouched',synthetic,()=>{
  const model = createEditorModel(fixture.bytes);
  const base = {...original(),laps:[[1,3],[36,5]],speed:110,circuit:3};
  const draft = valuesFor(model,base);
  assert.deepEqual(draft,model.original);
  draft.startingCash = 80000;
  const edited = toRules(model,draft,base);
  assert.equal(edited.settings[0],80);
  assert.deepEqual(valuesFor(model,edited),draft);
  assert.deepEqual({...edited,settings:null},base);
  assert.deepEqual(toRules(model,model.presets.Original,edited),base);
  assert.equal(rulePack(toRules(model,model.original)),null);
  assert.deepEqual(model,fixture.model);
  edited.laps[0][1] = 7;
  assert.equal(base.laps[0][1],3);
});

test('editor refuses unsafe prices, decreasing upgrades, extra data and invalid track overrides',synthetic,()=>{
  const model = createEditorModel(fixture.bytes);
  for (const bad of [{startingCash:1000},{'price.engine.2':5555},{difficulty:4},
    {'upgrade.health.2':1},{extra:'invalid'}]) {
    const draft = {...model.original,...bad};
    assert.throws(()=>exportPreset(draft));
    assert.throws(()=>toRules(model,draft));
  }
  assert.throws(()=>toRules(model,model.original,{...original(),laps:[[1,10]]}));
  assert.throws(()=>valuesFor(model,{...original(),settings:[]}));
  const invalidBCD = fixture.bytes.slice();
  invalidBCD[0xfeb8] = 0xaf;
  assert.throws(()=>createEditorModel(invalidBCD));
});

test('editor requires imported game data and rejects invalid or reserved names',()=>{
  assert.throws(()=>createEditorModel(null));
  assert.throws(()=>createEditorModel(new Uint8Array(524288)));
  assert.equal(presetName('  Copa del sábado 2  '),'Copa del sábado 2');
  assert.equal(presetName('A'.repeat(40)).length,40);
  for (const name of ['',' --- ','a'.repeat(41),'abc\n','x\u202ey','__proto__','constructor',
    'ORIGINAL',' Family ', 'FAMILY','  Family Night  ',null,42]) assert.throws(()=>presetName(name));
});

function storage(t) {
  const saved = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const data = new Map();
  const store = {
    getItem:key=>data.get(key) ?? null,
    setItem:(key,value)=>data.set(key,value)
  };
  Object.defineProperty(globalThis,'localStorage',{value:store,configurable:true});
  t.after(()=>{
    if (saved) Object.defineProperty(globalThis,'localStorage',saved);
    else delete globalThis.localStorage;
  });
  return {data,store};
}

test('named presets keep the selected opponent setting without modifying the saved rules',synthetic,()=>{
  const model=createEditorModel(fixture.bytes);
  const family=model.presets.Family;
  assert.equal(family.difficulty,0);
  for(const difficulty of [0,1,2,3]){
    for(const stored of [0,1,2,3]){
      const target={...original(),speed:75,circuit:3,laps:[[1,2]]};
      const saved=toRules(model,{...family,difficulty:stored},target);
      const selected=presetRules(model,saved,difficulty);
      assert.deepEqual(selected,toRules(model,{...family,difficulty},target));
      assert.equal(valuesFor(model,saved).difficulty,stored);
      assert.equal(rulePack(selected).slice(-152)[127],difficulty);
    }
  }
  const onlyBots=toRules(model,{...model.original,difficulty:2});
  assert.deepEqual(presetRules(model,onlyBots,0),original());
  assert.deepEqual(presetRules(model,original(),2),onlyBots);
});

test('previous Family night host defaults follow the game, custom rules and subsequent manual choices survive',synthetic,t=>{
  const {data}=storage(t);
  const model=createEditorModel(fixture.bytes);
  const options={...original(),speed:110,circuit:3,laps:[[4,2]]};
  const family=model.presets.Family;
  const legacy=toRules(model,{...family,difficulty:1},options);
  const key='family-applied-rules-v1';
  for(const change of [{startingCash:60000},{difficulty:2},{'driver.0.topSpeed':2}]){
    const custom=toRules(model,{...family,difficulty:1,...change},options);
    data.set(key,JSON.stringify(custom));
    assert.deepEqual(readApplied(fixture.bytes),custom);
  }
  data.set(key,JSON.stringify(legacy));
  assert.deepEqual(readApplied(fixture.bytes),toRules(model,family,options));
  assert.equal(data.get(key),JSON.stringify(legacy));
  setApplied(legacy);
  assert.deepEqual(readApplied(fixture.bytes),legacy);
});

test('computer seats belong to the host and survive presets, files and shared refreshes',synthetic,async t=>{
  storage(t);
  const model=createEditorModel(fixture.bytes);
  const opponents=[1,0,5,9];
  const own={...original(),speed:75,opponents};
  const edited=toRules(model,{...model.original,difficulty:3},own);
  const saved=toRules(model,{...model.presets.Family,difficulty:1},{...original(),opponents:[9,9,9,9]});
  savePreset('Race night',saved);
  const [entry]=listPresets();
  assert.deepEqual(entry.rules,saved);
  const next=presetRules(model,entry.rules,3,opponents);
  assert.deepEqual(next.opponents,opponents);
  assert.equal(valuesFor(model,next).difficulty,3);
  assert.equal(presetRules(model,saved,0).opponents,undefined);
  assert.deepEqual(presetRules(model,original(),3,opponents),{...edited,speed:100});
  const shared=familySettings(model,next);
  assert.equal(shared.opponents,undefined);
  assert.equal(valuesFor(model,shared).difficulty,0);
  assert.deepEqual(parsePreset(serializePreset(model,edited)),edited);
  assert.deepEqual(parsePreset(JSON.stringify(exportPreset(model.original)),edited).opponents,opponents);
  const revision='a'.repeat(43);
  setApplied(edited,revision);
  const current=readChoice(fixture.bytes);
  assert.deepEqual(current,{revision,rules:edited});
  const fresh=await refreshChoice(fixture.bytes,current,async()=>({revision:'b'.repeat(43),rules:shared}));
  assert.deepEqual(fresh.rules,{...next,speed:75,vehicles:stockVehicles()});
  assert.deepEqual(readChoice(fixture.bytes),current);
});

test('driver visibility travels with named presets, exports and applied rules',synthetic,t=>{
  storage(t);
  const model=createEditorModel(fixture.bytes);
  const drivers=[{name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],
    portrait:Buffer.alloc(2080,2).toString('base64'),voice:''}];
  const stock=toRules(model,model.presets.Family,{...original(),hiddenDrivers:[6]});
  const custom=toRules(model,model.presets.Family,{...original(),drivers,hiddenDrivers:[6,15]});
  const onlyNova=toRules(model,model.presets.Family,{...original(),drivers,hiddenDrivers:Array.from({length:15},(_,i)=>i)});
  for(const [name,rules] of [['No Olaf',stock],['No Olaf or Nova',custom],['Only Nova',onlyNova]]){
    savePreset(name,rules);
    const saved=listPresets().find(entry=>entry.name===name);
    assert.deepEqual(saved.rules,rules);
    const next=presetRules(model,saved.rules,0);
    setApplied(next);
    assert.deepEqual(readApplied(fixture.bytes),rules);
    const text=serializePreset(model,next);
    assert.deepEqual(JSON.parse(text).hiddenDrivers,rules.hiddenDrivers);
    assert.deepEqual(parsePreset(text,custom),rules);
  }
  const previous=serializePreset(model,toRules(model,model.presets.Family));
  assert.ok(!Object.hasOwn(JSON.parse(previous),'hiddenDrivers'));
  assert.equal(parsePreset(previous,custom).hiddenDrivers,undefined);
  const legacy=exportPreset(model.presets.Family);
  assert.equal(parsePreset(JSON.stringify(legacy),custom).hiddenDrivers,undefined);
  for(const hiddenDrivers of [[6,6],[15],[23],['6'],null]){
    assert.throws(()=>parsePreset(JSON.stringify({...legacy,hiddenDrivers}),custom));
  }
});

test('shared visibility replaces local choices without inheriting hidden slots from a different roster',synthetic,async()=>{
  const model=createEditorModel(fixture.bytes);
  const drivers=[{name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],
    portrait:Buffer.alloc(2080,2).toString('base64'),voice:''}];
  const local={...original(),drivers,hiddenDrivers:[15],speed:75,opponents:[1,0,0,0]};
  const family=familySettings(model,{...local,hiddenDrivers:[6,15]});
  assert.deepEqual(family.hiddenDrivers,[6,15]);
  assert.equal(family.speed,100);
  assert.equal(family.opponents,undefined);
  const refresh=async data=>(await refreshChoice(fixture.bytes,{rules:local,revision:'a'.repeat(43)},
    async()=>({revision:'b'.repeat(43),...data}))).rules;
  const next=await refresh({rules:family});
  assert.deepEqual(next.hiddenDrivers,[6,15]);
  assert.equal(next.speed,75);
  assert.deepEqual(next.opponents,local.opponents);
  const cleared=await refresh({rules:familySettings(model,original())});
  assert.equal(cleared.hiddenDrivers,undefined);
  assert.equal(cleared.drivers,undefined);
  const builtins=await refresh({rules:familySettings(model,{...original(),hiddenDrivers:[6]})});
  assert.deepEqual(builtins.hiddenDrivers,[6]);
  assert.equal(builtins.drivers,undefined);
  const seed=serializePreset(model,family);
  assert.deepEqual((await refresh({rules:null,team:seed})).hiddenDrivers,[6,15]);
  assert.deepEqual((await refresh({rules:null,team:null})).hiddenDrivers,[15]);
  assert.equal(familyRules(model,local,0,{drivers}).hiddenDrivers,undefined);
  assert.deepEqual(local.hiddenDrivers,[15]);
});

test('shared drivers require an explicit choice and Original restores a stock game',synthetic,t=>{
  const {data}=storage(t);
  const model=createEditorModel(fixture.bytes);
  const driver={name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],
    portrait:Buffer.alloc(2080,2).toString('base64'),voice:''};
  const drivers=Array.from({length:6},(_,i)=>({...driver,name:'PILOT '+i}));
  const file={version:1,values:model.presets.Family,drivers};
  const team=parseTeam(JSON.stringify(file));
  const read=()=>readApplied(fixture.bytes);
  assert.deepEqual(read(),original());
  assert.equal(rulePack(read()),null);
  assert.equal(data.size,0);
  const custom=toRules(model,{...model.original,difficulty:3,startingCash:71000},
    {...original(),speed:75,circuit:3,laps:[[4,2]]});
  data.set('family-applied-rules-v1',JSON.stringify(custom));
  assert.deepEqual(read(),custom);
  setApplied(custom);
  assert.deepEqual(read(),custom);
  const personal={...custom,drivers:drivers.slice(0,3)};
  setApplied(personal);
  assert.deepEqual(read(),personal);
  setApplied(familyRules(model,personal,3,team));
  assert.deepEqual(read().drivers,drivers);
  assert.equal(valuesFor(model,read()).difficulty,3);
  assert.equal(valuesFor(model,read()).startingCash,50000);
  assert.equal(read().speed,75);
  assert.equal(read().circuit,3);
  assert.deepEqual(read().laps,[[4,2]]);
  const cup={...personal,circuit:SERIES,laps:[],series:exampleSeries(),
    fleet:{cars:[designs[0]],seats:[1,0,0,0]},tour:{mode:1,target:3}};
  const expected={...cup,settings:read().settings,vehicles:familyVehicles(),wheelSkills:true,jetSkips:6};
  assert.deepEqual(familyRules(model,cup,3,null),expected);
  assert.deepEqual(familyRules(model,cup,3,team),{...expected,drivers});
  assert.equal(cup.drivers.length,3);
  setApplied(original());
  assert.deepEqual(read(),original());
  assert.equal(rulePack(read()),null);
  data.set('family-applied-rules-v2',JSON.stringify({...original(),drivers:[]}));
  assert.deepEqual(read(),original());
  data.set('family-applied-rules-v2','{');
  assert.deepEqual(read(),original());
  assert.equal(parseTeam(null),null);
  assert.throws(()=>parseTeam(JSON.stringify({...file,drivers:[{...driver,portrait:''}]})),/portrait/);
  assert.throws(()=>parseTeam(JSON.stringify({...file,drivers:[]})),/Missing family drivers/);
});

test('a previous personal Family preset remains accessible and distinct from the built-in choice',t=>{
  const {data}=storage(t),key='family-gameplay-presets-v1';
  const personal={name:'Family',rules:{...original(),speed:75}};
  const other={name:'FAMILY (SAVED)',rules:original()};
  const previous=JSON.stringify([personal,other]);
  data.set(key,previous);
  const presets=listPresets();
  assert.deepEqual(presets,[personal,other]);
  assert.deepEqual(presets.map(p=>savedLabel(p.name,presets)),['Family (saved 2)',other.name]);
  assert.throws(()=>savePreset('Family',original()),/reserved/);
  assert.equal(data.get(key),previous);
  assert.deepEqual(deletePreset(personal.name,personal.rules),[other]);
});

test('applied rules stay separate from named presets and stale deletes preserve newer edits',t=>{
  const {data} = storage(t);
  const rules = {...original(),speed:75,laps:[[2,4]]};
  assert.deepEqual(readApplied(),original());
  assert.deepEqual(listPresets(),[]);
  setApplied(rules);
  const custom = {...original(),speed:110};
  assert.deepEqual(savePreset('  Añejo  ',custom),[{name:'Añejo',rules:custom}]);
  assert.throws(()=>savePreset('AN\u0303EJO',custom),/already/);
  assert.throws(()=>savePreset('Original',rules),/reserved/);
  assert.throws(()=>savePreset('Bad', {...rules,settings:[1]}));
  assert.throws(()=>setApplied({...rules,speed:130}));
  assert.throws(()=>deletePreset('Añejo',rules),/changed/);
  assert.equal(listPresets().length,1);
  assert.deepEqual(deletePreset('Añejo',custom),[]);
  savePreset('Añejo',rules);
  assert.throws(()=>deletePreset('Añejo',custom),/changed/);
  assert.deepEqual(listPresets(),[{name:'Añejo',rules}]);
  assert.deepEqual(readApplied(),rules);
  assert.equal(data.size,2);
});

test('preset cap, storage errors and corrupt libraries do not silently discard existing data',t=>{
  const {data,store} = storage(t);
  const rules = original();
  for (let i=0; i<100; i++) savePreset('Race '+i,rules);
  assert.throws(()=>savePreset('Extra',rules),/Delete/);
  assert.equal(listPresets().length,100);
  setApplied({...rules,speed:75});
  for (const key of data.keys()) data.set(key,'{');
  assert.deepEqual(readApplied(),rules);
  assert.throws(()=>listPresets(),/read/);
  assert.throws(()=>savePreset('New',rules),/read/);
  assert.deepEqual([...data.values()],['{','{']);
  data.clear();
  store.setItem=()=>{throw Error('QuotaExceededError');};
  assert.throws(()=>setApplied(rules),/storage/);
  assert.throws(()=>savePreset('New',rules),/storage/);
  store.getItem=()=>{throw Error('SecurityError');};
  assert.deepEqual(readApplied(),rules);
  assert.throws(()=>listPresets(),/storage/);
});

test('Switchback 37 survives applied settings, named presets, file export and import',synthetic,t=>{
  storage(t);
  const model=createEditorModel(fixture.bytes);
  const options={...original(),circuit:37,laps:[[36,3],[37,4]]};
  const edited=toRules(model,model.presets.Family,options);
  setApplied(edited);
  assert.deepEqual(readApplied(fixture.bytes),edited);
  savePreset('Extra race',edited);
  assert.deepEqual(listPresets(),[{name:'Extra race',rules:edited}]);
  const text=serializePreset(model,edited);
  assert.deepEqual(parsePreset(text),edited);
  assert.deepEqual(parsePreset(JSON.stringify(exportPreset(model.original)),edited).laps,options.laps);
});

test('desktop imports preserve race options, online exports restore them and exclude unrelated data',synthetic,()=>{
  const model = createEditorModel(fixture.bytes);
  const options = {...original(),speed:75,circuit:4,jetSkips:6,laps:[[2,6],[34,3]]};
  const values = model.presets.Family;
  const edited = toRules(model,values,options);
  const legacy = JSON.stringify(exportPreset(values));
  assert.deepEqual(parsePreset('\uFEFF'+legacy,options),edited);
  const text = serializePreset(model,edited);
  assert.deepEqual(parsePreset(text,original()),edited);
  assert.deepEqual(JSON.parse(text),{version:1,values,race:{speed:75,circuit:4,jetSkips:6,laps:[[2,6],[34,3]]}});
  assert.deepEqual(fromPreset(JSON.parse(text)).settings,fixture.encoded.Family);
  const reset = parsePreset(serializePreset(model,original()),edited);
  assert.deepEqual(toRules(model,valuesFor(model,reset),reset),original());
});

test('preset parser rejects unknown data, invalid options, oversized UTF-8 and malformed files',synthetic,()=>{
  const valid = exportPreset(fixture.model.original);
  const race = {speed:100,circuit:2,laps:[[1,4]]};
  for (const file of [null,{}, {...valid,version:2},{...valid,extra:1},
    {...valid,values:{...valid.values,startingCash:5}},{...valid,race:null},
    ...[{...race,speed:80},{...race,circuit:9},{...race,laps:[[1,1],[1,2]]},
      {...race,settings:null},{speed:75}].map(race=>({...valid,race}))])
    assert.throws(()=>parsePreset(JSON.stringify(file)));
  assert.throws(()=>parsePreset('x'.repeat(65537)),/64 KB/);
  assert.throws(()=>parsePreset('ñ'.repeat(32769)),/64 KB/);
  assert.throws(()=>parsePreset('{'),/JSON/);
});
