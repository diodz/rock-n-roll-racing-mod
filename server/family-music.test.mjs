import test from 'node:test';
import assert from 'node:assert/strict';
import {mp3Duration,musicAPI} from './family/music.mjs';
import {originals} from '../web/family/music-player.js';
import {shuffleBag} from '../web/family/soundtrack.js';
import {Session} from '../web/family/session.js';

function mp3(){
  const frames=Buffer.alloc(417*4);
  for(let i=0;i<4;i++)frames.set([255,251,144,0],417*i);
  return frames;
}
test('Layer III duration requires complete, consecutive audio frames',()=>{
  const b=mp3();
  assert.equal(mp3Duration(b),0.104);
  assert.equal(mp3Duration(Buffer.concat([Buffer.from([73,68,51,4,0,0,0,0,0,2,0,0]),b])),0.104);
  for(const invalid of [Buffer.of(255,251),Buffer.from('ID3 not audio'),b.subarray(0,b.length-1),
    Buffer.concat([b,Buffer.from('junk')]),b.subarray(0,417*2)])assert.equal(mp3Duration(invalid),0);
  b[418]=253;assert.equal(mp3Duration(b),0);
});

test('private library validates access, origin, content, ranges and concurrent edits',async()=>{
  const device={id:'admin',approved:true,admin:true}, session={device};
  const registry=new Map([[device.id,device]]);
  let items=[],allowed=true,room=false;
  const data=new Map();
  const api=musicAPI({session:()=>session,registry,authorized:()=>allowed,roomFor:()=>room},{
    list:()=>structuredClone(items),save:v=>{items=v;},
    put:(id,b)=>data.set(id,b),remove:id=>data.delete(id),
    audio:(id,r)=>data.get(id).slice(r.offset,r.offset+r.length)
  });
  const site='https://family.test';
  function call(method='GET',path='',body,headers={}){
    return api(new Request(site+'/family/music'+path,{method,body,headers:{
      Origin:site,'Content-Type':'audio/mpeg','X-Song-Title':'One','Content-Length':String(body?.length??0),...headers
    }}));
  }
  assert.equal((await call('POST','',mp3(),{Origin:'https://example.org'})).status,403);
  assert.equal((await call('POST','',mp3(),{'Content-Length':26*1024*1024})).status,413);
  assert.equal((await call('POST','',Buffer.from('text'))).status,415);
  assert.equal((await call('POST','',mp3(),{'Content-Type':'image/png'})).status,415);
  assert.equal((await call('POST','',mp3(),{'X-Song-Title':'%ff'})).status,400);
  await Promise.all([call('POST','',mp3()),call('POST','',mp3())]);
  assert.equal(items.length,2);
  const path='/'+items[0].id;
  assert.equal((await call('GET',path,undefined,{range:'bytes=7000-'})).status,416);
  const r=await call('GET',path,undefined,{range:'bytes=-11'});
  assert.equal(r.status,206);assert.equal((await r.arrayBuffer()).byteLength,11);
  assert.match(r.headers.get('Cache-Control'),/no-store/);
  assert.equal((await call('PATCH',path,'{"title":"Renamed","enabled":false}')).status,200);
  assert.equal(items[0].title,'Renamed');
  session.preview={};assert.equal((await call()).status,403);session.preview=null;
  device.admin=false;
  assert.equal((await call('GET',path)).status,404);
  assert.equal((await (await call()).json()).songs.length,1);
  for(const method of ['DELETE','PATCH','POST'])assert.equal((await call(method,path)).status,403);
  device.approved=false;assert.equal((await call()).status,403);
  room=true;assert.equal((await call()).status,200);
  allowed=false;assert.equal((await call()).status,403);
  allowed=device.approved=device.admin=true;
  assert.equal((await call('DELETE',path)).status,200);
  assert.equal(data.size,1);assert.equal(items.length,1);
});

test('shuffle exhausts enabled uploads, includes manual plays and avoids cycle-boundary repeats',()=>{
  assert.equal(originals.length,5);
  const bag=shuffleBag(()=>0),list=[{id:'a'},{id:'b'},{id:'c'}];
  assert.equal(bag.draw([]),null);
  assert.equal(bag.draw(list),'a');
  bag.played('c');bag.played('c');bag.played('a');
  assert.equal(bag.draw(list),'b');bag.played('b');
  assert.equal(bag.draw(list),'a');bag.played('a');
  assert.equal(bag.draw([list[0]]),'a');
  assert.equal(bag.draw(list.slice(1)),'b');
  bag.played('b');assert.equal(bag.draw(list.slice(1)),'c');
});

test('room audio metadata needs current online membership, reliable channel and matching epochs',()=>{
  const peers=[{id:'p1',mask:1,online:true},{id:'p2',mask:2,online:true}];
  const s=new Session({device:peers[0],room:{peers,id:'room',epoch:3,leader:'p1'}},{});
  let seen=0;s.music=peer=>{assert.equal(peer.mask,2);seen++;};
  s.id='current';s.phase='playing';
  const send=(overrides={},reliable=true)=>s.receive('p2',Buffer.from(JSON.stringify({
    type:'song',epoch:'current',room:'room',version:3,...overrides})),reliable);
  send();send({version:2});send({room:'other'});send({epoch:'old'});send({},false);
  s.phase='paused';send();s.phase='playing';peers[1].online=false;send();
  assert.equal(seen,1);
});
