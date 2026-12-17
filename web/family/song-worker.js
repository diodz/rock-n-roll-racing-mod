// This worker never runs a race. It streams a selected bank from the
// device's verified game library through a private instance of the score.
import createRacer from './build/rnr.js';
import {boot} from './game.js';
import {digest} from './rules.js';
import {nativeBuild} from './engine-pins.js';

async function open(library){
  const response=await fetch('./build/rnr.wasm',{cache:'no-store'});
  const wasmBinary=new Uint8Array(await response.arrayBuffer());
  if(!response.ok || await digest(wasmBinary)!==nativeBuild)throw Error('Engine unavailable');
  const m=await createRacer({wasmBinary});
  boot(m,library);
  return m;
}
let engine,bank,position;
self.onmessage=async({data})=>{
  try{
    if(data.library)engine=open(data.library);
    const m=await engine;
    if(data.bank){bank=data.bank;position=0;}
    for(let i=0;i<data.count;i++){
      const p=m._rnr_song_chunk(position?0:bank);
      if(!p)throw Error('Cannot play score');
      const pcm=new Int16Array(m.HEAPU8.buffer,p,64080).slice();
      postMessage({pcm,position:position++},[pcm.buffer]);
    }
  }catch{postMessage({error:true});}
};
