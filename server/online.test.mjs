import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {createOnline} from './online.mjs';

const game = 'http://127.0.0.1:8080';
const proof = 'a'.repeat(43);
const response = async s=> JSON.parse((await once(s,'message'))[0]);
const connect = async(url,origin) => {
  const s=new WebSocket(url.replace(/^http/,'ws'),{origin});
  await once(s,'open');
  return s;
};
async function fixture(t,options={}) {
  const service=await createOnline({port:0,...options,tunnelFactory:port=>({
    origin:'http://127.0.0.1:'+port,stop(){},closed:new Promise(()=>{})
  })});
  t.after(()=>service.stop());
  const {guestOrigin:g,controlOrigin:c}=service;
  return {g,c,host:()=>connect(c+'/host',game),guest:()=>connect(g+'/play',g)};
}
test('guest access is limited to the viewer, with host controls on another listener',async t=>{
  const {g,c}=await fixture(t);
  const index=await fetch(g);
  assert.match(await index.text(),/guest\.js/);
  assert.match(index.headers.get('content-security-policy'),/frame-ancestors 'none'/);
  for (const path of ['/status','/stop','/host','/rooms','/local/engine','/local/cartridge','/local/title','/local/team',
    '/local/loader','/local/recovery','/local/recovery-loader','/build/native/rnr.js','/build/native/rnr.wasm',
    '/local/portraits/'+'0'.repeat(64),'/family/portraits/'+'0'.repeat(64),
    '/index.html','/app.js','/engine.js','/build/rnr.js','/build/rnr.wasm','/.local/build/rnr.wasm',
    '/.local/rom/cartridge.sfc','/save.scsnap','/server/online.mjs',
    '/%2e%2e%2fweb%2fapp.js','/net/rooms.js','//guest.js','/assets/unknown.png']) {
    assert.equal((await fetch(g+path)).status,404,path);
  }
  for(const [origin,code] of [[g,405],[c,404]]) {
    const headers={Origin:origin,'X-RNR-Command':'load','Sec-Fetch-Site':'same-origin'};
    assert.equal((await fetch(origin+'/local/engine',{method:'POST',headers})).status,code);
    for(const route of ['/local/loader','/local/recovery','/local/recovery-loader'])
      assert.equal((await fetch(origin+route,{method:'POST',headers})).status,code);
    assert.equal((await fetch(origin+'/local/cartridge',{method:'POST',headers})).status,code);
    assert.equal((await fetch(origin+'/local/title',{method:'POST',headers})).status,code);
    assert.equal((await fetch(origin+'/local/team',{method:'POST',headers})).status,code);
    assert.equal((await fetch(origin+'/local/portraits/'+'0'.repeat(64),{method:'POST',headers})).status,code);
  }
  assert.equal((await fetch(g+'/stop',{method:'POST',headers:{'X-RNR-Command':'stop'}})).status,405);
  assert.equal((await fetch(c+'/stop',{method:'POST',headers:{Origin:g,'X-RNR-Command':'stop'}})).status,403);
  for(const [url,origin] of [[g+'/host',game],[g+'/play',game],[c+'/host',g],[c+'/play',g]]) {
    await assert.rejects(connect(url,origin),/403/);
  }
});
test('one authenticated guest, no unpaired media, reject extra guests and release the seat on close',async t=>{
  const {host,guest}=await fixture(t);
  const h=await host();
  h.send(proof);
  assert.equal((await response(h)).type,'waiting');
  const invalid=await guest();
  invalid.send('b'.repeat(43));
  assert.equal((await response(invalid)).type,'error');
  const g=await guest();
  const pair=Promise.all([response(h),response(g)]);
  g.send(proof);
  assert.deepEqual((await pair).map(v=>v.type),['paired','paired']);
  const third=await guest();
  third.send(proof);
  assert.equal((await response(third)).type,'error');
  const data=Buffer.alloc(2400,123);
  const frame=once(g,'message');
  h.send(data);
  assert.deepEqual((await frame)[0],data);
  const ended=response(h);
  g.send(Buffer.alloc(20));
  assert.equal((await ended).type,'ended');
  const replay=await guest();
  replay.send(proof);
  assert.equal((await response(replay)).type,'error');
});
test('a two-player game can pair an explicit P1 alongside a legacy P2',async t=>{
  const {host,guest,c}=await fixture(t);
  const p1=await host(),p2=await host();
  const second='b'.repeat(43);
  p2.send(second);
  assert.equal((await response(p2)).type,'waiting');
  p1.send(JSON.stringify({seat:1,seats:2,proof}));
  assert.equal((await response(p1)).type,'waiting');
  const g1=await guest(),g2=await guest();
  const connected=Promise.all([p1,p2,g1,g2].map(response));
  g1.send(proof);
  g2.send(second);
  assert.ok((await connected).every(m=>m.type==='paired'));
  const info=await (await fetch(c+'/status')).json();
  assert.equal(info.seats,2);
  assert.equal(info.connected,2);
});
test('four isolated guests join in any order and a vacant seat can be filled again',async t=>{
  const {host,guest,c}=await fixture(t);
  const status=async()=> (await fetch(c+'/status')).json();
  const codes=[null,proof,'b'.repeat(43),'c'.repeat(43),'d'.repeat(43)];
  async function invite(seat) {
    const h=await host();
    h.send(JSON.stringify({seat,seats:4,proof:codes[seat]}));
    assert.equal((await response(h)).type,'waiting');
    return h;
  }
  async function join(seat,h) {
    const g=await guest();
    const messages=Promise.all([response(h),response(g)]);
    g.send(codes[seat]);
    assert.deepEqual(await messages,[{type:'paired'},{type:'paired'}]);
    return g;
  }
  const hosts=[null,...await Promise.all([1,2,3,4].map(invite))];
  const before=await status();
  assert.equal(before.seats,4);
  assert.equal(before.waiting,4);
  assert.equal(before.state,'waiting');
  const guests=[];
  for (const seat of [4,2,1,3]) guests[seat]=await join(seat,hosts[seat]);
  const joined=await status();
  assert.equal(joined.connected,4);
  assert.equal(joined.waiting,0);
  assert.equal(joined.state,'playing');
  // Distinct controls and media payloads in both directions. No forwarding
  // is permitted across the four pairs even for back-to-back messages.
  const exchange=async seats=>{
    const incoming=seats.map(seat=>Promise.all([
      once(hosts[seat],'message',{signal:AbortSignal.timeout(2000)}),
      once(guests[seat],'message',{signal:AbortSignal.timeout(2000)}),
    ]));
    for(const seat of seats){
      guests[seat].send(Buffer.alloc(19,seat));
      hosts[seat].send(Buffer.alloc(64,seat+10));
    }
    const results=await Promise.all(incoming);
    for(const [i,seat] of seats.entries()) {
      assert.deepEqual(results[i][0][0],Buffer.alloc(19,seat));
      assert.deepEqual(results[i][1][0],Buffer.alloc(64,seat+10));
    }
  };
  await exchange([1,2,3,4]);
  const closed=response(hosts[3]);
  guests[3].close();
  assert.deepEqual(await closed,{type:'ended',message:'Player 3 disconnected.'});
  assert.equal((await status()).connected,3);
  await exchange([1,2,4]);
  const replay=await guest();
  replay.send(codes[3]);
  assert.equal((await response(replay)).type,'error');
  codes[3]='e'.repeat(43);
  hosts[3]=await invite(3);
  guests[3]=await join(3,hosts[3]);
  await exchange([1,2,3,4]);
});
test('only the host assigns seats and only valid distinct invitations are accepted',async t=>{
  const {host,guest,c}=await fixture(t);
  // Test the total bounds before any previous seat can cause a conflict.
  for(const seats of [0,1,5,2.5,'2']) {
    const invalid=await host();
    invalid.send(JSON.stringify({seat:1,seats,proof}));
    assert.equal((await response(invalid)).type,'error');
  }
  const primary=await host();
  primary.send(JSON.stringify({seat:2,seats:3,proof}));
  assert.equal((await response(primary)).type,'waiting');
  const other='z'.repeat(43);
  for(const message of [
    {seat:0,seats:3,proof:other}, {seat:2,seats:3,proof:other},
    {seat:-1,seats:3,proof:other}, {seat:1.5,seats:3,proof:other},
    {seat:3,seats:3,proof}, {seat:3,seats:4,proof:other},
    {seat:4,seats:3,proof:other}, {seat:5,seats:5,proof:other},
    {seat:'3',seats:3,proof:other}, {seat:3,seats:3,proof:'bad'}
  ]) {
    const socket=await host();
    socket.send(JSON.stringify(message));
    assert.equal((await response(socket)).type,'error');
  }
  const forged=await guest();
  forged.send(JSON.stringify({seat:1,seats:3,proof}));
  assert.equal((await response(forged)).type,'error');
  const second=await host();
  second.send(JSON.stringify({seat:3,seats:3,proof:other}));
  assert.equal((await response(second)).type,'waiting');
  const info=await (await fetch(c+'/status')).json();
  assert.equal(info.seats,3);
  assert.equal(info.waiting,2);
  assert.equal(JSON.stringify(info).includes(proof),false);
  const g=await guest();
  const paired=response(second);
  g.send(other);
  assert.equal((await paired).type,'paired');
  const ended=response(second);
  // Encrypted two-byte READY and three-byte input records are the only
  // permitted guest sizes. A forged extended seat assignment closes its seat.
  g.send(Buffer.alloc(20));
  assert.equal((await ended).type,'ended');
  const final=await (await fetch(c+'/status')).json();
  assert.equal(final.waiting,1);
  assert.equal(final.connected,0);
});
test('unused invites expire and the host can immediately create a fresh room',async t=>{
  const {host}=await fixture(t,{inviteTTL:150});
  const h=await host();
  h.send(proof);
  assert.equal((await response(h)).type,'waiting');
  assert.equal((await response(h)).type,'ended');
  const next=await host();
  next.send('z'.repeat(43));
  assert.equal((await response(next)).type,'waiting');
  next.close();
});
test('local stop command removes the guest listener and stops the helper once',async t=>{
  let stopped=0;
  const svc=await createOnline({port:0,tunnelFactory:port=>({
    origin:'http://127.0.0.1:'+port,stop(){++stopped;},closed:new Promise(()=>{})
  })});
  t.after(()=>svc.stop());
  const response=await fetch(svc.controlOrigin+'/stop',{method:'POST',headers:{'X-RNR-Command':'stop'}});
  assert.equal(response.status,200);
  await svc.closed;
  await assert.rejects(fetch(svc.guestOrigin));
  assert.equal(stopped,1);
});
test('a guest update keeps the original online deadline',async t=>{
  const until=Date.now()+30000;
  const {c}=await fixture(t,{until});
  const status=await (await fetch(c+'/status')).json();
  assert.equal(status.expires,until);
  await assert.rejects(fixture(t,{until:Date.now()-1}),/expired/);
});
test('hard time limit stops the helper even without a host',async()=>{
  const svc=await createOnline({port:0,lifetime:60,tunnelFactory:port=>({
    origin:'http://127.0.0.1:'+port,stop(){},closed:new Promise(()=>{})
  })});
  await svc.closed;
  await assert.rejects(fetch(svc.controlOrigin+'/status'));
});
