// Loopback tests use the same pair for the authenticated route and the
// browser's qualification key. Never swap files in the release directory.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {previewDir,primaryPins,verifiedFile,compatDir,pins,firstDir,firstPins,previousDir,previousPins,awardsDir,awardsPins,skidDir,skidPins} from './compat.mjs';

const hosted=process.argv.includes('--worker');
const compat=process.argv.includes('--compat-only');
const experimental=process.argv.includes('--native-only');
const migration=process.argv.some(a=>a==='--migration' || a.startsWith('--migration='));
if(compat && (hosted || experimental || migration))throw Error('Use --compat-only for standalone local checks.');
const paired=!compat && (hosted || migration || !experimental);
const folder=paired?previewDir:compat?compatDir:new URL('../../.local/native-only/',import.meta.url);
if(paired)for(const [dir,expected] of [[compatDir,pins],[firstDir,firstPins],[previousDir,previousPins],[awardsDir,awardsPins],[skidDir,skidPins]])
  for(const file of expected.keys())await verifiedFile(file,new URL(file,dir),expected);
const expected=paired?primaryPins:compat?pins:null;
if(expected)await verifiedFile('rnr.js',new URL('rnr.js',folder),expected);
const binary=new URL('rnr.wasm',folder);
const bytes=expected?await verifiedFile('rnr.wasm',binary,expected):await readFile(binary);
const {default:create}=await import(new URL('rnr.js',folder));
const m=await create({wasmBinary:bytes});
if((m._rnr_native_only?.()===1)===compat)throw Error('Unexpected Family test engine.');
export const buildDir=fileURLToPath(folder);
export const build=createHash('sha256').update(bytes).digest('hex');
