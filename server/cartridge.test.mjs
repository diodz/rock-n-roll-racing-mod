// All listeners are ephemeral and local. Test modules and snapshots stay
// in memory so tests never change a local build or require a cartridge.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {existsSync} from 'node:fs';
import fs from 'node:fs/promises';
import {request} from 'node:http';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {makeServer} from './server.mjs';
import {maxTeamBytes,maxPortraitBytes} from './family/assets.mjs';
import {portraitFixture} from './family/suite.mjs';

const file=fileURLToPath(new URL('../.local/build/native/rnr.wasm',import.meta.url));
const privateBuilds=new Map([
  ['/local/recovery','../.local/build/rnr.wasm'],
  ['/local/loader','../web/build/native/rnr.js'],
  ['/local/recovery-loader','../web/build/rnr.js'],
]);
const route='/local/engine';
const title='/local/title';
const mods='/local/mods';
const team='/local/team';
const settings='/local/family-settings';
const graphics='/local/graphics';
const hash=data=>createHash('sha256').update(data).digest('hex');
const portrait='/local/portraits/'+hash('test driver');

async function fixture(t,options) {
  const server=await makeServer(options);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const {port}=server.address();
  const host='127.0.0.1:'+port, alias='localhost:'+port;
  function send(changes={},method='POST',body='',path=route) {
    const headers={host,origin:'http://'+host,'sec-fetch-site':'same-origin','x-rnr-command':'load',...changes};
    for(const key of Object.keys(headers)) if(headers[key]===null) delete headers[key];
    return new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port,path,method,headers},async res=>{
        try {
          const digest=createHash('sha256');
          let length=0,error='';
          for await(const chunk of res) {
            length+=chunk.length;
            digest.update(chunk);
            if(length<=1024 && res.statusCode!==200) error+=chunk;
          }
          if(privateBuilds.has(path) || path===route || path===title || path===mods || path===team || path===settings || path===graphics || /^\/local\/graphics\/[0-9a-f]{64}$/.test(path)) {
            assert.equal(res.headers['cache-control'],'no-store');
            assert.equal(res.headers['cross-origin-resource-policy'],'same-origin');
            assert.equal(res.headers['x-content-type-options'],'nosniff');
            assert.equal(res.headers['access-control-allow-origin'],undefined);
            if(res.statusCode>=400 && method!=='HEAD') {
              assert.equal(res.headers['content-type'],'application/json');
              assert.ok(length<1024);
              assert.ok(JSON.parse(error).error);
              assert.doesNotMatch(error,/private details|\.sfc|\.local|[a-z]:\\/i);
            }
          }
          resolve({code:res.statusCode,headers:res.headers,length,hash:digest.digest('hex')});
        } catch(error) {reject(error);}
      });
      req.on('error',reject);
      req.end(body);
    });
  }
  return {host,alias,send};
}

test('the private engine reaches the local game on its actual port',
  {skip:!existsSync(file) && 'No private build in this checkout'},async t=>{
    const {send,alias}=await fixture(t);
    const wasm=await fs.readFile(file);
    for(const h of [{},{host:alias,origin:'http://'+alias}]) {
      const result=await send(h);
      assert.equal(result.code,200);
      assert.equal(result.headers['content-type'],'application/wasm');
      assert.equal(Number(result.headers['content-length']),wasm.length);
      assert.equal(result.length,wasm.length);
      assert.equal(result.hash,hash(wasm));
    }
  });

test('native and recovery loaders and recovery data require private access',async t=>{
  const {send}=await fixture(t);
  for(const [route,path] of privateBuilds) {
    const target=new URL(path,import.meta.url),result=await send({},'POST','',route);
    if(!existsSync(target)) assert.equal(result.code,404);
    else {
      assert.equal(result.code,200);
      assert.equal(result.hash,hash(await fs.readFile(target)));
      assert.equal(result.headers['content-type'],path.endsWith('.js')?'text/javascript; charset=utf-8':'application/wasm');
    }
  }
  for(const path of ['/build/rnr.js','/build/native/rnr.js','/build/rnr.js?cache'])
    assert.equal((await send({},'GET','',path)).code,404);
});

