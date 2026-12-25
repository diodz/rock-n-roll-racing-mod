// Run on an isolated origin with the real family engine. Browser
// requests are intercepted. No server, live game, invite or network is used.
// RNR_NATIVE_ONLY=0 isolates the compatibility engine. RNR_HISTORY_SHARD=1/4
// through 4/4 distribute the historical fixtures round-robin across runs.
// Set it to skip for the short suite, or leave unset for all 26 histories.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';
import {atCount,catchUp,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {InputLog} from '../web/family/storage.js';
import {packLibrary} from '../web/library.js';
import {prizeView} from '../web/new-game.js';

// Reproduce the same controller history on either side of the wheel
// release. Staggered starts give P1 two wins and P4 two fourths.
async function prizeHistory(loader,library){
  const m=await loadFamilyModule(false,loader);
  const rules={...original(),laps:[[1,2],[2,2]]},history=new InputLog();
  const game=prepare(m,library,rules);
  try{
    atCount(game,4);
    let route,start,races=0;
    for(let t=0;t<7920;t++){
      const {turn,driving}=game.status;
      let pads=[0,0,0,0];
      if(driving){
        const view=m.HEAPU8.subarray(m._rnr_race_ram());
        if(!route){route=raceRoute(view);start=t;races++;}
        pads=racePads(view,route);
        for(let i=1;i<4;i++)if(t-start<[0,260,350,550][i])pads[i]=0;
      }else{
        route=null;
        if(races===2?t===7860:t%20===0)pads[turn]=32768;
      }
      history.append(pads,pads);
      game.advance(pads,pads,true,-1,true);
    }
    assert.equal(prizeView(m)?.player,4,'Expected a P4 wheel after the second race');
    const modern=game.hash(),milestones=new Set([game.milestone()]);
    // Restore from a device checkpoint during the spin and again after
    // the payout. Neither path should change the winner or pay twice.
    const idle=n=>[n,0,0,0,0,0,0,0,0],press=[1,0,0,0,32768,0,0,0,32768];
    let ticks=await catchUp(game,[press,idle(59)],history.ticks);
    for(const [phase,duration] of [[2,120],[3,180]]){
      assert.equal(prizeView(m)?.phase,phase);
      milestones.add(game.milestone());
      const hash=game.hash();
      game.save(18);
      const {core,state}=game.localCopy(18);
      await catchUp(game,[idle(duration)],ticks);
      const next=game.hash();
      game.localRestore(core,state);
      assert.equal(game.hash(),hash,'Prize changed during restore');
      ticks=await catchUp(game,[idle(duration)],ticks);
      assert.equal(game.hash(),next,'Prize changed after resuming');
    }
    assert.equal(game.status.mode,10,'Missing garage after prize');
    milestones.add(game.milestone());
    assert.equal(milestones.size,4,'Expected autosave milestones for ready, spin, award and garage');
    return {rules,log:history.rows,modern};
  }finally{game.dispose();}
}

test('creator checkpoint survives reload, rejects tampering and remains local', async t => {
  const {chromium,webkit} = createRequire(import.meta.url)('playwright');
  const useWebKit = process.env.RNR_WEBKIT;
  const candidate = process.env.RNR_NATIVE_ONLY !== '0';
  const engineDir = candidate ? '.local/native-only/preview/' : '.local/native-only/compat/';
  const shard = process.env.RNR_HISTORY_SHARD ?? '1/1';
  const lengths=[180,...Array(14).fill(1260),4800,5400,5640,5760,6000,6000,6000,7380,6900,4860,4860];
  const [part,total]=shard.split('/').map(Number);
  assert.ok(shard==='skip' || (/^[1-9]\d*\/[1-9]\d*$/.test(shard) && part<=total && total<=lengths.length),
    'RNR_HISTORY_SHARD must be skip or one-based N/M with 1 <= N <= M <= 26');
  const indices=lengths.map((_,i)=>i).filter(i=>i%total===part-1);
  const browser = await (useWebKit ? webkit : chromium).launch({
    headless:true, executablePath:useWebKit || process.env.RNR_TEST_CHROME
  });
  t.after(() => browser.close());
  const page = await browser.newPage({serviceWorkers:'block'});
  const root = 'http://127.0.0.1:54881/';
  const path = file => fileURLToPath(new URL('../' + file, import.meta.url));
  const source=path(".local/rom/Rock n' Roll Racing (USA).sfc");
  const denied = [], compatRequests=[], nativeRequests=[];
  let corruptCompat=false, suspendCompat;
  await page.context().route('**/*', async route => {
    const url = route.request().url(), file = url.slice(root.length);
    if (url.startsWith(root) && route.request().method() === 'GET') {
      if (!file) return route.fulfill({contentType:'text/html',body:'<input type=file>'});
      if (file === 'family/build/rnr.js' || file === 'family/build/rnr.wasm') {
        return route.fulfill({path:path(engineDir + file.slice(13)),
          contentType:file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'});
      }
      if(candidate && (file==='family/build/compat/rnr.wasm' || file==='family/build/compat/rnr.js')){
        const name=file.split('/').at(-1), wasm=name==='rnr.wasm';
        compatRequests.push(name);
        if(wasm && suspendCompat)await suspendCompat();
        // Serve a valid but wrong Wasm module once. A compile error alone
        // must not satisfy the integrity test. All subsequent fetches recover.
        const wrong=wasm && corruptCompat;
        if(wrong)corruptCompat=false;
        return route.fulfill({path:path((wrong?engineDir:'.local/native-only/compat/')+name),
          contentType:wasm?'application/wasm':'text/javascript'});
      }
      if(candidate && /^family\/build\/(first|previous)\/rnr\.(js|wasm)$/.test(file)){
        const target=file.slice(13);
        nativeRequests.push(target);
        return route.fulfill({path:path('.local/native-only/'+target),
          contentType:file.endsWith('.wasm')?'application/wasm':'text/javascript'});
      }
      if (/^(family\/)?[a-z-]+\.js$/.test(file))
        return route.fulfill({path:path('web/' + file),contentType:'text/javascript'});
      if (file === 'favicon.ico') return route.fulfill({status:204});
    }
    denied.push(url);
    return route.abort();
  });
  async function load() {
    await page.goto(root);
    await page.locator('input').setInputFiles(source);
    await page.evaluate(async candidate => {
      const {default:createRacer} = await import('/family/build/rnr.js');
      const {prepare,atCount,catchUp} = await import('/family/game.js');
      const {original,digest,fingerprint} = await import('/family/rules.js');
      const {importGame,flowBuild,nativeBuild}=await import('/family/storage.js');
      const bytes = await importGame(document.querySelector('input').files[0]);
      const wasmBinary = new Uint8Array(await (await fetch('/family/build/rnr.wasm')).arrayBuffer());
      const m = await createRacer({wasmBinary});
      if ((m._rnr_native_only?.()===1)!==candidate) throw Error('Unexpected Family engine');
      const build=await digest(wasmBinary);
      if(build!==(candidate?nativeBuild:flowBuild))throw Error('Primary engine does not match its migration target');
      const rules = {...original(),laps:[[1,2]]};
      const game = prepare(m,bytes,rules);
      const log = [[180,0,0,0,0,0,0,0,0]];
      atCount(game,4);
      Object.assign(window,{game,catchUp,log,build,m,bytes,
        rulesId:await fingerprint(rules),cache:await import('/family/checkpoint.js')});
    },candidate);
  }
  await load();
  // A changed audio state layout changes the session hash, while PCM must
  // remain exact. Keep the historical and primary probes independent.
  const meta = await page.evaluate(async expected => {
    await catchUp(game,log,0);
    game.save(18);
    if(game.hash()!==expected || !m._rnr_opening_active())throw Error('Four-seat opening changed');
    const copy=game.localCopy(18);
    if(JSON.stringify(copy.state)!=='{"version":2}' || copy.core.length!==game.localSize)
      throw Error('Expected one complete native snapshot');
    const data = {build,rulesId,log,hash:game.hash(),ticks:180,owner:true,seats:4};
    if (await cache.cacheCheckpoint(game,18,{...data,owner:false})) throw Error('Guest cache');
    if (!await cache.cacheCheckpoint(game,18,data)) throw Error('Save failed');
    return data;
  },candidate?2023826220:906519973);
  await load();
  const installHelpers=()=>page.evaluate(() => {
    window.record = async (key,action) => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('rnr-family-resume');
        req.onsuccess = () => resolve(req.result);
      });
      return new Promise((resolve,reject) => {
        const tx = db.transaction('local','readwrite');
        const store = tx.objectStore('local'), req = store.get(key);
        req.onsuccess = () => {
          if (action) {
            action(req.result);
            store.put(req.result,key);
          }
        };
        tx.oncomplete = () => { db.close(); resolve(req.result); };
        tx.onabort = () => reject(tx.error);
      });
    };
    window.workerSession = () => {
      const worker=new Worker('/family/worker.js',{type:'module'});
      function exchange(message,want){
        return new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('Timed out waiting for '+want)),60000);
          worker.onerror=e=>{clearTimeout(timer);reject(Error(e.message));};
          worker.onmessage=({data})=>{
            if(data.type==='frame')worker.postMessage({type:'ack'});
            if(data.type==='packet' && data.packet.type!=='hash')return;
            if(data.type!==want && data.type!=='error' && data.type!=='mismatch')return;
            clearTimeout(timer);
            if(data.type===want)resolve(data);
            else reject(Error(message.type+' returned '+(data.message||data.type)+' instead of '+want));
          };
          worker.postMessage(message);
        });
      }
      return {worker,exchange};
    };
  });
  await installHelpers();
  const results = await page.evaluate(async meta => {
    const check = (change={},current=true) => cache.restoreCheckpoint(game,{...meta,...change},()=>current);
    const original = game.hash();
    game.restore(16);
    const title=game.hash();
    game.restore(17);
    const misses = [
      await check({owner:false}),await check({},false),await check({build:'b'.repeat(64)}),
      await check({rulesId:'a'.repeat(64)}),await check({log:[[180,16,0,0,0,0,0,0,0]]}),
      await check({seats:3}),await check({hash:meta.hash^1}),await check({legacyOpening:true}),await check({legacyFlow:true})
    ];
    const unchanged = game.hash() === original;
    const restored = await check(), hash = game.hash();
    // A full checkpoint can exceed the size of all sixteen race slots.
    // Restoring it must leave both permanent return points intact.
    game.restore(16);
    if(game.hash()!==title)throw Error('Restoring a career overwrote its title slot');
    game.restore(17);
    if(game.hash()!==original)throw Error('Restoring a career overwrote its setup slot');
    await catchUp(game,log,0);
    const coldHash = game.hash();
    game.save(19);
    for(const n of [240,300]) {
      const next = [[60,0,0,0,0,0,0,0,0]];
      await catchUp(game,next,n-60);
      game.save(19);
      await cache.cacheCheckpoint(game,19,{...meta,ticks:n,hash:game.hash(),log:[[n,...log[0].slice(1)]]});
    }
    const old = await check();
    const latest = {ticks:300,hash:game.hash(),log:[[300,...log[0].slice(1)]]};
    const wasGood = await check(latest);
    let encryptedSize;
    const entries = await record('recent',entries => {
      encryptedSize=entries[0].data.byteLength;
      new Uint8Array(entries[0].data)[8] ^= 1;
    });
    game.restore(17);
    const corrupt = await check(latest);
    const protectedState = game.hash() === original;
    const storage = await import('/family/storage.js');
    await storage.removeGame();
    return {misses,unchanged,restored,hash,coldHash,old,wasGood,count:entries.length,corrupt,protectedState,
      nativeOnly:encryptedSize===game.localSize+16,cleared:(await record('recent'))?.length ?? 0};
  }, meta);
  assert.deepEqual(results,{misses:Array(9).fill(false),unchanged:true,restored:true,hash:meta.hash,
    coldHash:meta.hash,old:false,wasGood:true,count:2,corrupt:false,protectedState:true,nativeOnly:true,cleared:0});
  console.log(useWebKit ? 'WebKit' : 'Chromium', 'verified local hash', results.hash);
  if(candidate)await t.test('fresh play and invalid saves need only the primary engine',async()=>{
    await page.evaluate(async()=>{
      const {original}=await import('/family/rules.js');
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules:{...original(),laps:[[1,2]]},qualified:build,hd:false},'loaded');
        const align=(change,want='aligned')=>exchange({type:'align',saveBuild:build,build,rulesId,seats:4,
          session:crypto.randomUUID(),mask:15,owner:true,log:[],hash:null,...change},want);
        const fresh=await align({});
        const next=await exchange({type:'checkpoint'},'checkpoint');
        if(!fresh.nativeOnly || next.build!==build || next.hash!==fresh.hash || next.ticks ||
           next.legacyOpening || next.legacyFlow)throw Error('Wrong fresh engine');
        await align({legacyFlow:true},'error');
        await align({saveBuild:'f'.repeat(64),legacyFlow:true,hash:0},'error');
      }finally{worker.terminate();}
    });
    assert.deepEqual(compatRequests,[],'Downloaded compatibility files for a native or invalid save');
    assert.deepEqual(nativeRequests,[],'Downloaded historical native files for a new game');
  });
  if(candidate)await t.test('one worker can switch division schedules without sharing a race anchor',async()=>{
    await page.evaluate(async()=>{
      const {cornerBuild,twoDivisionBuild}=await import('/family/engine-pins.js');
      const {original}=await import('/family/rules.js');
      const {worker,exchange}=workerSession();
      // Same player count, difficulty and controller history in both careers.
      // The old hashes were recorded on the last two-division release.
      const idle=n=>[n,0,0,0,0,0,0,0,0];
      const history=ticks=>[idle(72),[1,32768,0,0,0,32768,0,0,0],idle(ticks-73)];
      game.restore(17);
      await catchUp(game,history(180),0);
      const modern=game.hash(), old=2205433797;
      if(modern===old)throw Error('New career still starts with the old schedule');
      try{
        await exchange({type:'load',library:bytes,rules:{...original(),laps:[[1,2]]},qualified:build,hd:false},'loaded');
        const align=(saveBuild,hash,ticks=180,owner=true,want='aligned')=>exchange({type:'align',build,
          rulesId,seats:4,session:crypto.randomUUID(),mask:owner?15:4,owner,saveBuild,hash,log:history(ticks)},want);
        await align(cornerBuild,1086351913,120);
        const saved=await exchange({type:'checkpoint'},'checkpoint');
        if(saved.build!==twoDivisionBuild || saved.ticks!==120)throw Error('Lost the division schedule on migration');
        // Continue from the old anchor, then change schedules with the same
        // log. A cross-schedule anchor or a stale flag would mask the mismatch.
        await align(saved.build,old,180,false);
        await align(build,old,180,false,'mismatch');
        await exchange({type:'checkpoint',kind:'pausedSave'},'saveUnavailable');
        await align(build,modern,180,false);
        await align(saved.build,old);
        await exchange({type:'local',hd:false},'metrics');
        await align(build,modern);
        const fresh=await exchange({type:'checkpoint'},'checkpoint');
        if(fresh.build!==build || fresh.hash!==modern)throw Error('Inherited the old schedule in a new room');
      }finally{worker.terminate();}
    });
    assert.deepEqual(compatRequests,[],'Loaded a secondary engine just to change schedules');
  });
  if(candidate)await t.test('old awards and the new wheel replay independently in one worker',async()=>{
    const fixture=await prizeHistory(new URL('../'+engineDir+'rnr.js',import.meta.url),packLibrary(readFileSync(source)));
    await page.evaluate(async({rules,log,modern})=>{
      const {singleDivisionBuild,twoDivisionBuild,nameOnlyBuild,spinBuild,ninthDriverBuild}=await import('/family/engine-pins.js');
      const {worker,exchange}=workerSession();
      try{
        const {rulesId}=await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
        // Hashes recorded 60 ticks after accepting the second podium.
        // The first two builds were in the garage. The last two wheel
        // releases differ in the announcement playing during the spin.
        for(const [saveBuild,hash,owner=true] of [
          [twoDivisionBuild,3926643382],[singleDivisionBuild,3273040767],[nameOnlyBuild,2095217478],
          [spinBuild,2935255303],[ninthDriverBuild,modern],[build,modern],[singleDivisionBuild,3273040767,false],
          [nameOnlyBuild,2095217478,false],[spinBuild,2935255303,false],[ninthDriverBuild,modern,false],[build,modern,false]
        ]){
          const target=[spinBuild,ninthDriverBuild].includes(saveBuild)?build:saveBuild;
          const vote=await exchange({type:'align',build,rulesId,seats:4,session:crypto.randomUUID(),
            mask:owner?15:8,owner,saveBuild,hash,log},'aligned');
          if(vote.careerBuild!==target || vote.hash!==hash)throw Error('Wrong awards on resume');
          if(!owner)continue;
          const saved=await exchange({type:'checkpoint'},'checkpoint');
          if(saved.build!==target || saved.hash!==hash || saved.ticks!==7920)
            throw Error('Changed prize rules during recovery');
        }
      }finally{worker.terminate();}
    },fixture);
  });
  if(candidate)await t.test('a canceled historical download cannot take over a new game',async()=>{
    const pending=Promise.withResolvers(), resume=Promise.withResolvers();
    suspendCompat=()=>{pending.resolve();return resume.promise;};
    let timeout;
    try{
      await page.evaluate(async hash=>{
        const {openingBuild}=await import('/family/storage.js');
        const {original}=await import('/family/rules.js');
        const {worker,exchange}=window.late=workerSession();
        const rules={...original(),laps:[[1,2]]};
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
        const request={type:'align',build,rulesId,seats:4,owner:true,mask:15,log:[]};
        const old=crypto.randomUUID();
        late.events=[];
        worker.addEventListener('message',({data})=>{
          if(data.type==='error'||(data.session===old && data.type!=='progress'))late.events.push(data.type);
        });
        worker.postMessage({...request,session:old,saveBuild:openingBuild,hash:2183659335});
        late.fresh={...request,session:crypto.randomUUID(),saveBuild:build,hash,log};
      },meta.hash);
      await Promise.race([pending.promise,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error('No compatibility download')),10000);
      })]);
      const fresh=await page.evaluate(()=>late.exchange(late.fresh,'aligned'));
      assert.equal(fresh.nativeOnly,true);
      resume.resolve();
      const {saved,events}=await page.evaluate(async()=>{
        await late.exchange({type:'local',hd:false},'metrics');
        await late.exchange(late.fresh,'aligned');
        const saved=await late.exchange({type:'checkpoint'},'checkpoint');
        return {saved,events:late.events};
      });
      assert.equal(saved.hash,meta.hash);
      assert.equal(saved.legacyFlow,false);
      assert.deepEqual(events,[]);
      assert.deepEqual(compatRequests,['rnr.wasm']);
    }finally{
      clearTimeout(timeout);
      suspendCompat=null;
      resume.resolve();
      await page.evaluate(()=>{window.late?.worker.terminate();delete window.late;});
    }
  });
  await t.test('one worker can alternate fresh and historical openings at tick zero',async()=>{
    await page.evaluate(async candidate=>{
      const {reviewBuild,openingBuild,flowBuild}=await import('/family/storage.js');
      const {original}=await import('/family/rules.js');
      const {worker,exchange}=workerSession();
      try{
        const rules={...original(),laps:[[1,2]]};
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
        const align=(change,want='aligned')=>exchange({type:'align',saveBuild:build,
          build,rulesId,seats:4,session:crypto.randomUUID(),mask:15,owner:true,
          hash:null,log:[],...change},want);
        const fresh=await align({});
        if(fresh.nativeOnly!==candidate)throw Error('Wrong primary engine');
        // The 12A opening is native, but its intro and transitions used
        // the compatibility engine. Keep that path on a new export.
        const opening=await align({saveBuild:openingBuild,hash:2183659335});
        const snapshot=await exchange({type:'checkpoint'},'checkpoint');
        if(opening.nativeOnly!==false || snapshot.build!==build ||
           snapshot.legacyOpening || !snapshot.legacyFlow || snapshot.hash!==opening.hash ||
           snapshot.ticks || opening.hash===fresh.hash)throw Error('Lost the 12A loader');
        const modern=await align({saveBuild:flowBuild,hash:906519973,log});
        if(modern.nativeOnly || modern.hash!==906519973 || modern.careerBuild!==flowBuild)
          throw Error('Phase 13 save did not resume on its original engine');
        await align({hash:opening.hash,legacyFlow:false},'mismatch');
        if((await align({hash:opening.hash,legacyFlow:true})).hash!==opening.hash)
          throw Error('Could not resume 12A after a fresh game');
        await align({saveBuild:openingBuild,hash:2501915454,log:[[180,0,0,0,0,0,0,0,0]]});
        // Captured with 11D before any inputs were journaled.
        const old=await align({saveBuild:reviewBuild,hash:634273454});
        const converted=await exchange({type:'checkpoint'},'checkpoint');
        if(!converted.legacyOpening || !converted.legacyFlow || converted.ticks || converted.hash!==old.hash ||
           converted.build!==build || old.hash===fresh.hash)throw Error('Lost the original opening');
        await align({hash:old.hash,legacyOpening:false},'mismatch');
        if((await align({hash:old.hash,legacyOpening:true})).hash!==old.hash)
          throw Error('Wrong opening in slot 17');
        await exchange({type:'local',hd:false},'metrics');
        const again=await align({});
        if(again.hash!==fresh.hash || again.nativeOnly!==candidate)
          throw Error('Fresh session did not return to the primary engine');
      }finally{worker.terminate();}
    },candidate);
  });
  if(candidate)await t.test('12B–14 journals retain their build through export, guest replay and engine switches',async()=>{
    const previous=await page.evaluate(async()=>{
      const {flowBuild,firstNativeBuild,previousBuild,saveCareer,exportCareer,importCareer}=await import('/family/storage.js');
      const {original}=await import('/family/rules.js');
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules:{...original(),laps:[[1,2]]},qualified:build,hd:false},'loaded');
        for(const source of [flowBuild,firstNativeBuild,previousBuild,firstNativeBuild]){
          for(const legacyFlow of [false,true]){
            const hash=legacyFlow?2501915454:906519973;
            const native=!legacyFlow && source!==flowBuild;
            const align=(s,owner)=>exchange({type:'align',build,rulesId,seats:4,
              session:crypto.randomUUID(),mask:owner?15:4,owner,saveBuild:s.build,
              hash:s.hash,log:s.log,legacyOpening:false,legacyFlow:s.legacyFlow},'aligned');
            const vote=await align({build:source,hash,log,legacyFlow},true);
            const saved=await exchange({type:'checkpoint'},'checkpoint');
            const entry=await saveCareer({...saved,name:'Historical',seats:4,rules:{...original(),laps:[[1,2]]}});
            const pass=crypto.randomUUID();
            const exported=await importCareer(await exportCareer(entry.id,pass),pass);
            if(exported.build!==source || exported.legacyFlow!==legacyFlow || exported.hash!==hash)
              throw Error('Wrong identity after encrypted backup');
            const guest=await align(exported,false);
            for(const result of [vote,guest])if(result.hash!==hash || result.nativeOnly!==native || result.careerBuild!==source)
              throw Error('Wrong historical engine for '+source);
          }
        }
        return previousBuild!==build;
      }finally{worker.terminate();}
    });
    assert.deepEqual(nativeRequests,['first/rnr.wasm','first/rnr.js',
      ...(previous?['previous/rnr.wasm','previous/rnr.js']:[])]);
  });
  const compatAfterSwitch=compatRequests.length;
  await t.test('a failed native archive is not submitted again on stop',async()=>{
    const errors=await page.evaluate(async()=>{
      const {RollbackTimeline}=await import('/family/timeline.js');
      const errors=[];
      const tl=new RollbackTimeline({module:m,pool:game.pool,seats:4,localSeatMask:15,startTick:59,
        onRuns(){errors.push('archive');throw Error('history full');}});
      try {tl.step();}catch(e){errors.push(e.message);}
      tl.rewindToConfirmed();
      return errors;
    });
    assert.deepEqual(errors,['archive','history full']);
  });
  await t.test('active driver card agrees across creator cache, cold replay and guest',async()=>{
    await page.evaluate(async()=>{
      // Neutral input through the count screen, confirm difficulty, then
      // two distinct taps during P1 selection. Save inside globe motion.
      const idle=n=>[n,0,0,0,0,0,0,0,0];
      const log=[idle(72),[1,32768,0,0,0,32768,0,0,0],idle(276),[2,0,0,0,0,256,0,0,0],idle(9)];
      const {menuView}=await import('/new-game.js');
      const {original,digest}=await import('/family/rules.js');
      const rules={...original(),laps:[[1,2]]};
      const picture=()=>{
        const ptr=m._rnr_menu_pixels(0,0);
        if(!ptr || !m._rnr_menu_active())throw Error('Missing driver card');
        return digest(m.HEAPU8.slice(ptr,ptr+256*224*4));
      };
      game.restore(17);
      const ticks=await catchUp(game,log,0);
      const hash=game.hash(), image=await picture();
      if(game.status.hero!==2 || menuView(m).globeLeft<=81 || ticks!==360)
        throw Error('Wrong driver or globe after rapid taps');
      const meta={owner:true,build,rulesId,seats:4,ticks,hash,log,legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0,reviewTicks:0};
      game.save(18);
      if(!await cache.cacheCheckpoint(game,18,meta))throw Error('Missing active card cache');
      game.restore(17);
      if(await cache.restoreCheckpoint(game,{...meta,calloutTicks:1},()=>true))
        throw Error('Checkpoint reused with a different commentary history');
      if(await cache.restoreCheckpoint(game,{...meta,reviewTicks:1},()=>true))
        throw Error('Review cutoff missing from cache identity');
      if(await cache.restoreCheckpoint(game,{...meta,resultsTicks:1,reviewTicks:1},()=>true))
        throw Error('Results cutoff missing from cache identity');
      if(await cache.restoreCheckpoint(game,{...meta,shopTicks:1,resultsTicks:1,reviewTicks:1},()=>true))
        throw Error('Shop cutoff mismatch hit a cached checkpoint');
      if(await cache.restoreCheckpoint(game,{...meta,menuTicks:1,shopTicks:1,resultsTicks:1,reviewTicks:1},()=>true))
        throw Error('Menu cutoff missing from cache identity');
      if(!await cache.restoreCheckpoint(game,meta,()=>true) || await picture()!==image)
        throw Error('Card changed after device restore');
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:true},'loaded');
        const guest=await exchange({...meta,type:'align',saveBuild:build,session:crypto.randomUUID(),
          mask:2,owner:false},'aligned');
        if(guest.hash!==hash || guest.ticks!==ticks)throw Error('Guest reconstructed a different driver');
      }finally{worker.terminate();}
      await cache.clearCheckpoints();
    });
  });
  await t.test('a paid car in motion survives encrypted restore and guest replay',async()=>{
    await page.evaluate(async()=>{
      const {InputLog}=await import('/family/storage.js');
      const {original,digest}=await import('/family/rules.js');
      const rules={...original(),laps:[[1,2]]},history=new InputLog();
      game.restore(17);
      function step(button=0){
        const held=[0,0,0,0],edges=held.slice();
        edges[game.status.turn]=button;
        game.advance(held,edges,true,history.ticks,true);
        history.append(held,edges);
      }
      for(let n=0;n<2300 && !m._rnr_shop_active();n++)step(n===70 || m._rnr_menu_active()?32768:0);
      if(!m._rnr_shop_active() || game.status.mode!==6)throw Error('Missing dealer');
      const cpu=m._rnr_instructions();
      step(256);
      step(32768);
      for(let n=0;n<60 || history.ticks%60;n++)step();
      const r=m.HEAPU8.subarray(m._rnr_career_ram());
      if(m._rnr_instructions()!==cpu || m._rnr_shop_active() || r[0x2a0]!==2 ||
         r[0xe07]!==0x20 || r[0xe08]!==0)throw Error('Expected car and $2,000 left during sale');
      const picture=()=>{
        const ptr=m._rnr_menu_pixels(0,0);
        if(!ptr)throw Error('Missing dealer picture');
        return digest(m.HEAPU8.slice(ptr,ptr+256*224*4));
      };
      const image=await picture();
      const meta={owner:true,build,rulesId,seats:4,ticks:history.ticks,hash:game.hash(),
        log:history.rows,legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0,reviewTicks:0};
      game.save(18);
      if(!await cache.cacheCheckpoint(game,18,meta))throw Error('Missing dealer cache');
      game.restore(17);
      if(!await cache.restoreCheckpoint(game,meta,()=>true) || await picture()!==image)
        throw Error('Purchase changed after cache restore');
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:true},'loaded');
        const guest=await exchange({...meta,type:'align',saveBuild:build,session:crypto.randomUUID(),
          mask:2,owner:false},'aligned');
        if(guest.hash!==meta.hash || guest.ticks!==meta.ticks)throw Error('Guest purchase mismatch');
      }finally{worker.terminate();}
      await cache.clearCheckpoints();
    });
  });
  // Old engine recordings. P3 chooses the first custom driver, slot 15.
  const idle=n=>[n,0,0,0,0,0,0,0,0];
  function press(i,button=32768){
    const row=idle(1);
    row[i]=row[4+i]=button;
    return row;
  }
  const customLog=[idle(72),press(1),idle(356),press(1),idle(355),press(2),
    idle(285),press(3,512),idle(69),press(3),idle(118)];
  // Recorded on the Phase 7 engine with all four cars moving.
  const raceLog=[...customLog.slice(0,-1),idle(355),press(4),idle(280),press(1),
    idle(440),press(2),idle(411),press(3),idle(341),press(4,512),idle(69),press(4),
    idle(435),press(1),idle(268),press(2),idle(268),press(3),idle(268),press(4),
    idle(306),[207,32768,32768,32768,32768,0,0,0,0]];
  // Continue on 8A/B through another 600 ticks with P1 and P3 turning.
  const turningLog=[...raceLog,[600,33280,32768,33024,32768,0,0,0,0]];
  // Retire via the pause menu on 8C/D. At the save boundary P1 is
  // fourth and P2 third, with P3 and P4 still racing.
  const retire=i=>[press(i,4096),idle(38),press(i,256),idle(30),press(i,4096)];
  const twoRetired=[...turningLog,...retire(1),idle(59),...retire(2)];
  // Phase 11B. All four drivers retire, review the results and
  // return to the garage. The save captures the next starting grid.
  const retired=(i,wait=1)=>[press(i,4096),press(i,1024),press(i,4096),idle(wait)];
  const podiumLog=[...turningLog,[600,32768,33024,32768,33280,0,0,0,0],
    ...retired(4),...retired(3),...retired(2),...retired(1,285)];
  const garageLog=[...podiumLog,[1,...Array(8).fill(32768)],idle(299)];
  // Phase 11C. Choose Change Planet in the garage and leave the
  // planet review open at the save boundary.
  const reviewLog=[...garageLog,press(1,256),idle(11),press(1,256),idle(5),press(1),idle(281)];
  const secondGrid=[...podiumLog,...Array.from({length:18},()=>[[1,...Array(8).fill(32768)],idle(59)]).flat()];
  await t.test('active podium survives encrypted restore and guest replay',async()=>{
    await page.evaluate(async log=>{
      const {original,digest}=await import('/family/rules.js');
      const rules={...original(),laps:[[1,2]]};
      game.restore(17);
      let ticks=await catchUp(game,log,0);
      while(!m._rnr_results_active() && ticks<6900){
        const idle=[60,...Array(8).fill(0)];
        ticks=await catchUp(game,[idle],ticks);
        log.push(idle);
      }
      const picture=()=>{
        const ptr=m._rnr_menu_pixels(0,0);
        if(!ptr || !m._rnr_results_active())throw Error('Missing active results');
        return digest(m.HEAPU8.slice(ptr,ptr+256*224*4));
      };
      const meta={owner:true,build,rulesId,seats:4,ticks,hash:game.hash(),log,
        legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0,reviewTicks:0};
      if(!game.status.results || game.status.mode!==18)
        throw Error('Did not reach the first podium');
      const image=await picture();
      game.save(18);
      if(!await cache.cacheCheckpoint(game,18,meta))throw Error('Missing podium cache');
      const confirm=async()=>{
        await catchUp(game,[[1,...Array(8).fill(32768)],[299,...Array(8).fill(0)]],ticks);
        if(game.status.results || game.career.drivers.some(d=>d.races!==1 || d.last.prize!==0))
          throw Error('Unexpected retirement payout or result count');
        return game.hash();
      };
      const settled=await confirm();
      game.restore(17);
      if(!await cache.restoreCheckpoint(game,meta,()=>true) || await picture()!==image ||
         await confirm()!==settled)throw Error('Results changed on restore');
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:true},'loaded');
        const guest=await exchange({...meta,type:'align',saveBuild:build,session:crypto.randomUUID(),
          mask:4,owner:false},'aligned');
        if(guest.hash!==meta.hash || guest.ticks!==ticks)throw Error('Guest results mismatch');
      }finally{worker.terminate();}
      await cache.clearCheckpoints();
    },podiumLog);
  });
  await t.test('a planet review survives encrypted restore and guest replay',async()=>{
    await page.evaluate(async({log,confirm})=>{
      const {original,digest}=await import('/family/rules.js');
      const rules={...original(),laps:[[1,2]]};
      game.restore(17);
      const ticks=await catchUp(game,log,0);
      const picture=()=>{
        const ptr=m._rnr_menu_pixels(0,0);
        if(!ptr || !m._rnr_review_active() || game.status.mode!==16)throw Error('Missing planet review');
        return digest(m.HEAPU8.slice(ptr,ptr+256*224*4));
      };
      const image=await picture();
      const meta={owner:true,build,rulesId,seats:4,ticks,hash:game.hash(),log,
        legacyTicks:0,menuTicks:0,shopTicks:0,resultsTicks:0,reviewTicks:0};
      game.save(18);
      if(!await cache.cacheCheckpoint(game,18,meta))throw Error('Missing review cache');
      const resume=async()=>{
        await catchUp(game,confirm,ticks);
        if(m._rnr_review_active() || !m._rnr_shop_active() || game.status.mode!==10)
          throw Error('Planet review did not return to the garage');
        return game.hash();
      };
      const settled=await resume();
      game.restore(17);
      if(!await cache.restoreCheckpoint(game,meta,()=>true) || await picture()!==image ||
         await resume()!==settled)throw Error('Planet review changed on restore');
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:true},'loaded');
        const guest=await exchange({...meta,type:'align',saveBuild:build,session:crypto.randomUUID(),
          mask:4,owner:false},'aligned');
        if(guest.hash!==meta.hash || guest.ticks!==ticks)throw Error('Guest planet review mismatch');
      }finally{worker.terminate();}
      await cache.clearCheckpoints();
    },{log:reviewLog,confirm:[press(1),idle(179)]});
  });
  await t.test('workers share a private title across rules, with cold-start state and audio',async()=>{
    const result=await page.evaluate(async()=>{
      const {default:createRacer}=await import('/family/build/rnr.js');
      const {prepare,atCount}=await import('/family/game.js');
      const {original,digest}=await import('/family/rules.js');
      const {modularBuild,removeGame}=await import('/family/storage.js');
      const edited={...original(),speed:110,circuit:2,laps:[[1,2]]};
      async function start(rules) {
        const {worker,exchange}=workerSession();
        try {
          const {rulesId}=await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
          const vote=await exchange({type:'align',build,rulesId,seats:4,session:crypto.randomUUID(),
            owner:false,mask:4,log:[],saveBuild:build},'aligned');
          return vote.hash;
        } finally { worker.terminate(); }
      }
      if(await cache.readTitle(build)!==null)throw Error('Expected an empty title cache');
      await start(original());
      const saved=await record('title'), title=await cache.readTitle(build);
      if(!(title instanceof Uint8Array) || !title.length || saved.data.byteLength!==title.length+16 ||
         (await record('key')).key.extractable || await record('recent'))
        throw Error('Expected one encrypted device title and no career');
      if(await cache.readTitle(modularBuild)!==null)throw Error('Title from a different build accepted');
      const vote=await start(edited);
      if(await digest((await record('title')).data)!==await digest(saved.data))
        throw Error('Edited rules regenerated the neutral title');

      // Exercise the real native restore. Count intro calls instead of timing
      // the browser, where module compilation and machine load vary widely.
      const wasmBinary=new Uint8Array(await (await fetch('/family/build/rnr.wasm')).arrayBuffer());
      async function probe(snapshot) {
        const core=await createRacer({wasmBinary});
        let replayed=false;
        const replay=core._rnr_step_replay;
        core._rnr_step_replay=(...pads)=>{replayed=true;return replay(...pads);};
        const g=prepare(core,bytes,edited,snapshot);
        try {
          const state={frame:core._rnr_frame(),hash:g.hash(),pcm:[]};
          const pixels=core._rnr_pixels();
          state.pixels=await digest(core.HEAPU8.subarray(pixels,pixels+256*224*4));
          for(let i=0;i<5;i++){
            if(!core._rnr_step(0,0))throw Error('Title playback failed');
            const n=core._rnr_read_audio(),p=core._rnr_pcm();
            if(!n)throw Error('Title audio missing');
            state.pcm.push(await digest(core.HEAPU8.subarray(p,p+n*4)));
          }
          atCount(g,4);
          state.menu=g.hash();
          return {replayed,state};
        } finally { g.dispose(); }
      }
      const cold=await probe(null), warm=await probe(title);
      const invalid=title.slice();
      invalid[invalid.length-1]^=1;
      const fallback=await probe(invalid);
      await record('title',entry=>{new Uint8Array(entry.data)[8]^=1;});
      if(await cache.readTitle(build)!==null)throw Error('Damaged title decrypted');
      const recovered=await start(edited);
      if(await digest(await cache.readTitle(build))!==await digest(title))
        throw Error('Worker failed to repair the damaged title');
      await removeGame();
      if(await cache.readTitle(build)!==null || await record('title') || await record('key'))
        throw Error('Clearing device data left a title or key');
      return {cold,warm,fallback,vote,recovered};
    });
    const {cold,warm,fallback,vote,recovered}=result;
    assert.equal(cold.replayed,true);
    assert.equal(cold.state.frame,1045);
    assert.deepEqual(warm,{replayed:false,state:cold.state});
    assert.deepEqual(fallback,cold);
    assert.equal(vote,cold.state.menu);
    assert.equal(recovered,cold.state.menu);
  });
  assert.equal(compatRequests.length,compatAfterSwitch,'Fresh workers fetched compatibility files');
  if(candidate)await t.test('reject the wrong compatibility engine, retry, reload and resume as a guest',async()=>{
    const start=compatRequests.length;
    corruptCompat=true;
    const {id,message}=await page.evaluate(async()=>{
      const {openingBuild,saveCareer}=await import('/family/storage.js');
      const {original}=await import('/family/rules.js');
      const rules={...original(),laps:[[1,2]]};
      const {worker,exchange}=workerSession();
      try{
        await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
        const align=(change,want='aligned')=>exchange({type:'align',build,rulesId,seats:4,owner:true,
          mask:15,session:crypto.randomUUID(),...change},want);
        const old={saveBuild:openingBuild,hash:2501915454,log};
        const {message}=await align(old,'error');
        await exchange({type:'checkpoint',kind:'pausedSave'},'saveUnavailable');
        const fresh=await align({saveBuild:build,hash:null,log:[]});
        if(!fresh.nativeOnly)throw Error('Rejected secondary module broke primary');
        const vote=await align(old);
        const next=await exchange({type:'checkpoint'},'checkpoint');
        if(vote.nativeOnly!==false || next.build!==build || next.hash!==old.hash ||
           next.legacyOpening || !next.legacyFlow || next.ticks!==180)
          throw Error('Retry did not migrate the original 12A save');
        const saved=await saveCareer({...next,name:'Compatibility retry',rules,seats:4});
        return {id:saved.id,message};
      }finally{worker.terminate();}
    });
    assert.match(message,/compatibility engine/i);
    assert.deepEqual(compatRequests.slice(start),['rnr.wasm','rnr.wasm','rnr.js'],
      'Expected digest validation before importing the compatibility loader');
    // Reopen the persisted career after an actual navigation. The guest
    // receives only the portable metadata and log in a separate worker.
    await load();
    await installHelpers();
    await page.evaluate(async id=>{
      const {readCareer,exportCareer,importCareer}=await import('/family/storage.js');
      const saved=await readCareer(id), pass='re-exported test career';
      const imported=await importCareer(await exportCareer(id,pass),pass);
      for(const [owner,source] of [[true,saved],[false,imported]]){
        if(source.build!==build || source.legacyOpening || !source.legacyFlow)
          throw Error('Re-export lost the compatibility flag');
        const {worker,exchange}=workerSession();
        try{
          const loaded=await exchange({type:'load',library:bytes,rules:source.rules,qualified:build,hd:false},'loaded');
          const vote=await exchange({type:'align',build,saveBuild:source.build,rulesId:loaded.rulesId,
            seats:source.seats,owner,mask:owner?15:4,session:crypto.randomUUID(),log:source.log,
            hash:source.hash,legacyOpening:source.legacyOpening,legacyFlow:source.legacyFlow},'aligned');
          if(vote.nativeOnly!==false || vote.hash!==2501915454 || vote.ticks!==180)
            throw Error('Owner or guest resumed a different 12A opening');
          if(!owner)await exchange({type:'checkpoint',kind:'pausedSave'},'saveUnavailable');
        }finally{worker.terminate();}
      }
    },id);
  });
  await t.test('historical backups replay on the worker and new progress resumes using only the native hash',
    {skip:shard==='skip'},async()=>{
    const histories=await page.evaluate(async({indices,customLog,raceLog,turningLog,secondGrid,garageLog,reviewLog,shortLog,retire8CD,retire8E})=>{
      const storage=await import('/family/storage.js');
      const {original}=await import('/family/rules.js');
      const driver={name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],portrait:btoa('\x02'.repeat(2080)),voice:''};
      // Recorded independently against the last JS and first native builds.
      const nativeHash=1525589678, jsHash=2251792515;
      const saves=[
        {build:'9d9c49032af332e4754fdf92e831f111023703337701677a2c92634aa07edb52',
          hash:3400967282,log:shortLog},
        {build:'7ca5c05724a5c0792d7d497964f29eb0fab9db931596d5aa51c018a60be2cff5',
          hash:jsHash,log:customLog,drivers:[driver]},
        {build:storage.unifiedBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.rollbackBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.heroDisplayBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.graphicsBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.libraryBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.mobileBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.contentBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.seriesBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.modularBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.startupBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.nativeRaceBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.jetBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.autoGasBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.nativeMenuBuild,hash:2272710166,log:raceLog,drivers:[driver]},
        {build:storage.nativePhysicsBuild,hash:3910044792,log:turningLog,drivers:[driver]},
        {build:storage.nativeOpponentsBuild,hash:3151673206,drivers:[driver],
          log:retire8CD},
        {build:storage.nativeProgressBuild,hash:4077215401,drivers:[driver],
          log:retire8E},
        // Recorded using the final profile-aware Phase 9 browser build.
        {build:storage.driverProfilesBuild,hash:3430177883,drivers:[driver],opponents:[1,2,9,5],
          log:[...turningLog,[600,32768,33024,32768,33280,0,0,0,0]]},
        // Same journal recorded on Phase 10 with native races and older menus.
        {build:storage.independentBuild,hash:1276379746,drivers:[driver],opponents:[1,2,9,5],
          log:[...turningLog,[600,32768,33024,32768,33280,0,0,0,0]]},
        // Same inputs recorded before switching purchases to the native shop.
        {build:storage.menuBuild,hash:741418437,drivers:[driver],opponents:[1,2,9,5],
          log:[...turningLog,[600,32768,33024,32768,33280,0,0,0,0]]},
        {build:storage.shopBuild,hash:2441699677,drivers:[driver],opponents:[1,2,9,5],log:secondGrid},
        {build:storage.resultsBuild,hash:2685292205,drivers:[driver],opponents:[1,2,9,5],log:reviewLog},
        // The previous engine queued Lights on a firing input at tick 4803.
        {build:storage.reviewBuild,hash:3240059142,drivers:[driver],opponents:[1,2,9,5],
          log:[...raceLog,[1,16384,0,0,0,16384,0,0,0],[59,0,0,0,0,0,0,0,0]]},
        // Same driving and firing inputs on 12A. Both the opening and
        // commentary were native while the rest of the loaders were not.
        {build:storage.openingBuild,hash:3262188057,drivers:[driver],opponents:[1,2,9,5],
          log:[...raceLog,[1,16384,0,0,0,16384,0,0,0],[59,0,0,0,0,0,0,0,0]]}
      ];
      async function replay({drivers,...source}){
        const rules={...original(),laps:[[1,2]],...(drivers?{drivers}:{}),...(source.opponents?{opponents:source.opponents}:{})};
        const {worker,exchange}=workerSession();
        const pass='local test backup';
        async function backup(save){
          const saved=await storage.saveCareer({...save,rules,seats:4,name:'Migration'});
          return storage.importCareer(await storage.exportCareer(saved.id,pass),pass);
        }
        try{
          const {rulesId}=await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
          const align=(s,want='aligned',owner=true,observer=false)=>exchange({type:'align',build,rulesId,seats:4,session:crypto.randomUUID(),observer,
            owner,mask:owner?15:4,fromStart:s.build===build,log:s.log,hash:s.hash,saveBuild:s.build,
            legacyTicks:s.legacyTicks,menuTicks:s.menuTicks,shopTicks:s.shopTicks,resultsTicks:s.resultsTicks,reviewTicks:s.reviewTicks,calloutTicks:s.calloutTicks,
            legacyOpening:s.legacyOpening,legacyFlow:s.legacyFlow},want);
          const old=await backup(source);
          const legacyOpening=source.build!==storage.openingBuild;
          const calloutTicks=legacyOpening?old.ticks:0;
          const reviewTicks=source.build===storage.reviewBuild?0:calloutTicks;
          const resultsTicks=source.build===storage.resultsBuild?0:reviewTicks;
          const shopTicks=source.build===storage.shopBuild?0:resultsTicks;
          const menuTicks=source.build===storage.menuBuild?0:shopTicks;
          const raceTicks=source.build===storage.independentBuild?0:menuTicks;
          if(!drivers){
            await align({...old,hash:old.hash+1},'mismatch');
            await exchange({type:'checkpoint',kind:'pausedSave'},'saveUnavailable');
          }else{
            await align({...old,build:saves[0].build},'error');
            // A correct log with a hash from the wrong generation must fail.
            await align({...old,hash:old.hash===jsHash?nativeHash:jsHash},'mismatch');
          }
          const vote=await align(old);
          const next=await exchange({type:'checkpoint'},'checkpoint');
          const expected=storage.usesLegacyHash(source.build)?(drivers?nativeHash:1004246068):source.hash;
          if(vote.nativeOnly!==false || vote.hash!==next.hash || vote.hash!==expected || next.build!==build ||
             next.legacyTicks!==raceTicks || next.menuTicks!==menuTicks || next.shopTicks!==shopTicks ||
             next.resultsTicks!==resultsTicks || next.reviewTicks!==reviewTicks || next.calloutTicks!==calloutTicks ||
             next.legacyOpening!==legacyOpening || !next.legacyFlow ||
             next.ticks!==old.ticks || JSON.stringify(next.log)!==JSON.stringify(old.log))
            throw Error('Migrated checkpoint changed the input history or native hash');
          if(!drivers){
            await align({...next,hash:old.hash},'mismatch');
            // An observing host has no input columns, but its vote is required.
            // Deliver that vote and pause without waiting for another step.
            const {session}=await align(next,'aligned',true,true);
            const {packet}=await exchange({type:'run',session},'packet');
            worker.postMessage({type:'packet',mask:0,packet:{...packet,mask:0}});
            worker.postMessage({type:'hold'});
            const saved=await exchange({type:'checkpoint',kind:'pausedSave'},'pausedSave');
            if(saved.ticks!==packet.tick || saved.hash!==packet.hash || saved.ticks<=next.ticks)
              throw Error('Pause missed the last agreed boundary');
            return next.ticks;
          }
          // Play through at least one further agreed boundary, export, and
          // force another cold replay without relying on the local cache.
          await exchange({type:'run',session:next.session},'checkpoint');
          worker.postMessage({type:'hold'});
          const progress=await exchange({type:'checkpoint',kind:'pausedSave'},'pausedSave');
          const restored=await align(await backup(progress));
          if(progress.legacyTicks!==raceTicks || progress.menuTicks!==menuTicks || progress.shopTicks!==shopTicks ||
             progress.resultsTicks!==resultsTicks || progress.reviewTicks!==reviewTicks || progress.calloutTicks!==calloutTicks ||
             progress.legacyOpening!==legacyOpening || !progress.legacyFlow ||
             restored.nativeOnly!==false || restored.hash!==progress.hash || restored.ticks<=old.ticks)
            throw Error('New progress did not survive a second cold resume');
          if(source.build===storage.openingBuild)await align({...next,legacyFlow:false},'mismatch');
          if(source.build===storage.reviewBuild){
            await align({...next,calloutTicks:4803});
            await align({...next,calloutTicks:4802},'mismatch');
          }
          if(source.build===storage.resultsBuild){
            // Tick 6761 completes the fade-in. A review already open then
            // must finish on the old engine, even after resuming the save.
            await align({...next,reviewTicks:6761,log:[...reviewLog,
              [1,32768,0,0,0,32768,0,0,0],[179,0,0,0,0,0,0,0,0]],hash:30460006});
            await align({...next,reviewTicks:6760},'mismatch');
          }
          if(source.build===storage.shopBuild){
            // Confirm the existing podium once. A career updated on the
            // podium uses the new garage. Updating in the garage keeps the
            // historical controls for this visit.
            await align({...next,log:garageLog,hash:2033887346,resultsTicks:6600,reviewTicks:6600,calloutTicks:6600});
            await align({...next,log:garageLog,hash:576321030,resultsTicks:6300,reviewTicks:6600,calloutTicks:6600});
            await align({...next,resultsTicks:0},'mismatch');
          }
          if(source.build===storage.menuBuild)await align({...next,shopTicks:0},'mismatch');
          if(source.build===storage.independentBuild){
            await align({...next,menuTicks:0},'mismatch');
          }
          if(source.build===storage.nativeMenuBuild){
            // Tick 4593 entered the grid. On either side of this exact
            // boundary the same input log must choose a different engine.
            await align({...next,legacyTicks:4593});
            await align({...next,legacyTicks:4592},'mismatch');
          }
          const guest=await align(old,'aligned',false);
          if(guest.nativeOnly!==false || guest.hash!==vote.hash)throw Error('P3 reconstructed a different race');
          await exchange({type:'checkpoint',kind:'pausedSave'},'saveUnavailable');
          return old.ticks;
        }finally{worker.terminate();}
      }
      const ticks=[];
      for(const i of indices){
        const save=saves[i];
        try{ticks.push(await replay(save));}
        catch(e){throw Error('Migration from '+save.build+' failed. '+e.message);}
      }
      return ticks;
    },{indices,customLog,raceLog,turningLog,secondGrid,garageLog,reviewLog,shortLog:[idle(180)],
      retire8CD:[...twoRetired,idle(39)],retire8E:[...twoRetired,idle(159)]});
    assert.deepEqual(histories,indices.map(i=>lengths[i]));
    console.log('Verified historical fixture numbers',indices.map(i=>i+1).join(','));
  });
  if (process.env.RNR_RACE_PROBE === '1') {
    const probe = legacy => page.evaluate(async legacy => {
      const {gridInput,raceInput} = await import('/family/benchmark.js');
      const {boot} = await import('/family/game.js');
      const {digest} = await import('/family/rules.js');
      if(!legacy)game.dispose();
      boot(m,bytes);
      if(legacy){
        m._rnr_legacy_divisions(1);
        m._rnr_legacy_prizes(1);
      }
      if(!m._rnr_independent(1) || !m._rnr_native_flow(1) || !m._rnr_native_opening(1) || !m._rnr_native_menu(1) || !m._rnr_native_shop(1) ||
         !m._rnr_native_results(1) || !m._rnr_native_review(1) || m._rnr_ring_stride()>=m._rnr_state_size()/2)
        throw Error('Missing compact race slots');
      const hashes = [], audio = new Uint8Array(5400 * 600 * 4);
      let cursor = 0, openingFrames=0, menuFrames=0, shopFrames=0;
      const parked=m._rnr_instructions();
      const size = m._rnr_state_size(), ptr = m._malloc(size);
      const step = (f,render) => {
        const [p1,p2,p3,p4] = f<=5100 ? gridInput(f) : raceInput(f-5101);
        if (!m._rnr_drivers(4,p3,p4) || !(render ? m._rnr_step : m._rnr_step_replay)(p1,p2))
          throw Error(m.UTF8ToString(m._rnr_error()));
        const bytes = 4 * m._rnr_read_audio();
        if (!bytes || bytes > 8192*4) throw Error('Unexpected sample count');
        return m.HEAPU8.subarray(m._rnr_pcm(),m._rnr_pcm()+bytes);
      };
      for (let f=1; f<=5400; f++) {
        if (f===5389 && !m._rnr_state_write(ptr,size)) throw Error('Capture failed');
        const pcm = step(f,f>5100);
        audio.set(pcm,cursor); cursor += pcm.length;
        if(parked!==m._rnr_instructions())throw Error('Legacy instructions at frame '+f);
        if(m._rnr_opening_active())openingFrames++;
        else if(m._rnr_shop_active())shopFrames++;
        else if(m._rnr_menu_active())menuFrames++;
        if (!(f%60)) hashes.push(m._rnr_state_hash()>>>0);
      }
      if(openingFrames<600)throw Error('Missing independent opening');
      if(shopFrames<60)throw Error('Missing independent shop');
      if(menuFrames<60)throw Error('Missing independent driver selection');
      if (m._rnr_render_count()!==4 || !m._rnr_state_read(ptr,size)) throw Error('Race restore failed');
      for (let f=5389; f<=5400; f++) step(f,false);
      m._free(ptr);
      if ((m._rnr_state_hash()>>>0)!==hashes.at(-1)) throw Error('Rewind hash mismatch');
      return {audio:await digest(audio.subarray(0,cursor)),
        states:await digest(new TextEncoder().encode(JSON.stringify(hashes))),end:hashes.at(-1)};
    },legacy);
    const report=await probe(false);
    console.log(useWebKit ? 'WebKit' : 'Chromium', '5400-frame race probe', report);
    assert.deepEqual(report,{
      // Starting in the last division changes career state, but not audio.
      audio:candidate?'29166337952a8310820fb7c1af5801309ca4d9a1c76debc78c172f455795fdea'
        :'4c0c36f1da03b5a59372f2f65c0b08c9e7ecb8ce2bd72bc1c9eb31d4be207425',
      states:candidate?'0c7c8b33959711d5888e2a8e8732a3056d3eefba6390ba90f0d009d9c8952b12'
        :'22ef1c7e53ccf7542ff5e397cce53f071c069faa88e8aa27b7c8225cbfe4e978',
      end:candidate?1872380864:1405387572
    });
    if(candidate)assert.deepEqual(await probe(true),{
      audio:report.audio,states:'a9faf3629cd1eb368b8ba6b85176bf1c831eca1c41d34731a6747830d9022f4d',end:1349534656
    });
  }
  assert.deepEqual(denied,[]);
});
