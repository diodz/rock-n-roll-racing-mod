// The family site has a separate origin and database from the desktop launcher.
// Career files never include session credentials or native state. The creator
// may have a separate encrypted local checkpoint cache for faster resuming.
import {digest,validateRules,selectableCount} from './rules.js';
import {CHILE} from '../track-data.js';
import {flexibleKit,minigun,dynamite,grapplingHook,inferno,rallyModel,defaultWeaponDamage} from '../motorsport.js';
import {flowBuild,nativeBuild,firstBuild as firstNativeBuild,previousBuild,mobile17Build,network19Build,soundtrackBuild,dealer20Build,airborne21Build,awardsBuild,skidBuild,clawBuild,chileBuild,vulcanBuild,dynamiteBuild,fourBayBuild,rocketBuild,tiltBuild,damageBuild,rocketHdBuild,selectionBuild,cornerBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild,spinBuild,ninthDriverBuild,wheelBuild} from './engine-pins.js';
export {flowBuild,nativeBuild,firstNativeBuild,previousBuild,awardsBuild,skidBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild};
import {clearCheckpoints} from './checkpoint.js';
import {LIBRARY_SIZE,LIBRARY_SHA256,SOURCE_SHA256,packLibrary} from '../library.js';

const ROM_SIZE=1048576;
const MAX_TICKS=2000000, RECORD=20, REVISIONS=3;
const idPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const pad=(n,held)=>Number.isInteger(n) && n>=0 && n<=65535 && !(n&(held?7:15));
const runCount=n=>Number.isInteger(n) && n>=0 && n<=MAX_TICKS;
const epochTime=n=>Number.isSafeInteger(n) && n>=0;
const validSeats=n=>Number.isInteger(n) && n>=2 && n<=4;
const badLog=()=>Error('Invalid input history. Choose a compatible career file.');

// One row contains the repeat count, four held masks and four tap masks.
export function validateRows(rows,seats=4) {
  if(!validSeats(seats) || !Array.isArray(rows) || rows.length>MAX_TICKS) throw badLog();
  let ticks=0;
  for(const row of rows) {
    if(!Array.isArray(row) || row.length!==9 || !runCount(row[0]) || !row[0]) throw badLog();
    ticks+=row[0];
    if(ticks>MAX_TICKS) throw badLog();
    for(let k=1;k<=8;k++) if(!pad(row[k],k<=4) || ((k-1)%4>=seats && row[k])) throw badLog();
  }
  return ticks;
}

export class InputLog {
  constructor(rows=[]) {
    this.ticks=validateRows(rows);
    this.rows=rows.map(r=>r.slice());
  }
  append(held,tapped) {
    if(held?.length!==4 || tapped?.length!==4) throw badLog();
    this.appendRuns([[1,...held,...tapped]]);
  }
  // A native confirmation can release several runs at once. Reject the
  // whole block before extending even the final run of the saved prefix.
  appendRuns(rows,seats=4) {
    const ticks=validateRows(rows,seats);
    if(this.ticks+ticks>MAX_TICKS) throw Error('This career has reached the input history limit.');
    for(const run of rows.map(row=>row.slice())) {
      const last=this.rows[this.rows.length-1];
      if(last && run.every((value,i)=>i===0 || value===last[i])) last[0]+=run[0];
      else this.rows.push(run);
    }
    this.ticks+=ticks;
  }
  truncate(ticks) {
    if(!runCount(ticks) || ticks>this.ticks) throw badLog();
    while(this.ticks>ticks) {
      const last=this.rows[this.rows.length-1];
      const drop=Math.min(last[0],this.ticks-ticks);
      last[0]-=drop;
      if(!last[0]) this.rows.pop();
      this.ticks-=drop;
    }
  }
  slice(start=0,end=this.ticks) {
    if(!runCount(start) || !runCount(end) || start>end || end>this.ticks) throw badLog();
    const result=[];
    let offset=0;
    for(const row of this.rows) {
      if(offset>=end) break;
      const next=offset+row[0];
      if(next>start) {
        const record=row.slice();
        record[0]=Math.min(next,end)-Math.max(offset,start);
        if(record[0]) result.push(record);
      }
      offset=next;
    }
    return result;
  }
}

