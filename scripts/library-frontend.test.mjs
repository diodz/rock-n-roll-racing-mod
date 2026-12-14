// No server or build is needed. The parity test uses the developer's private
// import when present and keeps all decoded data in memory.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import {isDeepStrictEqual} from 'node:util';
import {LIBRARY_SIZE,LIBRARY_SHA256,SOURCE_SHA256,libraryView,packLibrary} from '../web/library.js';
import {boot} from '../web/family/game.js';
import {createEditorModel} from '../web/family/editor-model.js';
import {editorArt} from '../web/family/editor-art.js';
import {decodeShowroom,menuSprites} from '../web/showroom.js';

const file=new URL("../.local/rom/Rock n' Roll Racing (USA).sfc",import.meta.url);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

function moduleFor(expected,{audit=false,fail=false}={}) {
  const heap=new Uint8Array(expected.length+16);
  return {
    HEAPU8:heap,
    _rnr_rom_audit:audit?()=>{}:undefined,
    _malloc:n=>{assert.equal(n,expected.length);return 16;},
    _rnr_boot_from_bytes(p,n){
      assert.equal(p,16);
      assert.equal(n,expected.length);
      assert.equal(sha(heap.subarray(p)),sha(expected));
      return fail?0:8;
    },
    _free(p){assert.equal(p,16);heap.fill(0);},
    _rnr_error:()=>1,
    UTF8ToString:()=>'Invalid library SHA-256'
  };
}

test('boot stages exactly the selected bytes and releases memory on rejection',()=>{
  const archive=new Uint8Array(LIBRARY_SIZE+7).fill(17).subarray(7);
  const raw=new Uint8Array(0x100000).fill(31);
  assert.equal(boot(moduleFor(archive),archive),8);
  assert.equal(boot(moduleFor(raw,{audit:true}),raw),8);
  const rejected=moduleFor(archive,{fail:true});
  assert.throws(()=>boot(rejected,archive),/SHA-256/);
  assert.ok(rejected.HEAPU8.every(n=>!n));
  assert.throws(()=>boot(rejected,new Uint8Array(99)));
  assert.throws(()=>boot(rejected,null));
});

test('editor, showroom and menu data agree before and after private import',
  {skip:!existsSync(file)},()=>{
    const raw=readFileSync(file);
    assert.equal(sha(raw),SOURCE_SHA256);
    const archive=packLibrary(raw);
    assert.equal(archive.length,LIBRARY_SIZE);
    assert.equal(sha(archive),LIBRARY_SHA256);
    assert.throws(()=>boot(moduleFor(archive),raw),/library/);
    assert.equal(boot(moduleFor(archive),archive),8);
    const view=libraryView(archive);
    assert.equal(view.length,raw.length);
    assert.notEqual(sha(view),SOURCE_SHA256);
    const original=createEditorModel(raw), projected=createEditorModel(archive);
    assert.equal(Object.keys(original.original).length,152);
    assert.deepEqual(projected,original);
    assert.deepEqual(createEditorModel(view),original);
    // On a failure, leave private pixel arrays out of test logs.
    assert.ok(isDeepStrictEqual(decodeShowroom(view),decodeShowroom(raw)), 'Showroom data changed');
    assert.ok(isDeepStrictEqual(menuSprites(view),menuSprites(raw)), 'Menu sprites changed');
    const a=editorArt(raw), b=editorArt(view);
    for(const group of ['Engine','Armor','Tires','Suspension','Equipment']) {
      for(let n=0;n<(group==='Equipment'?8:4);n++) {
        assert.equal(b.partName(group,n),a.partName(group,n));
      }
    }
    assert.equal(sha(raw),SOURCE_SHA256);
    assert.equal(sha(archive),LIBRARY_SHA256);
  });
