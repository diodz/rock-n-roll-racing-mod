// Synthetic portraits keep individual family images, names and voices out of
// the tests. The integration replay uses the developer's private family build.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createMenuScenes,decodePicture,palette,maskResultLabels} from '../web/showroom.js';
import {prepare,atCount} from '../web/family/game.js';
import {original} from '../web/family/rules.js';

function driver(n) {
  const data=Buffer.alloc(2080);
  for(let i=1;i<=15;i++)data.writeUInt16LE(31|(2*i)<<5|(2*(16-i))<<10,2048+i*2);
  for(let y=0;y<64;y++)for(let x=1;x<63;x++){
    const color=(x+2*y+7*n)%15+1;
    const tile=(y>>3)*8+(x>>3);
    for(let bit=0;bit<4;bit++)if(color>>bit&1)
      data[tile*32+2*(y&7)+(bit>>1)*16+(bit&1)]|=128>>(x&7);
  }
  return {name:'TEST '+n,planet:'EARTH',role:0,bonus:[1,16,0,0],
    portrait:data.toString('base64'),hd:Buffer.alloc(8192,18+n).toString('base64'),voice:''};
}

test('mirrored HD portrait preserves foreground text, transparent edges, blank and unrelated frames',()=>{
  const face=Buffer.from(driver(0).portrait,'base64');
  const colors=palette(face.subarray(2048)),tiles=face.subarray(0,2048);
  const drivers=Array(16).fill({tiles,colors});
  const scene=createMenuScenes({drivers},new Uint8Array(0xb000));
  const r={mode:34,planet:6,winner:15,brightness:15,sprites:[24,60,0,0x70]};
  const pixels=new Uint32Array(256*224);
  const image=decodePicture(tiles,null,colors).pixels;
  for(let y=0;y<64;y++)for(let x=0;x<64;x++)
    pixels[(y+60)*256+24+x]=image[y*64+63-x];
  // An overlay covers more than the old matcher allowed.
  pixels.fill(0xff121314,80*256,100*256);
  const {art}=scene(r,pixels);
  assert.equal(art.length,1);
  assert.equal(art[0].flip,true);
  for(let i=0;i<4096;i++)assert.equal(art[0].mask[i],Number(
    i%64>0 && i%64<63 && (i<20*64 || i>=40*64)));
  r.mode=0;
  assert.equal(scene(r,pixels).art.length,1);
  pixels.fill(0xff000000);
  assert.deepEqual(scene(r,pixels).art,[]);
  r.mode=34;
  pixels.fill(0xff131516);
  assert.deepEqual(scene(r,pixels).art,[]);
});

test('podium masks leave tour standings and both prize label layouts visible',()=>{
  for(const family of [false,true]){
    const art=[[-56,8],[8,8],[249,8],[184,80],[8,152],[128,152],[184,152],[249,152]].map(
      ([x,y])=>({x,y,width:64,height:64,mask:new Uint8Array(4096).fill(1)}));
    maskResultLabels(art,true,true,family);
    for(const item of art)for(let i=0;i<4096;i++){
      const x=item.x+i%64,y=item.y+(i>>6);
      const bar=y<15 && x>=0 && x<256;
      const prize=family ? x>=60 && x<196 && y>=210 : x>=64 && x<192 && y>=211;
      assert.equal(item.mask[i],Number(!bar && !prize));
    }
  }
});

for(const nativeReview of [false,true])test('4P custom HD podium, fades and P3 trophy with '+
    (nativeReview?'native':'legacy')+' division review',async t=>{
  const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
  const {default:createFamily}=await import('../.local/family/rnr.js');
  const m=await createFamily({wasmBinary:read('family/rnr.wasm')});
  const drivers=Array.from({length:4},(_,n)=>driver(n));
  // This animation fixture forces specific podium places through the legacy result table.
  const game=prepare(m,read('build/game.rnrlib'),{...original(),drivers},null,nativeReview);
  if(nativeReview){
    // Keep the historical race and moving podium for the same placements.
    m._rnr_independent(0);
    m._rnr_native_menu(0);
    m._rnr_native_shop(0);
    m._rnr_native_results(0);
    assert.ok(m._rnr_native_review(1));
  }
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  let frame;
  globalThis.postMessage=(d,transfer)=>{frame=structuredClone(d,{transfer});game.ack();};
  t.after(()=>{game.dispose();delete globalThis.postMessage;});
  atCount(game,4,false,true);
  game.display(1,true,5);
  const selected=new Set(),versus=new Set(),positions=[new Set(),new Set(),new Set()];
  const levels=new Map();
  let last,age=0,drive=0,podium=0,review=0;
  for(let i=0;i<8000 && game.status.champion===undefined;i++){
    const {mode,turn,phase}=game.status,key=[mode,turn,phase].join('/');
    if(key!==last){last=key;age=0;}
    ++age;
    const pad=[0,0,0,0];
    if(mode===12 && age%100===70)pad[0]=32768;
    if(mode===24 && age===70)pad[turn]=512;
    if([6,10,24].includes(mode)&&age===165)pad[turn]=32768;
    // Only set the finishing order, remaining laps and qualification target.
    // The game advances all of its own menus and settling animations.
    if(game.racing() && ++drive===240){
      ram.set([2,3,0,1],0xefd);ram.fill(0,0xef1,0xef5);
    }
    if(mode===18 && ++podium===300){
      ram.set([2,0,11],0x299);ram[0x336]=0;ram[0x2ab]=3;review=1;
    }
    if(review && ++review%40<2)pad.fill(32768);
    const present=[0,10,18,24,34].includes(mode);
    game.advance(pad,pad,!present,i,!present);
    if(!present || !frame?.scene)continue;
    for(const a of frame.scene.art){
      if(!a.id.startsWith('hero-') || Number(a.id.slice(5))<15)continue;
      const level=Math.round((a.brightness??1)*15);
      if(!levels.has(frame.scene.mode))levels.set(frame.scene.mode,new Set());
      levels.get(frame.scene.mode).add(level);
      if(frame.scene.mode===24)selected.add(a.id);
      if(frame.scene.mode===10)versus.add(a.id);
      if(frame.scene.mode===18 && level===15){
        const row=(a.y-8)/72;
        assert.equal(a.id,['hero-16','hero-15','hero-18'][row]);
        positions[row].add(a.x);
        const cols=Math.min(63,256-a.x)-Math.max(1,-a.x);
        assert.equal(a.mask.reduce((n,v)=>n+v,0),cols*64);
      }
    }
  }
  assert.equal(game.status.champion,16);
  assert.equal(selected.size,4);
  assert.deepEqual(selected,versus);
  const fromRight=[...Array.from({length:30},(_,i)=>249-8*i),8];
  assert.deepEqual([...positions[0]],fromRight);
  assert.deepEqual([...positions[1]],Array.from({length:31},(_,i)=>-56+8*i));
  assert.deepEqual([...positions[2]],fromRight);
  for(const mode of [0,10,18,24,34]){
    const first=mode===18||mode===24?2:1;
    for(let n=first;n<=15;n++)assert(levels.get(mode)?.has(n),'Mode '+mode+' lost brightness '+n);
  }
  assert.equal(!!m._rnr_champion_active(),nativeReview);
  const winner=frame.scene.art[0];
  assert.deepEqual([frame.scene.mode,winner.id,winner.x,winner.y],[34,'hero-16',...(nativeReview?[8,44]:[24,60])]);
  assert(winner.mask.includes(0) && winner.mask.includes(1));
});