function metadata({id,name,seats,updated,rules,hash,build,ticks,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hookTicks}) {
  if(typeof id!=='string' || !idPattern.test(id) ||
     typeof name!=='string' || !name.trim() || name.trim().length>64 ||
     /[\x00-\x1f\x7f]/.test(name) || !validSeats(seats) || !epochTime(updated) ||
     !runCount(ticks) || !Number.isInteger(hash) || hash<0 || hash>0xffffffff ||
     typeof build!=='string' || !/^[\da-f]{64}$/i.test(build)) throw Error('Invalid career details.');
  const clean=validateRules(rules);
  if(seats>selectableCount(clean))throw Error('Not enough selectable drivers for this career.');
  return {id,name:name.trim(),seats,updated,rules:clean,hash,build,ticks,
    ...replayPrefixes(build,ticks,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hookTicks,clean)};
}

// Fixed-width records avoid large JSON input arrays and keep the encrypted
// file bounded even if every player changes controls at every tick.
function pack(rows) {
  const bytes=new Uint8Array(rows.length*RECORD), view=new DataView(bytes.buffer);
  let i=0;
  for(const row of rows) {
    view.setUint32(i,row[0],true);
    for(let k=1;k<=8;k++) view.setUint16(i+2+2*k,row[k],true);
    i+=RECORD;
  }
  return bytes;
}
function unpack(header,bytes) {
  const meta=metadata(header);
  if(!(bytes instanceof Uint8Array) || bytes.length%RECORD || bytes.length>meta.ticks*RECORD) throw badLog();
  const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), log=[];
  for(let i=0;i<bytes.length;i+=RECORD) {
    const row=[data.getUint32(i,true)];
    for(let k=1;k<=8;k++) row.push(data.getUint16(i+2+2*k,true));
    log.push(row);
  }
  if(validateRows(log,meta.seats)!==meta.ticks) throw badLog();
  return {...meta,log};
}

function database() {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('rnr-family',1);
    req.onupgradeneeded=()=>{
      const db=req.result;
      db.createObjectStore('game');
      db.createObjectStore('index',{keyPath:'id'});
      db.createObjectStore('revisions');
    };
    req.onerror=()=>reject(Error('Browser storage unavailable. Enable site storage and try again.'));
    req.onsuccess=()=>resolve(req.result);
  });
}
async function transact(stores,mode,run) {
  const db=await database();
  try {
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction(stores,mode);
      let result;
      tx.oncomplete=()=>resolve(result);
      tx.onabort=()=>reject(tx.error?.name==='QuotaExceededError'
        ? Error('Storage is full. Previous saves are intact. Free space and retry.')
        : Error('Browser storage failed. Check this device’s storage settings.'));
      run(tx,value=>{ result=value; });
    });
  } finally {
    db.close();
  }
}

