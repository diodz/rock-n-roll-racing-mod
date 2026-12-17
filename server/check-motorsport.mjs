// Disposable browser profiles and a loopback server. No user saves or rooms.
// The final screen comes from controller input through the local WASM build.
import {createRequire} from 'node:module';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {makeServer} from './server.mjs';
import createLocal from '../web/build/native/rnr.js';
import {rulePack,original,fingerprint} from '../web/family/rules.js';
import {installMotorsport} from '../web/coachwork.js';
import {racePads,raceRoute} from '../scripts/fixtures/race-pads.mjs';

async function winCup(rules){
  const wasmBinary=await readFile(new URL('../.local/build/native/rnr.wasm',import.meta.url));
  const m=await createLocal({wasmBinary});
  const check=n=>assert.ok(n,m.UTF8ToString(m._rnr_error())||'Engine operation failed');
  check(m._rnr_boot());
  const pack=rulePack(rules),ptr=m._malloc(pack.length);
  m.HEAPU8.set(pack,ptr);
  check(m._rnr_assets(ptr,pack.length));
  m._free(ptr);
  for(const entry of ['independent','native_flow','native_opening','native_menu','native_shop',
                      'native_results','native_review'])
    check(m['_rnr_'+entry](1));
  m._rnr_native_race(1);
  installMotorsport(m,rules);
  check(m._rnr_mods(rules.circuit,rules.speed));
  const table=new Uint32Array(m.HEAPU8.buffer,m._rnr_tour_view(),28);
  const advance=([a,b])=>{
    check(m._rnr_play_step(a,b,0,0,a,b,0,0,1)>=0);
    m._rnr_read_audio();
  };
  for(let i=1;i<3900 && !m._rnr_race_active();i++){
    const t=i&~1;
    advance([t===1200?0x1000:[1350,1500,1650,2040,2310,3090].includes(t)?0x8000:0,0]);
  }
  const start=m._rnr_race_ram();
  check(start);
  const ram=m.HEAPU8.subarray(start,start+0x20000);
  assert.equal(ram[0x13bf],37);
  assert.equal(ram[0xef1],1);
  const target=raceRoute(ram),gates=[];
  for(let i=0;i<18000 && m._rnr_race_active();i++) {
    assert.equal(m._rnr_race_ram(),start); // Refresh the read-only projection.
    if(gates.at(-1)!==ram[0xc41])gates.push(ram[0xc41]);
    advance([racePads(ram,target)[0],0]);
  }
  assert.deepEqual(gates,Array.from({length:16},(_,i)=>i));
  assert.equal(m._rnr_race_active(),0);
  for(let i=0;i<1800&&!table[3];i++)advance([i%40<2?0x8000:0,0]);
  assert.deepEqual([...table.slice(0,4)],[1,1,1,1]);
  const size=m._rnr_state_size(),p=m._malloc(size);
  check(m._rnr_state_write(p,size));
  const bytes=Buffer.from(m.HEAPU8.subarray(p,p+size)).toString('base64');
  m._free(p);
  return bytes;
}

