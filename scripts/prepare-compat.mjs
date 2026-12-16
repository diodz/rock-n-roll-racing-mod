// Pin a previously verified Family release for historical career recovery.
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compatDir,previewDir,pins,primaryPins,verifiedFile} from '../server/family/compat.mjs';

const source=process.argv[2] ?? fileURLToPath(new URL('../.local/family/',import.meta.url));
const primary=process.argv[3] ?? fileURLToPath(new URL('../.local/native-only/',import.meta.url));
const files=[];
for(const name of pins.keys()){
  const bytes=await verifiedFile(name,join(source,name)).catch(e=>{
    if(e.code!=='ENOENT')throw e;
    return verifiedFile(name,join(source,'verified-'+name));
  });
  files.push([new URL(name,compatDir),bytes]);
  files.push([new URL(name,previewDir),await verifiedFile(name,join(primary,name),primaryPins)]);
}
// Validate both pairs before replacing any file.
await mkdir(compatDir,{recursive:true});
await mkdir(previewDir,{recursive:true});
for(const [file,bytes] of files)await writeFile(file,bytes);
console.log('Verified Family engines in .local/native-only/preview/ and .local/native-only/compat/');