test('no forwarded, public, cross-site, or file-selecting request reaches the private build',async t=>{
  const {send,host,alias}=await fixture(t);
  const proxy=await fixture(t,{publicOrigin:'https://example.org'});
  const custom=await fixture(t,{root:fileURLToPath(new URL('../web/net/',import.meta.url))});
  const stat=t.mock.method(fs,'lstat',async()=>{throw Error('unexpected access');});
  for(const h of [
    {origin:null},{origin:'null'},{origin:'http://'+alias},{origin:'https://'+host},
    {host:'example.org',origin:'http://example.org'},{host:'localhost:1',origin:'http://localhost:1'},
    {'sec-fetch-site':null},{'sec-fetch-site':'cross-site'},{'sec-fetch-site':'same-site'},
    {'x-rnr-command':null},{'x-rnr-command':'start'},{'x-forwarded-host':host},
    {'x-forwarded-for':'127.0.0.1'},{'x-forwarded-proto':'http'},{forwarded:'for=unknown'},
    {'cf-connecting-ip':'127.0.0.1'},{'x-real-ip':'127.0.0.1'},{via:'proxy'},
  ]) assert.equal((await send(h)).code,403);
  for(const method of ['GET','HEAD','OPTIONS','PUT']) assert.equal((await send({},method)).code,405);
  assert.equal((await send({},'POST','another.wasm')).code,400);
  for(const path of [route+'?name=another.wasm',route+'/another.wasm','/local/cartridge']) {
    assert.equal((await send({},'POST','',path)).code,405);
  }
  assert.equal((await proxy.send()).code,403);
  assert.equal((await proxy.send({host:'example.org',origin:'https://example.org'})).code,403);
  assert.equal((await custom.send()).code,403);
  assert.equal((await send({origin:null},'POST','',title)).code,403);
  assert.equal((await send({},'GET','',title)).code,405);
  assert.equal((await proxy.send({},'POST','',title)).code,403);
  assert.equal((await proxy.send({},'POST','',mods)).code,403);
  assert.equal((await send({origin:null},'POST','',mods)).code,403);
  assert.equal((await send({'x-forwarded-host':host},'POST','',mods)).code,403);
  assert.equal((await send({},'POST','other.rnrpack',mods)).code,400);
  assert.equal((await send({},'GET','',mods)).code,405);
  assert.equal((await send({},'POST','',mods+'?name=other.rnrpack')).code,405);
  for(const path of [team,settings,graphics,graphics+'/'+hash('asset'),portrait,...privateBuilds.keys()]) {
    assert.equal((await proxy.send({},'POST','',path)).code,403);
    assert.equal((await custom.send({},'POST','',path)).code,403);
    assert.equal((await send({origin:null},'POST','',path)).code,403);
    assert.equal((await send({'x-forwarded-host':host},'POST','',path)).code,403);
    assert.equal((await send({},'POST','content',path)).code,400);
    assert.equal((await send({},'GET','',path)).code,405);
  }
  for(const path of [team+'?name=x',team+'/other.json',settings+'?name=x',settings+'/other.json',graphics+'?name=x',graphics+'/../manifest.json',graphics+'/%2e%2e',graphics+'/file.png',
      portrait+'?name=x',portrait.slice(0,-1),portrait+'a',portrait+'.png','/local/portraits/%2e%2e%2f'+hash('test driver')])
    assert.equal((await send({},'POST','',path)).code,405);
  assert.equal(stat.mock.callCount(),0);
});

test('the local presenter can request only a bounded 6x portrait from the private portrait folder',async t=>{
  const {send}=await fixture(t);
  const key='portraits/'+hash('test driver')+'.png';
  const path=fileURLToPath(new URL('../.local/family/'+key,import.meta.url));
  const load=()=>send({},'POST','',portrait);
  for (const url of ['/'+key,'/.local/family/'+key,'/family/'+key,'/local/'+key])
    assert.equal((await send({},'GET','',url)).code,404);
  const png=portraitFixture();
  let size=0,regular=true,canonical=path,bytes=png;
  t.mock.method(fs,'lstat',async name=>{
    assert.equal(name,path);
    if (!size) throw Object.assign(Error('private details'),{code:'ENOENT'});
    return {size,isFile:()=>regular};
  });
  t.mock.method(fs,'realpath',async()=>canonical);
  const read=t.mock.method(fs,'readFile',async name=>{assert.equal(name,path);return bytes;});
  assert.equal((await load()).code,204);
  size=maxPortraitBytes+1;
  assert.equal((await load()).code,422);
  size=png.length;
  regular=false;
  assert.equal((await load()).code,422);
  regular=true;
  canonical='elsewhere';
  assert.equal((await load()).code,422);
  assert.equal(read.mock.callCount(),0);
  canonical=path;
  size=png.length+1;
  assert.equal((await load()).code,422);
  bytes=portraitFixture(128,128);size=bytes.length;
  assert.equal((await load()).code,422);
  bytes=png;size=png.length;
  const result=await load();
  assert.equal(result.code,200);
  assert.equal(result.headers['cache-control'],'private, no-store');
  assert.equal(result.headers['content-type'],'image/png');
  assert.equal(result.headers['cross-origin-resource-policy'],'same-origin');
  assert.equal(result.hash,hash(png));
});

