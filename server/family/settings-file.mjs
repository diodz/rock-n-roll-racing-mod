// The laptop game and the loopback Family lobby can run in separate
// processes. Both use this one private store, outside the web root.
import {constants} from 'node:fs';
import {lstat,mkdir,open,realpath,rename,unlink} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {maxTeamBytes,teamKey} from './assets.mjs';
import {maxSharedBytes,readShared,saveShared,sharedKey,SharedError} from './shared-settings.mjs';

const invalid=()=>new SharedError(422,'Invalid local Family settings.');
async function readPrivate(file,limit) {
  try {
    if (!(await lstat(file)).isFile() || await realpath(file)!==file) throw invalid();
    const handle=await open(file,constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      // Size and contents must belong to the same version during a rename.
      const info=await handle.stat();
      if (!info.isFile() || !info.size || info.size>limit) throw invalid();
      const bytes=Buffer.alloc(info.size+1);
      if ((await handle.read(bytes)).bytesRead!==info.size) throw invalid();
      return bytes.subarray(0,info.size);
    } finally { await handle.close(); }
  } catch (e) {
    if (e.code==='ENOENT') return null;
    throw e;
  }
}

async function directory(path) {
  try { await mkdir(path,{mode:0o700}); }
  catch (e) { if (e.code!=='EEXIST') throw e; }
  if (!(await lstat(path)).isDirectory() || await realpath(path)!==path) throw invalid();
}

// The staging file is also the exclusive writer lock. A competing writer
// must re-read the revision after the first writer's atomic rename.
async function acquire(stage,check) {
  for (let n=0;n<20;n++) {
    check();
    try { return await open(stage,'wx',0o600); }
    catch (e) {
      if (e.code!=='EEXIST') throw e;
      await wait(25);
    }
  }
  throw new SharedError(503,'Family settings are busy. Try again.');
}

async function owns(stage,identity) {
  const entry=await lstat(stage,{bigint:true});
  return entry.isFile() && entry.ino===identity.ino && entry.dev===identity.dev && await realpath(stage)===stage;
}

export function settingsFile(buildDir) {
  const file=resolve(buildDir,sharedKey),stage=file+'.tmp';
  const readTeam=()=>readPrivate(resolve(buildDir,teamKey),maxTeamBytes);
  async function readDocument() {
    const bytes=await readPrivate(file,maxSharedBytes);
    if (bytes===null) return null;
    try { return new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
    catch { throw invalid(); }
  }
  async function read(check=()=>{}) {
    check();
    const result=await readShared({readDocument,readTeam});
    check();
    return result;
  }
  async function save(request,check=()=>{}) {
    let handle,identity;
    try {
      check();
      await directory(resolve(buildDir));
      await directory(dirname(file));
      handle=await acquire(stage,check);
      identity=await handle.stat({bigint:true});
      const writeDocument=async text=>{
        await handle.writeFile(text);
        await handle.sync();
        await handle.close();
        if (!await owns(stage,identity)) throw invalid();
        check();
        await rename(stage,file);
        handle=null;
      };
      return await saveShared({readDocument,readTeam,writeDocument},request,check);
    } catch(e) {
      if (e instanceof SharedError) throw e;
      throw new SharedError(503,'Could not save Family settings. Try again.');
    } finally {
      if (handle) {
        await handle.close().catch(()=>{});
        if (identity && await owns(stage,identity).catch(()=>false)) await unlink(stage).catch(()=>{});
      }
    }
  }
  return {readTeam,read,save};
}
