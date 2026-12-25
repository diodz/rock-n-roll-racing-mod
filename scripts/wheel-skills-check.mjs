// Exercise the native garage, checkpoint restore and grid in both browser builds.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {atCount,prepare} from '../web/family/game.js';
import {original,rulePack} from '../web/family/rules.js';
import {familyEngine} from '../web/engine.js';

const local=process.argv.includes('--local');
const read=name=>readFileSync(new URL('../.local/build/'+name,import.meta.url));
const B=0x8000,zero=[0,0,0,0];

async function run(enabled,world,seat=0,trade=false){
  const seats=world===3?4:2;
  const rules={...original(),laps:[[1,2]],...(enabled?{wheelSkills:true}:{})};
  const m=local?await (await import('../web/build/native/rnr.js')).default({wasmBinary:read('native/rnr.wasm')}):await loadFamilyModule(false);
  let game;
  if(local){
    const base=m._rnr_boot(),pack=rulePack(rules),p=m._malloc(pack.length);
    try{
      m.HEAPU8.set(pack,p);
      assert.ok(m._rnr_assets(p,pack.length));
    }finally{m._free(p);}
    game=familyEngine(m,base,rules,pack);
    game.bootTitle();
  }else game=prepare(m,read('game.rnrlib'),rules);
  atCount(game,seats);
  const r=m.HEAPU8.subarray(m._rnr_career_ram());

  const step=(pads=zero)=>game.advance(pads,pads,true,-1,true);
  const press=(seat,key=B)=>{const pads=zero.slice();pads[seat]=key;step(pads);};
  const tap=(seat=game.status.turn,key=B)=>{press(seat,key);step();};
  function wait(n){while(n-->0)step();}
  function until(test,limit=800){
    while(limit-->0 && !test())step();
    assert.ok(test(),test+' '+JSON.stringify(game.status));
  }

  try{
    const shop=mode=>m._rnr_shop_active() && game.status.mode===mode && game.status.turn===seat;
    for(let t=0;t<2400 && !shop(10);t++){
      if(t%20===0)press(game.status.turn);else step();
    }
    assert.ok(shop(10));
    const slot=r[0x33c];
    const cash=()=>parseInt(Array.from(r.slice(0x13bb,0x13bf),x=>x.toString(16).padStart(2,'0')).reverse().join(''),10);
    // Set up an otherwise normal garage with max stock parts and a funded wallet.
    r[0x299]=world;
    r[0xdf6+slot]=r[0xdfa+slot]=r[0x2e1]=r[0x2e3]=3;
    for(const offset of [0x13bb,0xe06+4*slot])r.set([0,0,0,1],offset);
    tap(seat,0x100); tap(); until(()=>shop(4));
    const devil=r[0xdf5]===2;
    assert.ok(devil || r[0xdf5]===3);
    const buy=(price)=>{
      const before=cash();
      tap();wait(48);
      assert.equal(before-cash(),price,'Unexpected price at socket '+r[0x13b8]);
    };
    const racing=enabled && world>=2, pro=enabled && world>=3;
    const right=0x100,left=0x200,down=0x400,up=0x800;
    tap(seat,right);
    if(devil)tap(seat,right);
    game.save(18);
    buy(racing?75000:0);
    game.restore(18);
    assert.equal(cash(),1000000);
    buy(racing?75000:0);
    buy(pro?100000:0);
    buy(0);
    tap(seat,left);
    if(devil)tap(seat,left);else tap(seat,down);
    tap(seat,down);
    assert.equal(r[0x13b8],devil?7:6);
    buy(racing?50000:0);
    buy(pro?75000:0);
    buy(0);
    assert.equal(r[0x2e1],3);
    assert.equal(r[0x2e3],3);
    game.save(18);
    if(!devil)tap(seat,up);
    tap(seat,up);tap();
    until(()=>shop(10));
    game.restore(18);
    if(!devil)tap(seat,up);
    tap(seat,up);tap();
    until(()=>shop(10));
    if(trade){
      // Test a dealer purchase after leaving the fully upgraded parts screen.
      tap(seat,right);tap(seat,right);tap();
      until(()=>shop(6));
      tap(seat,down);tap(seat,r[0x2c8]?left:right);wait(48);
      const old=r[0x2a0+slot];
      tap();
      assert.notEqual(r[0x2a0+slot],old);
      until(()=>shop(10));
      assert.equal(r[0xdf6+slot],0);
      assert.equal(r[0xdfa+slot],0);
      tap(seat,right);tap(seat,right);
    }else tap(seat,left);
    for(let t=0;t<1200 && !game.status.driving;t++){
      if(t%20===0)press(game.status.turn);else step();
    }
    assert.ok(game.status.driving);
    const ram=m.HEAPU8.subarray(m._rnr_race_ram());
    const stats=i=>[0xee5,0xee9,0xed7,0xedb].map(offset=>ram[offset+i]);
    const result=Array.from({length:seats},(_,i)=>stats(i));
    if(world===3 && !seat && !trade){
      const live=()=>m.HEAPU8.subarray(m._rnr_race_ram());
      function drive(n,bits=0){
        for(let t=0;t<n;t++)game.advance([8|bits,0,0,0],zero,true,-1,true);
      }
      for(let t=0;t<360 && live()[0x48]<27;t++)drive(1);
      assert.ok(live()[0x48]>=27);
      drive(9);
      game.save(18);
      drive(3,0x40);
      const heading=live()[0xc7a];
      assert.equal(live()[0xc7e],1);
      game.save(19);
      drive(12,left);
      assert.equal(live()[0xc7a],(heading+(enabled?2:0))&31);
      const after=game.hash();
      game.restore(19);
      drive(12,left);
      assert.equal(game.hash(),after);
      game.restore(18);
      // Four human seats keep the other cars parked for a clean auto-gas turn.
      drive(9,down|left);
      game.save(19);
      drive(9);
      const exit=game.hash();
      game.restore(19);
      drive(9);
      assert.equal(game.hash(),exit);
      assert.equal(live()[0x48]>result[0][0],enabled,'Boost on release');
      assert.equal(!!live()[0xe5b],enabled,'Burst visible in race view');
    }
    return result;
  }finally{game.dispose();}
}
for(const [world,seat] of [[1,0],[2,0],[3,0],[3,3]]){
  const baseline=await run(false,world,seat);
  const tuned=await run(true,world,seat);
  const expected=world===1?[0,0,0,0]:world===2?[2,12,7,1]:[3,24,14,2];
  baseline[seat]=baseline[seat].map((stat,i)=>stat+expected[i]);
  assert.deepEqual(tuned,baseline);
  console.log('PASS world',world+1,'P'+(seat+1),'limits, prices, restore and grid bonuses');
}
assert.deepEqual(await run(true,3,0,true),await run(false,3,0,true));
console.log('PASS trade-in clears engine and tires');