test('the optional family preset only serves its fixed, bounded and valid export',async t=>{
  const {send}=await fixture(t);
  const path=fileURLToPath(new URL('../.local/family/presets/family-team-v1.json',import.meta.url));
  const load=()=>send({},'POST','',team);
  const preset=Buffer.from(JSON.stringify({version:1,values:{},drivers:[{name:'NOVA'}]}));
  let data=preset,size=preset.length,canonical=path,regular=true,code='ENOENT';
  t.mock.method(fs,'lstat',async name=>{
    assert.equal(name,path);
    if(code) throw Object.assign(Error('private details'),{code});
    return {size,isFile:()=>regular};
  });
  t.mock.method(fs,'realpath',async()=>canonical);
  const read=t.mock.method(fs,'readFile',async name=>{assert.equal(name,path);return data;});
  const missing=await load();
  assert.equal(missing.code,204);
  assert.equal(missing.length,0);
  code='EACCES';
  assert.equal((await load()).code,503);
  code=null;
  regular=false;
  assert.equal((await load()).code,422);
  regular=true;
  canonical='elsewhere';
  assert.equal((await load()).code,422);
  canonical=path;
  for(size of [0,maxTeamBytes+1]) assert.equal((await load()).code,422);
  assert.equal(read.mock.callCount(),0);
  for(const invalid of ['{','{}','{"version":1,"values":{},"drivers":[]}']){
    data=Buffer.from(invalid);size=data.length;
    assert.equal((await load()).code,422);
  }
  data=preset;size=data.length+1;
  assert.equal((await load()).code,422);
  size=data.length;
  const result=await load();
  assert.equal(result.code,200);
  assert.equal(result.headers['content-type'],'application/json');
  assert.equal(result.hash,hash(preset));
});

test('graphics loads only current hashed PNGs with the extracted library present',async t=>{
  const {send}=await fixture(t);
  const path=name=>fileURLToPath(new URL('../.local/'+name,import.meta.url));
  const files=new Map(), index=path('graphics/manifest.json'), library=path('assets/manifest.json');
  const load=async hash=>send({},'POST','',graphics+(hash?'/'+hash:''));
  const json=data=>Buffer.from(JSON.stringify(data));
  let redirected=false;
  t.mock.method(fs,'lstat',async name=>{
    if(!files.has(name)) throw Object.assign(Error(),{code:'ENOENT'});
    return {size:files.get(name).length,isFile:()=>true};
  });
  t.mock.method(fs,'realpath',async name=>redirected?'unrelated':name);
  t.mock.method(fs,'readFile',async name=>files.get(name));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
  const original=hash(png), missing=hash('unused');
  const file=path('graphics/objects/'+original+'.png');
  const entry={category:'test',height:1,images:{2:missing,4:missing,6:missing},original,
    reviewed:false,source:original,width:1};
  const state={cartridge:hash('fixture'),entries:{sample:entry},previous:{sample:null},version:1};
  const revision=hash(json(state));
  assert.equal((await load()).code,204);
  files.set(index,json({...state,revision}));
  files.set(file,png);
  assert.equal((await load()).code,204);
  assert.equal((await load(original)).code,404);
  files.set(library,json({version:1,cartridge:state.cartridge}));
  const result=await load();
  assert.equal(result.code,200);
  assert.equal(result.hash,hash(json({version:1,revision,entries:state.entries})));
  const image=await load(original);
  assert.equal(image.code,200);
  assert.equal(image.hash,original);
  assert.equal(image.headers['content-type'],'image/png');
  assert.equal((await load(missing)).code,404);
  files.set(file,Buffer.concat([png,Buffer.of(0)]));
  assert.equal((await load(original)).code,422);
  redirected=true;
  assert.equal((await load()).code,422);
  redirected=false;
  files.set(index,json({entries:{}}));
  assert.equal((await load()).code,422);
  const restored={...state,entries:{},previous:{sample:entry}};
  files.set(index,json({...restored,revision:hash(json(restored))}));
  assert.equal((await load()).code,204);
  assert.equal((await load(original)).code,404);
});