export async function persistentStorage() {
  try {
    const storage=navigator.storage;
    return !!(await storage.persisted?.() || await storage.persist?.());
  } catch { return false; }
}
async function verifiedLibrary(bytes) {
  if(!(bytes instanceof Uint8Array) || bytes.length!==LIBRARY_SIZE || await digest(bytes)!==LIBRARY_SHA256)
    throw Error('The private library checksum does not match. Choose a compatible .rnrlib file.');
  // IndexedDB clones the whole backing buffer, even for a small view.
  return bytes.buffer.byteLength===bytes.length ? bytes : bytes.slice();
}
async function convertGame(raw) {
  if(!(raw instanceof Uint8Array) || raw.length!==ROM_SIZE || await digest(raw)!==SOURCE_SHA256)
    throw Error('Choose an unmodified USA SNES game copy. The checksum does not match.');
  return verifiedLibrary(packLibrary(raw));
}
export async function readGame() {
  const data=await transact('game','readonly',(tx,done)=>{
    const request=tx.objectStore('game').get('usa');
    request.onsuccess=()=>done(request.result);
  });
  if(data===undefined) return null;
  if(data?.length!==ROM_SIZE) return verifiedLibrary(data);
  // Existing devices have a verified raw image at the same key. Hash and
  // convert outside IndexedDB, then replace only that exact record in one
  // transaction. Another tab may have removed or replaced it meanwhile.
  const library=await convertGame(data);
  const current=await transact('game','readwrite',(tx,done)=>{
    const store=tx.objectStore('game'), request=store.get('usa');
    request.onsuccess=()=>{
      const old=request.result;
      if(old instanceof Uint8Array && old.length===data.length && old.every((n,i)=>n===data[i])){
        store.put(library,'usa');
        done(library);
      }else done(old);
    };
  });
  if(current===undefined) return null;
  return current===library ? library : verifiedLibrary(current);
}
export async function importGame(file) {
  if(file?.size!==ROM_SIZE && file?.size!==ROM_SIZE+512 && file?.size!==LIBRARY_SIZE)
    throw Error('Choose a private .rnrlib library or a 1 MiB USA SNES game copy with or without its 512-byte header.');
  const bytes=file.size===LIBRARY_SIZE
    ? await verifiedLibrary(new Uint8Array(await file.arrayBuffer()))
    : await convertGame(new Uint8Array(await file.slice(file.size-ROM_SIZE).arrayBuffer()));
  await transact('game','readwrite',tx=>tx.objectStore('game').put(bytes,'usa'));
  await persistentStorage();
  return bytes;
}
export async function downloadGame(){
  const response=await fetch('/family/game',{cache:'no-store',credentials:'same-origin',
    redirect:'error',signal:AbortSignal.timeout(20000)});
  const length=response.headers.get('Content-Length');
  if(response.status!==200 || response.headers.get('Content-Type')!=='application/octet-stream' ||
     (length!==null && Number(length)!==LIBRARY_SIZE)){
    await response.body?.cancel();
    throw Error('The family game is unavailable.');
  }
  // Only manual imports and old browser records may contain a cartridge.
  // Check the actual size even if a proxy omits the Content-Length header.
  const file=await response.blob();
  if(file.size!==LIBRARY_SIZE) throw Error('The family game is unavailable.');
  return importGame(file);
}
export async function removeGame() {
  await clearCheckpoints().catch(()=>{});
  await transact('game','readwrite',tx=>tx.objectStore('game').delete('usa'));
}

export async function careers() {
  const entries=await transact('index','readonly',(tx,done)=>{
    const req=tx.objectStore('index').getAll();
    req.onsuccess=()=>done(req.result);
  });
  return entries.map(({slot,...meta})=>meta).sort((a,b)=>b.updated-a.updated);
}
const careerStores=['index','revisions'];
export async function saveCareer(save) {
  const ticks=validateRows(save.log,save.seats);
  const meta=metadata({...save,id:save.id??crypto.randomUUID(),updated:Date.now(),ticks});
  const bytes=pack(save.log);
  // One transaction updates both the current revision and the small list view.
  // Abort restores the old slot even on a quota failure or concurrent read.
  await transact(careerStores,'readwrite',tx=>{
    const index=tx.objectStore('index'), req=index.get(meta.id);
    req.onsuccess=()=>{
      const slot=((req.result?.slot??-1)+1)%REVISIONS;
      const count=Math.min((req.result?.count??0)+1,REVISIONS);
      tx.objectStore('revisions').put({meta,bytes},[meta.id,slot]);
      index.put({...meta,slot,count});
    };
  });
  return unpack(meta,bytes);
}
export async function readCareer(id,rev=0) {
  if(!idPattern.test(id) || !Number.isInteger(rev) || rev<0 || rev>=REVISIONS) return null;
  const stored=await transact(careerStores,'readonly',(tx,done)=>{
    const req=tx.objectStore('index').get(id);
    req.onsuccess=()=>{
      if(!req.result || rev>=req.result.count) return;
      const slot=(req.result.slot-rev+REVISIONS)%REVISIONS;
      const record=tx.objectStore('revisions').get([id,slot]);
      record.onsuccess=()=>done(record.result);
    };
  });
  return stored ? unpack(stored.meta,stored.bytes) : null;
}
export async function deleteCareer(id) {
  if(!idPattern.test(id)) throw Error('Invalid career identifier.');
  await clearCheckpoints().catch(()=>{});
  await transact(careerStores,'readwrite',tx=>{
    tx.objectStore('index').delete(id);
    for(let i=0;i<REVISIONS;i++) tx.objectStore('revisions').delete([id,i]);
  });
}

