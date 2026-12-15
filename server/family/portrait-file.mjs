import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {maxPortraitBytes, validPortrait} from './assets.mjs';

// Both Node servers use the same private directory. Do not follow a
// symbolic link or read an oversized file, even with a valid digest.
export async function readPortrait(root, key) {
  const path=resolve(root,key);
  try {
    const info=await fs.lstat(path);
    if (!info.isFile() || !info.size || info.size>maxPortraitBytes || await fs.realpath(path)!==path)
      return {status:422};
    const bytes=await fs.readFile(path);
    if (bytes.length!==info.size || !validPortrait(bytes)) return {status:422};
    return {status:200,bytes};
  } catch (error) {
    return {status:error.code==='ENOENT'?204:503};
  }
}
