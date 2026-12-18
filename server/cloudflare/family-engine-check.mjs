// Run with the verified primary and recovery pairs, without contacting R2.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {familyModules} from './family-modules.mjs';
import {generate,signed,client} from '../family/suite.mjs';
import {digest,secret} from '../family/credentials.mjs';
import {flowBuild,nativeBuild,firstBuild,previousBuild,awardsBuild,skidBuild} from '../../web/family/engine-pins.js';

const {Miniflare,convertV4MiniflareOptions}=createRequire(import.meta.url)('miniflare');
const origin='https://family.example';
const base='/family/build/';
async function check(engine) {
  const token=secret();
  const worker=new Miniflare(convertV4MiniflareOptions({
    cf:false,host:'127.0.0.1',...familyModules(),compatibilityDate:'2026-10-01',
    durableObjects:{FAMILY:{className:'Family',useSQLite:true}},
    bindings:{FAMILY_ADMIN_HASH:await digest(token),FAMILY_ENGINE_SHA256:engine},
    serviceBindings:{ASSETS:()=>new Response('public')},
    r2Buckets:['FAMILY_BUILD']
  }));
  const request=(path,options)=>worker.dispatchFetch(origin+path,options);
  const post=(path,data)=>request('/family/'+path,{method:'POST',body:JSON.stringify(data),
    headers:{Origin:origin,'Content-Type':'application/json'}});
  let socket;
  try {
    const bucket=await worker.getR2Bucket('FAMILY_BUILD');
    const modern=engine===nativeBuild;
    const routes=[];
    for (const [dir,hash,prefix] of [['preview',nativeBuild,''],['compat',flowBuild,'compat/'],
      ['first',firstBuild,'first/'],['previous',previousBuild,'previous/'],['awards',awardsBuild,'awards/'],
      ['skid',skidBuild,'skid/']]) {
      for (const name of ['rnr.js','rnr.wasm']) {
        const key='engines/'+hash+'/'+name;
        const bytes=await readFile(new URL('../../.local/native-only/'+dir+'/'+name,import.meta.url));
        await bucket.put(key,bytes);
        await bucket.put(name,'unversioned');
        const path=base+prefix+name;
        assert.equal((await request('/'+key)).status,404);
        assert.equal((await request(path)).status,modern||!prefix?403:404);
        routes.push({key,path,name,bytes});
      }
    }
    const {challenge}=await (await post('challenge',{})).json();
    const login=await post('login',{...await signed(await generate(),challenge),name:'Host',kind:'admin',token});
    assert.equal(login.status,200);
    const headers={Cookie:login.headers.get('Set-Cookie').split(';')[0]};
    const get=(path,method='GET')=>request(path,{headers,method});
    assert.equal((await get(base+'rnr.wasm')).status,403);
    assert.equal((await get(base+'compat/rnr.js','HEAD')).status,modern?403:404);
    const room=await request('/family/rooms',{headers:{...headers,Origin:origin,Upgrade:'websocket',
      'Sec-WebSocket-Protocol':'rnr-family-v1'}});
    assert.equal(room.status,101);
    socket=room.webSocket;
    socket.accept();
    await client(socket).rpc('ping');
    for(const prefix of ['compat/','first/','previous/','awards/','skid/','private/','primary/'])
      for(const name of ['rnr.js.map','game.rnrlib','family/game','rnr.wasm/more','index.html'])
        assert.equal((await get(base+prefix+name)).status,404);
    for(const {key,path,name,bytes} of routes) {
      if (!modern) {
        if (path!==base+name) assert.equal((await get(path)).status,404);
        else assert.ok(Buffer.from(await (await get(path)).arrayBuffer()).equals(
          routes.find(r=>r.path===base+'compat/'+name).bytes));
        continue;
      }
      const response=await get(path);
      assert.equal(response.status,200,path);
      assert.equal(response.headers.get('Content-Type'),name==='rnr.js'?'text/javascript':'application/wasm');
      assert.equal(response.headers.get('Cache-Control'),'private, no-store');
      assert.equal(response.headers.get('Cross-Origin-Resource-Policy'),'same-origin');
      assert.ok(Buffer.from(await response.arrayBuffer()).equals(bytes));
      assert.equal((await get(path,'HEAD')).status,200);
      assert.equal((await get(path,'POST')).status,405);
      // Keep the other engine and unversioned files present throughout.
      const altered=Buffer.from(bytes);
      altered[altered.length-1]^=1;
      await bucket.put(key,altered);
      for(const method of ['GET','HEAD']){
        const refused=await get(path,method);
        assert.equal(refused.status,502);
        assert.equal((await refused.arrayBuffer()).byteLength,0);
      }
      await bucket.delete(key);
      assert.equal((await get(path)).status,404);
      await bucket.put(key,bytes);
    }
  } finally {
    if (socket?.readyState===1)socket.close(1000);
    await worker.dispose();
  }
}

await check(nativeBuild);
await check(flowBuild);
console.log('PASS authenticated native and recovery builds, integrity, missing objects and previous release');
