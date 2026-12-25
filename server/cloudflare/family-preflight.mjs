// Run against the exact release artifacts. A private engine from the desktop
// launcher must fail even if it was copied to the family build directory.
import {readFile,readdir,lstat} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {relative,join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {shell,sourceFile,builds} from '../family/assets.mjs';
import {LIBRARY_SIZE,LIBRARY_SHA256} from '../../web/library.js';
import {compatDir,pins,previewDir,primaryPins,firstDir,firstPins,previousDir,previousPins,awardsDir,awardsPins,skidDir,skidPins,verifiedFile} from '../family/compat.mjs';

const root=new URL('../../',import.meta.url), staged=new URL('.local/family-public/',root);
const sha=data=>createHash('sha256').update(data).digest('hex');
export function rejectPrivate(bytes,cartridge) {
  // The decoder may contain the format magic. Only reject the complete
  // package, even if it was embedded on a machine without the original.
  bytes=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(cartridge&&bytes.includes(cartridge))throw Error('Embedded cartridge detected. Stop deployment.');
  for(let pos=0;pos+LIBRARY_SIZE<=bytes.length;){
    pos=bytes.indexOf('RNRLIB01',pos);
    if(pos<0 || pos+LIBRARY_SIZE>bytes.length)break;
    if(sha(bytes.subarray(pos,pos+LIBRARY_SIZE))===LIBRARY_SHA256)
      throw Error('Embedded private library detected. Stop deployment.');
    pos+=8;
  }
}
const timelineExports=['open','step_frame','packet','controls','accept','stop','replay']
  .map(name=>'_rnr_timeline_'+name);
const contentExports=['_rnr_title','_rnr_save','_rnr_series','_rnr_series_round','_rnr_series_busy','_rnr_series_restart',
  '_rnr_fleet','_rnr_opponents','_rnr_body','_rnr_tour','_rnr_tour_view'];
const raceExports=['_rnr_independent','_rnr_legacy_callouts','_rnr_race_active','_rnr_finish_light','_rnr_ring_stride','_rnr_ring_save','_rnr_ring_load'];
const cameraExports=['_rnr_camera_reset','_rnr_camera_begin','_rnr_camera_draw'];
const menuExports=['_rnr_native_flow','_rnr_native_opening','_rnr_opening_active','_rnr_native_menu','_rnr_menu_active','_rnr_native_shop','_rnr_shop_active','_rnr_native_results','_rnr_results_active','_rnr_native_review','_rnr_review_active','_rnr_launch_active','_rnr_champion_active','_rnr_menu_view','_rnr_menu_pixels','_rnr_count_gold','_rnr_play_status','_rnr_play_milestone'];
const required=['_rnr_boot_from_bytes','_rnr_step_replay','_rnr_state_write','_rnr_state_read','_rnr_state_hash',
  '_rnr_play_step','_rnr_play_view','_rnr_play_select','_rnr_legacy_hash',...timelineExports,...raceExports,...cameraExports,...contentExports,...menuExports];
function checkRole(text,native) {
  if(/\b_rnr_(boot|rom_audit|rom_readers|track_audit|track_window|physics_\w+)\b/.test(text) ||
    /\b_rnr_native_only\b/.test(text)!==native || !required.every(key=>text.includes(key)))
    throw Error('Wrong game engine. Rebuild the family target.');
}
async function instantiate(loader,binary,game,native) {
  const m=await loader({wasmBinary:binary});
  // Emscripten can split a private library across data segments and omit
  // zero runs. Inspect their assembled contents before staging any input.
  rejectPrivate(m.HEAPU8,game);
  if(native)assert.equal(m._rnr_native_only?.(),1,'Expected the native-only primary engine.');
  else assert.equal(m._rnr_native_only,undefined,'The native-only test build cannot recover historical careers.');
  return m;
}
// Standalone checks have no trusted primary pair or fallback for old saves.
export function checkLoader(text){checkRole(text,false);}
export function loadFamilyEngine(loader,binary,game){return instantiate(loader,binary,game,false);}
export async function preflight(){
  const list=await readdir(staged,{recursive:true,withFileTypes:true});
  const files=list.filter(f=>!f.isDirectory());
  assert.ok(files.every(f=>f.isFile()),'Expected plain files in the staged website.');
  assert.deepEqual(files.map(f=>relative(fileURLToPath(staged),join(f.parentPath,f.name)).replaceAll('\\','/')).sort(),
    [...shell].sort(),'Unexpected, missing or private file in the staged website.');
  const game=await readFile(new URL(".local/rom/Rock n' Roll Racing (USA).sfc",root)).catch(e=>{
    if(e.code!=='ENOENT')throw e;
  });
  const release=createHash('sha256');
  for(const file of [...shell].sort()){
    assert.ok(!/\.(?:sfc|smc|wasm|bin|sav|rnrcareer|rnrpack|rnrlib)$/i.test(file) && !file.endsWith('/rnr.js'));
    const data=await readFile(new URL(file,staged));
    rejectPrivate(data,game);
    assert.ok(data.equals(await readFile(new URL(sourceFile(file),root))),'Stale public file. Restage '+file);
    release.update(file+'\0'+sha(data));
  }
  const {js,wasm}=await verifyPair(previewDir,primaryPins,game);
  const compat=await verifyPair(compatDir,pins,game);
  const first=await verifyPair(firstDir,firstPins,game);
  const previous=await verifyPair(previousDir,previousPins,game);
  const awards=await verifyPair(awardsDir,awardsPins,game);
  const skid=await verifyPair(skidDir,skidPins,game);
  return {files:files.length,shell:release.digest('hex'),js,wasm,comparedLocalCopy:!!game,compat,first,previous,awards,skid};
}
async function verifyPair(dir,expected,game){
  const native=expected!==pins;
  assert.ok((await lstat(dir)).isDirectory(),'Expected a plain engine directory.');
  for(const name of builds)assert.ok((await lstat(new URL(name,dir))).isFile());
  // Optimized exports have short names. Pin both files before executing
  // either one, since a mismatched loader can hide the native-only flag.
  const js=new URL('rnr.js',dir), wasm=new URL('rnr.wasm',dir);
  const source=await verifiedFile('rnr.js',js,expected), binary=await verifiedFile('rnr.wasm',wasm,expected);
  const sizeByRole=new Map([[primaryPins,518709],[skidPins,392704],[awardsPins,392295],[previousPins,459976],[firstPins,459091],[pins,2689124]]);
  assert.equal(binary.length,sizeByRole.get(expected),'Unexpected Family engine size.');
  if(expected===primaryPins)for(const name of ['music_view','music_restore','music_volume','song_chunk'])
    assert.ok(source.includes('_rnr_'+name),'Missing Family soundtrack export '+name);
  checkRole(source.toString('utf8'),native);rejectPrivate(source,game);rejectPrivate(binary,game);
  const loader=(await import(js.href)).default;
  const m=await instantiate(loader,binary,game,native);
  if(expected===primaryPins){
    assert.equal(typeof m._rnr_legacy_divisions,'function');
    assert.equal(typeof m._rnr_legacy_prizes,'function');
    assert.equal(typeof m._rnr_legacy_spin_voice,'function');
    assert.equal(typeof m._rnr_wheel_skills,'function');
    assert.equal(typeof m._rnr_prize_view,'function');
    assert.equal(typeof m._rnr_prize_button,'function');
    assert.equal(typeof m._rnr_weapon_damage,'function');
    assert.equal(typeof m._rnr_hidden_drivers,'function');
    assert.equal(typeof m._rnr_hatch_draws,'function');
    assert.equal(typeof m._rnr_model_draws,'function');
    assert.equal(typeof m._rnr_model_background,'function');
  }
  assert.equal(m._rnr_boot,undefined);
  assert.equal(m._rnr_rom_audit,undefined);
  assert.equal(m._rnr_rom_readers,undefined);
  assert.equal(m._rnr_track_audit,undefined);
  assert.equal(m._rnr_track_window,undefined);
  assert.ok(!Object.keys(m).some(key=>key.startsWith('_rnr_physics_')),'Experimental physics build');
  for(const name of required)assert.equal(typeof m[name],'function',name);
  assert.equal(m._rnr_independent(1),1);
  assert.equal(m._rnr_native_flow(1),1);
  assert.equal(m._rnr_native_menu(1),1);
  assert.equal(m._rnr_native_shop(1),1);
  assert.equal(m._rnr_native_results(1),1);
  assert.equal(m._rnr_native_review(1),1);
  assert.equal(m._rnr_native_opening(1),1);
  assert.equal(m._rnr_opening_active(),0);
  assert.equal(m._rnr_menu_active(),0);
  assert.equal(m._rnr_shop_active(),0);
  assert.equal(m._rnr_results_active(),0);
  assert.equal(m._rnr_review_active(),0);
  assert.equal(m._rnr_launch_active(),0);
  assert.equal(m._rnr_champion_active(),0);
  const stride=m._rnr_ring_stride();
  assert.ok(stride>0 && !(stride%8) && stride<m._rnr_state_size(),'Expected compact race slots');
  const size=Math.max(1048576,LIBRARY_SIZE), p=m._malloc(size);
  assert.ok(p);
  m.HEAPU8.fill(0,p,p+size);
  assert.equal(m._rnr_boot_from_bytes(p,1048576),0);
  assert.match(m.UTF8ToString(m._rnr_error()),/library|package/i);
  assert.equal(m._rnr_boot_from_bytes(p,LIBRARY_SIZE),0);
  assert.match(m.UTF8ToString(m._rnr_error()),/SHA-256|checksum/i);
  m._free(p);
  return {js:sha(source),wasm:sha(binary)};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)console.log(await preflight());