// File v1: 8-byte magic, random 16-byte salt, 12-byte IV, ciphertext and
// 16-byte GCM tag. The authenticated plaintext has a u32LE metadata length,
// UTF-8 JSON metadata and fixed-width controller records. No hosting keys.
const encoder=new TextEncoder();
// Pin both ends of every tested migration. A future build must demonstrate
// replay parity before it can use an older journal, even with the same ABI.
const originalBuild='9d9c49032af332e4754fdf92e831f111023703337701677a2c92634aa07edb52';
const rosterBuild='7ca5c05724a5c0792d7d497964f29eb0fab9db931596d5aa51c018a60be2cff5';
export const unifiedBuild='c187bd4cbd0f3b0faab934869fb838911529f3f9b4fa3fe1fa0810004acc5c8e';
export const rollbackBuild='001afc41bfab458de9c0a8f219c943f2ed04ceb4e2297b7a030e60a0a70aa79a';
export const heroDisplayBuild='c58aab6ed29423d5eecf1fe6d04ff3d5dc4db8ae3bfcae059a61cd56d9d86cb2';
export const graphicsBuild='5b9dc9e2b52483354df1d6b892cb595f842af32facc3d4d4c7e28e6814f2f601';
export const libraryBuild='e4d5002f86f31cc016a85f9e86ccfa61e045c1dbc153f0f64e5514e5116603b7';
export const mobileBuild='f53c2e5ab15fcf1f83b2cfce336c4b6c5fe1b03329470a96456ea02a89363c9f';
export const contentBuild='a4726095e857e6911a171082f0c3816a61db604e056cf764fad58d504971777b';
export const seriesBuild='8d2b6d6a21f9ae78396ae298f05e70bff7f9e72d9f95db038f6f13b2b60113e6';
export const modularBuild='de6a60549114e6bb68de968a4ef53ff363dd6df5a804da5b3e44acbccf805271';
export const startupBuild='d96a35f529d29354b1ba459378fe0c1ca43212030e0720afbcba2156f38ea75a';
export const nativeRaceBuild='21a6a5bbccd8f4b6ad2ef10718ac7df3612dd6a5da45386f649e3757e0eea6d4';
export const jetBuild='7ae29ccf97cebcd3d9889bd6dc2e8ee4a0f850cf1060ac87aa765230898ddc17';
export const autoGasBuild='7c466c6684586a23619d5507bafdd3a51e871db05d2dd62c24ff877fe05b0759';
export const nativeMenuBuild='758694b7909b10c937a12448b5b170df9289ed931a4d7a436fc598d0eb03d808';
export const nativePhysicsBuild='a65ff57cfb2315246a057eedba64b80d6234265a511862fa1da478cad8e69975';
export const nativeOpponentsBuild='753876c1c224f410f4bdbe62e40211524ec7058fc3e4a549f4628ea68d8fbe14';
export const nativeProgressBuild='9d0d381135deb961bb97ed52e61ce953cb8725591242276f5b442d48b27c59a1';
export const driverProfilesBuild='96ffa506ef1a947d89299fb28029b009625760153638c1d8b135a83e842184ee';
export const independentBuild='7afd166d28dac5c15fbec91ccdeb05ee05732e16ed4905516cbd7a66a28b9b60';
export const menuBuild='84ec22e2a054e441ecc35598222a538f1db0654d5bce6a40ebebe3b5f702c82a';
export const shopBuild='4a4183ac29b3198dc5a0132efba49fff2941f1e55aea90d40e04259abfdc4aa9';
export const resultsBuild='4ba59a0a3b2443040dc7496c599c778750160cbbcb2aabbee6233ac1ccc3a3f5';
export const reviewBuild='59ef74bdcb3525e58a79325f0c6c619abef0031149dda0feb386f35972f37982';
export const openingBuild='5daaca1553d6e160b0dd478afcbfe6e144c9ed30c2cbf0ae541f703b8d00957b';
// Only the two original engines included the JS career in their hash.
// The new timeline leaves the native session checksum unchanged.
export function usesLegacyHash(source){
  return source===originalBuild || source===rosterBuild;
}
const releases=[originalBuild,rosterBuild,unifiedBuild,rollbackBuild,heroDisplayBuild,graphicsBuild,libraryBuild,mobileBuild,contentBuild,seriesBuild,modularBuild,startupBuild,nativeRaceBuild,jetBuild,autoGasBuild,nativeMenuBuild,nativePhysicsBuild,nativeOpponentsBuild,nativeProgressBuild,driverProfilesBuild,independentBuild,menuBuild,shopBuild,resultsBuild,reviewBuild,openingBuild,flowBuild,firstNativeBuild,previousBuild,mobile17Build,network19Build,soundtrackBuild,dealer20Build,airborne21Build,awardsBuild,skidBuild,clawBuild,chileBuild,vulcanBuild,dynamiteBuild,fourBayBuild,rocketBuild,tiltBuild,damageBuild,rocketHdBuild,selectionBuild,cornerBuild,twoDivisionBuild,singleDivisionBuild,nameOnlyBuild,spinBuild,ninthDriverBuild,wheelBuild,nativeBuild];

