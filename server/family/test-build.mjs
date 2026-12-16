// Loopback tests use the same pair for the authenticated route and the
// browser's qualification key. Never swap files in the release directory.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {previewDir,primaryPins,verifiedFile,pins} from './compat.mjs';

const hosted=process.argv.includes('--worker');
const nativeOnly=hosted || process.argv.includes('--native-only');
const paired=hosted || process.argv.includes('--migration');
if(paired && !nativeOnly)throw Error('Use --native-only or --worker with --migration.');
const folder=paired?previewDir:new URL('../../.local/'+(nativeOnly?'native-only':'family')+'/',import.meta.url);
if(paired){
  for(const file of pins.keys())await verifiedFile(file);
  await verifiedFile('rnr.js',new URL('rnr.js',folder),primaryPins);
}
const binary=new URL('rnr.wasm',folder);
const bytes=paired?await verifiedFile('rnr.wasm',binary,primaryPins):await readFile(binary);
if(nativeOnly){
  const {default:create}=await import(new URL('rnr.js',folder));
  const m=await create({wasmBinary:bytes});
  if(m._rnr_native_only?.()!==1)throw Error('Rebuild the native-only target.');
}
export const buildDir=fileURLToPath(folder);
export const build=createHash('sha256').update(bytes).digest('hex');
