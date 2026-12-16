import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// Workers must receive the selection explicitly. Keep both files together
// and check the compiled mode on every instance, including the audio mirror.
export async function loadFamilyModule(nativeOnly=process.argv.includes('--native-only'),override){
  assert.ok(!nativeOnly || !override,'Cannot override the native-only module');
  const build=nativeOnly?'native-only':'family';
  const loader=override??new URL('../../.local/'+build+'/rnr.js',import.meta.url);
  const {default:create}=await import(loader);
  const m=await create({wasmBinary:readFileSync(new URL('rnr.wasm',loader))});
  if(nativeOnly)assert.equal(m._rnr_native_only?.(),1,'Expected a native-only build');
  return m;
}
