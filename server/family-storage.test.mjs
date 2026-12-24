import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {InputLog,validateRows,importGame,importCareer,saveCareer,canResume,unifiedBuild,
  rollbackBuild,heroDisplayBuild,graphicsBuild,libraryBuild,mobileBuild,contentBuild,seriesBuild,modularBuild,startupBuild,nativeRaceBuild,jetBuild,autoGasBuild,nativeMenuBuild,nativePhysicsBuild,nativeOpponentsBuild,nativeProgressBuild,driverProfilesBuild,independentBuild,menuBuild,shopBuild,resultsBuild,reviewBuild,openingBuild,usesLegacyHash} from '../web/family/storage.js';
import {original} from '../web/family/rules.js';
import {LIBRARY_SIZE,LIBRARY_SHA256} from '../web/library.js';

const h=[32768,512,0,0], taps=[16384,0,0,0], idle=[0,0,0,0];
const a=[4,...h,...idle], b=[2,...h,...taps], c=[3,...idle,...idle];
const build='e'.repeat(64), rules=original();
const record={name:'Friday game',seats:2,build,rules,log:[a,b,c],hash:42};
test('cross-build replay is restricted to verified releases and their original roster capabilities',()=>{
  const previous='9d9c49032af332e4754fdf92e831f111023703337701677a2c92634aa07edb52';
  const roster='7ca5c05724a5c0792d7d497964f29eb0fab9db931596d5aa51c018a60be2cff5';
  const custom={...record,rules:{...rules,drivers:[{}]}};
  assert.ok(canResume(record,build));
  const releases=[previous,roster,unifiedBuild,rollbackBuild,heroDisplayBuild,graphicsBuild,libraryBuild,mobileBuild,contentBuild,seriesBuild,modularBuild,startupBuild,nativeRaceBuild,jetBuild,autoGasBuild,nativeMenuBuild,nativePhysicsBuild,nativeOpponentsBuild,nativeProgressBuild,driverProfilesBuild,independentBuild,menuBuild,shopBuild,resultsBuild,reviewBuild,openingBuild];
  assert.equal(new Set(releases).size,releases.length);
  for(const [index,source] of releases.entries()){
    assert.equal(usesLegacyHash(source),index<2);
    assert.equal(canResume({...record,build:source},build),false);
    assert.equal(canResume(record,source),false);
    for(const [i,target] of releases.entries()){
      assert.equal(canResume({...record,build:source},target),i>=index);
      assert.equal(canResume({...custom,build:source},target),i>=index && source!==previous);
    }
  }
  const cup={...record,rules:{...rules,series:{}}};
  const profiled={...record,rules:{...rules,opponents:[0,0,2,9]}};
  assert.equal(canResume({...profiled,build:nativeProgressBuild},driverProfilesBuild),false);
  assert.equal(canResume({...profiled,build:driverProfilesBuild},driverProfilesBuild),true);
  assert.equal(canResume({...profiled,build:driverProfilesBuild},nativeProgressBuild),false);
  const jets={...record,rules:{...rules,jetSkips:6}};
  assert.equal(canResume({...jets,build:nativeRaceBuild},jetBuild),false);
  assert.equal(canResume({...jets,build:jetBuild},jetBuild),true);
  assert.equal(canResume({...jets,build:jetBuild},autoGasBuild),true);
  assert.equal(canResume({...jets,build:jetBuild},nativeRaceBuild),false);
  assert.equal(canResume({...cup,build:contentBuild},seriesBuild),false);
  assert.equal(canResume({...cup,build:seriesBuild},seriesBuild),true);
  for(const extension of [{tour:{}},{fleet:{}},{drivers:[{ability:1}]},{drivers:Array(7).fill({})}]){
    const race={...record,rules:{...rules,...extension}};
    assert.equal(canResume({...race,build:seriesBuild},modularBuild),false);
    assert.equal(canResume({...race,build:modularBuild},modularBuild),true);
    assert.equal(canResume({...race,build:modularBuild},startupBuild),true);
    assert.equal(canResume({...race,build:startupBuild},modularBuild),false);
    assert.equal(canResume({...race,build:startupBuild},nativeRaceBuild),true);
    assert.equal(canResume({...race,build:nativeRaceBuild},startupBuild),false);
  }
  assert.equal(usesLegacyHash(build),false);
  assert.equal(canResume({},undefined),false);
});
test('input history is immutable across saves, cuts and rollback corrections',()=>{
  const q=new InputLog([a,b,c]);
  q.append(new Uint16Array(idle),new Uint16Array(idle));
  q.append(h,idle);
  q.append(h,idle);
  assert.equal(q.ticks,12);
  assert.equal(q.rows.length,4);
  assert.deepEqual(q.slice(2,7),[[2,...h,...idle],b,[1,...idle,...idle]]);
  assert.deepEqual(q.slice(4,4),[]);
  assert.deepEqual(q.slice(12),[]);
  assert.deepEqual(q.slice(0,4),[a]);
  const keep=q.slice();
  q.truncate(8);
  q.append(h,taps);
  assert.equal(q.ticks,9);
  assert.equal(keep[2][0],4);
  assert.equal(c[0],3);
  assert.deepEqual(q.slice(8),[[1,...h,...taps]]);
  q.truncate(0);
  assert.deepEqual(q.rows,[]);
  assert.equal(validateRows(keep),12);
});
test('native confirmed blocks merge held and tapped runs atomically at the journal boundary',()=>{
  const q=new InputLog([a]);
  const block=[a,b,b,c].map(row=>row.slice());
  q.appendRuns(block,2);
  block[1][1]=0;
  assert.equal(q.ticks,15);
  assert.deepEqual(q.rows,[[8,...h,...idle],[4,...h,...taps],c]);
  const before=q.slice();
  assert.throws(()=>q.appendRuns([c,[1,0,0,0,16,...idle]],3),/input history/);
  assert.throws(()=>q.appendRuns([c,[1,...idle,...idle.slice(0,3),1]]),/input history/);
  assert.throws(()=>q.appendRuns([c,[1999983,...h,...idle]]),/history limit/);
  assert.equal(q.ticks,15);
  assert.deepEqual(q.rows,before);
  q.appendRuns([[1999985,...idle,...idle]]);
  q.appendRuns([]);
  assert.equal(q.ticks,2000000);
  assert.equal(q.rows.at(-1)[0],1999988);
  assert.throws(()=>q.appendRuns([c]),/history limit/);
  assert.throws(()=>q.append(idle,idle),/history limit/);
  assert.equal(validateRows(q.rows),2000000);
});
test('input records are strictly bounded eight-mask runs, with neutral unassigned seats',()=>{
  for(const value of [undefined,[[]],[null],[a.slice(1)],[[1,...h,...idle,0]],
    [[1,1,...a.slice(2)]],[[1,65536,...a.slice(2)]],[[1,-16,...a.slice(2)]],
    [[1,64.1,...a.slice(2)]],[[NaN,...h,...taps]],[[0,...h,...taps]],
    [[2000000,...h,...idle],b]]) assert.throws(()=>validateRows(value),/input history/);
  assert.equal(validateRows([[2000000,...h,...idle]]),2000000);
  assert.equal(validateRows([[2,8,0x8008,0,0,...taps]],2),2);
  assert.throws(()=>validateRows([[2,...idle,8,0,0,0]],2));
  assert.throws(()=>validateRows([[2,0,0,8,0,...idle]],2));
  assert.throws(()=>validateRows([[1,0,0,0,32768,...idle]],3));
  assert.throws(()=>validateRows([[1,...idle,...h,0,64]],3));
  const q=new InputLog([b]);
  assert.throws(()=>q.slice(0,3));
  assert.throws(()=>q.truncate(-1));
  assert.throws(()=>q.append([],idle));
  assert.throws(()=>q.append([16,16,16,16,16],idle));
  assert.equal(q.ticks,2);
});
test('reject invalid imports, corrupted local game data and unsupported rules before writing',async()=>{
  await assert.rejects(importGame(new Blob([new Uint8Array(64)])),/1 MiB/);
  assert.ok(LIBRARY_SIZE!==1048576 && LIBRARY_SIZE!==1049088);
  assert.match(LIBRARY_SHA256,/^[0-9a-f]{64}$/);
  for(const n of [1048576,1049088,LIBRARY_SIZE])
    await assert.rejects(importGame(new Blob([new Uint8Array(n)])),/checksum/);
  await assert.rejects(importCareer(new Blob([]),'password'),/valid/);
  await assert.rejects(importCareer(new Blob([new Uint8Array(86)]),'password'),/version/);
  for(const bad of [{id:'not-a-uuid'},{seats:1},{seats:5},{name:'\n'},{name:'a'.repeat(65)},
    {build:'ff'},{hash:-1},{hash:0x100000000},{rules:{...rules,circuit:99}},
    {rules:{...rules,customTexture:'test'}}]) await assert.rejects(saveCareer({...record,...bad}));
});

