import {test} from 'node:test';
import assert from 'node:assert/strict';
import {effectMaster,effectSheet,markSpecial} from '../web/race-effects.js';
import {dynamiteIcon} from '../web/dynamite.js';

function socket(sheet,x,y,side=16){
  const colors=new Set();
  let details=0;
  for(let j=y*6;j<(y+side)*6;j++)for(let i=x*6;i<(x+side)*6;i++){
    const p=j*sheet.width+i,c=sheet.pixels[p];
    if(!c)continue;
    assert.equal(c>>>24,255);
    colors.add(c);
    if(i%6 && sheet.pixels[p-1] && sheet.pixels[p-1]!==c)details++;
  }
  return {colors:colors.size,details};
}
test('6x masters fit the race banks and keep detail inside logical pixels',()=>{
  const shots=effectMaster('tiles-80'),fire=effectMaster('tiles-82'),weapons=effectMaster('special');
  for(const [id,sheet,height] of [['tiles-80',shots,64],['tiles-82',fire,32],['special',weapons,16]]){
    assert.equal(sheet.width,128*6);
    assert.equal(sheet.height,height*6);
    assert.equal(sheet.pixels.length,sheet.width*sheet.height);
    assert.equal(effectMaster(id),sheet);
  }
  assert.equal(effectMaster('tiles-68'),null);
  assert.equal(effectSheet('tiles-80',1),null);
  for(let i=0;i<23;i++){
    const {colors,details}=socket(shots,i%8*16,Math.floor(i/8)*16);
    assert.ok(colors>=3 && details>4,'Missing standard effect '+i);
  }
  assert.equal(socket(shots,112,32).colors,0);
  assert.ok(shots.pixels.subarray(48*6*shots.width).every(c=>c===0));
  for(let x=0;x<96;x+=32)assert.ok(socket(fire,x,0,32).colors>=7);
  for(let x=96;x<128;x+=16)assert.ok(socket(fire,x,0).colors>=7);
  assert.ok(socket(weapons,0,0).colors>=9);
});

const width=256,height=224,none=65535;
function frame(packed,...sprites){
  const n=width*height;
  const view={width,height,packed,sprites,tiles:new Uint16Array(n).fill(none)};
  if(!packed)view.owners=new Uint8Array(n);
  const map=new Uint16Array(n).fill(none),pixels=new Uint32Array(n);
  return {view,pixels,map,draw:()=>markSpecial(view,pixels,map)};
}
for(const packed of [false,true]){
  const mode=packed?'packed':'full';
  test(mode+' bundle tracks the fuse and ignores terrain, covering cars and other effects',()=>{
    const x=35,y=101;
    const {view,map,pixels,draw}=frame(packed,{tile:250,x,y});
    const visible=[];
    dynamiteIcon.pixels.forEach((c,i)=>{
      if(!c)return;
      const k=(y-1+(i>>4))*width+x+(i&15);
      pixels[k]=c;
      visible.push([k,(112+(i>>4))*128+(i&15)]);
    });
    const [[a],[b],[c],[d]]=visible.splice(0,4);
    view.tiles[a]=42;
    if(packed)view.tiles[b]=65534;
    else view.owners[b]=1;
    map[c]=0x8001;
    pixels[d]=0xffffffff;
    const before=pixels.slice();
    assert.equal(draw(),true);
    for(const [k,addr] of visible)assert.equal(map[k],addr);
    assert.deepEqual([map[a],map[b],map[c],map[d]],[none,none,0x8001,none]);
    assert.equal(map.filter(v=>v!==none).length,visible.length+1);
    assert.deepEqual(pixels,before);
    assert.equal(draw(),false);
  });
  test(mode+' off-camera blast and crossed cables keep the HUD clear',()=>{
    const {map,pixels,draw}=frame(packed,{tile:251,x:-67,y:108},{tile:249,x:62,y:90},{tile:249,x:200,y:90});
    const hud=width*12+90,blast=width*116+7,cable=width*68+226,taut=cable+2;
    pixels[blast]=pixels[taut]=0xff27caff;
    pixels[hud]=pixels[cable]=0xfffff0b2;
    assert.ok(draw());
    assert.equal(map[hud],none);
    for(const n of [blast,cable,taut])assert.ok(map[n]>=112*128 && map[n]<128*128);
    assert.equal(map.filter(v=>v!==none).length,3);
  });
  test(mode+' tracers and sparks stay within their moving sockets',()=>{
    const {view,map,pixels,draw}=frame(packed,{tile:252,x:95,y:80},{tile:253,x:31,y:147});
    const tracer=width*88+103,spark=width*155+39,other=width*124+81;
    pixels[tracer]=pixels[spark]=pixels[other]=0xff29d5ff;
    assert.ok(draw());
    assert.ok(map[tracer]>=112*128 && map[tracer]<128*128);
    assert.equal(map[spark],map[tracer]);
    assert.equal(map[other],none);
    view.sprites=[];
    map.fill(none);
    assert.equal(draw(),false);
    view.sprites=[{tile:192,x:95,y:80}];
    assert.equal(draw(),false);
    assert.ok(map.every(v=>v===none));
  });
  test(mode+' offscreen anchor keeps cable detail aligned to the road',()=>{
    const {view,map,pixels,draw}=frame(packed);
    const n=width*110+93;
    pixels[n]=0xfffff0b2;
    assert.equal(draw(),false);
    view.offscreenHook=true;
    assert.ok(draw());
    const address=map[n];
    map.fill(none);
    pixels[n]=0;
    pixels[n+43]=0xfffff0b2;
    view.left=-43;
    view.sprites=[{tile:249,x:221,y:112}];
    view.offscreenHook=false;
    assert.ok(draw());
    assert.equal(map[n+43],address);
  });
}