const {chromium}=createRequire(import.meta.url)('playwright');
const browser=await chromium.launch({executablePath:process.env.RNR_TEST_CHROME,channel:process.env.CHROME_CHANNEL||'chrome'});
const server=await makeServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const root='http://127.0.0.1:'+server.address().port+'/';
const errors=[];
async function run(mobile){
  const p=await browser.newPage({viewport:mobile?{width:390,height:844}:{width:1152,height:820},
    isMobile:mobile,hasTouch:mobile,serviceWorkers:'block'});
  p.setDefaultTimeout(20000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+new URL(r.url()).pathname);});
  p.on('dialog',d=>d.accept());
  let titleRequests=0;
  p.on('response',r=>{
    if(new URL(r.url()).pathname==='/local/title' && r.request().method()==='POST')titleRequests++;
  });
  const snap=async name=>{
    if(process.env.RNR_EVIDENCE)await p.screenshot({path:join(process.env.RNR_EVIDENCE,name+(mobile?'Phone':'')+'.png')});
  };
  try{
    await p.goto(root+'?editor=rules');
    const editor=p.locator('#panel');
    const click=name=>editor.getByRole('button',{name,exact:true}).click();
    const field=name=>editor.getByLabel(name,{exact:true});
    const apply=async()=>{
      const previous=titleRequests;
      await Promise.all([p.waitForEvent('load'),click('Use these rules')]);
      await p.locator('#garage').click();
      assert.ok(titleRequests>previous,'Applying browser rules must request the private title');
    };
    const save=async()=>{
      await p.click('#save');
      await p.getByText('Game saved in this browser.',{exact:true}).waitFor();
    };
    const restore=async()=>{
      await p.click('#restore');
      await p.getByText('Save loaded.',{exact:true}).waitFor();
    };
    const frame=async name=>{
      const width=await editor.locator('.ed-content').evaluate(e=>{
        document.activeElement.blur();e.scrollTop=0;
        return e.scrollWidth-e.clientWidth;
      });
      assert.ok(width<=1,'Editor overflows by '+width+' pixels');
      await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      await snap(name);
    };
    await editor.waitFor();
    await p.evaluate(()=>document.fonts.ready);
    await field('Game mode').selectOption('2');
    await field('Wins needed').selectOption('3');
    await field('Game mode').selectOption('1');
    await field('Number of races').selectOption('2');
    await frame('Tour');
    await click('Fleet');
    await click('Add Kestrel');
    await click('Add Atlas');
    await click('Add Firefly');
    await field('P4 vehicle').selectOption('2');
    await field('Edit vehicle').selectOption('1');
    const pose=()=>editor.locator('.fleet-body canvas').evaluate(e=>e.toDataURL());
    const before=await pose();
    await click('Rotate');
    assert.notEqual(await pose(),before);
    await field('Vehicle name').fill('Atlas II');
    await field('Paint').selectOption('2');
    await field('B button').selectOption('6');
    assert.equal(await field('Y button').inputValue(),'5','Atlas swaps nitro and scatterpack');
    await field('Y button').selectOption('7');
    await field('Armor base').fill('10');
    assert.ok(await editor.getByText('Use these rules',{exact:true}).isDisabled());
    await field('Armor gain').fill('2');
    assert.ok(await editor.getByText('Use these rules',{exact:true}).isEnabled());
    await frame('Fleet');
    await click('Presets');
    await click('New preset');
    await field('Preset name').fill('Sunday');
    await click('Save preset');
    await click('Original');
    await click('Sunday');
    await apply();
    assert.match(await p.locator('#rulesInfo').textContent(),/Points Cup.*Atlas II/);
    await snap('RulesApplied');
    await save();
    await p.reload();
    await p.click('#garage');
    await restore();
    await p.click('#editRules');
    await click('Fleet');
    assert.equal(await field('P4 vehicle').inputValue(),'2');
    await field('Edit vehicle').selectOption('1');
    assert.equal(await field('Armor gain').inputValue(),'2');
    assert.equal(await field('B button').inputValue(),'6');
    assert.equal(await field('Y button').inputValue(),'7');
    await click('Remove');
    assert.equal(await field('P4 vehicle').inputValue(),'0');
    assert.equal(await field('P3 vehicle').inputValue(),'2');
    await click('Presets');
    await click('Original');
    // A dealer-only edit has no custom drivers, Fleet, tour or asset
    // pack. It still needs a separate slot, pinned to the model setup.
    await click('Vehicles');
    await click('Dirt Devil');
    await field('X button').selectOption('3');
    await field('B button').selectOption('6');
    await click('Orange');
    await click('Silver');
    await apply();
    assert.ok(await p.locator('#restore').isDisabled());
    await save();
    await p.reload();
    await p.click('#garage');
    await restore();
    await p.click('#editRules');
    await click('Vehicles');
    await click('Dirt Devil');
    assert.equal(await field('X button').inputValue(),'3');
    assert.equal(await field('B button').inputValue(),'6');
    assert.equal(await field('Y button').inputValue(),'7');
    assert.equal(await editor.locator('.ed-paint[aria-pressed=true]').count(),7);
    await field('X button').selectOption('4');
    await apply();
    assert.ok(await p.locator('#restore').isDisabled());
    await p.click('#editRules');
    await click('Presets');
    await click('Original');
    if(!mobile){
      await click('Race');
      await field('Circuit').selectOption('37');
      await field('Track laps').fill('37=1');
      await field('Game mode').selectOption('1');
      await field('Number of races').selectOption('1');
      await apply();
      assert.ok(await p.locator('#restore').isDisabled());
      await save();
      const config=await p.evaluate(()=>JSON.parse(localStorage.getItem('rnr-local-rules-v1')));
      const bytes=await winCup(config);
      // Put the completed state in this test profile's matching slot.
      // Leave the other quicksave intact. The paused renderer should
      // replace the entire old picture with the native final standings.
      const key='native15:rules:'+await fingerprint({...original(),laps:config.laps,tour:config.tour});
      await p.evaluate(({encoded,key})=>new Promise((resolve,reject)=>{
        const bytes=atob(encoded);
        const open=indexedDB.open('rnr-snes',1);
        open.onsuccess=()=>{
          const db=open.result,tx=db.transaction('slots','readwrite'),cursor=tx.objectStore('slots').openCursor();
          let matches=0;
          cursor.onsuccess=()=>{
            const c=cursor.result;
            if(!c)return;
            if(c.key===key && c.value.bytes.length===bytes.length){
              c.update({...c.value,bytes:Uint8Array.from(bytes,n=>n.charCodeAt(0))});
              matches++;
            }
            c.continue();
          };
          tx.oncomplete=()=>{db.close();matches===1?resolve():reject(Error('Expected one cup save'));};
          tx.onabort=()=>reject(tx.error);
        };
        open.onerror=()=>reject(open.error);
      }),{encoded:bytes,key});
      await restore();
      await p.locator('#settings').getByText('Done',{exact:true}).click();
      await p.getByText(/Points Cup.*won!/).waitFor();
      await p.waitForFunction(()=>{
        const ctx=document.querySelector('#game').getContext('2d');
        return ctx.getImageData(1,1,1,1).data[1]===251;
      });
      await snap('Final');
      await p.click('#garage');
      await p.click('#editRules');
      await click('Presets');
      await click('Original');
    }
    await apply();
    assert.equal(await p.evaluate(()=>localStorage.getItem('rnr-local-rules-v1')),null);
    assert.ok(await p.locator('#restore').isDisabled());
    await p.evaluate(()=>localStorage.setItem('rnr-local-rules-v1','{'));
    await p.reload();
    await p.getByText(/Could not read your saved rules/).waitFor();
    await p.click('#garage');
    await p.click('#editRules');
    await editor.waitFor();
    assert.equal(await field('Game mode').inputValue(),'0');
    assert.deepEqual(errors,[]);
    console.log('PASS',mobile?'touch layout':'desktop and restored winner','fleet, modes, presets, saves and settings recovery');
  }catch(e){await snap('Debug');throw e;}
  finally{await p.close();}
}
try{await run(false);await run(true);}
finally{await browser.close();server.close();}
