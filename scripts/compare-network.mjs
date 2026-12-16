import {readFile,stat} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

import {compare,requireValue} from '../web/family/compare-network.js';

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    requireValue(process.argv.length===4,'Use node scripts/compare-network.mjs direct.json relay.json');
    const reports=[];
    for(const file of process.argv.slice(2)){
      const metadata=await stat(file).catch(()=>null);
      requireValue(metadata?.isFile() && metadata.size<1024*1024,'Expected a local report below 1 MiB.');
      try{reports.push(JSON.parse(await readFile(file,'utf8')));}catch{throw Error('Could not read report JSON.');}
    }
    console.log(JSON.stringify(compare(...reports),null,2));
  }catch(e){console.error(e.message);process.exitCode=1;}
}
