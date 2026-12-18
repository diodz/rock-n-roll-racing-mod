// Copy only the independently pinned Family artifacts into the local server.
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {compatDir,previewDir,previousDir,firstDir,pins,primaryPins,previousPins,firstPins,awardsDir,awardsPins,skidDir,skidPins,verifiedFile} from '../server/family/compat.mjs';

const files=[];
for(const [index,dir,expected] of [
  [2,compatDir,pins],[3,previewDir,primaryPins],[4,previousDir,previousPins],[5,firstDir,firstPins],
  [6,awardsDir,awardsPins],[7,skidDir,skidPins]
]){
  const source=process.argv[index]??fileURLToPath(dir===previewDir?new URL('../.local/family/',import.meta.url):dir);
  for(const name of expected.keys()){
    const bytes=await verifiedFile(name,join(source,name),expected).catch(e=>{
      if(e.code!=='ENOENT')throw e;
      return verifiedFile(name,join(source,'verified-'+name),expected);
    });
    files.push([dir,new URL(name,dir),bytes]);
  }
}
// Do not overwrite a working engine when a source pair fails verification.
for(const [dir,file,bytes] of files){
  await mkdir(dir,{recursive:true});
  await writeFile(file,bytes);
}
console.log('Verified the current Family build and historical career engines.');
