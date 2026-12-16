import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {compatDir,pins,previousDir,previousPins,verifiedFile} from '../../server/family/compat.mjs';

// Only a test that deliberately executes historical code needs this.
export async function loadCompatibilityModule(previous=false){
  const [dir,pair]=previous?[previousDir,previousPins]:[compatDir,pins];
  const loader=new URL('rnr.js',dir);
  await verifiedFile('rnr.js',loader,pair);
  const wasmBinary=await verifiedFile('rnr.wasm',new URL('rnr.wasm',dir),pair);
  const m=await (await import(loader)).default({wasmBinary});
  assert.equal(!!m._rnr_native_only?.(),previous);
  return m;
}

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
