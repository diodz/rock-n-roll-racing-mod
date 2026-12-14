import test from 'node:test';
import assert from 'node:assert/strict';
import {drawLabels} from '../web/hd-labels.js';
import {drawPit,drawHDPit} from '../web/pit.js';
import {newCareer,beginRound} from '../scripts/career-reference.mjs';

function surface() {
  return {
    rects:[],text:[],draws:[],depth:0,
    save(){this.depth++;},restore(){this.depth--;},
    setTransform(x,a,b,y,c,d){assert.equal(x,y);assert([2,4,6].includes(x));assert(!(a||b||c||d));},
    translate(){},scale(){},
    createLinearGradient(){return {addColorStop(){}};},
    fill(){},stroke(){},
    fillRect(...args){this.rects.push(args);},
    fillText(...args){this.text.push(args);}
  };
}

test('menu lettering leaves the skull cursor untouched and yields to private label images',()=>{
  const previous=globalThis.Path2D;
  globalThis.Path2D=class {constructor(path){assert.match(path,/^M/);}};
  try {
    const ctx=surface();
    const noPack={entry:()=>false},allPacked={entry:()=>true};
    for(const scale of [2,4,6]) {
      for(const [id,widths] of [['7d',[119,126,107]],['7e',[87,108,113]]]) {
        const art=widths.map((width,i)=>({id:'label-'+id+'-'+i,x:80,y:121+24*i,width,height:15}));
        const scene={art,mode:12};
        ctx.rects=[];
        assert(!drawLabels(ctx,scene,scale,allPacked));
        assert.deepEqual(ctx.rects,[]);
        assert(drawLabels(ctx,scene,scale,noPack));
        assert.deepEqual(ctx.rects,art.map(a=>[a.x,a.y,a.width,a.height]));
      }
      ctx.rects=[];
      assert(drawLabels(ctx,{mode:12,count:{choice:2,locked:true},art:[]},scale,noPack));
      assert.equal(ctx.rects.length,8);
      for(const [x,y,w,h] of ctx.rects) assert(x>=64 && x+w<=224 && y>=96 && y+h<=224);
      assert(!drawLabels(ctx,{mode:12,art:[]},scale,noPack));
      assert.equal(ctx.depth,0);
    }
  } finally {
    if(previous) globalThis.Path2D=previous;
    else delete globalThis.Path2D;
  }
});

test('HD pit menus keep the same characters, prices, controls and player-specific artwork',()=>{
  const c=newCareer();
  const art={hero:(ctx,...a)=>ctx.draws.push(a),car:(ctx,...a)=>ctx.draws.push(a)};
  beginRound(c,4,new Uint8Array(0x20000));
  for(const page of ['hero','cars','garage','parts','ready']) {
    for(const [i,d] of c.drivers.entries()) {
      d.hero=page==='hero'?-1:i+2;
      d.model=page==='hero'||page==='cars'?-1:i+2;
      Object.assign(c.menus[i],{page,choice:0});
    }
    for(const index of [-1,0,1]) for(const local of [false,true]) {
      const ctx=surface();
      drawPit(ctx,art,c,index,local);
      for(const scale of [2,4,6]) {
        const hd=surface();
        drawHDPit(hd,art,c,index,local,scale);
        assert.deepEqual(hd.draws,ctx.draws);
        // Italic titles have one additional drop shadow in the HD layer.
        assert.deepEqual(hd.text.filter((v,i)=>hd.text[i+1]?.[0]!==v[0]),ctx.text);
        assert.equal(hd.depth,0);
      }
    }
  }
});
