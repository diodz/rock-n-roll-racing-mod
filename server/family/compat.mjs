// Keep each release pair independent of the working build directories.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {flowBuild,flowLoader,nativeBuild,nativeLoader,previousBuild,previousLoader,firstBuild,firstLoader,awardsBuild,awardsLoader,skidBuild,skidLoader} from '../../web/family/engine-pins.js';

export const compatDir=new URL('../../.local/native-only/compat/',import.meta.url);
export const previewDir=new URL('../preview/',compatDir);
export const firstDir=new URL('../first/',compatDir);
export const previousDir=new URL('../previous/',compatDir);
export const awardsDir=new URL('../awards/',compatDir);
export const skidDir=new URL('../skid/',compatDir);
export const skidPins=new Map([['rnr.wasm',skidBuild],['rnr.js',skidLoader]]);
export const awardsPins=new Map([['rnr.wasm',awardsBuild],['rnr.js',awardsLoader]]);
export const firstPins=new Map([['rnr.wasm',firstBuild],['rnr.js',firstLoader]]);
export const previousPins=new Map([['rnr.wasm',previousBuild],['rnr.js',previousLoader]]);
export const primaryPins=new Map([
  ['rnr.wasm',nativeBuild],
  ['rnr.js',nativeLoader]
]);
export const pins=new Map([
  ['rnr.wasm',flowBuild],
  ['rnr.js',flowLoader]
]);

export async function verifiedFile(name,source=new URL(name,compatDir),expected=pins){
  const bytes=await readFile(source);
  if(createHash('sha256').update(bytes).digest('hex')!==expected.get(name))
    throw Error('Unexpected '+(expected===pins?'compatibility':'preview')+' engine file '+name+'. Use the verified Family pair.');
  return bytes;
}
