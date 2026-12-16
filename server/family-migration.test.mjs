import test from 'node:test';
import assert from 'node:assert/strict';
import {InputLog,canResume,driverProfilesBuild,independentBuild,menuBuild,shopBuild,resultsBuild,legacyPrefix,replayPrefixes,saveCareer} from '../web/family/storage.js';
import {Session,manifest} from '../web/family/session.js';
import {catchUp} from '../web/family/game.js';
import {original} from '../web/family/rules.js';

const rules=original();
const row=n=>[n,32768,0,0,0,0,0,0,0];
const historical={build:driverProfilesBuild,ticks:39,log:[row(39)],hash:1234,rules};
const mixed={...historical,build:independentBuild,ticks:109,legacyTicks:39,log:[row(109)]};
const migrated={...mixed,build:menuBuild,ticks:157,menuTicks:109,log:[row(157)]};
const extended={...migrated,build:shopBuild,ticks:193,shopTicks:157,log:[row(193)]};
const current={...extended,build:resultsBuild,ticks:237,resultsTicks:193,log:[row(237)]};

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
  assert.deepEqual(replayPrefixes(driverProfilesBuild,39),{legacyTicks:39,menuTicks:39,shopTicks:39,resultsTicks:39});
  assert.deepEqual(replayPrefixes(independentBuild,109),{legacyTicks:0,menuTicks:109,shopTicks:109,resultsTicks:109});
  assert.deepEqual(replayPrefixes(independentBuild,109,39),{legacyTicks:39,menuTicks:109,shopTicks:109,resultsTicks:109});
  assert.deepEqual(replayPrefixes(menuBuild,157,39,109),{legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:157});
  assert.deepEqual(replayPrefixes(menuBuild,157),{legacyTicks:0,menuTicks:0,shopTicks:157,resultsTicks:157});
  for(const save of [historical,mixed,migrated])assert.ok(canResume(save,menuBuild));
  assert.equal(canResume(migrated,independentBuild),false);
  for(const save of [{...historical,menuTicks:38},{...mixed,menuTicks:108},
    ...[-1,38,158,'109',null,39.2,false,undefined].map(menuTicks=>({...migrated,menuTicks}))]){
    assert.equal(canResume(save,menuBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad menu cutoff',seats:2}),/input history/);
  }
});

test('a shop migration retains all earlier cutoffs without extending them on resume',async()=>{
  assert.deepEqual(replayPrefixes(shopBuild,193,39,109,157),{legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:193});
  assert.deepEqual(replayPrefixes(shopBuild,193),{legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:193});
  assert.deepEqual(replayPrefixes(shopBuild,193,0,0,157),{legacyTicks:0,menuTicks:0,shopTicks:157,resultsTicks:193});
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
    {legacyTicks:39,menuTicks:109,shopTicks:157,resultsTicks:193});
  assert.deepEqual(replayPrefixes(resultsBuild,237),{legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0});
  for(const save of [historical,mixed,migrated,extended,current])assert.ok(canResume(save,resultsBuild));
  assert.equal(canResume(current,shopBuild),false);
  for(const save of [{...extended,resultsTicks:192},{...current,shopTicks:194},
    ...[-1,156,238,'193',null,193.2,false,undefined].map(resultsTicks=>({...current,resultsTicks}))]){
    assert.equal(canResume(save,resultsBuild),false);
    await assert.rejects(saveCareer({...save,name:'Bad results cutoff',seats:2}),/input history/);
  }
});

function recorder(){
  const calls=[];
  let enabled=1, menus=1, shop=1, results=1;
  const game={
    module:{_rnr_independent(n){enabled=n;},_rnr_native_menu(n){menus=n;},
      _rnr_native_shop(n){shop=n;},_rnr_native_results(n){results=n;}},
    replayRun(bits,n){
      assert.deepEqual(bits,row(n).slice(1));
      assert.ok(n>0 && n<=32);
      calls.push([enabled,n,menus,shop,results]);
    }
  };
  return {game,calls,live:()=>[enabled,menus,shop,results]};
}

