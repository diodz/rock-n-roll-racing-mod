import {copyFile, mkdir, mkdtemp, rename, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {shell, sourceFile} from '../family/assets.mjs';

// Public shell only. Build artifacts belong in the authenticated private R2 binding.
const directory = fileURLToPath(new URL('../../.local/family-public', import.meta.url));
await mkdir(dirname(directory), {recursive:true});
const stage = await mkdtemp(directory + '-');
try {
  for (const path of shell) {
    const target = join(stage, path);
    await mkdir(dirname(target), {recursive:true});
    await copyFile(new URL('../../' + sourceFile(path), import.meta.url), target);
  }
  await rm(directory, {recursive:true, force:true});
  await rename(stage, directory);
  console.log('Staged', shell.length, 'public family files without a private build.');
} catch (e) {
  await rm(stage, {recursive:true, force:true});
  throw e;
}