// Optional browser check runs against a disposable intercepted origin. No
// server, credentials or Internet connection required. Opt into an available
// local cartridge via RNR_FAMILY_TEST_GAME=1 for the header/round-trip probe.
let chromium;
try { ({chromium}=createRequire(import.meta.url)('playwright')); } catch {}
const executablePath=process.env.RNR_TEST_CHROME??chromium?.executablePath();
const canRun=chromium && existsSync(executablePath);
test('real IndexedDB rotation, recovery, authenticated export and isolated game storage',
  {skip:canRun?false:'Provide Playwright and a browser with RNR_TEST_CHROME.'},async t=>{
    const browser=await chromium.launch({headless:true,executablePath});
    t.after(()=>browser.close());
    const page=await browser.newPage({serviceWorkers:'block'});
    const origin='http://127.0.0.1:54321';
    const requests=[];
    await page.route('**/*',route=>{
      const url=route.request().url();
      requests.push(url);
      if(url===origin+'/') return route.fulfill({contentType:'text/html',body:'<input type="file">'});
      for(const name of ['characters.js','library.js','course-catalog.js','track-data.js','motorsport.js']) if(url===origin+'/'+name)
        return route.fulfill({contentType:'text/javascript',path:fileURLToPath(new URL('../web/'+name,import.meta.url))});
      for(const name of ['storage.js','rules.js','checkpoint.js','engine-pins.js']) if(url===origin+'/'+name)
        return route.fulfill({contentType:'text/javascript',path:fileURLToPath(new URL('../web/family/'+name,import.meta.url))});
      return route.abort();
    });
    await page.goto(origin);
    const result=await page.evaluate(async input=>{
      const s=await import('/storage.js');
      const initial=await s.readGame();
      const reject=async f=>{ try { await f(); return false; } catch { return true; } };
      // A migrated hook career can gain new inputs without extending its
      // compatibility window, including after an encrypted export/import.
      const {cornerBuild,twoDivisionBuild,nativeBuild}=await import('/engine-pins.js');
      const {familyVehicles,grapplingHook}=await import('/motorsport.js');
      const {cacheCheckpoint,restoreCheckpoint}=await import('/checkpoint.js');
      const vehicles=familyVehicles();
      vehicles[0].equipment[0]=grapplingHook;
      const old=await s.saveCareer({name:'Hook',build:cornerBuild,seats:2,hash:1,
        rules:{...input.rules,vehicles},log:input.log.slice(0,1)});
      const target=s.replayEngine(nativeBuild,old.build,old.legacyFlow);
      const next=await s.saveCareer({...old,build:target.careerBuild,log:input.log});
      const copy=await s.importCareer(await s.exportCareer(next.id,'test old pulls'),'test old pulls');
      if(copy.build!==twoDivisionBuild || !s.canResume(copy,nativeBuild))
        throw Error('Changed division schedule during export');
      if(old.hookTicks!==4 || next.hookTicks!==4 || copy.hookTicks!==4 || copy.ticks!==9)
        throw Error('Changed Grappling Hook cutoff while saving');
      const game={localSize:1,localCopy:()=>({state:{version:2},core:new Uint8Array(1)}),
        localRestore(){},status:{seats:2},hash:()=>1};
      const meta={...copy,owner:true,rulesId:'hook'};
      if(!await cacheCheckpoint(game,0,meta) || !await restoreCheckpoint(game,meta,()=>true) ||
         await restoreCheckpoint(game,{...meta,build:nativeBuild},()=>true) ||
         await restoreCheckpoint(game,{...meta,hookTicks:3},()=>true))
        throw Error('Checkpoint did not match its hook history');
      await s.deleteCareer(next.id);
      // Check the previous four IndexedDB schemas on both metadata copies.
      for(const build of [s.menuBuild,s.shopBuild,s.resultsBuild,s.reviewBuild]){
        const shopTicks=build===s.menuBuild?undefined:input.shopTicks;
        const resultsTicks=build===s.resultsBuild || build===s.reviewBuild?input.resultsTicks:undefined;
        const reviewTicks=build===s.reviewBuild?8:undefined;
        const prior=await s.saveCareer({...input,build,shopTicks,resultsTicks,reviewTicks,calloutTicks:undefined,legacyOpening:undefined});
        await new Promise((resolve,reject)=>{
          const open=indexedDB.open('rnr-family');
          open.onerror=()=>reject(open.error);
          open.onsuccess=()=>{
            const db=open.result, tx=db.transaction(['index','revisions'],'readwrite');
            tx.oncomplete=()=>{db.close();resolve();};
            tx.onabort=()=>{db.close();reject(tx.error);};
            const index=tx.objectStore('index'), revisions=tx.objectStore('revisions');
            const entry=index.get(prior.id);
            entry.onsuccess=()=>{
              if(shopTicks===undefined)delete entry.result.shopTicks;
              if(resultsTicks===undefined)delete entry.result.resultsTicks;
              if(reviewTicks===undefined)delete entry.result.reviewTicks;
              delete entry.result.calloutTicks;
              delete entry.result.legacyOpening;
              delete entry.result.legacyFlow;
              index.put(entry.result);
              const key=[prior.id,entry.result.slot], stored=revisions.get(key);
              stored.onsuccess=()=>{
                if(shopTicks===undefined)delete stored.result.meta.shopTicks;
                if(resultsTicks===undefined)delete stored.result.meta.resultsTicks;
                if(reviewTicks===undefined)delete stored.result.meta.reviewTicks;
                delete stored.result.meta.calloutTicks;
                delete stored.result.meta.legacyOpening;
                delete stored.result.meta.legacyFlow;
                revisions.put(stored.result,key);
              };
            };
          };
        });
        const oldIndex=(await s.careers())[0], oldSave=await s.readCareer(prior.id);
        if(!s.canResume(oldIndex,s.openingBuild) || !s.canResume(oldSave,s.openingBuild) ||
           oldSave.legacyTicks!==3 || oldSave.menuTicks!==7 || oldSave.shopTicks!==(shopTicks??9) ||
           oldSave.resultsTicks!==(resultsTicks??9) || oldSave.reviewTicks!==(reviewTicks??9) || oldSave.calloutTicks!==9 || !oldSave.legacyOpening || !oldSave.legacyFlow)
          throw Error('Could not recover a mixed career from the previous build');
        await s.deleteCareer(prior.id);
      }
      for(const [legacyOpening,legacyFlow] of [[false,false],[false,true],[true,true]]){
        const empty=await s.saveCareer({name:'Empty',build:s.flowBuild,seats:2,
          hash:1,rules:input.rules,log:[],legacyOpening,legacyFlow});
        const pass='test empty journal';
        const restored=await s.importCareer(await s.exportCareer(empty.id,pass),pass);
        if(restored.ticks!==0 || restored.legacyOpening!==legacyOpening || restored.legacyFlow!==legacyFlow)
          throw Error('Changed opening when exporting empty career');
        await s.deleteCareer(empty.id);
      }
      const save=await s.saveCareer({...input,token:'do not export',rom:[1,2,3]});
      for(let hash=43;hash<=46;hash++) await s.saveCareer({...save,hash});
      const list=await s.careers();
      const revisions=await Promise.all([0,1,2,3].map(i=>s.readCareer(save.id,i)));
      const pass='correct horse battery staple';
      const file=await s.exportCareer(save.id,pass);
      const again=await s.exportCareer(save.id,pass);
      const bytes=new Uint8Array(await file.arrayBuffer());
      const differentSalts=bytes.some((v,i)=>v!==0 && i>7&&i<24) &&
        new Uint8Array(await again.arrayBuffer()).some((v,i)=>i>=8&&i<24&&v!==bytes[i]);
      const plain=new TextDecoder().decode(bytes);
      const noPlaintext=!plain.includes(save.name)&&!plain.includes(save.build);
      const rejectedSmall=await reject(()=>s.exportCareer(save.id,'no'));
      const rejectedBad=await reject(()=>s.importCareer(file,'wrong password'));
      bytes[bytes.length-1]^=1;
      const rejectedDamage=await reject(()=>s.importCareer(new Blob([bytes]),pass));
      const restored=await s.importCareer(file,pass);
      const beforeSave=(await s.careers()).length;
      await s.saveCareer(restored);
      await s.deleteCareer(save.id);
      await s.removeGame();
      const afterDelete=await s.careers();
      return {initial,list,revisions,restored,beforeSave,afterDelete,rejectedSmall,rejectedBad,
        rejectedDamage,differentSalts,noPlaintext};
    },{...record,build:openingBuild,legacyTicks:3,menuTicks:7,shopTicks:8,resultsTicks:8,reviewTicks:8,calloutTicks:9,legacyOpening:true});
    assert.equal(result.initial,null);
    for(const save of [result.list[0],...result.revisions.slice(0,3),result.restored,result.afterDelete[0]]){
      assert.equal(save.legacyTicks,3);
      assert.equal(save.menuTicks,7);
      assert.equal(save.shopTicks,8);
      assert.equal(save.resultsTicks,8);
      assert.equal(save.reviewTicks,8);
      assert.equal(save.calloutTicks,9);
      assert.equal(save.legacyOpening,true);
      assert.equal(save.legacyFlow,true);
    }
    assert.equal(result.list[0].count,3);
    assert.equal(result.list[0].ticks,9);
    assert.equal('log' in result.list[0],false);
    assert.deepEqual(result.revisions.map(r=>r?.hash),[46,45,44,undefined]);
    assert.equal(result.beforeSave,1);
    assert.equal(result.afterDelete.length,1);
    assert.notEqual(result.list[0].id,result.restored.id);
    assert.equal(result.afterDelete[0].id,result.restored.id);
    assert.equal(result.restored.hash,46);
    assert.deepEqual(result.restored.log,record.log);
    assert.deepEqual(result.restored.rules,rules);
    assert.ok(!('token' in result.restored) && !('rom' in result.restored));
    assert.ok(result.rejectedSmall && result.rejectedBad && result.rejectedDamage);
    assert.ok(result.differentSalts && result.noPlaintext);
    if(process.env.RNR_FAMILY_TEST_GAME==='1') {
      const path=fileURLToPath(new URL("../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url));
      await page.locator('input').setInputFiles(path);
      const verified=await page.evaluate(async()=>{
        const store=await import('/storage.js'), file=document.querySelector('input').files[0];
        const {LIBRARY_SIZE,LIBRARY_SHA256}=await import('/library.js');
        const {digest}=await import('/rules.js');
        const raw=new Uint8Array(await file.arrayBuffer());
        const valid=async data=>data?.length===LIBRARY_SIZE && data.buffer.byteLength===LIBRARY_SIZE &&
          await digest(data)===LIBRARY_SHA256;
        const check=async data=>{
          if(!await valid(data))throw Error('Unexpected stored package');
        };
        const reject=async operation=>{
          try { await operation(); } catch { return; }
          throw Error('Corrupt game accepted');
        };
        // Inspect and seed the existing game store without touching the
        // career stores. The test origin and database are disposable.
        const cache=value=>new Promise((resolve,reject)=>{
          const open=indexedDB.open('rnr-family');
          open.onerror=()=>reject(open.error);
          open.onsuccess=()=>{
            const db=open.result, tx=db.transaction('game',value?'readwrite':'readonly');
            const data=tx.objectStore('game');
            if(value)data.put(value,'usa');
            const req=data.get('usa');
            tx.oncomplete=()=>{db.close();resolve(req.result);};
            tx.onabort=()=>{db.close();reject(tx.error);};
          };
        });
        const data=await store.importGame(file);
        await check(data);
        await check(await cache());
        await check(await store.importGame(new Blob([new Uint8Array(512),file])));
        await check(await store.importGame(new Blob([data])));
        await check(await store.readGame());
        const damaged=data.slice();
        damaged[damaged.length-1]^=1;
        await reject(()=>store.importGame(new Blob([damaged])));
        await check(await cache());
        await cache(damaged);
        await reject(()=>store.readGame());
        const badRaw=raw.slice();
        badRaw[0]^=1;
        await cache(badRaw);
        await reject(()=>store.readGame());
        if(await digest(await cache())!==await digest(badRaw)) throw Error('Failed migration changed data');
        await cache(raw);
        // Aborting the write must retain the original until a future retry.
        const put=IDBObjectStore.prototype.put;
        try {
          IDBObjectStore.prototype.put=function(...args){
            const request=put.apply(this,args);
            if(this.name==='game')this.transaction.abort();
            return request;
          };
          await reject(()=>store.readGame());
        } finally { IDBObjectStore.prototype.put=put; }
        if(await digest(await cache())!==await digest(raw)) throw Error('Lost game on aborted migration');
        const readers=await Promise.all([store.readGame(),store.readGame()]);
        for(const value of readers)await check(value);
        await check(await cache());
        await check(await store.readGame());
        // If removal wins while the old record is being verified, it
        // must remain removed when migration finishes.
        await cache(raw);
        const hash=crypto.subtle.digest;
        try {
          crypto.subtle.digest=async function(...args){
            crypto.subtle.digest=hash;
            await store.removeGame();
            return hash.apply(this,args);
          };
          if(await store.readGame()!==null || await cache()!==undefined)
            throw Error('A stale migration restored a removed copy');
        } finally { crypto.subtle.digest=hash; }
        // Simulate the approved download entirely in-page.
        const originalFetch=window.fetch;
        try {
          // A valid cartridge may still be imported by hand, never downloaded.
          for (const length of [null,String(file.size)]) {
            const headers={'Content-Type':'application/octet-stream'};
            if(length) headers['Content-Length']=length;
            window.fetch=async()=>new Response(file,{headers});
            await reject(()=>store.downloadGame());
            if(await cache()!==undefined) throw Error('Raw download populated the cache');
          }
          window.fetch=async()=>new Response(data,{headers:{'Content-Type':'application/octet-stream'}});
          await check(await store.downloadGame());
          await check(await cache());
          window.fetch=async()=>new Response(data,{headers:{'Content-Type':'application/octet-stream',
            'Content-Length':String(LIBRARY_SIZE)}});
          await check(await store.downloadGame());
          await check(await cache());
          window.fetch=async()=>new Response(damaged,{headers:{'Content-Type':'application/octet-stream'}});
          await reject(()=>store.downloadGame());
          await check(await cache());
        } finally { window.fetch=originalFetch; }
        await store.removeGame();
        return (await store.readGame())===null && (await store.careers()).length===1;
      });
      assert.equal(verified,true);
    }
    assert.ok(requests.every(url=>['/','/rules.js','/characters.js','/library.js','/course-catalog.js','/track-data.js','/motorsport.js','/storage.js','/checkpoint.js','/engine-pins.js','/favicon.ico'].includes(url.slice(origin.length))));
  });
