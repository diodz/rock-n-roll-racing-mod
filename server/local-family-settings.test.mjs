import assert from 'node:assert/strict';
import {once} from 'node:events';
import {existsSync,statSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {makeServer} from './server.mjs';
import {settingsFile} from './family/settings-file.mjs';
import {maxSharedBytes,sharedKey,SharedError} from './family/shared-settings.mjs';
import {teamKey} from './family/assets.mjs';
import {fields,original} from '../web/family/rules.js';

async function temporary(t) {
  const dir=await mkdtemp(join(await realpath(tmpdir()),'family-settings-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return dir;
}
async function fixture(t,buildDir,options={}) {
  const server=await makeServer({buildDir,...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const origin='http://127.0.0.1:'+server.address().port;
  return async (body,changes={})=>{
    const headers={Origin:origin,'Sec-Fetch-Site':'same-origin','X-RNR-Command':body?'save':'load',
      'Content-Type':'application/json',...changes};
    const response=await fetch(origin+'/local/family-settings',{method:'POST',headers,body});
    assert.equal(response.headers.get('cache-control'),'no-store');
    assert.equal(response.headers.get('access-control-allow-origin'),null);
    const data=await response.json();
    if (!response.ok) {
      assert.deepEqual(Object.keys(data),['error']);
      assert.doesNotMatch(data.error,/\.local|\.json|private details|[a-z]:\\/i);
    }
    return {status:response.status,data};
  };
}

test('only an explicit same-origin laptop save can write the shared file',async t=>{
  const dir=await temporary(t);
  const local=await fixture(t,dir);
  const {revision}=(await local()).data;
  const payload=JSON.stringify({revision,rules:original()});
  for(const headers of [{Origin:'null'},{'Sec-Fetch-Site':'cross-site'},
    {'X-Forwarded-For':'127.0.0.1'},{'X-RNR-Command':'start'}])
    assert.equal((await local(payload,headers)).status,403);
  for(const options of [{publicOrigin:'https://example.org'},{root:fileURLToPath(new URL('../web/net/',import.meta.url))}])
    assert.equal((await (await fixture(t,dir,options))(payload)).status,403);
  assert.equal((await local(payload,{'X-RNR-Command':'load'})).status,400);
  assert.equal((await local(payload,{'Content-Type':'text/plain'})).status,415);
  assert.equal((await local(payload.padEnd(maxSharedBytes+1))).status,413);
  assert.equal((await local('{')).status,400);
  assert.equal((await local(Buffer.from([255]))).status,400);
  assert.deepEqual(await readdir(dir),[]);
  const response=await local(payload);
  assert.equal(response.status,200);
  assert.deepEqual(response.data.rules,original());
  assert.notEqual(response.data.revision,revision);
});

test('two local writers with one revision cannot overwrite one another or the seed',async t=>{
  const dir=await temporary(t),seed=join(dir,teamKey);
  const [a,b]=await Promise.all([fixture(t,dir),fixture(t,dir)]);
  const team=JSON.stringify({version:1,values:{},drivers:[{name:'TEST'}]});
  await mkdir(dirname(seed));
  await writeFile(seed,team);
  const {revision}=(await a()).data;
  const update=cash=>{
    const settings=fields.map(([,min])=>min);
    settings[0]=cash;
    return JSON.stringify({revision,rules:{...original(),settings}});
  };
  const replies=await Promise.all([a(update(34)),b(update(42))]);
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409]);
  const winner=replies.find(r=>r.status===200);
  assert.deepEqual(await a(),winner);
  assert.deepEqual(await b(),winner);
  assert.equal(await readFile(seed,'utf8'),team);
  assert.deepEqual((await readdir(dirname(seed))).sort(),['family-shared-v1.json','family-team-v1.json']);
});

test('failed saves leave the existing settings and other writers’ staging files alone',async t=>{
  const dir=await temporary(t),file=join(dir,sharedKey),stage=file+'.tmp';
  const local=await fixture(t,dir),store=settingsFile(dir);
  const request={revision:(await store.read()).revision,rules:original()};
  const payload=JSON.stringify(request);
  await mkdir(dirname(file));
  await writeFile(stage,'private details');
  assert.equal((await local(payload)).status,503);
  assert.equal(await readFile(stage,'utf8'),'private details');
  await rm(stage);
  for(const text of ['{','x'.repeat(maxSharedBytes+1)]) {
    await writeFile(file,text);
    assert.equal((await local()).status,422);
    assert.equal((await local(payload)).status,422);
    assert.equal(await readFile(file,'utf8'),text);
  }
  await rm(file);
  const saved=await store.save(request);
  // Simulate a late access revocation after the bytes are flushed, before rename.
  const unexpected=new SharedError(403,'Revoked');
  await assert.rejects(store.save({...request,revision:saved.revision},()=>{
    if(existsSync(stage) && statSync(stage).size)throw unexpected;
  }),unexpected);
  assert.deepEqual(await store.read(),saved);
  assert.deepEqual(await readdir(dirname(file)),['family-shared-v1.json']);
});

test('a redirected presets folder cannot supply data or receive a write',async t=>{
  const dir=await temporary(t),outside=await temporary(t);
  const local=await fixture(t,dir),request={revision:(await local()).data.revision,rules:original()};
  await symlink(outside,dirname(join(dir,sharedKey)),'junction');
  await writeFile(join(outside,'family-shared-v1.json'),JSON.stringify(request));
  assert.equal((await local()).status,422);
  assert.equal((await local(JSON.stringify(request))).status,422);
  assert.equal(await readFile(join(outside,'family-shared-v1.json'),'utf8'),JSON.stringify(request));
});
