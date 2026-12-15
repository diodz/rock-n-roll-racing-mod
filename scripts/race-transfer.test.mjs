// Run with node --test scripts/race-transfer.test.mjs after building both
// browser targets. Compare transfers from the same private race and tick.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import createRacer from '../.local/family/rnr.js';
import {createRaceViews} from '../web/race-views.js';
import {gridInput} from '../web/family/benchmark.js';
import {prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const bytes=buffers=>buffers.reduce((sum,b)=>sum+b.byteLength,0);

test('packed Family map retains every visible tile, flip, owner, camera pixel and light',async t=>{
  const m=await createRacer({wasmBinary:read('family/rnr.wasm')});
  const game=prepare(m,read('build/game.rnrlib'),original());
  t.after(()=>game.dispose());
  for(let f=1045;f<=5100;f++){
    const [a,b,c,d]=gridInput(f);
    assert.ok(m._rnr_drivers(4,c,d));
    assert.ok(m._rnr_step_replay(a,b));
    assert.ok(m._rnr_read_audio());
  }
  assert.equal(m._rnr_render_count(),4);
  const hash=game.hash(),local=createRaceViews(m);
  let message,after;
  globalThis.postMessage=(frame,transfer)=>{
    after=bytes(transfer);
    message=structuredClone(frame,{transfer});
    game.ack();
  };
  t.after(()=>{delete globalThis.postMessage;});
  for(const [mask,hd,light] of [[1,true,5],[10,true,27],[15,true,0],[4,false,0]]){
    // Begin both draws with identical camera and particle history.
    m._rnr_camera_reset();
    const extras=[],full=local.render(mask,{wide:true,hd,light},extras);
    const transfer=[...full.cameras,...extras],before=bytes(transfer);
    const baseline=structuredClone(full,{transfer});
    m._rnr_camera_reset();
    game.display(mask,hd,light);
    game.show();
    assert.equal(game.hash(),hash);
    assert.deepEqual(message.cameras,baseline.cameras);
    assert.equal(message.views.length,baseline.views.length);
    let saved=0;
    for(const [i,view] of message.views.entries()){
      if(!hd){assert.deepEqual(view,baseline.views[i]);continue;}
      const {effects,tiles,owners,visible,...expected}=baseline.views[i];
      const {packed,tiles:words,...metadata}=view;
      assert.deepEqual(metadata,expected);
      assert.equal(packed,true);
      assert.equal(words.length,view.width*view.height);
      for(let k=0;k<words.length;k++){
        assert.equal(words[k],tiles[k]===65535 ? 65535-owners[k] : tiles[k]&0xc3ff);
      }
      saved+=effects.byteLength+owners.byteLength+visible.byteLength;
      if(light){
        assert.equal(view.tiles.buffer,view.light.buffer);
        assert.equal(view.light[3],light);
        assert.ok(view.light.length>4);
        assert.equal((view.light.length-4)%6,0);
      }else assert.equal(view.light,undefined);
    }
    assert.equal(before-after,saved);
    t.diagnostic(`mask ${mask}, HD ${hd}, flags ${light}: ${before} → ${after} bytes (${saved} saved)`);
  }
});
