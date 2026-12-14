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
  await page.route('**/*', route => {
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
      const bytes = new Uint8Array(await document.querySelector('input').files[0].arrayBuffer());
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
    const count = await record(entries => { new Uint8Array(entries[0].data)[8] ^= 1; });
    game.restore(17);
    const corrupt = await check(latest);
    const protectedState = game.hash() === original;
    const storage = await import('/family/storage.js');
    await storage.removeGame();
    return {misses,unchanged,restored,hash,coldHash,old,wasGood,count,corrupt,protectedState,
      cleared:await record()};
  }, meta);
  assert.deepEqual(results,{misses:Array(7).fill(false),unchanged:true,restored:true,hash:meta.hash,
    coldHash:meta.hash,old:false,wasGood:true,count:2,corrupt:false,protectedState:true,cleared:0});
  console.log(useWebKit ? 'WebKit' : 'Chromium', 'verified local hash', results.hash);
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
