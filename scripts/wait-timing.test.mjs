import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';

// No private data needed. A change to the generated instruction set must
// invalidate a native span if its operands, widths or timing no longer match.
const plans=readFileSync(new URL('../game/generated/current/v10_2/timing/js_v10_2_timing.c',import.meta.url),'utf8');
const instructions=new Map();
for(const [,row] of plans.matchAll(/^\s*\{(0x[^{}]+),\{/gm)){
  const [key,address,operand,,opcode,,,,,,min,max,fetch,pointer,reads,writes,dummy,
    pops,pushes,vector,idles,,executable]=row.split(',').map(v=>Number(v.replace(/u$/,'')));
  if((address>>>16)!==0x80)continue;
  const accesses=fetch+pointer+reads+writes+dummy+pops+pushes+vector;
  instructions.set(key,{opcode,operand,min,max,accesses,idles,executable});
}

test('native race queue spans have exactly the expected accesses, idles and branch clocks',()=>{
  function span(clocks,rows,taken=0){
    let total=0;
    // Width 3 denotes short accumulator and indices, 0 denotes both long.
    for(const [pc,width,opcode,operand=0] of rows){
      const at=pc.toString(16);
      const op=instructions.get(((0x800000+pc)<<3)|width);
      assert.ok(op,'missing instruction at '+at);
      assert.deepEqual([op.executable,op.opcode,op.operand],[1,opcode,operand],at);
      assert.equal(op.min,op.accesses+op.idles,at);
      assert.equal(op.max-op.min,opcode===0xf0||opcode===0xd0?1:0,at);
      total+=op.accesses*8+op.idles*6;
    }
    assert.equal(total+6*taken,clocks);
  }
  span(110,[[0xbd06,3,0xad,0x355],[0xbd09,3,0xc9,2],[0xbd0b,3,0xf0,5],[0xbd0d,3,0x20,0xf9f6]]);
  span(126,[[0xf9f6,3,0x08],[0xf9f7,3,0xc2,0x30],[0xf9f9,0,0xda],[0xf9fa,0,0x5a],[0xf9fb,0,0xe2,0x30]]);
  const busy=[[0xfa00,3,0xcd,0x1a60],[0xfa03,3,0xd0,0x2c]];
  span(54,busy,1);
  span(154,[...busy,[0xfa05,3,0xeb],[0xfa06,3,0xad,0x1a5c],[0xfa09,3,0xcd,0x1a5e],[0xfa0c,3,0xf0,0x23]],1);
  span(136,[[0xfa31,3,0xc2,0x30],[0xfa33,0,0x7a],[0xfa34,0,0xfa],[0xfa35,0,0x28],[0xfa36,3,0x38]]);
});
