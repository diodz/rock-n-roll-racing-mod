import test from 'node:test';
import assert from 'node:assert/strict';
import {drawHud} from '../web/hd-hud.js';
import {drawRaceHud} from '../scripts/race-hud-reference.mjs';

// The overlay uses only integer rectangles at 2x, 4x and 6x. Check their
// footprints against the game's actual icon and map locations.
function surface(width,scale) {
  return {
    canvas:{width:width*scale,height:84*scale}, rects:[], images:[], saved:false,
    clearRect(...rect) {
      assert.deepEqual(rect,[0,0,this.canvas.width,this.canvas.height]);
      this.rects=[];
      this.images=[];
    },
    drawImage(...args){this.images.push(args);},
    save(){this.saved=true;},
    restore(){this.saved=false;},
    scale(x,y){assert.equal(x,scale);assert.equal(y,scale);},
    fillRect(x,y,w,h) {
      assert(this.saved);
      assert([x,y,w,h].every(n=>Number.isInteger(n*scale)));
      assert(x>=0 && y>=0 && x+w<=width && y+h<=84);
      this.rects.push({x,y,w,h,color:this.fillStyle});
    }
  };
}
const opt={mode:'remastered'};
function scene(width,car) {
  const view={width,height:224,car};
  const memory=new Uint8Array(0x20000);
  memory[0xef1+car]=3;
  memory[0xefd+car]=255;
  memory[0xedf+car]=7;
  memory[0xe37+car]=2;
  memory[0xe91+car]=6;
  memory[0xea9+car]=1;
  memory[0xe99+car]=5;
  drawRaceHud(memory,new Uint8Array(0x10000),car,()=>{},()=>{},4,100,100,true,width,view,9);
  return view;
}

test('race HUD preserves minimap and unknown icon pixels at both widths and all three scales',()=>{
  for(const width of [256,342]) for(const scale of [2,4,6]) {
    const ctx=surface(width,scale), view=scene(width,2);
    assert.deepEqual(view.hud.charges,[6,1,3]);
    assert.deepEqual(view.hud.equipment,[0,6,2]);
    view.hud.equipment=[99,255,-1];
    assert(drawHud(ctx,view,scale,opt));
    assert(!ctx.saved);
    assert(ctx.rects.length>0);
    const icons=[88,120,152].map(x=>[x+(width-256)/2,8,16,16]);
    for(const [x,y,w,h] of [[8,8,64,64],...icons]) {
      assert(!ctx.rects.some(r=>r.x<x+w && r.x+r.w>x && r.y<y+h && r.y+r.h>y));
    }
    assert(!drawHud(ctx,view,scale,opt));
    assert(drawHud(ctx,scene(width,1),scale,opt));
    assert(drawHud(ctx,null,scale,opt));
    assert.equal(ctx.rects.length,0);
    assert(!drawHud(ctx,null,scale,opt));
  }
});

test('all eight stock equipment symbols stay visible unless a valid private sheet arrives',()=>{
  for(const width of [256,342]) for(const scale of [2,4,6]) {
    const ctx=surface(width,scale), view=scene(width,1);
    const x=88+(width-256)/2;
    for(let id=0;id<8;id++){
      view.hud.equipment=[id,(id+1)%8,(id+2)%8];
      assert(drawHud(ctx,view,scale,opt));
      for(let i=0;i<3;i++){
        const left=x+i*32;
        assert(!ctx.rects.some(r=>r.x<left+16 && r.x+r.w>left && r.y<24 && r.y+r.h>8));
        assert(ctx.rects.some(r=>r.x===left+16 && r.y===14),'missing HD count panel');
      }
      assert.deepEqual(ctx.images,[]);
    }
    view.hud.equipment=[1,7,2];
    assert(drawHud(ctx,view,scale,opt));
    assert(!drawHud(ctx,view,scale,opt,{width:160,height:16}));
    const size=16*scale,sheet={width:size*16,height:size};
    assert(drawHud(ctx,view,scale,opt,sheet));
    assert.deepEqual(ctx.images,view.hud.equipment.map((id,i)=>
      [sheet,id*size,0,size,size,x+32*i,8,16,16]));
    assert(!drawHud(ctx,view,scale,opt,sheet));
    assert(drawHud(ctx,view,scale,opt));
    assert.deepEqual(ctx.images,[]);
  }
});

