// Disposable device caches. No network or file import API. At most one
// neutral title and two creator-only checkpoints share a non-exportable
// Web Crypto key. Portable careers remain input histories.
import {digest} from './rules.js';
import {LIBRARY_SHA256} from '../library.js';

const encoder = new TextEncoder();
const store = 'local', keyName = 'key', entries = 'recent';
const maxBytes = 1024 * 1024;

async function transaction(mode, run) {
  const db = await new Promise((resolve,reject) => {
    const req = indexedDB.open('rnr-family-resume',1);
    req.onupgradeneeded = () => req.result.createObjectStore(store);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve,reject) => {
      const tx = db.transaction(store,mode);
      let result;
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      run(tx.objectStore(store), value => { result = value; });
    });
  } finally { db.close(); }
}

export async function clearCheckpoints() {
  if (typeof indexedDB !== 'undefined')
    await transaction('readwrite', db => db.clear());
}

function get(name) {
  return transaction('readonly',(db,done) => {
    const req = db.get(name);
    req.onsuccess = () => done(req.result);
  });
}
async function localKey() {
  const found = await get(keyName);
  if (found) return found;
  const key = await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const fresh = {key,id:crypto.randomUUID()};
  return transaction('readwrite',(db,done) => {
    // Another worker may have created the key in the meantime.
    const req = db.get(keyName);
    req.onsuccess = () => {
      if (!req.result) db.put(fresh,keyName);
      done(req.result || fresh);
    };
  });
}
async function identity({build,rulesId,seats,ticks,legacyTicks=0,menuTicks=0,shopTicks=0,resultsTicks=0,reviewTicks=0,calloutTicks=0,legacyOpening=false,legacyFlow=false,hookTicks,hash,log}) {
  const history = await digest(encoder.encode(JSON.stringify(log)));
  const key=['local-v9',build,rulesId,seats,ticks,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hash,history];
  if(hookTicks)key.push(hookTicks);
  return digest(encoder.encode(JSON.stringify(key)));
}
function params(id,iv) {
  return {name:'AES-GCM',iv,additionalData:encoder.encode(id),tagLength:128};
}
// Keep the title independent of career identity, but bind its ciphertext
// to this engine, library and purpose. A new release replaces the one entry.
const titleId = build => 'title-v1:' + LIBRARY_SHA256 + ':' + build;
async function storeEncrypted(id,bytes,write) {
  const local = await localKey();
  if (!local?.key || local.key.extractable) return false;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt(params(id,iv),local.key,bytes);
  return transaction('readwrite',(db,done) => {
    const req = db.get(keyName);
    req.onsuccess = () => {
      // Clearing site data while encryption was pending invalidates the save.
      if (req.result?.id !== local.id) return done(false);
      write(db,done,{id,iv,data});
    };
  });
}
export async function cacheTitle(build,bytes) {
  if (!/^[a-f0-9]{64}$/.test(build) || !(bytes instanceof Uint8Array) ||
      !bytes.length || bytes.length > maxBytes) return false;
  try {
    return await storeEncrypted(titleId(build),bytes,(db,done,entry) => {
      db.put(entry,'title');
      done(true);
    });
  } catch { return false; }
}
export async function readTitle(build) {
  if (!/^[a-f0-9]{64}$/.test(build)) return null;
  try {
    const saved = await get('title');
    const id = titleId(build);
    if (saved?.id !== id || !(saved.iv instanceof Uint8Array) || saved.iv.length !== 12 ||
        !(saved.data instanceof ArrayBuffer) || saved.data.byteLength <= 16 ||
        saved.data.byteLength > maxBytes + 16) return null;
    const local = await get(keyName);
    if (!local?.key || local.key.extractable) return null;
    return new Uint8Array(await crypto.subtle.decrypt(params(id,saved.iv),local.key,saved.data));
  } catch { return null; }
}

export async function cacheCheckpoint(game,slot,meta) {
  if (meta.owner !== true || !meta.ticks || !Number.isInteger(meta.hash)) return false;
  try {
    // Copy before yielding. This ring slot may be reused by the next tick.
    const {core,state} = game.localCopy(slot);
    // V2 is one complete native snapshot. V1's separate JavaScript state
    // is deliberately ignored and recovered by replaying the input log.
    if (state.version !== 2 || !(core instanceof Uint8Array) || core.length !== game.localSize ||
        !core.length || core.length > maxBytes) return false;
    const id = await identity(meta);
    // Only the encrypted local cache carries the grid number and winner.
    // The game snapshot and portable controller history are unchanged.
    let payload=core;
    if(meta.music instanceof Uint32Array && meta.music.length===2){
      payload=new Uint8Array(core.length+8);
      payload.set(core);payload.set(new Uint8Array(meta.music.buffer,meta.music.byteOffset,8),core.length);
    }
    return await storeEncrypted(id,payload,(db,done,saved) => {
      const list = db.get(entries);
      list.onsuccess = () => {
        const recent = Array.isArray(list.result) ? list.result : [];
        const previous = recent.find(entry => entry?.id && entry.id !== id);
        db.put([saved,previous].filter(Boolean),entries);
        done(true);
      };
    });
  } catch { return false; } // Quota, disabled storage, unsupported key persistence.
}

// A false result always requires the caller to return to a known checkpoint
// and replay the validated log. Do not continue from a rejected candidate.
export async function restoreCheckpoint(game,meta,current) {
  if (meta.owner !== true || !meta.ticks || !Number.isInteger(meta.hash)) return false;
  try {
    const recent = await get(entries);
    if (!Array.isArray(recent) || !recent.length || recent.length > 2) return false;
    const id = await identity(meta);
    const saved = recent.find(entry => entry?.id === id);
    const size = game.localSize;
    if (!(saved?.data instanceof ArrayBuffer) || !(saved.iv instanceof Uint8Array) ||
        saved.iv.length !== 12 || size < 1 || size > maxBytes ||
        ![size+16,size+24].includes(saved.data.byteLength))
      return false;
    const local = await get(keyName);
    if (!local?.key || local.key.extractable) return false;
    const plain = await crypto.subtle.decrypt(params(id,saved.iv),local.key,saved.data);
    if (!current()) return false;
    game.localRestore(new Uint8Array(plain,0,size),{version:2});
    if(plain.byteLength===size+8)game.module?._rnr_music_restore?.(...new Uint32Array(plain.slice(size)));
    return game.status.seats === meta.seats && game.hash() === meta.hash;
  } catch { return false; }
}