test('a merged input run crosses the boundary once, independent of the anchor',async()=>{
  const log=new InputLog(historical.log);
  log.appendRuns([row(70)]);
  assert.deepEqual(log.rows,mixed.log);
  for(const start of [0,17,38,39,62,109]){
    const {game,calls,live}=recorder();
    const end=await catchUp(game,log.slice(start),start,undefined,undefined,mixed.legacyTicks);
    assert.equal(end,mixed.ticks);
    assert.deepEqual(live(),[1,1,1,1]);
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
    assert.deepEqual(live(),[1,1,1,1]);
  }
});

test('a run spanning all four engine switches splits at the right ticks after a restore',async()=>{
  const log=new InputLog(current.log);
  const expected=[...Array(39).fill([0,0,0,0]),...Array(70).fill([1,0,0,0]),
    ...Array(48).fill([1,1,0,0]),...Array(36).fill([1,1,1,0]),...Array(44).fill([1,1,1,1])];
  for(const start of [0,17,38,39,40,108,109,110,156,157,158,192,193,194,237]){
    const {game,calls,live}=recorder();
    const end=await catchUp(game,log.slice(start),start,undefined,undefined,39,109,157,193);
    assert.equal(end,current.ticks);
    const modes=calls.flatMap(([race,n,menu,shop,results])=>Array(n).fill([race,menu,shop,results]));
    assert.deepEqual(modes,expected.slice(start));
    assert.deepEqual(live(),[1,1,1,1]);
  }
});

test('recovery yields with all native modes restored and can be cancelled',async t=>{
  let clock=0;
  t.mock.method(performance,'now',()=>clock+=200);
  for(const start of [0,39,109,157]){
    const {game,calls,live}=recorder();
    let progress;
    await assert.rejects(catchUp(game,new InputLog(current.log).slice(start),start,tick=>{
      progress=tick;
      assert.deepEqual(live(),[1,1,1,1]);
    },()=>false,39,109,157,193),/interrupted/);
    assert.equal(progress,start+32);
    assert.deepEqual(calls,[[start?1:0,32,start>=109?1:0,start>=157?1:0,0]]);
    assert.deepEqual(live(),[1,1,1,1]);
  }
});

test('legacy playback releases the override even on failure or early exit',async()=>{
  const {game,calls,live}=recorder();
  await catchUp(game,historical.log,0,undefined,undefined,39);
  assert.deepEqual(calls,[[0,32,0,0,0],[0,7,0,0,0]]);
  assert.deepEqual(live(),[1,1,1,1]);
  game.replayRun=()=>{assert.deepEqual(live(),[0,0,0,0]);throw Error('restore failed');};
  await assert.rejects(catchUp(game,historical.log,0,undefined,undefined,39),/restore failed/);
  assert.deepEqual(live(),[1,1,1,1]);
});

test('creator and guest agree on the cutoff and reject an altered history',async t=>{
  globalThis.document={hidden:false};
  t.after(()=>{delete globalThis.document;});
  const room={id:'race',epoch:2,leader:'A',started:true,seats:2,
    rules:manifest(resultsBuild,rules,'a'.repeat(64)),
    peers:[{id:'A',mask:1,online:true},{id:'B',mask:2,online:true}]};
  const posts=[],wire=[];
  function peer(id){
    const net={room,device:{id},connected:()=>true,send:bytes=>wire.push(bytes),drain:async()=>{}};
    const session=new Session(net,{post:(type,data)=>posts.push({type,...data}),render:()=>{},hd:()=>false});
    session.loaded={build:resultsBuild,rulesId:room.rules.rulesId};
    t.after(()=>{clearInterval(session.interval);session.reset();});
    return session;
  }
  const host=peer('A'), guest=peer('B');
  for(const save of [historical,mixed,migrated,extended,current]){
    const id=crypto.randomUUID();
    host.id=id;host.phase='restoring';host.save=save;
    await host.transferSave(id,false);
    const begin=JSON.parse(new TextDecoder().decode(wire[0]));
    assert.equal(begin.legacyTicks,39);
    assert.equal(begin.menuTicks,save.menuTicks??save.ticks);
    assert.equal(begin.shopTicks,save.shopTicks??save.ticks);
    assert.equal(begin.resultsTicks,save.resultsTicks??save.ticks);
    for(const resultsTicks of [-1,begin.shopTicks-1,save.ticks+1,null,'193',...(save===current?[]:[save.ticks-1])]){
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
      assert.equal(message.saveBuild,save.build);
      assert.deepEqual(message.log,save.log);
    }
  }
});
