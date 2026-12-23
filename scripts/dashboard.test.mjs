import test from 'node:test';
import assert from 'node:assert/strict';
import {drawHud} from '../web/hd-hud.js';

// Simulate the native signal panels in rnr_hud.c. A rollback can change the
// countdown or notice without changing any of the usual dashboard counters.
function scene(width,scale) {
  const pixels=new Uint32Array(width*224);
  const hud={player:0,seats:4,laps:3,hp:6,maxHp:6,equipment:[8,9,10],charges:[42,1,0]};
  const view={width,height:224,car:0,hud};
  const ctx={
    canvas:{width:width*scale,height:84*scale},
    clearRect(){this.rects=[];},
    save(){},restore(){},scale(){},
    fillRect(x,y,w,h){
      assert([x,y,w,h].every(n=>Number.isInteger(n*scale)));
      assert(w>0 && h>0 && x>=0 && y>=0 && x+w<=width && y+h<=84);
      this.rects.push({x,y,w,h,color:this.fillStyle});
    }
  };
  function rect(x,y,w,h,c){
    for(let i=y;i<y+h;i++)pixels.fill(c,i*width+x,i*width+x+w);
  }
  function panel(y,w,h,accent){
    pixels.fill(0);
    const x=(width-w)/2;
    rect(x,y,w,h,0xff737373);
    rect(x+1,y+1,w-2,h-2,0xff313131);
    rect(x+2,y+2,w-4,1,accent);
    return x;
  }
  function start(lit){
    const x=panel(47,104,20,lit?0xff00efff:0xff00ff00);
    for(let i=0;i<3;i++)rect(x+7+i*12,53,8,8,!lit?0xff00ff00:i<lit?0xff0000ff:0xff525252);
  }
  const draw=(frame=pixels.buffer)=>drawHud(ctx,view,scale,{mode:'remastered'},null,frame);
  const row=(y,end)=>ctx.rects.filter(r=>r.y>=y && r.y<end && r.x>=74);
  return {pixels,view,hud,ctx,draw,row,start,panel};
}

for(const width of [256,342])for(const scale of [2,4,6]){
  test(`race signals and rewind at ${width} × ${scale}`,()=>{
    const {pixels,draw,row,start,panel}=scene(width,scale);
    const lamps=new Set();
    for(const n of [1,2,3,0,2]){
      start(n);
      assert(draw());
      assert(!draw(pixels));
      const msg=row(46,70);
      assert(msg.length);
      lamps.add(JSON.stringify(msg));
    }
    assert.equal(lamps.size,4);
    pixels[49*width+width/2-50]=0; // Unknown start panel, keep the native layer.
    assert(draw());
    assert.equal(row(46,70).length,0);
    for(const [name,color] of [['WRONG WAY',0xff0000ff],['RETIRED',0xff00efff],['RACE FINISHED',0xff00ff00]]){
      panel(48,name.length*8+12,17,color);
      assert(draw());
      assert(row(46,70).length);
      assert(!draw());
      pixels.fill(0);
      assert(draw());
      assert.equal(row(46,70).length,0);
    }
  });
}

test('pickups expire by seat and rank follows the driver without covering the live map',()=>{
  const {view,hud,ctx,draw,row}=scene(342,6);
  view.car=hud.player=3;
  const notices=new Set(),places=new Set();
  for(const id of [0x3fa,0x3fc,0x3fe]){
    hud.pickup=id;
    assert(draw());
    assert(!draw());
    assert(row(29,43).length);
    notices.add(JSON.stringify(row(29,43)));
  }
  assert.equal(notices.size,3);
  hud.seats=3;
  assert(draw());
  assert.equal(row(29,43).length,0);
  hud.seats=4;
  delete hud.pickup;
  for(hud.rank=0;hud.rank<4;hud.rank++){
    assert(draw());
    assert.equal(row(29,43).length,0);
    assert(!ctx.rects.some(r=>r.x<72 && r.x+r.w>8 && r.y<72 && r.y+r.h>8));
    places.add(JSON.stringify(ctx.rects.filter(r=>r.x>27 && r.y>=74)));
  }
  assert.equal(places.size,4);
  hud.grid=true;
  assert(draw());
  assert(!ctx.rects.some(r=>r.x>27 && r.y>=74));
});