test('only the fixed, regular, bounded local pack is served to the host',async t=>{
  const {send}=await fixture(t);
  const path=fileURLToPath(new URL('../.local/mods/active.rnrpack',import.meta.url));
  const load=()=>send({},'POST','',mods);
  let data=Buffer.from('524e525041434b3100000000','hex'),size=data.length,canonical=path;
  t.mock.method(fs,'lstat',async file=>{
    assert.equal(file,path);
    if(!size) throw Object.assign(Error(),{code:'ENOENT'});
    return {size,isFile:()=>true};
  });
  t.mock.method(fs,'realpath',async()=>canonical);
  const read=t.mock.method(fs,'readFile',async file=>{assert.equal(file,path);return data;});
  const valid=await load();
  assert.equal(valid.code,200);
  assert.equal(valid.hash,hash(data));
  data=Buffer.alloc(12);
  assert.equal((await load()).code,422);
  canonical='elsewhere';
  assert.equal((await load()).code,422);
  canonical=path;
  size=2*1024*1024+1;
  assert.equal((await load()).code,422);
  size=0;
  assert.equal((await load()).code,404);
  assert.equal(read.mock.callCount(),2);
});

test('static requests cannot expose a private or stale build, even from a public origin',async t=>{
  const {send}=await fixture(t);
  const proxy=await fixture(t,{publicOrigin:'https://example.org'});
  // Simulate that a previous build is still present in the static directory.
  t.mock.method(fs,'realpath',async path=>path);
  const read=t.mock.method(fs,'readFile',async()=>Buffer.alloc(0));
  for(const path of ['/build/rnr.wasm','/build/RNR.wasm?v=1','/.local/build/rnr.wasm',
    '/.local/family/presets/family-team-v1.json','/presets/family-team-v1.json',
    '/%2e%2e%2f.local%2fbuild%2frnr.wasm','/local/cartridge','/.cache/title.scsnap']) {
    assert.equal((await send({},'GET','',path)).code,404);
    assert.equal((await proxy.send({host:'example.org'},'GET','',path)).code,404);
  }
  assert.equal(read.mock.callCount(),0);
});

test('engine and title require no ROM and a stale or absent title cache is ignored',async t=>{
  const {send}=await fixture(t);
  const getTitle=()=>send({},'POST','',title);
  const snapshot=Buffer.from('test snapshot');
  const engine=Buffer.from('0061736d01000000','hex'); // Empty, valid WebAssembly module.
  const cache=fileURLToPath(new URL('../.cache/native-title.scsnap',import.meta.url));
  const checksum=fileURLToPath(new URL('../.cache/native-title.sha256',import.meta.url));
  const files=new Map([[file,engine],[cache,snapshot],[checksum,hash(Buffer.concat([engine,snapshot]))]]);
  const accesses=[];
  t.mock.method(fs,'lstat',async path=>{
    accesses.push(path);
    return {isFile:()=>true};
  });
  t.mock.method(fs,'realpath',async path=>{accesses.push(path);return path;});
  t.mock.method(fs,'readFile',async path=>{
    if(path instanceof URL) path=fileURLToPath(path);
    accesses.push(path);
    if(!files.has(path)) throw Object.assign(Error(),{code:'ENOENT'});
    return files.get(path);
  });
  const build=await send();
  assert.equal(build.code,200);
  assert.equal(build.headers['content-type'],'application/wasm');
  assert.equal(build.hash,hash(engine));
  const valid=await getTitle();
  assert.equal(valid.code,200);
  assert.equal(valid.headers['content-type'],'application/octet-stream');
  assert.equal(valid.hash,hash(snapshot));
  files.set(file,Buffer.from('0061736d01000000000100','hex')); // A different valid build.
  assert.equal((await getTitle()).code,204);
  files.set(file,engine);
  files.set(cache,Buffer.from('corrupt snapshot'));
  assert.equal((await getTitle()).code,204);
  files.delete(cache);
  assert.equal((await getTitle()).code,204);
  assert.deepEqual(new Set(accesses),new Set([file,cache,checksum]));
});

test('missing, unreadable, redirected and malformed modules fail without exposing bytes or paths',async t=>{
  const {send}=await fixture(t);
  let code='ENOENT',regular=true,canonical=file;
  t.mock.method(fs,'lstat',async path=>{
    assert.equal(path,file);
    if(code) throw Object.assign(Error('private details'),{code});
    return {isFile:()=>regular};
  });
  t.mock.method(fs,'realpath',async()=>canonical);
  const read=t.mock.method(fs,'readFile',async()=>Buffer.from('not a module'));
  assert.equal((await send()).code,404);
  assert.equal((await send({},'POST','',title)).code,404);
  code='EACCES';
  assert.equal((await send()).code,503);
  code=null;
  regular=false;
  assert.equal((await send()).code,422);
  regular=true;
  canonical='elsewhere';
  assert.equal((await send()).code,422);
  assert.equal(read.mock.callCount(),0);
  canonical=file;
  assert.equal((await send()).code,422);
  assert.equal(read.mock.callCount(),1);
});
