// Run on an isolated origin with the real family engine. Browser
// requests are intercepted. No server, live game, invite or network is used.
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {test} from 'node:test';
import assert from 'node:assert/strict';

test('creator checkpoint survives reload, rejects tampering and remains local', async t => {
  const {chromium,webkit} = createRequire(import.meta.url)('playwright');
  const useWebKit = process.env.RNR_WEBKIT;
  const browser = await (useWebKit ? webkit : chromium).launch({
    headless:true, executablePath:useWebKit || process.env.RNR_TEST_CHROME
  });
  t.after(() => browser.close());
  const page = await browser.newPage({serviceWorkers:'block'});
  const root = 'http://127.0.0.1:54881/';
  const path = file => fileURLToPath(new URL('../' + file, import.meta.url));
  const denied = [];
  await page.context().route('**/*', route => {
    const url = route.request().url(), file = url.slice(root.length);
    if (url.startsWith(root) && route.request().method() === 'GET') {
      if (!file) return route.fulfill({contentType:'text/html',body:'<input type=file>'});
      if (file === 'family/build/rnr.js' || file === 'family/build/rnr.wasm') {
        return route.fulfill({path:path('.local/family/' + file.slice(13)),
          contentType:file.endsWith('.wasm') ? 'application/wasm' : 'text/javascript'});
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
    await page.locator('input').setInputFiles(path(".local/rom/Rock n' Roll Racing (USA).sfc"));
    await page.evaluate(async () => {
      const {default:createRacer} = await import('/family/build/rnr.js');
      const {prepare,atCount,catchUp} = await import('/family/game.js');
      const {original,digest,fingerprint} = await import('/family/rules.js');
      const {importGame}=await import('/family/storage.js');
      const bytes = await importGame(document.querySelector('input').files[0]);
      const wasmBinary = new Uint8Array(await (await fetch('/family/build/rnr.wasm')).arrayBuffer());
      const m = await createRacer({wasmBinary});
      const rules = {...original(),laps:[[1,2]]};
      const game = prepare(m,bytes,rules);
      const log = [[180,0,0,0,0,0,0,0,0]];
      atCount(game,4);
      Object.assign(window,{game,catchUp,log,build:await digest(wasmBinary),m,bytes,
        rulesId:await fingerprint(rules),cache:await import('/family/checkpoint.js')});
    });
  }
  await load();
  const meta = await page.evaluate(async () => {
    await catchUp(game,log,0);
    game.save(18);
    // Verified independently against 9d9c4903 and 7ca5c057.
    if(game.legacyHash()!==3400967282)throw Error('Original four-seat save changed');
    if(game.hash()!==1004246068)throw Error('Phase 1 native session hash changed');
    const copy=game.localCopy(18);
    if(JSON.stringify(copy.state)!=='{"version":2}' || copy.core.length!==game.localSize)
      throw Error('Expected one complete native snapshot');
    const data = {build,rulesId,log,hash:game.hash(),ticks:180,owner:true,seats:4};
    if (await cache.cacheCheckpoint(game,18,{...data,owner:false})) throw Error('Guest cache');
    if (!await cache.cacheCheckpoint(game,18,data)) throw Error('Save failed');
    return data;
  });
  await load();
  const results = await page.evaluate(async meta => {
    const record = async action => {
      const db = await new Promise(resolve => {
        const req = indexedDB.open('rnr-family-resume');
        req.onsuccess = () => resolve(req.result);
      });
      return new Promise((resolve,reject) => {
        const tx = db.transaction('local','readwrite');
        const store = tx.objectStore('local'), req = store.get('recent');
        let count;
        req.onsuccess = () => {
          count = req.result?.length ?? 0;
          if (action) {
            action(req.result);
            store.put(req.result,'recent');
          }
        };
        tx.oncomplete = () => { db.close(); resolve(count); };
        tx.onabort = () => reject(tx.error);
      });
    };
    const check = (change={},current=true) => cache.restoreCheckpoint(game,{...meta,...change},()=>current);
    const original = game.hash();
    const misses = [
      await check({owner:false}),await check({},false),await check({build:'b'.repeat(64)}),
      await check({rulesId:'a'.repeat(64)}),await check({log:[[180,16,0,0,0,0,0,0,0]]}),
      await check({seats:3}),await check({hash:meta.hash^1})
    ];
    const unchanged = game.hash() === original;
    const restored = await check(), hash = game.hash();
    game.restore(17);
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
    const count = await record(entries => {
      encryptedSize=entries[0].data.byteLength;
      new Uint8Array(entries[0].data)[8] ^= 1;
    });
    game.restore(17);
    const corrupt = await check(latest);
    const protectedState = game.hash() === original;
    const storage = await import('/family/storage.js');
    await storage.removeGame();
    return {misses,unchanged,restored,hash,coldHash,old,wasGood,count,corrupt,protectedState,
      nativeOnly:encryptedSize===game.localSize+16,cleared:await record()};
  }, meta);
  assert.deepEqual(results,{misses:Array(7).fill(false),unchanged:true,restored:true,hash:meta.hash,
    coldHash:meta.hash,old:false,wasGood:true,count:2,corrupt:false,protectedState:true,nativeOnly:true,cleared:0});
  console.log(useWebKit ? 'WebKit' : 'Chromium', 'verified local hash', results.hash);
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
  await t.test('historical backups replay on the worker and new progress resumes using only the native hash',async()=>{
    const histories=await page.evaluate(async()=>{
      const storage=await import('/family/storage.js');
      const {original}=await import('/family/rules.js');
      if(build!==storage.seriesBuild)throw Error('Verify the built engine before pinning a migration target');
      // Old engine recordings. P3 chooses the first custom driver, slot 15.
      const idle=n=>[n,0,0,0,0,0,0,0,0];
      function press(i,button=32768){
        const row=idle(1);
        row[i]=row[4+i]=button;
        return row;
      }
      const driver={name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,0,0],portrait:btoa('\x02'.repeat(2080)),voice:''};
      const customLog=[idle(72),press(1),idle(356),press(1),idle(355),press(2),
        idle(285),press(3,512),idle(69),press(3),idle(118)];
      // Recorded independently against the last JS and first native builds.
      const nativeHash=1525589678, jsHash=2251792515;
      const saves=[
        {build:'9d9c49032af332e4754fdf92e831f111023703337701677a2c92634aa07edb52',
          hash:3400967282,log:[idle(180)]},
        {build:'7ca5c05724a5c0792d7d497964f29eb0fab9db931596d5aa51c018a60be2cff5',
          hash:jsHash,log:customLog,drivers:[driver]},
        {build:storage.unifiedBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.rollbackBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.heroDisplayBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.graphicsBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.libraryBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.mobileBuild,hash:nativeHash,log:customLog,drivers:[driver]},
        {build:storage.contentBuild,hash:nativeHash,log:customLog,drivers:[driver]}
      ];
      async function replay({drivers,...source}){
        const rules={...original(),laps:[[1,2]],...(drivers?{drivers}:{})};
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
        const pass='local test backup';
        async function backup(save){
          const saved=await storage.saveCareer({...save,rules,seats:4,name:'Migration'});
          return storage.importCareer(await storage.exportCareer(saved.id,pass),pass);
        }
        try{
          const {rulesId}=await exchange({type:'load',library:bytes,rules,qualified:build,hd:false},'loaded');
          const align=(s,want='aligned',owner=true,observer=false)=>exchange({type:'align',build,rulesId,seats:4,session:crypto.randomUUID(),observer,
            owner,mask:owner?15:4,fromStart:s.build===build,log:s.log,hash:s.hash,saveBuild:s.build},want);
          const old=await backup(source);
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
          if(vote.hash!==next.hash || vote.hash!==(drivers?nativeHash:1004246068) || next.build!==build ||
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
          if(restored.hash!==progress.hash || restored.ticks<=old.ticks)
            throw Error('New progress did not survive a second cold resume');
          const guest=await align(old,'aligned',false);
          if(guest.hash!==vote.hash)throw Error('P3 reconstructed a different race');
          await exchange({type:'checkpoint',kind:'pausedSave'},'saveUnavailable');
          return old.ticks;
        }finally{worker.terminate();}
      }
      const ticks=[];
      for(const save of saves)ticks.push(await replay(save));
      return ticks;
    });
    assert.deepEqual(histories,[180,1260,1260,1260,1260,1260,1260,1260,1260]);
  });
  if (process.env.RNR_RACE_PROBE === '1') {
    const report = await page.evaluate(async () => {
      const {gridInput,raceInput} = await import('/family/benchmark.js');
      const {boot} = await import('/family/game.js');
      const {digest} = await import('/family/rules.js');
      game.dispose();
      boot(m,bytes);
      const hashes = [], audio = new Uint8Array(5400 * 600 * 4);
      let cursor = 0;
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
        if (!(f%60)) hashes.push(m._rnr_state_hash()>>>0);
      }
      if (m._rnr_render_count()!==4 || !m._rnr_state_read(ptr,size)) throw Error('Race restore failed');
      for (let f=5389; f<=5400; f++) step(f,false);
      m._free(ptr);
      if ((m._rnr_state_hash()>>>0)!==hashes.at(-1)) throw Error('Rewind hash mismatch');
      return {audio:await digest(audio.subarray(0,cursor)),
        states:await digest(new TextEncoder().encode(JSON.stringify(hashes))),end:hashes.at(-1)};
    });
    console.log(useWebKit ? 'WebKit' : 'Chromium', '5400-frame race probe', report);
  }
  assert.deepEqual(denied,[]);
});
