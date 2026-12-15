// Loopback only. Share the exact staged website and private local bucket across browser checks.
import {createRequire} from 'node:module';
import {readFile,readdir} from 'node:fs/promises';
import {relative,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {familyModules} from './family-modules.mjs';
import assert from 'node:assert/strict';
import {builds,shell,asset,teamKey,portraitKey} from '../family/assets.mjs';
import {digest,secret} from '../family/credentials.mjs';
const require = createRequire(import.meta.url);
const {Miniflare,convertV4MiniflareOptions} = require('miniflare');
export async function familyEmulator(token=secret(),bindings={},{game,team,portraits}={}){
  const directory = new URL('../../.local/family-public/',import.meta.url);
  const files = await readdir(directory,{recursive:true,withFileTypes:true});
  const root = fileURLToPath(directory);
  const actual = files.filter(f => f.isFile()).map(f =>
    relative(root,join(f.parentPath,f.name)).replaceAll('\\','/'));
  assert.deepEqual(actual.sort(),[...shell].sort());
  const emulator = new Miniflare(convertV4MiniflareOptions({
    cf:false, host:'127.0.0.1', ...familyModules(),
    compatibilityDate:'2026-10-01',
    durableObjects:{FAMILY:{className:'Family',useSQLite:true}},
    bindings:{...bindings,FAMILY_ADMIN_HASH:await digest(token)},
    serviceBindings:{ASSETS:async request=>{
      const file = new URL(request.url).pathname.slice(1);
      if (!shell.includes(file)) return new Response(null,{status:404});
      return new Response(await readFile(new URL(file,directory)));
    }},
    r2Buckets:['FAMILY_BUILD']
  }));
  const bucket = await emulator.getR2Bucket('FAMILY_BUILD');
  if(game)await bucket.put(asset('/family/game',bindings).file,game);
  if(team)await bucket.put(teamKey,team);
  for (const [digest,bytes] of portraits || []) {
    const key=portraitKey(digest);
    assert.ok(key);
    await bucket.put(key,bytes);
  }
  const prefix=bindings.FAMILY_ENGINE_SHA256?'engines/'+bindings.FAMILY_ENGINE_SHA256+'/':'';
  for (const file of builds) await bucket.put(prefix+file,await readFile(new URL('../../.local/family/'+file,import.meta.url)));
  const site = (await emulator.ready).origin;
  return {site,token,emulator};
}
