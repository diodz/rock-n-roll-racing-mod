// Disposable creator-only accelerators. No network or file import API.
// The portable save remains an input history. At most two local revisions
// are authenticated with a per-browser, non-exportable Web Crypto key.
import {digest} from './rules.js';

const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8',{fatal:true});
const store = 'local', keyName = 'key', entries = 'recent', maxJson = 32768;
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
async function identity({build,rulesId,seats,ticks,hash,log}) {
  const history = await digest(encoder.encode(JSON.stringify(log)));
  return digest(encoder.encode(JSON.stringify(['local-v1',build,rulesId,seats,ticks,hash,history])));
}
function params(id,iv) {
  return {name:'AES-GCM',iv,additionalData:encoder.encode(id),tagLength:128};
}
export async function cacheCheckpoint(game,slot,meta) {
  if (meta.owner !== true || !meta.ticks || !Number.isInteger(meta.hash)) return false;
  try {
    // Copy before yielding. This ring slot may be reused by the next tick.
    const {core,state} = game.localCopy(slot);
    const json = encoder.encode(JSON.stringify(state));
    if (json.length > maxJson || core.length > maxBytes) return false;
    const bytes = new Uint8Array(core.length + json.length);
    bytes.set(core);
    bytes.set(json,core.length);
    const [local,id] = await Promise.all([localKey(),identity(meta)]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = await crypto.subtle.encrypt(params(id,iv),local.key,bytes);
    return await transaction('readwrite',(db,done) => {
      const req = db.get(keyName);
      req.onsuccess = () => {
        // Clearing site data while encryption was pending invalidates the save.
        if (req.result?.id !== local.id) return done(false);
        const list = db.get(entries);
        list.onsuccess = () => {
          const recent = Array.isArray(list.result) ? list.result : [];
          const previous = recent.find(entry => entry?.id && entry.id !== id);
          db.put([{id,iv,data},previous].filter(Boolean),entries);
          done(true);
        };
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
        saved.data.byteLength <= size + 16 || saved.data.byteLength > size + maxJson + 16)
      return false;
    const local = await get(keyName);
    if (!local?.key || local.key.extractable) return false;
    const plain = await crypto.subtle.decrypt(params(id,saved.iv),local.key,saved.data);
    const state = JSON.parse(decoder.decode(new Uint8Array(plain,size)));
    if (state.seats !== meta.seats || !current()) return false;
    game.localRestore(new Uint8Array(plain,0,size),state);
    return game.hash() === meta.hash;
  } catch { return false; }
}