function usesEquipment(rules,id){
  return [rules?.vehicles,rules?.fleet?.cars].some(rows=>Array.isArray(rows) &&
    rows.some(c=>Array.isArray(c?.equipment) && c.equipment.includes(id)));
}
// Old input journals need their original blast strength for every replay.
// Bind it to the room and subsequent saves, never to new games or presets.
const oldDamage=defaultWeaponDamage.map((hp,id)=>id===dynamite?3:hp);
function fixedDynamite(build,rules){
  return [dynamiteBuild,fourBayBuild,rocketBuild,tiltBuild].includes(build) &&
    usesEquipment(rules,dynamite);
}
export function careerRules({build,rules}){
  const clean=validateRules(rules);
  if(!clean.weaponDamage && fixedDynamite(build,clean))
    return validateRules({...clean,weaponDamage:oldDamage});
  return clean;
}

// A room negotiates the current website build. Each validated journal then
// chooses its own engine locally. Re-exported pre-12B saves keep their loader
// flag, even when an earlier release already upgraded their build ID.
export function replayEngine(build,source,legacyFlow){
  if(build!==nativeBuild)return {role:'primary',careerBuild:build};
  // The audio chip and the announcer cursor participate in race checksums.
  // Replay the preceding native journals on the last engine with those sounds.
  if(!legacyFlow && [mobile17Build,network19Build,soundtrackBuild,dealer20Build,airborne21Build,awardsBuild].includes(source))
    return {role:'awards',careerBuild:awardsBuild};
  // The dealer's moving claw and motor stop change the saved shop and audio state.
  if(!legacyFlow && source===skidBuild)return {role:'skid',careerBuild:skidBuild};
  const role=legacyFlow || source===flowBuild ? 'compat' : source===build ? 'primary'
    : source===firstNativeBuild ? 'first' : source===previousBuild ? 'previous' : 'primary';
  // Older careers keep their division schedule and podium timing on
  // subsequent saves. Inserting a spin would consume garage inputs.
  const index=releases.indexOf(source);
  if(role==='primary' && index>=0 && index<=releases.indexOf(twoDivisionBuild))
    return {role,careerBuild:twoDivisionBuild};
  if(role==='primary' && (source===singleDivisionBuild || source===nameOnlyBuild))return {role,careerBuild:source};
  const careerBuild=[flowBuild,firstNativeBuild,previousBuild].includes(source)?source:build;
  return {role,careerBuild};
}
// Each engine switch has its own prefix of historical input. A release
// before the switch must replay the entire log in the preceding mode.
// Newer releases keep the original boundary even as the journal grows.
function cutoff(source,firstBuild,ticks,prefix,minimum=0) {
  const historical=source>=0 && source<releases.indexOf(firstBuild);
  if(prefix===undefined)prefix=historical?ticks:0;
  if(!runCount(ticks) || !runCount(prefix) || prefix<minimum || prefix>ticks ||
     (historical && prefix!==ticks))throw badLog();
  return prefix;
}
export function legacyPrefix(build,ticks,legacyTicks) {
  return cutoff(releases.indexOf(build),independentBuild,ticks,legacyTicks);
}
// Older saves lack cutoffs for engines introduced after their release.
// Keep each existing cutoff while replaying newer features in legacy mode.
export function replayPrefixes(build,ticks,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hookTicks,rules) {
  const source=releases.indexOf(build);
  legacyTicks=cutoff(source,independentBuild,ticks,legacyTicks);
  menuTicks=cutoff(source,menuBuild,ticks,menuTicks,legacyTicks);
  shopTicks=cutoff(source,shopBuild,ticks,shopTicks,menuTicks);
  resultsTicks=cutoff(source,resultsBuild,ticks,resultsTicks,shopTicks);
  reviewTicks=cutoff(source,reviewBuild,ticks,reviewTicks,resultsTicks);
  // This release also changed the voice queue, which participates in the session hash.
  calloutTicks=cutoff(source,openingBuild,ticks,calloutTicks,reviewTicks);
  // The opening precedes tick zero. Re-exported careers must retain
  // their original starting state even if they have no recorded inputs.
  const older=source>=0 && source<releases.indexOf(openingBuild);
  if(legacyOpening===undefined)legacyOpening=older;
  if(typeof legacyOpening!=='boolean' || (!legacyOpening && (older || calloutTicks)))throw badLog();
  // The old and new loaders consume different numbers of ticks. A journal
  // that began on the earlier loader must keep it through future races.
  const oldLoader=source>=0 && source<releases.indexOf(flowBuild);
  if(legacyFlow===undefined)legacyFlow=oldLoader || legacyOpening;
  if(typeof legacyFlow!=='boolean' || (!legacyFlow && (oldLoader || legacyOpening)))throw badLog();
  // Only the first hook release recorded pulls with the old physics.
  // Freeze that range once. Every new input uses the current physics.
  const prefixes={legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow};
  const oldHooks=build===cornerBuild && usesEquipment(rules,grapplingHook);
  if(hookTicks===undefined)hookTicks=oldHooks?ticks:0;
  if(!runCount(hookTicks) || hookTicks>ticks || (oldHooks && hookTicks!==ticks))throw badLog();
  if(hookTicks){
    if(legacyFlow || source<releases.indexOf(cornerBuild) || !usesEquipment(rules,grapplingHook))throw badLog();
    prefixes.hookTicks=hookTicks;
  }
  return prefixes;
}
export function canResume(save,build){
  if(!save?.rules || typeof build!=='string' || !/^[a-f0-9]{64}$/.test(build))return false;
  if(save.ticks!==undefined || save.legacyTicks!==undefined || save.menuTicks!==undefined ||
     save.shopTicks!==undefined || save.resultsTicks!==undefined || save.reviewTicks!==undefined ||
     save.calloutTicks!==undefined || save.legacyOpening!==undefined || save.legacyFlow!==undefined || save.hookTicks!==undefined){
    try { replayPrefixes(save.build,save.ticks,save.legacyTicks,save.menuTicks,save.shopTicks,save.resultsTicks,save.reviewTicks,save.calloutTicks,save.legacyOpening,save.legacyFlow,save.hookTicks,save.rules); } catch { return false; }
  }
  if(save.build===originalBuild && save.rules.drivers)return false;
  // Newer releases can replay verified predecessors. Unknown builds
  // can only open saves of their own exact version.
  const source=releases.indexOf(save.build);
  if(save.rules.drivers?.length>8 && source>=0 &&
      (source<=releases.indexOf(spinBuild) || save.legacyFlow || save.legacyOpening))return false;
  if(save.rules.hiddenDrivers?.length && source>=0 && source<=releases.indexOf(rocketHdBuild))return false;
  if(save.rules.weaponDamage && source>=0 && source<=releases.indexOf(tiltBuild)){
    const damage=save.rules.weaponDamage;
    if(!fixedDynamite(save.build,save.rules) || !Array.isArray(damage) ||
       damage.length!==oldDamage.length || oldDamage.some((hp,i)=>hp!==damage[i]))return false;
  }
  if(source>=0 && source<=releases.indexOf(clawBuild) &&
      Array.isArray(save.rules.series?.rounds) && save.rules.series.rounds.some(r=>r?.world===CHILE))return false;
  // A re-saved legacy career can carry a current build ID while still
  // replaying on the compatibility engine, which has no Grappling Hook.
  if(source>=0 && (source<=releases.indexOf(selectionBuild) || save.legacyFlow || save.legacyOpening)){
    const {vehicles,fleet}=save.rules;
    const beforeDynamite=source<=releases.indexOf(vulcanBuild);
    const beforeHatch=source<=releases.indexOf(chileBuild);
    if(beforeHatch && vehicles?.length>rallyModel)return false;
    for(const rows of [vehicles,fleet?.cars]){
      if(rows!==undefined && (!Array.isArray(rows) || rows.some(c=>
        !Array.isArray(c?.equipment) || c.equipment.includes(grapplingHook) ||
        (beforeDynamite && c.equipment.includes(dynamite)) ||
        (beforeHatch && (c.equipment.includes(minigun) || c.body===3)))))return false;
    }
  }
  if(save.rules.vehicles && source>=0 && source<=releases.indexOf(soundtrackBuild))return false;
  if(source>=0 && source<=releases.indexOf(dealer20Build)){
    for(const rows of [save.rules.vehicles,save.rules.fleet?.cars])
      if(rows!==undefined && (!Array.isArray(rows) || rows.some(flexibleKit)))return false;
  }
  if(save.rules.opponents && source>=0 && source<releases.indexOf(driverProfilesBuild))return false;
  if(source>=0 && source<=releases.indexOf(wheelBuild) &&
     (usesEquipment(save.rules,inferno) || save.rules.weaponDamage?.length>10))return false;
  if(save.rules.wheelSkills && source>=0 && source<=releases.indexOf(ninthDriverBuild))return false;
  if(save.rules.jetSkips && source>=0 && source<releases.indexOf(jetBuild))return false;
  if(save.rules.series && source>=0 && source<releases.indexOf(seriesBuild))return false;
  if(source>=0 && source<releases.indexOf(modularBuild)){
    const {fleet,tour,drivers}=save.rules;
    if(fleet || tour || (drivers!==undefined && (!Array.isArray(drivers) || drivers.length>6 || drivers.some(d=>!d || d.ability))))return false;
  }
  // Forward migration is limited to engines with verified input replays.
  // Do not silently accept saves from an unrelated build in development.
  return save.build===build || (source>=0 && releases.indexOf(build)>source);
}

