// Loopback-only integration tests. Never open the real host/helper ports
// and never create an external tunnel.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import test from 'node:test';
import { makeServer } from './server.mjs';
import { createOnline } from './online.mjs';

async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return server.address().port;
}

const stop=server=>new Promise(resolve=>server.close(resolve));
const localTunnel=port=>({
  origin:'http://127.0.0.1:'+port, closed:new Promise(()=>{}), stop(){},
});
const host='127.0.0.1:8080';
const headers={host,origin:'http://'+host,'Sec-Fetch-Site':'same-origin','X-RNR-Command':'start'};
async function fixture(t,tunnelFactory=localTunnel,options={}) {
  const temp=createServer();
  const port=await listen(temp);
  await stop(temp);
  const server=await makeServer({...options,online:{port,tunnelFactory}});
  const address=await listen(server);
  // Present the expected listener identity only to the request handler.
  const actual=server.address.bind(server);
  server.address=()=>({...actual(),port:8080});
  t.after(()=>server.listening ? stop(server) : undefined);
  function post(changes={},method='POST') {
    const h={...headers,...changes};
    for(const key of Object.keys(h)) if(h[key]===null) delete h[key];
    return new Promise((resolve,reject)=>{
      const req=request({hostname:'127.0.0.1',port:address,path:'/online/start',method,headers:h},async res=>{
        try {
          let body='';
          for await(const chunk of res) body+=chunk;
          assert.equal(res.headers['cache-control'],'no-store');
          resolve({code:res.statusCode,body:JSON.parse(body)});
        } catch(error){reject(error);}
      });
      req.on('error',reject);
      req.end();
    });
  }
  return {server,post,port,actual,control:'http://127.0.0.1:'+port};
}

test('only a same-origin command on the local game port can start the helper',async t=>{
  let launches=0;
  const {server,post,actual}=await fixture(t,()=>{ launches++; throw Error(); });
  for(const h of [
    {origin:null},{origin:'null'},{origin:'http://localhost:8080'},{origin:'https://'+host},
    {host:'example.org:8080',origin:'http://example.org:8080'},
    {'Sec-Fetch-Site':null},{'Sec-Fetch-Site':'same-site'},{'Sec-Fetch-Site':'cross-site'},
    {'X-RNR-Command':null},{'X-RNR-Command':'stop'},{'X-Forwarded-For':'127.0.0.1'},
    {Forwarded:'for=unknown'},{'X-Forwarded-Host':host},
  ]) assert.equal((await post(h)).code,403);
  for(const method of ['GET','OPTIONS','PUT']) assert.equal((await post({},method)).code,405);
  server.address=actual;
  assert.equal((await post()).code,403);
  const proxy=await fixture(t,()=>{ launches++; throw Error(); },{publicOrigin:'https://example.org'});
  assert.equal((await proxy.post()).code,403);
  assert.equal((await proxy.post({host:'example.org',origin:'https://example.org'})).code,403);
  assert.equal(launches,0);
});

const ready={code:200,body:{ready:true}};
test('parallel seats start one helper, reuse it, then restart after the stop command',async t=>{
  let launches=0,stops=0;
  const {post,control,server}=await fixture(t,port=>{
    launches++;
    return {...localTunnel(port),stop(){ stops++; }};
  });
  const local={host:'localhost:8080',origin:'http://localhost:8080'};
  assert.deepEqual(await Promise.all([post(),post(local),post()]),[ready,ready,ready]);
  assert.deepEqual(await post(),ready);
  assert.equal(launches,1);
  const stopped=await fetch(control+'/stop',{method:'POST',headers:{'X-RNR-Command':'stop'}});
  assert.equal(stopped.status,200);
  await stopped.text();
  assert.deepEqual(await post(local),ready);
  assert.equal(launches,2);
  assert.equal(stops,1);
  await stop(server);
  assert.equal(stops,2);
});

test('an already running standalone helper is reused and never shut down by the game server',async t=>{
  const {post,port,server}=await fixture(t,()=>{ throw Error(); });
  const service=await createOnline({port,tunnelFactory:localTunnel});
  t.after(()=>service.stop());
  assert.deepEqual(await post(),ready);
  await stop(server);
  const status=await (await fetch(service.controlOrigin+'/status')).json();
  assert.equal(status.ready,true);
});

test('waits for a standalone helper that is still connecting',async t=>{
  const {post,port}=await fixture(t,()=>{throw Error('unexpected second start');});
  const starting=Promise.withResolvers();
  const gate=Promise.withResolvers();
  const service=createOnline({port,tunnelFactory:async port=>{
    starting.resolve();
    await gate.promise;
    return localTunnel(port);
  }});
  await starting.promise;
  t.after(async()=>{ gate.resolve(); await (await service).stop(); });
  const pending=post();
  setTimeout(()=>gate.resolve(),75);
  assert.deepEqual(await pending,ready);
});

test('a stop during startup cancels that request, closes the late tunnel and allows another start',async t=>{
  const starting=Promise.withResolvers();
  const gate=Promise.withResolvers();
  let attempts=0,stops=0;
  const {post,control}=await fixture(t,async port=>{
    if(!attempts++) {
      starting.resolve();
      await gate.promise;
    }
    return {...localTunnel(port),stop(){stops++;}};
  });
  const pending=post();
  await starting.promise;
  try {
    const stopped=await fetch(control+'/stop',{method:'POST',headers:{'X-RNR-Command':'stop'}});
    assert.equal(stopped.status,200);
    await stopped.text();
    await new Promise(resolve=>setImmediate(resolve));
  } finally { gate.resolve(); }
  assert.equal((await pending).code,503);
  assert.equal(stops,1);
  assert.deepEqual(await post(),ready);
  assert.equal(attempts,2);
});

test('unexpected tunnel exit frees the controller for the next invitation',async t=>{
  const done=Promise.withResolvers();
  const stopped=Promise.withResolvers();
  let launches=0;
  const {post}=await fixture(t,port=>{
    if(launches++) return localTunnel(port);
    return {...localTunnel(port),closed:done.promise,stop(){stopped.resolve();}};
  });
  assert.deepEqual(await post(),ready);
  done.reject(Error('Connection interrupted'));
  await stopped.promise;
  assert.deepEqual(await post(),ready);
  assert.equal(launches,2);
});

test('an unknown listener is rejected, startup errors stay private, and retry works',async t=>{
  let launches=0;
  const {post,port}=await fixture(t,port=>{
    if(!launches++) throw Error('private details');
    return localTunnel(port);
  });
  const conflict=createServer((req,res)=>res.end('{"ready":true}'));
  conflict.listen(port,'127.0.0.1');
  await once(conflict,'listening');
  try {
    assert.equal((await post()).code,503);
    assert.equal(launches,0);
  } finally { await stop(conflict); }
  const failed=await post();
  assert.equal(failed.code,503);
  assert.doesNotMatch(failed.body.error,/private details/);
  assert.deepEqual(await post(),ready);
  assert.equal(launches,2);
});
