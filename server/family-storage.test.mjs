import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {InputLog,validateRows,importGame,importCareer,saveCareer,canResume,unifiedBuild,
  rollbackBuild,heroDisplayBuild,graphicsBuild,usesLegacyHash} from '../web/family/storage.js';
import {original} from '../web/family/rules.js';

const h=[32768,512,0,0], taps=[16384,0,0,0], idle=[0,0,0,0];
const a=[4,...h,...idle], b=[2,...h,...taps], c=[3,...idle,...idle];
const build='f'.repeat(64), rules=original();
const record={name:'Friday game',seats:2,build,rules,log:[a,b,c],hash:42};
test('cross-build replay is restricted to verified releases and their original roster capabilities',()=>{
  const previous='9d9c49032af332e4754fdf92e831f111023703337701677a2c92634aa07edb52';
  const roster='7ca5c05724a5c0792d7d497964f29eb0fab9db931596d5aa51c018a60be2cff5';
  const custom={...record,rules:{...rules,drivers:[{}]}};
  assert.ok(canResume(record,build));
  const releases=[previous,roster,unifiedBuild,rollbackBuild,heroDisplayBuild,graphicsBuild];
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
  for(const n of [1048576,1049088])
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
      if(url===origin+'/characters.js')return route.fulfill({contentType:'text/javascript',
        path:fileURLToPath(new URL('../web/characters.js',import.meta.url))});
      for(const name of ['storage.js','rules.js','checkpoint.js']) if(url===origin+'/'+name)
        return route.fulfill({contentType:'text/javascript',path:fileURLToPath(new URL('../web/family/'+name,import.meta.url))});
      return route.abort();
    });
    await page.goto(origin);
    const result=await page.evaluate(async input=>{
      const s=await import('/storage.js');
      const initial=await s.readGame();
      const reject=async f=>{ try { await f(); return false; } catch { return true; } };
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
    },record);
    assert.equal(result.initial,null);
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
        const data=await store.importGame(file);
        await store.importGame(new Blob([new Uint8Array(512),file]));
        const current=await store.readGame();
        await store.removeGame();
        return data.length===1048576 && data.every((n,k)=>n===current[k]) &&
          (await store.readGame())===null && (await store.careers()).length===1;
      });
      assert.equal(verified,true);
    }
    assert.ok(requests.every(url=>['/','/rules.js','/characters.js','/storage.js','/checkpoint.js','/favicon.ico'].includes(url.slice(origin.length))));
  });
