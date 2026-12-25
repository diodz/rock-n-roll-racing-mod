import test from 'node:test';
import assert from 'node:assert/strict';
import {InputLog,canResume,driverProfilesBuild,independentBuild,menuBuild,shopBuild,resultsBuild,reviewBuild,openingBuild,flowBuild,firstNativeBuild,previousBuild,nativeBuild,legacyPrefix,replayPrefixes,replayEngine,saveCareer} from '../web/family/storage.js';
import {Session,manifest} from '../web/family/session.js';
import {atCount,catchUp} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {network19Build,soundtrackBuild,dealer20Build,airborne21Build,awardsBuild,skidBuild,clawBuild,chileBuild,vulcanBuild,dynamiteBuild,fourBayBuild,rocketBuild,tiltBuild,damageBuild,rocketHdBuild,selectionBuild,cornerBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild,spinBuild,ninthDriverBuild} from '../web/family/engine-pins.js';
import {careerRules} from '../web/family/storage.js';
import {chileSeries,SERIES} from '../web/track-data.js';
import {familyVehicles,designs,grapplingHook} from '../web/motorsport.js';

const rules=original();
test('older careers retain both their division schedule and original awards after migration',()=>{
  const primary=source=>replayEngine(nativeBuild,source,false);
  for(const source of [clawBuild,selectionBuild,cornerBuild,twoDivisionBuild]){
    const migrated=primary(source);
    assert.deepEqual(migrated,{role:'primary',careerBuild:twoDivisionBuild});
    assert.deepEqual(primary(migrated.careerBuild),migrated);
    assert.ok(canResume({rules,build:source,ticks:0},nativeBuild));
  }
  assert.deepEqual(primary(singleDivisionBuild),{role:'primary',careerBuild:singleDivisionBuild});
  assert.ok(canResume({rules,build:singleDivisionBuild,ticks:120},nativeBuild));
  assert.equal(canResume({rules,build:singleDivisionBuild,ticks:120},twoDivisionBuild),false);
  assert.equal(canResume({rules,build:nativeBuild,ticks:120},singleDivisionBuild),false);
  assert.deepEqual(primary(nameOnlyBuild),{role:'primary',careerBuild:nameOnlyBuild});
  assert.equal(canResume({rules,build:nativeBuild,ticks:120},nameOnlyBuild),false);
  assert.deepEqual(primary(spinBuild),{role:'primary',careerBuild:nativeBuild});
  assert.ok(canResume({rules,build:spinBuild,ticks:120},nativeBuild));
  const expanded={...rules,drivers:Array(9).fill({})};
  assert.deepEqual(primary(ninthDriverBuild),{role:'primary',careerBuild:nativeBuild});
  assert.ok(canResume({rules:expanded,build:ninthDriverBuild,ticks:120},nativeBuild));
  assert.equal(canResume({rules:{...rules,wheelSkills:true},build:ninthDriverBuild,ticks:0},nativeBuild),false);
  assert.equal(canResume({rules:expanded,build:spinBuild,ticks:0},nativeBuild),false);
  assert.equal(canResume({rules:expanded,build:nativeBuild,ticks:0},nativeBuild),true);
  assert.deepEqual(primary(nativeBuild),{role:'primary',careerBuild:nativeBuild});
  assert.equal(canResume({rules,build:nativeBuild,ticks:0},twoDivisionBuild),false);
  assert.deepEqual(replayEngine(nativeBuild,twoDivisionBuild,true),{role:'compat',careerBuild:nativeBuild});
});
test('Grappling Hook requires a compatible engine in dealer and Fleet careers',()=>{
  const vehicles=familyVehicles();
  const fleet={seats:[1,0,0,0],cars:[structuredClone(designs[3])]};
  const saved={build:selectionBuild,rules:{...rules,vehicles,fleet,hiddenDrivers:[6,7]}};
  assert.ok(canResume({build:selectionBuild,rules},nativeBuild));
  assert.ok(canResume(saved,nativeBuild));
  assert.deepEqual(careerRules(saved),saved.rules);
  assert.deepEqual(replayEngine(nativeBuild,selectionBuild,false),{role:'primary',careerBuild:twoDivisionBuild});
  for(const setup of [{vehicles},{fleet}]){
    const edited={...rules,...structuredClone(setup)};
    assert.ok(canResume({build:selectionBuild,rules:edited},nativeBuild));
    const car=edited.vehicles?.[2]??edited.fleet.cars[0];
    car.equipment[1]=grapplingHook;
    assert.ok(canResume({build:nativeBuild,rules:edited},nativeBuild));
    for(const history of [{legacyFlow:true},{legacyOpening:true}])
      assert.equal(canResume({build:nativeBuild,rules:edited,ticks:0,...history},nativeBuild),false);
    for(const build of [clawBuild,dynamiteBuild,rocketHdBuild,selectionBuild]){
      assert.equal(canResume({build,rules:edited},nativeBuild),false);
      assert.equal(canResume({build:nativeBuild,rules:edited},build),false);
    }
  }
});
test('only the original Grappling Hook inputs retain the earlier pull physics',async()=>{
  const prefixes=({build,ticks,hookTicks,rules})=>replayPrefixes(build,ticks,0,0,0,0,0,0,false,false,hookTicks,rules);
  const old={build:cornerBuild,rules,ticks:39,log:[row(39)],hash:8};
  assert.ok(canResume(old,nativeBuild));
  assert.equal(canResume({...old,build:nativeBuild},cornerBuild),false);
  assert.deepEqual(replayEngine(nativeBuild,cornerBuild,false),{role:'primary',careerBuild:twoDivisionBuild});
  assert.equal('hookTicks' in prefixes(old),false);
  assert.equal(canResume({...old,hookTicks:39},nativeBuild),false);
  const vehicles=familyVehicles();
  const fleet={seats:[1,0,0,0],cars:[structuredClone(designs[3])]};
  for(const setup of [{vehicles},{fleet}]){
    const save={...old,rules:{...rules,...setup}};
    assert.equal('hookTicks' in prefixes(save),false);
    (setup.vehicles?.[2]??setup.fleet.cars[0]).equipment[1]=grapplingHook;
    assert.ok(canResume(save,nativeBuild));
    assert.equal(prefixes(save).hookTicks,39);
    assert.equal('hookTicks' in prefixes({...save,ticks:0}),false);
    const fresh={...save,build:nativeBuild,ticks:91,log:[row(91)]};
    assert.equal('hookTicks' in prefixes(fresh),false);
    const migrated={...fresh,build:twoDivisionBuild,...prefixes(save)};
    assert.ok(canResume(migrated,nativeBuild));
    assert.equal(prefixes(migrated).hookTicks,39);
    for(const bad of [{...save,hookTicks:38},{...save,hookTicks:0},{...migrated,legacyFlow:true},
      ...[-1,92,39.5,'39',null,false].map(hookTicks=>({...migrated,hookTicks}))]){
      assert.equal(canResume(bad,nativeBuild),false);
      await assert.rejects(saveCareer({...bad,name:'Bad hook cutoff',seats:2}),/input history/);
    }
  }
});
test('existing careers keep every driver and only compatible builds accept restricted selection',()=>{
  const restricted={...rules,hiddenDrivers:[6,7]};
  assert.ok(canResume({build:rocketHdBuild,rules},nativeBuild));
  assert.ok(canResume({build:nativeBuild,rules:restricted},nativeBuild));
  assert.equal(canResume({build:rocketHdBuild,rules:restricted},nativeBuild),false);
  assert.equal(canResume({build:nativeBuild,rules:restricted},rocketHdBuild),false);
});
test('HD vehicles replay both damage and Pocket Rocket builds with their original weapon tuning',()=>{
  const vehicles=familyVehicles();
  for(const build of [damageBuild,rocketHdBuild])for(const tuning of [{},{weaponDamage:[2,2,0,3,1,1,0,0,0.5,2.5]}]){
    const save={build,rules:{...rules,vehicles,...tuning}};
    assert.equal(canResume(save,nativeBuild),true);
    assert.deepEqual(careerRules(save),save.rules);
    assert.deepEqual(replayEngine(nativeBuild,save.build,false),{role:'primary',careerBuild:twoDivisionBuild});
  }
});
test('Chile Central preserves existing careers and requires a compatible engine for new rounds',()=>{
  const cup={...rules,circuit:SERIES,series:chileSeries()};
  assert.ok(canResume({build:clawBuild,rules},nativeBuild));
  assert.deepEqual(replayEngine(nativeBuild,clawBuild,false),{role:'primary',careerBuild:twoDivisionBuild});
  assert.ok(canResume({build:nativeBuild,rules:cup},nativeBuild));
  assert.ok(canResume({build:chileBuild,rules:cup},nativeBuild));
  assert.deepEqual(replayEngine(nativeBuild,chileBuild,false),{role:'primary',careerBuild:twoDivisionBuild});
  assert.equal(canResume({build:clawBuild,rules:cup},nativeBuild),false);
  assert.equal(canResume({build:nativeBuild,rules:cup},clawBuild),false);
});
test('Dynamite requires the new engine, while Vulcan careers replay on it unchanged',()=>{
  const oldVehicles=familyVehicles();
  oldVehicles[5].equipment=[8,6,7];
  assert.ok(canResume({build:vulcanBuild,rules:{...rules,vehicles:oldVehicles}},nativeBuild));
  assert.deepEqual(replayEngine(nativeBuild,vulcanBuild,false),{role:'primary',careerBuild:twoDivisionBuild});
  const vehicles=familyVehicles();
  const fleet={seats:[1,0,0,0],cars:[{...designs[0],equipment:[9,0,8]}]};
  for(const extra of [{vehicles},{fleet}]){
    const edited={...rules,...extra};
    assert.equal(careerRules({build:nativeBuild,rules:edited}).weaponDamage,undefined);
    for(const build of [dynamiteBuild,fourBayBuild,rocketBuild,tiltBuild]){
      assert.ok(canResume({build,rules:edited},nativeBuild));
      assert.deepEqual(replayEngine(nativeBuild,build,false),{role:'primary',careerBuild:twoDivisionBuild});
      const migrated=careerRules({build,rules:edited});
      assert.deepEqual(migrated.weaponDamage,[2,2,0,3,1,1,0,0,0.5,3]);
      assert.ok(canResume({build,rules:migrated},nativeBuild));
      assert.deepEqual(careerRules({build:nativeBuild,rules:migrated}),migrated);
      assert.equal(careerRules({build,rules}).weaponDamage,undefined);
      migrated.weaponDamage[0]=1;
      assert.equal(canResume({build,rules:migrated},nativeBuild),false);
      assert.ok(canResume({build:nativeBuild,rules:migrated},nativeBuild));
    }
    assert.ok(canResume({build:nativeBuild,rules:edited},nativeBuild));
    for(const build of [clawBuild,chileBuild,vulcanBuild]){
      assert.equal(canResume({build,rules:edited},nativeBuild),false);
      assert.equal(canResume({build:nativeBuild,rules:edited},build),false);
    }
  }
});
test('Phase 22 replays the previous lineup and rejects new cars or weapons in older journals',()=>{
  const vehicles=familyVehicles().slice(0,5);
  const resume=extra=>canResume({build:clawBuild,rules:{...rules,...extra}},nativeBuild);
  assert.ok(resume({vehicles}));
  assert.deepEqual(replayEngine(nativeBuild,clawBuild,false),{role:'primary',careerBuild:twoDivisionBuild});
  assert.equal(resume({vehicles:familyVehicles()}),false);
  vehicles[1].equipment=[8,5,6];
  assert.equal(resume({vehicles}),false);
  for(const change of [{body:3},{equipment:[8,2,7]}]){
    const fleet={seats:[1,0,0,0],cars:[{...designs[0],...change}]};
    assert.equal(resume({fleet}),false);
    assert.ok(canResume({build:nativeBuild,rules:{...rules,fleet}},nativeBuild));
  }
});
test('careers from before the dealer claw fix retain their shop and audio checksums',()=>{
  assert.ok(canResume({build:skidBuild,rules},nativeBuild));
  assert.equal(canResume({build:nativeBuild,rules},skidBuild),false);
  assert.deepEqual(replayEngine(nativeBuild,skidBuild,false),{role:'skid',careerBuild:skidBuild});
  assert.deepEqual(replayEngine(nativeBuild,skidBuild,true),{role:'compat',careerBuild:nativeBuild});
});
test('The pre-skid mixer resumes awards and Phase 21 careers with flexible equipment',()=>{
  const edited={...rules,vehicles:familyVehicles().slice(0,5)};
  assert.ok(canResume({build:airborne21Build,rules:edited},nativeBuild));
  assert.ok(canResume({build:awardsBuild,rules:edited},nativeBuild));
  assert.deepEqual(replayEngine(nativeBuild,awardsBuild,false),{role:'awards',careerBuild:awardsBuild});
  assert.deepEqual(replayEngine(nativeBuild,airborne21Build,false),{role:'awards',careerBuild:awardsBuild});
  assert.equal(canResume({build:nativeBuild,rules:edited},airborne21Build),false);
});
test('Phase 20 replays saved oil but cannot have recorded flexible dealer or Fleet buttons',()=>{
  const vehicles=familyVehicles().slice(0,5);
  const saved={build:dealer20Build,rules:{...rules,vehicles}};
  assert.equal(canResume(saved,nativeBuild),false);
  vehicles[2].equipment=[3,2,7];
  assert.ok(canResume(saved,nativeBuild));
  assert.deepEqual(replayEngine(nativeBuild,dealer20Build,false),{role:'awards',careerBuild:awardsBuild});
  const fleet={seats:[1,0,0,0],cars:[{...designs[0],equipment:[6,7,3]}]};
  assert.equal(canResume({build:dealer20Build,rules:{...rules,fleet}},nativeBuild),false);
  assert.ok(canResume({build:nativeBuild,rules:{...rules,fleet}},nativeBuild));
});
test('Phase 19 and soundtrack journals retain their equipment and Phase 20 rules cannot enter an older engine',()=>{
  const edited={...rules,vehicles:familyVehicles()};
  assert.ok(canResume({build:nativeBuild,rules:edited},nativeBuild));
  for(const build of [network19Build,soundtrackBuild]){
    assert.ok(canResume({build,rules},nativeBuild));
    assert.equal(canResume({build,rules:edited},nativeBuild),false);
    assert.equal(canResume({build:nativeBuild,rules:edited},build),false);
    assert.deepEqual(replayEngine(nativeBuild,build,false),{role:'awards',careerBuild:awardsBuild});
  }
});
const row=n=>[n,32768,0,0,0,0,0,0,0];
const historical={build:driverProfilesBuild,ticks:39,log:[row(39)],hash:1234,rules};
const mixed={...historical,build:independentBuild,ticks:109,legacyTicks:39,log:[row(109)]};
const migrated={...mixed,build:menuBuild,ticks:157,menuTicks:109,log:[row(157)]};
const extended={...migrated,build:shopBuild,ticks:193,shopTicks:157,log:[row(193)]};
const current={...extended,build:resultsBuild,ticks:237,resultsTicks:193,log:[row(237)]};
const latest={...current,build:reviewBuild,ticks:289,reviewTicks:237,log:[row(289)]};

