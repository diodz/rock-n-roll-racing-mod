// Read-only smoke test. No device approval, cookies, game files or room needed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {shell,builds,libraryKey,teamKey} from '../family/assets.mjs';
import {flowBuild,nativeBuild,firstBuild,previousBuild,awardsBuild,skidBuild} from '../../web/family/engine-pins.js';
import {preflight} from './family-preflight.mjs';

const site=new URL(process.argv[2]);
assert.ok(site.protocol==='https:' && site.href===site.origin+'/', 'Pass the HTTPS site origin only.');
const release=await preflight();
async function check(key,expected,local) {
  const response=await fetch(new URL(key,site),{
    redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)
  });
  try {
    assert.equal(response.status,expected,key);
    assert.match(response.headers.get('cache-control')??'',/no-store/,key);
    if(local) {
      const bytes=await readFile(new URL('../../.local/family-public/'+local,import.meta.url));
      assert.ok(bytes.equals(Buffer.from(await response.arrayBuffer())),'Stale public asset '+key);
    }
  } finally {
    if(!response.bodyUsed)await response.body?.cancel();
  }
}
await check('/',200,'family/index.html');
const queue=shell.slice();
await Promise.all(Array.from({length:5},async()=>{
  while(queue.length){
    const key=queue.shift();
    await check(key,200,key);
  }
}));
console.log('Verified root and',release.files,'public files',release.shell);
const restricted=['family/music','family/music/unknown','family/ice','family/rooms',...builds.flatMap(file=>[
  'family/build/'+file,'family/build/compat/'+file,'family/build/first/'+file,'family/build/previous/'+file,
  'family/build/awards/'+file,'family/build/skid/'+file
])];
if(process.argv.includes('--auto-game'))restricted.push('family/game');
else await check('family/game',404);
const hidden=['local/engine','.local/rom/',teamKey,'game/usa-v1.sfc',libraryKey,'family/team','family/build/'+teamKey,
  ...builds.flatMap(file=>['build/'+file,...[nativeBuild,flowBuild,firstBuild,previousBuild,awardsBuild,skidBuild].map(id=>'engines/'+id+'/'+file)])];
for(const key of restricted)await check(key,403);
for(const key of hidden)await check(key,404);
console.log('Verified',restricted.length,'restricted routes and',hidden.length,'unpublished paths');
