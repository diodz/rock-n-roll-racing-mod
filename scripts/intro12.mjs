// Render every startup tick with and without the native scene controller.
// Keep both pictures in memory so the test never needs exported artwork.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFamilyModule,loadCompatibilityModule} from './fixtures/family-module.mjs';
import {boot} from '../web/family/game.js';

const read=path=>readFileSync(new URL('../.local/'+path,import.meta.url));
const library=read('build/game.rnrlib');
const reference=await loadCompatibilityModule(),native=await loadFamilyModule();
for(const m of [reference,native]){
  boot(m,library);
  assert.ok(m._rnr_independent(1));
  m._rnr_native_flow(+(m===native));
}
const cpu=native._rnr_instructions();
function picture(m,raw=false){
  const p=raw?m._rnr_pixels():m._rnr_menu_pixels(0,0);
  assert.ok(p,m.UTF8ToString(m._rnr_error())||'No startup picture');
  return Buffer.from(m.HEAPU8.buffer,p,256*224*4);
}
function step(m){
  assert.ok(m._rnr_step(0,0),m.UTF8ToString(m._rnr_error())||'Cold start failed');
  m._rnr_read_audio();
}
let visible=0;
for(let tick=1;tick<=1044;tick++){
  step(reference);
  step(native);
  const frame=reference._rnr_frame();
  const expected=picture(reference),actual=picture(native);
  assert.ok(expected.equals(actual),'Startup image mismatch at frame '+frame);
  if([172,410,793,988,1014,1045].includes(frame)){
    const hash=native._rnr_state_hash();
    assert.ok(picture(reference,true).equals(picture(native,true)),'Raw BGRA mismatch at '+frame);
    assert.equal(native._rnr_state_hash(),hash,'Painting changed simulation state');
    assert.ok(actual.some((byte,i)=>(i&3)!==3 && byte!==0),'Blank startup picture at '+frame);
    visible++;
  }
}
assert.equal(visible,6);
assert.equal(native._rnr_frame(),1045);
assert.equal(native._rnr_instructions(),cpu,'Compatibility CPU advanced in the native intro');
assert.ok(reference._rnr_instructions()>cpu,'Missing compatibility reference');
console.log('PASS startup pixel parity from both splashes through the animated title, native BGRA and RGBA');