for(const [id,name] of [[9,'Dynamite'],[10,'Grappling Hook']])test(name+' keeps its own icon when a replacement sheet covers the two stock items',()=>{
  for(const width of [256,342]) for(const scale of [2,4,6]) for(let i=0;i<3;i++){
    const ctx=surface(width,scale),view=scene(width,1);
    const x=88+(width-256)/2+i*32;
    view.hud.equipment[i]=id;
    view.hud.charges[i]=7;
    assert(drawHud(ctx,view,scale,opt,{width:256*scale,height:16*scale}));
    assert.equal(ctx.images.length,2);
    assert(!ctx.rects.some(r=>r.x<x+16 && r.x+r.w>x && r.y<24 && r.y+r.h>8));
    assert(ctx.rects.some(r=>r.x===x+16 && r.y===14 && r.w===10));
  }
});

test('Vulcan uses the native icon and displays 0–42 rounds without covering adjacent slots',()=>{
  for(const width of [256,342]) for(const scale of [2,4,6]) for(let i=0;i<3;i++){
    const ctx=surface(width,scale),view=scene(width,1),hud=view.hud;
    const x=104+(width-256)/2+i*32,sheet={width:256*scale,height:16*scale};
    hud.equipment[i]=8;
    for(const n of [42,41,10,9,1,0]){
      hud.charges[i]=n;
      assert(drawHud(ctx,view,scale,opt,sheet));
      assert.equal(ctx.images.length,2);
      assert.ok(ctx.rects.some(r=>r.x===x&&r.y===14&&r.w===16));
      const digits=ctx.rects.filter(r=>r.y>=15.5&&r.y<22.5&&r.x>=x&&r.x<x+16);
      assert.ok(digits.length>0 && digits.every(r=>r.x+r.w<=x+16));
      assert.equal(digits.some(r=>r.x+r.w>x+11),n>9);
    }
    hud.charges[i]=43;
    assert(drawHud(ctx,view,scale,opt,sheet));
    assert.deepEqual(ctx.rects,[]);
    hud.equipment[i]=7;hud.charges[i]=10;
    assert(!drawHud(ctx,view,scale,opt,sheet));
  }
});

test('the camera preserves each native notice and shows fresh pickups only on the collecting seat',()=>{
  const ram=new Uint8Array(0x20000), vram=new Uint8Array(0x10000);
  const native=['ATTACK BONUS','OUT OF CHARGES'];
  for(const [car,line] of native.entries()) {
    ram[0x13c2+2*car]=45;
    const offset=0x7800+2*(32*(4+14*car)+11);
    for(let i=0;i<line.length;i++) vram.set([line.charCodeAt(i)-32,0x24],offset+2*i);
  }
  for(const width of [256,342]){
    function render(car,pickup,seats=4) {
      const cells=[];
      drawRaceHud(ram,vram,car,(x,y,cell)=>{
        if(y===32 && x>=88) cells.push([x,y,cell]);
      },()=>{},seats,100,100,true,width,{},6,pickup);
      return cells;
    }
    const expected=(text,pal=0x2000)=>Array.from(text,(c,i)=>[88+(width-256)/2+8*i,32,
      pal+c.charCodeAt(0)-32]).filter(cell=>cell[2]!==pal);
    for(let car=0;car<4;car++) {
      assert.deepEqual(render(car),expected(native[car]||'',0x2400));
      assert.deepEqual(render(car,0x3fa),expected('MONEY POWERUP'));
      assert.deepEqual(render(car,0x3fc),expected('CHARGE POWERUP'));
      assert.deepEqual(render(car,0x3fe),expected('ARMOR POWERUP'));
    }
    assert.deepEqual(render(3,0x3fc,3),[]);
    ram[0x13c2]=0;
    assert.deepEqual(render(0),[]);
    ram[0x13c2]=45;
  }
});

test('race HUD reflects armor, charges and all four places, clears unsupported states',()=>{
  const ctx=surface(256,4), view=scene(256,0), hud=view.hud;
  assert(drawHud(ctx,view,4,opt));
  const initial=ctx.rects;
  hud.charges[1]=0;
  assert(drawHud(ctx,view,4,opt));
  assert.notDeepEqual(ctx.rects,initial);
  hud.hp=3;
  assert(drawHud(ctx,view,4,opt));
  const low=ctx.rects;
  hud.hp=4;
  assert(drawHud(ctx,view,4,opt));
  assert.notDeepEqual(ctx.rects,low);
  hud.laps=0;
  const results=new Set();
  for(let place=0;place<4;place++) {
    hud.place=place;
    assert(drawHud(ctx,view,4,opt));
    results.add(JSON.stringify(ctx.rects));
  }
  assert.equal(results.size,4);
  assert(drawHud(ctx,view,4,{mode:'original'}));
  assert.equal(ctx.rects.length,0);
  hud.charges[0]=255;
  assert(!drawHud(ctx,view,4,opt));
});