const magic=encoder.encode('RNRCARE1'), HEADER=36, MAX_META=196608;
async function fileKey(passphrase,header) {
  if(typeof passphrase!=='string' || passphrase.length<8 || passphrase.length>1024)
    throw Error('Use a passphrase of 8–1024 characters.');
  const material=await crypto.subtle.importKey('raw',encoder.encode(passphrase.normalize('NFC')),
    'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({
    name:'PBKDF2',salt:header.subarray(8,24),iterations:600000,hash:'SHA-256'
  },material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
const params=header=>({name:'AES-GCM',iv:header.subarray(24),additionalData:header,tagLength:128});
export async function exportCareer(id,passphrase) {
  const saved=await readCareer(id);
  if(!saved) throw Error('Career not found.');
  const {log,id:omit,...meta}=saved;
  const header=crypto.getRandomValues(new Uint8Array(HEADER));
  header.set(magic);
  const key=await fileKey(passphrase,header);
  const json=encoder.encode(JSON.stringify(meta));
  if(json.length>MAX_META) throw Error('Career metadata exceeds the supported size.');
  const bytes=new Uint8Array(4+json.length+RECORD*log.length);
  new DataView(bytes.buffer).setUint32(0,json.length,true);
  bytes.set(json,4);
  bytes.set(pack(log),4+json.length);
  const encrypted=await crypto.subtle.encrypt(params(header),key,bytes);
  return new Blob([header,encrypted],{type:'application/octet-stream'});
}
export async function importCareer(file,passphrase) {
  if(!file || file.size<HEADER+20 || file.size>HEADER+20+MAX_META+RECORD*MAX_TICKS)
    throw Error('Choose a valid .rnrcareer file.');
  const data=new Uint8Array(await file.arrayBuffer());
  if(magic.some((n,i)=>data[i]!==n)) throw Error('Unsupported career file version.');
  const header=data.subarray(0,HEADER), key=await fileKey(passphrase,header);
  let decrypted;
  try {
    decrypted=await crypto.subtle.decrypt(params(header),key,data.subarray(HEADER));
  } catch { throw Error('Incorrect passphrase or damaged career file.'); }
  const size=new DataView(decrypted).getUint32(0,true);
  if(size>MAX_META || 4+size>decrypted.byteLength) throw Error('Invalid career metadata.');
  let meta;
  try {
    meta=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(new Uint8Array(decrypted,4,size)));
  } catch { throw Error('Invalid career metadata.'); }
  // The caller checks build and rules compatibility before choosing to save.
  return unpack({...meta,id:crypto.randomUUID()},new Uint8Array(decrypted,4+size));
}
