// Prepare the first interactive title frame with the embedded engine. The
// snapshot is private, disposable and independent of the player's save.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
const recovery=process.argv.includes('--recovery');
const folder=recovery?'':'native/';
const {default:createRacer}=await import('../web/build/'+folder+'rnr.js');
const wasm=await readFile(new URL('../.local/build/'+folder+'rnr.wasm',import.meta.url));
const m=await createRacer({wasmBinary:wasm});
if(Boolean(m._rnr_native_only?.())===recovery) throw Error('Wrong private engine for the title cache.');
function check(ok) {
  if(!ok) throw Error(m.UTF8ToString(m._rnr_error()) || 'Could not prepare the title screen.');
}
check(m._rnr_boot());
check(m._rnr_independent(1));
check(m._rnr_native_flow(1));
for(let i=0;i<1044;i++) {
  check(m._rnr_step(0,0));
  m._rnr_read_audio();
}
check(m._rnr_frame()===1045);
check(m._rnr_save());
const title=m.FS.readFile('/race.scsnap');
const digest=createHash('sha256').update(wasm).update(title).digest('hex');
const dir=new URL('../.cache/',import.meta.url);
await mkdir(dir,{recursive:true});
const prefix=recovery?'title':'native-title';
await writeFile(new URL(prefix+'.scsnap',dir),title,{mode:0o600});
await writeFile(new URL(prefix+'.sha256',dir),digest);
console.log('Prepared the local title screen.');