test('the legacy prefix covers all historical input and only that input',async()=>{
  assert.ok(canResume(historical,independentBuild));
  assert.ok(canResume(mixed,independentBuild));
  assert.equal(canResume(mixed,driverProfilesBuild),false);
  assert.equal(legacyPrefix(driverProfilesBuild,39),39);
  assert.equal(legacyPrefix(independentBuild,109),0);
  assert.equal(legacyPrefix(independentBuild,109,39),39);
  for(const save of [{...historical,legacyTicks:38},
    ...[-1,110,'39',null,39.2,false].map(legacyTicks=>({...mixed,legacyTicks}))]){
    assert.equal(canResume(save,independentBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad boundary',seats:2}),/input history/);
  }
});

test('menu cutoffs encompass older race history and stop at the migrating save',async()=>{
  assert.deepEqual(replayPrefixes(driverProfilesBuild,39),{legacyTicks:39,menuTicks:39,shopTicks:39,resultsTicks:39,reviewTicks:39,calloutTicks:39,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(independentBuild,109),{legacyTicks:0,menuTicks:109,shopTicks:109,resultsTicks:109,reviewTicks:109,calloutTicks:109,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(independentBuild,109,39),{legacyTicks:39,menuTicks:109,shopTicks:109,resultsTicks:109,reviewTicks:109,calloutTicks:109,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(menuBuild,157,39,109),{legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:157,reviewTicks:157,calloutTicks:157,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(menuBuild,157),{legacyTicks:0,menuTicks:0,shopTicks:157,resultsTicks:157,reviewTicks:157,calloutTicks:157,legacyOpening:true,legacyFlow:true});
  for(const save of [historical,mixed,migrated])assert.ok(canResume(save,menuBuild));
  assert.equal(canResume(migrated,independentBuild),false);
  for(const save of [{...historical,menuTicks:38},{...mixed,menuTicks:108},
    ...[-1,38,158,'109',null,39.2,false,undefined].map(menuTicks=>({...migrated,menuTicks}))]){
    assert.equal(canResume(save,menuBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad menu cutoff',seats:2}),/input history/);
  }
});

test('a shop migration retains all earlier cutoffs without extending them on resume',async()=>{
  assert.deepEqual(replayPrefixes(shopBuild,193,39,109,157),{legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:193,reviewTicks:193,calloutTicks:193,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(shopBuild,193),{legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:193,reviewTicks:193,calloutTicks:193,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(shopBuild,193,0,0,157),{legacyTicks:0,menuTicks:0,shopTicks:157,resultsTicks:193,reviewTicks:193,calloutTicks:193,legacyOpening:true,legacyFlow:true});
  for(const save of [historical,mixed,migrated,extended])assert.ok(canResume(save,shopBuild));
  assert.equal(canResume(extended,menuBuild),false);
  for(const save of [{...migrated,shopTicks:156},{...extended,menuTicks:158},
    ...[-1,108,194,'157',null,157.2,false,undefined].map(shopTicks=>({...extended,shopTicks}))]){
    assert.equal(canResume(save,shopBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad shop cutoff',seats:2}),/input history/);
  }
});

test('results migration leaves earlier boundaries intact and rejects partial historical results',async()=>{
  assert.deepEqual(replayPrefixes(resultsBuild,237,39,109,157,193),
    {legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:193,reviewTicks:237,calloutTicks:237,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(resultsBuild,237),{legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0,reviewTicks:237,calloutTicks:237,legacyOpening:true,legacyFlow:true});
  for(const save of [historical,mixed,migrated,extended,current])assert.ok(canResume(save,resultsBuild));
  assert.equal(canResume(current,shopBuild),false);
  for(const save of [{...extended,resultsTicks:192},{...current,shopTicks:194},
    ...[-1,156,238,'193',null,193.2,false,undefined].map(resultsTicks=>({...current,resultsTicks}))]){
    assert.equal(canResume(save,resultsBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad results cutoff',seats:2}),/input history/);
  }
});

test('review migration preserves old career transitions and rejects inconsistent cutoffs',async()=>{
  assert.deepEqual(replayPrefixes(reviewBuild,289,39,109,157,193,237),
    {legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:193,reviewTicks:237,calloutTicks:289,legacyOpening:true,legacyFlow:true});
  assert.deepEqual(replayPrefixes(reviewBuild,289),{legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0,reviewTicks:0,calloutTicks:289,legacyOpening:true,legacyFlow:true});
  for(const save of [historical,mixed,migrated,extended,current,latest])assert.ok(canResume(save,reviewBuild));
  assert.equal(canResume(latest,resultsBuild),false);
  for(const save of [{...current,reviewTicks:236},{...latest,resultsTicks:238},
    ...[-1,192,290,'237',null,237.2,false,undefined].map(reviewTicks=>({...latest,reviewTicks}))]){
    assert.equal(canResume(save,reviewBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad review cutoff',seats:2}),/input history/);
  }
});

test('a career keeps its pre-journal opening across upgrades, even at tick zero',async()=>{
  for(const ticks of [0,39]){
    assert.equal(replayPrefixes(reviewBuild,ticks).legacyOpening,true);
    assert.equal(replayPrefixes(openingBuild,ticks).legacyOpening,false);
    for(const legacyOpening of [false,true]){
      assert.ok(canResume({rules,build:openingBuild,ticks,legacyOpening},openingBuild));
      assert.equal(canResume({rules,build:reviewBuild,ticks,legacyOpening},openingBuild),legacyOpening);
    }
  }
  const upgraded={...latest,build:openingBuild,legacyOpening:true,calloutTicks:254};
  assert.ok(canResume(upgraded,openingBuild));
  assert.equal(canResume(upgraded,reviewBuild),false);
  for(const save of [{...latest,legacyOpening:false},{...upgraded,legacyOpening:false},
    ...[0,1,null,'true',{},[]].map(legacyOpening=>({...upgraded,legacyOpening}))]){
    assert.equal(canResume(save,openingBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad opening',seats:2}),/input history/);
  }
});

test('12A keeps the native title and legacy loaders across upgrades and later saves',async()=>{
  for(const ticks of [0,39]){
    const old={rules,build:openingBuild,ticks};
    assert.deepEqual([replayPrefixes(openingBuild,ticks).legacyOpening,
      replayPrefixes(openingBuild,ticks).legacyFlow],[false,true]);
    assert.equal(replayPrefixes(flowBuild,ticks).legacyFlow,false);
    assert.ok(canResume(old,flowBuild));
    assert.ok(canResume({...old,build:flowBuild,legacyFlow:true},flowBuild));
    assert.ok(!canResume({...old,build:flowBuild},openingBuild));
    assert.ok(!canResume({...old,build:flowBuild,legacyFlow:false,legacyOpening:true},flowBuild));
    for(const legacyFlow of [false,null,1,0,'true',{},[]]){
      assert.ok(!canResume({...old,legacyFlow},flowBuild));
      await assert.rejects(saveCareer({...old,legacyFlow,name:'Bad loader',seats:2,
        hash:1,log:ticks?[row(ticks)]:[]}),/input history/);
    }
  }
});

test('the pinned preview accepts forward upgrades and never grants a downgrade',()=>{
  const unknown='a'.repeat(64);
  for(const ticks of [0,39]){
    for(const build of [openingBuild,reviewBuild,flowBuild,firstNativeBuild,previousBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild,nativeBuild]){
      const source={rules,build,ticks};
      assert.ok(canResume(source,nativeBuild));
      assert.equal(canResume(source,unknown),false);
      const prefixes=replayPrefixes(build,ticks);
      const old=build===openingBuild || build===reviewBuild;
      assert.equal(prefixes.legacyFlow,old);
      const copy={...source,build:nativeBuild,...prefixes};
      assert.ok(canResume(copy,nativeBuild));
      assert.ok(!canResume(copy,firstNativeBuild));
      assert.ok(!canResume(copy,flowBuild));
      assert.ok(!canResume({...copy,legacyOpening:true,legacyFlow:false},nativeBuild));
      assert.ok(!canResume({...copy,build:unknown},nativeBuild));
    }
  }
});

test('room build and historical journal version remain independent',()=>{
  for(const [source,role] of [[flowBuild,'compat'],[firstNativeBuild,'first'],
    [previousBuild,previousBuild===nativeBuild?'primary':'previous'],[nativeBuild,'primary']]){
    assert.deepEqual(replayEngine(nativeBuild,source,false),{role,careerBuild:source});
    assert.deepEqual(replayEngine(nativeBuild,source,true),{role:'compat',careerBuild:source});
  }
  assert.deepEqual(replayEngine(nativeBuild,openingBuild,true),{role:'compat',careerBuild:nativeBuild});
  assert.deepEqual(replayEngine(flowBuild,openingBuild,true),{role:'primary',careerBuild:flowBuild});
});

test('only an older opening bypasses native control before slot 17 and restores it on failure',()=>{
  let enabled=1;
  const calls=[];
  const game={
    module:{_rnr_native_opening(n){enabled=n;}},
    restore(slot){assert.equal(slot,16);calls.length=0;this.historical=false;},
    legacyTitle(){assert.equal(calls.length,0);this.historical=true;},
    advance(pads,edges,replay,tick,mute){
      assert.deepEqual([replay,tick,mute],[true,-1,true]);
      assert.deepEqual(pads,edges);
      calls.push([enabled,pads[0]]);
    },
    countScreen:()=>calls.length===306,
    select(n){assert.equal(n,4);},
    save(slot){assert.equal(slot,17);assert.equal(enabled,calls[0][0]);}
  };
  for(const [legacy,flow] of [[true,true],[false,false],[false,true],[false,false]]){
    atCount(game,4,legacy,flow);
    assert.equal(game.historical,flow);
    assert.equal(enabled,1);
    assert.ok(calls.every(([value])=>value===+!legacy));
    assert.deepEqual(calls.filter(([,button])=>button).map(([,button])=>button),[4096,32768]);
  }
  game.advance=()=>{throw Error('Cannot restore title');};
  assert.throws(()=>atCount(game,4,true),/Cannot restore title/);
  assert.equal(enabled,1);
  assert.throws(()=>atCount(game,4,1),/Invalid career opening/);
  assert.throws(()=>atCount(game,4,true,false),/Invalid career loader/);
  assert.throws(()=>atCount(game,4,false,null),/Invalid career loader/);
});

test('native-only games reject an old loader or replay prefix before touching the current session',async()=>{
  const game={module:{_rnr_native_only:()=>1},restore(){assert.fail('Unexpected restore');}};
  assert.throws(()=>atCount(game,4,true),/standard Family/);
  assert.throws(()=>atCount(game,4,false,true),/standard Family/);
  await assert.rejects(catchUp(game,[[1,0,0,0,0,0,0,0,0]],0,undefined,undefined,1),/standard Family/);
  await assert.rejects(catchUp(game,[],0,undefined,undefined,0,0,0,0,0,1),/standard Family/);
});

test('a saved commentary boundary includes older inputs and ends before new play',async()=>{
  const save={...latest,build:openingBuild,ticks:330,legacyOpening:true,calloutTicks:289,log:[row(330)]};
  assert.equal(replayPrefixes(reviewBuild,289).calloutTicks,289);
  assert.equal(replayPrefixes(openingBuild,330).calloutTicks,0);
  assert.ok(canResume(latest,openingBuild) && canResume(save,openingBuild));
  assert.ok(!canResume(save,reviewBuild) && !canResume({...latest,calloutTicks:288},openingBuild));
  for(const calloutTicks of [-1,236,331,'289',null,289.2,false,undefined]){
    assert.equal(canResume({...save,calloutTicks},openingBuild),false);
    await assert.rejects(saveCareer({...save,calloutTicks,name:'Bad audio cutoff',seats:2}),/input history/);
  }
  for(const start of [0,236,237,288,289,290]){
    const {game}=recorder();
    let legacy=0;
    const modes=[];
    game.module._rnr_legacy_callouts=value=>{legacy=value;};
    game.replayRun=(_,count)=>modes.push(...Array(count).fill(legacy));
    await catchUp(game,new InputLog(save.log).slice(start),start,undefined,undefined,39,109,157,193,237,289);
    assert.deepEqual(modes,[...Array(289).fill(1),...Array(41).fill(0)].slice(start));
    assert.equal(legacy,0);
  }
});

function recorder(){
  const calls=[];
  let enabled=1, menus=1, shop=1, results=1, review=1;
  const game={
    module:{_rnr_independent(n){enabled=n;},_rnr_native_menu(n){menus=n;},
      _rnr_native_shop(n){shop=n;},_rnr_native_results(n){results=n;},_rnr_native_review(n){review=n;},
      _rnr_legacy_callouts(value){game.legacyCalls=value;}},
    replayRun(bits,n){
      assert.deepEqual(bits,row(n).slice(1));
      assert.ok(n>0 && n<=32);
      calls.push([enabled,n,menus,shop,results,review]);
    }
  };
  return {game,calls,live:()=>[enabled,menus,shop,results,review]};
}

test('recovery splits merged inputs at the hook cutoff and always restores live physics',async()=>{
  const log=new InputLog([row(91)]);
  let old=0;
  const modes=[];
  const game={module:{_rnr_native_only:()=>1,_rnr_legacy_grapple:n=>{old=n;}},
    replayRun:(_,count)=>modes.push(...Array(count).fill(old))};
  const replay=(start,end)=>catchUp(game,log.slice(start,end),start,undefined,undefined,0,0,0,0,0,0,39);
  for(const [start,end] of [[0,39],[0,91],[38,91],[39,91],[57,91]]){
    modes.length=0;
    await replay(start,end);
    assert.deepEqual(modes,[...Array(39).fill(1),...Array(52).fill(0)].slice(start,end));
    assert.equal(old,0);
  }
  game.replayRun=()=>{assert.equal(old,1);throw Error('restore failed');};
  await assert.rejects(replay(0,91),/restore failed/);
  assert.equal(old,0);
});

test('a merged input run crosses the boundary once, independent of the anchor',async()=>{
  const log=new InputLog(historical.log);
  log.appendRuns([row(70)]);
  assert.deepEqual(log.rows,mixed.log);
  for(const start of [0,17,38,39,62,109]){
    const {game,calls,live}=recorder();
    const end=await catchUp(game,log.slice(start),start,undefined,undefined,mixed.legacyTicks);
    assert.equal(end,mixed.ticks);
    assert.deepEqual(live(),[1,1,1,1,1]);
    const modes=calls.flatMap(([mode,n])=>Array(n).fill(mode));
    assert.deepEqual(modes,[...Array(39).fill(0),...Array(70).fill(1)].slice(start));
  }
});

test('one merged run can cross both cutoffs from any checkpoint',async()=>{
  const log=new InputLog(migrated.log);
  for(const start of [0,17,38,39,40,108,109,110,157]){
    const {game,calls,live}=recorder();
    const end=await catchUp(game,log.slice(start),start,undefined,undefined,39,109);
    assert.equal(end,migrated.ticks);
    const modes=calls.flatMap(([race,n,menu])=>Array(n).fill([race,menu]));
    assert.deepEqual(modes,[...Array(39).fill([0,0]),...Array(70).fill([1,0]),...Array(48).fill([1,1])].slice(start));
    assert.deepEqual(live(),[1,1,1,1,1]);
  }
});

test('a run spanning the five earlier engine switches splits at the right ticks after a restore',async()=>{
  const log=new InputLog(latest.log);
  const expected=[...Array(39).fill([0,0,0,0,0]),...Array(70).fill([1,0,0,0,0]),
    ...Array(48).fill([1,1,0,0,0]),...Array(36).fill([1,1,1,0,0]),
    ...Array(44).fill([1,1,1,1,0]),...Array(52).fill([1,1,1,1,1])];
  for(const start of [0,17,38,39,40,108,109,110,156,157,158,192,193,194,236,237,238,289]){
    const {game,calls,live}=recorder();
    const end=await catchUp(game,log.slice(start),start,undefined,undefined,39,109,157,193,237);
    assert.equal(end,latest.ticks);
    const modes=calls.flatMap(([race,n,menu,shop,results,review])=>Array(n).fill([race,menu,shop,results,review]));
    assert.deepEqual(modes,expected.slice(start));
    assert.deepEqual(live(),[1,1,1,1,1]);
  }
});

test('recovery yields with all native modes restored and can be cancelled',async t=>{
  let clock=0;
  t.mock.method(performance,'now',()=>clock+=200);
  for(const start of [0,39,109,157,193]){
    const {game,calls,live}=recorder();
    let progress;
    await assert.rejects(catchUp(game,new InputLog(latest.log).slice(start),start,tick=>{
      progress=tick;
      assert.equal(game.legacyCalls,0);
      assert.deepEqual(live(),[1,1,1,1,1]);
    },()=>false,39,109,157,193,237),/interrupted/);
    assert.equal(progress,start+32);
    assert.deepEqual(calls,[[start?1:0,32,start>=109?1:0,start>=157?1:0,start>=193?1:0,0]]);
    assert.deepEqual(live(),[1,1,1,1,1]);
  }
});

test('legacy playback releases the override even on failure or early exit',async()=>{
  const {game,calls,live}=recorder();
  await catchUp(game,historical.log,0,undefined,undefined,39);
  assert.deepEqual(calls,[[0,32,0,0,0,0],[0,7,0,0,0,0]]);
  assert.deepEqual(live(),[1,1,1,1,1]);
  game.replayRun=()=>{
    assert.deepEqual(live(),[0,0,0,0,0]);
    assert.equal(game.legacyCalls,1);
    throw Error('restore failed');
  };
  await assert.rejects(catchUp(game,historical.log,0,undefined,undefined,39),/restore failed/);
  assert.equal(game.legacyCalls,0);
  assert.deepEqual(live(),[1,1,1,1,1]);
});

for(const target of [flowBuild,nativeBuild])
test('creator and guest agree on the cutoff and reject an altered history on '+target.slice(0,8),async t=>{
  globalThis.document={hidden:false};
  t.after(()=>{delete globalThis.document;});
  const room={id:'race',epoch:2,leader:'A',started:true,seats:2,
    rules:manifest(target,rules,'a'.repeat(64)),
    peers:[{id:'A',mask:1,online:true},{id:'B',mask:2,online:true}]};
  const posts=[],wire=[];
  function peer(id){
    const net={room,device:{id},connected:()=>true,send:bytes=>wire.push(bytes),drain:async()=>{}};
    const session=new Session(net,{post:(type,data)=>posts.push({type,...data}),render:()=>{},hd:()=>false});
    session.loaded={build:target,rulesId:room.rules.rulesId};
    t.after(()=>{clearInterval(session.interval);session.reset();});
    return session;
  }
  const host=peer('A'), guest=peer('B');
  if(target===nativeBuild){
    const vehicles=familyVehicles();
    vehicles[0].equipment[0]=grapplingHook;
    room.rules=manifest(target,{...rules,vehicles},room.rules.rulesId);
    for(const save of [{build:cornerBuild,ticks:39},{build:twoDivisionBuild,ticks:91,hookTicks:39}]){
      const id=crypto.randomUUID();
      host.id=id;host.phase='restoring';host.save={...save,log:[row(save.ticks)],hash:1234};
      await host.transferSave(id,false);
      const begin=JSON.parse(new TextDecoder().decode(wire[0]));
      assert.equal(begin.hookTicks,39);
      assert.equal(begin.saveBuild,save.build);
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,hookTicks:save.ticks+1})),true);
      assert.equal(guest.transfer,null);
      for(const packet of wire.splice(0))guest.receive('A',packet,true);
      assert.deepEqual(posts.splice(0).map(m=>[m.saveBuild,m.hookTicks]),[[save.build,39],[save.build,39]]);
    }
    room.rules=manifest(target,rules,room.rules.rulesId);
  }
  const updated={...latest,build:openingBuild,legacyOpening:true,calloutTicks:254};
  for(const save of [historical,mixed,migrated,extended,current,latest,updated]){
    const id=crypto.randomUUID();
    host.id=id;host.phase='restoring';host.save=save;
    await host.transferSave(id,false);
    const begin=JSON.parse(new TextDecoder().decode(wire[0]));
    assert.equal(begin.legacyTicks,39);
    assert.equal(begin.menuTicks,save.menuTicks??save.ticks);
    assert.equal(begin.shopTicks,save.shopTicks??save.ticks);
    assert.equal(begin.resultsTicks,save.resultsTicks??save.ticks);
    assert.equal(begin.reviewTicks,save.reviewTicks??save.ticks);
    assert.equal(begin.legacyOpening,true);
    assert.equal(begin.legacyFlow,true);
    for(const legacyFlow of [false,'true',null,1]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,legacyFlow})),true);
      assert.equal(guest.transfer,null);
    }
    assert.equal(begin.calloutTicks,save.calloutTicks??save.ticks);
    for(const calloutTicks of [begin.reviewTicks-1,save.ticks+1,null,'289',...(save===updated?[]:[save.ticks-1])]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,calloutTicks})),true);
      assert.equal(guest.transfer,null);
    }
    for(const legacyOpening of [false,'true',null,1]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,legacyOpening})),true);
      assert.equal(guest.transfer,null);
    }
    for(const reviewTicks of [-1,begin.resultsTicks-1,save.ticks+1,null,'237',...(save.reviewTicks===undefined?[save.ticks-1]:[])]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,reviewTicks})),true);
      assert.equal(guest.transfer,null);
    }
    for(const resultsTicks of [-1,begin.shopTicks-1,begin.reviewTicks+1,null,'193',...(save.resultsTicks===undefined?[save.ticks-1]:[])]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,resultsTicks})),true);
      assert.equal(guest.transfer,null);
    }
    for(const shopTicks of [-1,begin.menuTicks-1,begin.resultsTicks+1,null,'157',...(save.shopTicks===undefined?[save.ticks-1]:[])]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,shopTicks})),true);
      assert.equal(guest.transfer,null);
    }
    for(const menuTicks of [-1,38,begin.shopTicks+1,null,'39',...(save.menuTicks===undefined?[save.ticks-1]:[])]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,menuTicks})),true);
      assert.equal(guest.transfer,null);
    }
    for(const prefix of [-1,save.ticks+1,null,'39',...(save===historical?[38]:[])]){
      guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,legacyTicks:prefix})),true);
      assert.equal(guest.transfer,null);
    }
    for(const packet of wire.splice(0))guest.receive('A',packet,true);
    assert.equal(posts.length,2);
    for(const message of posts.splice(0)){
      assert.equal(message.type,'align');
      assert.equal(message.legacyTicks,39);
      assert.equal(message.menuTicks,begin.menuTicks);
      assert.equal(message.shopTicks,begin.shopTicks);
      assert.equal(message.resultsTicks,begin.resultsTicks);
      assert.equal(message.reviewTicks,begin.reviewTicks);
      assert.equal(message.calloutTicks,begin.calloutTicks);
      assert.equal(message.legacyOpening,begin.legacyOpening);
      assert.equal(message.legacyFlow,begin.legacyFlow);
      assert.equal(message.saveBuild,save.build);
      assert.deepEqual(message.log,save.log);
    }
  }
  // New rooms use native control. A migrated empty journal has an
  // authenticated hash even though both contain zero controller inputs.
  for(const save of [{log:[],hash:null,ticks:0},{log:[],hash:1234,ticks:0,legacyOpening:true,build:openingBuild},
    {log:[],hash:532,ticks:0,legacyOpening:false,build:openingBuild},
    {log:[],hash:532,ticks:0,legacyOpening:false,legacyFlow:true,build:flowBuild},
    {log:[],hash:532,ticks:0,legacyOpening:false,legacyFlow:true,build:target},
    {log:[],hash:321,ticks:0,legacyOpening:false,legacyFlow:false,build:flowBuild},
    ...[firstNativeBuild,previousBuild].filter(()=>target===nativeBuild).flatMap(build=>
      [false,true].map(legacyFlow=>({log:[],hash:321,ticks:0,legacyOpening:false,legacyFlow,build})))]){
    const id=crypto.randomUUID();
    host.id=id;host.phase='restoring';host.save=save;
    await host.transferSave(id,false);
    const begin=JSON.parse(new TextDecoder().decode(wire[0]));
    assert.equal(begin.legacyOpening,!!save.legacyOpening);
    assert.equal(begin.legacyFlow,save.legacyFlow??(save.hash!==null));
    guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,legacyFlow:true,hash:null})),true);
    assert.equal(guest.transfer,null);
    guest.receive('A',new TextEncoder().encode(JSON.stringify({...begin,legacyOpening:true,hash:null})),true);
    assert.equal(guest.transfer,null);
    for(const packet of wire.splice(0))guest.receive('A',packet,true);
    assert.equal(posts.length,2);
    for(const message of posts.splice(0)){
      assert.equal(message.build,target);
      assert.equal(message.saveBuild,save.build??target);
      assert.equal(message.legacyOpening,!!save.legacyOpening);
      assert.equal(message.legacyFlow,begin.legacyFlow);
    }
  }
});
