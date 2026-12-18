// Exercise the real controller and renderer paths against a local Family
// build. No state edits, downloaded fixtures or persistent save files.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/family/rnr.js';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {atCount,catchUp,prepare} from '../web/family/game.js';
import {createEditorModel,toRules} from '../web/family/editor-model.js';
import {original} from '../web/family/rules.js';
import {InputLog} from '../web/family/storage.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const wasmBinary=read('family/rnr.wasm'),library=read('build/game.rnrlib');
const buy=0x8000,left=0x200,right=0x100,up=0x800,down=0x400;
const dealer=6,garage=10,shop=4;
const cash=(ram,at)=>[...ram.slice(at,at+4)].reverse()
  .reduce((sum,pair)=>sum*100+(pair>>4)*10+(pair&15),0);

async function play(seats,rules,route,legacyFlow=false){
  const m=legacyFlow?await loadCompatibilityModule():await create({wasmBinary});
  const game=prepare(m,library,rules);
  const history=new InputLog();
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const active=()=>!!m._rnr_shop_active();
  const cursor=()=>r[0x13b8];
  const cpu=()=>m._rnr_instructions();
  let frame;
  globalThis.postMessage=(data,transfer)=>{
    frame=structuredClone(data,{transfer});
    game.ack();
  };
  function step(button=0,seat=game.status.turn,held=false){
    const edges=[0,0,0,0],buttons=[0,0,0,0];
    (held?buttons:edges)[seat]=button;
    history.append(buttons,edges);
    game.advance(buttons,edges,true,history.ticks-1,true);
  }
  function wait(condition,label,limit=600){
    for(let i=0;i<limit && !condition();i++)step();
    assert.ok(condition(),label+' at '+history.ticks+' '+JSON.stringify(game.status));
  }
  function menu(mode,seat){
    wait(()=>active() && game.status.mode===mode && game.status.turn===seat,
      'Waiting for mode '+mode+' P'+(seat+1));
    step();
    assert.equal(cash(r,0x13bb),cash(r,0xe06+4*(seat?1:0)),'Stale shop balance');
  }
  function balance(amount){
    assert.equal(cash(r,0x13bb),amount,'Wrong working balance');
    assert.equal(cash(r,0xe06+4*(game.status.turn?1:0)),amount,'Wrong career wallet');
  }
  function tap(...buttons){
    const instructions=cpu();
    for(const button of buttons){
      assert.ok(active(),'Shop is not ready for input');
      step(button);
      wait(active,'Shop interaction did not finish',180);
      step();
    }
    assert.equal(cpu(),instructions,'Compatibility CPU ran during shopping');
  }
  function show(){
    game.show();
    assert.equal(frame.pixels.byteLength,256*224*4);
    assert.equal(frame.scene.mode,game.status.mode);
    assert.equal(frame.scene.player,game.status.turn);
    const {art}=frame.scene;
    for(const a of art){
      assert.equal(a.mask.length,a.width*a.height);
      assert.ok(a.mask.includes(1),'Empty HD mask for '+a.id);
    }
    if(game.status.mode===dealer){
      const cars=art.filter(a=>a.id.startsWith('frame-'));
      assert.deepEqual(cars.map(a=>Math.floor(Number(a.id.slice(6))/45)),[...r.slice(0xdf2,0xdf5)]);
      assert.deepEqual(cars.map(a=>a.paint),[...r.slice(0xe2d,0xe30)]);
    }else if(game.status.mode===shop){
      assert.ok(art.some(a=>a.id==='car-'+r[0xdf5]),'Missing HD parts car');
      assert.ok(art.some(a=>a.id.startsWith('part-')),'Missing HD upgrade icons');
    }else if(game.status.mode===garage){
      const faces=art.filter(a=>a.id.startsWith('hero-')).map(a=>a.id);
      assert.deepEqual(faces,['hero-'+r[0x29c+r[0x33c]],'hero-7'],'Missing garage portrait');
    }
  }
  function sale(rewind=false){
    const instructions=cpu();
    assert.equal(cursor(),1);
    step(buy);
    assert.ok(!active(),'Car purchase did not enter the sale animation');
    for(let i=0;i<8;i++)step();
    if(rewind){
      game.save(18);
      const before=history.ticks;
      for(let i=0;i<50;i++)step();
      const end=game.hash();
      game.show();
      const pixels=frame.pixels;
      game.restore(18);
      history.truncate(before);
      for(let i=0;i<50;i++)step();
      assert.equal(game.hash(),end,'Sale diverged on restore');
      game.show();
      assert.deepEqual(frame.pixels,pixels,'Restoring the claw changed the image');
    }
    // Remain in the native path through grab, lift and horizontal travel.
    // The distance to the exit depends on which car the player bought.
    // A fixed wait can skip the entire fade and land in P2's showroom.
    wait(()=>r[0x35f]<15,'Sale did not finish',250);
    assert.equal(game.status.mode,dealer);
    assert.equal(r[0x2c9],254,'Dealer faded before the claw reached the exit');
    assert.equal(cpu(),instructions,'Compatibility CPU advanced during sale animation');
    if(rewind){
      // The sale has committed. Restore while control crosses back to
      // the transition code, then verify the next player's setup.
      assert.equal(game.status.mode,dealer);
      game.save(18);
      const before=history.ticks;
      for(let i=0;i<19;i++)step();
      const end=game.hash();
      game.restore(18);
      history.truncate(before);
      for(let i=0;i<19;i++)step();
      assert.equal(game.hash(),end,'Dealer fade diverged on restore');
    }
  }
  async function replay(shopTicks=0){
    const expected=game.hash();
    game.restore(17);
    const ticks=await catchUp(game,history.rows,0,undefined,undefined,0,0,shopTicks);
    assert.equal(ticks,history.ticks);
    assert.equal(game.hash(),expected,'Cold replay changed shopping or the starting grid');
  }
  try{
    if(seats===1){
      for(let t=1045;t<1500 && !game.countScreen();t++)
        step(t===1200?0x1000:t===1350?buy:0);
      assert.ok(game.countScreen());
      step(buy);
    }else atCount(game,seats,false,legacyFlow);
    for(let t=0;t<1800 && game.status.mode!==dealer;t++)
      step(t===70 || m._rnr_menu_active()?buy:0);
    assert.equal(game.status.mode,dealer);
    await route({game,m,r,history,menu,step,wait,tap,cursor,active,balance,show,sale,replay});
  }finally{
    game.dispose();
    delete globalThis.postMessage;
  }
}

await play(1,original(),async({menu,r,step,tap,cursor,sale,balance})=>{
  menu(dealer,0);
  step(down,0,true);
  step(down,0,true);
  assert.equal(cursor(),2,'Held input moved the cursor twice');
  step();
  step(up);
  step(down);
  step(down);
  assert.equal(cursor(),3,'Consecutive taps were missed');
  tap(buy,up,up);
  assert.equal(r[0xe2d],0,'Solo dealer incorrectly reserved P2 paint');
  sale();
  menu(garage,0);
  balance(2000);
  assert.equal(r[0x2a2],0);
  console.log('PASS solo dealer and unreserved paint');
});

await play(2,original(),async({r,menu,step,tap,cursor,balance,show,sale})=>{
  menu(dealer,0);
  balance(20000);
  assert.equal(r[0x2c8],1);
  show();
  step(right,1);
  assert.equal(r[0x2c8],1,'Other player moved P1 claw');
  tap(up,buy); // Cannot leave without a car.
  assert.equal(cursor(),0);
  tap(down,left,buy); // Cannot afford the left car.
  balance(20000);
  assert.equal(r[0x2a0],8);
  tap(right);
  sale();
  menu(dealer,1);
  assert.equal(cash(r,0xe06),2000);
  assert.equal(r[0x2a0],3);
  sale();
  menu(garage,0);
  balance(2000);
  tap(left,left);
  assert.equal(cursor(),3);
  step(buy);
  menu(dealer,0);
  assert.equal(cursor(),0);
  tap(right,down,buy); // Already owned.
  balance(2000);
  tap(up);
  step(buy);
  menu(garage,0);
  assert.equal(cursor(),3);
  tap(left,left);
  step(buy);
  menu(shop,0);
  tap(right,buy); // Cannot afford engine.
  balance(2000);
  assert.equal(r[0xdf6],0);
  show();
  tap(left);
  step(buy);
  menu(garage,0);
  assert.equal(cursor(),1);
  console.log('PASS Original dealer, garage return, purchase and upgrade refusals');
});

const model=createEditorModel(library);
const rules=toRules(model,{...model.original,startingCash:80000,
  'car.3.price':22000,'car.2.price':24000,'price.engine.1':5000,
  'price.jets':4000,'price.armor.1':8000});
await play(4,rules,async({game,m,r,history,menu,step,wait,tap,cursor,balance,show,sale,replay})=>{
  for(let i=0;i<4;i++){
    menu(dealer,i);
    balance(80000);
    if(i===2){
      tap(left,down,buy,up); // Choose middle model and black paint.
      assert.equal(r[0x2c8],1);
    }
    if(i===3){
      tap(down,buy,up); // P3 owns that paint.
      assert.equal(r[0xe2d],5);
    }
    assert.equal(r[0xe2d],[4,0,2,5][i]);
    show();
    sale(i===2);
  }
  for(let i=0;i<4;i++){
    menu(garage,i);
    balance(i%2?56000:58000);
    show();
    if(i>=2){
      tap(right);
      step(buy);
      menu(shop,i);
      tap(right);
      show();
      if(i===2){
        game.save(19);
        const start=history.ticks;
        const upgrade=()=>{
          tap(buy,right,down,buy); // Engine, then jets.
          balance(49000);
          assert.equal(r[0xdf7],1);
          assert.equal(r[0xe8c],2);
          return game.hash();
        };
        const end=upgrade();
        // The seventh extra charge must be refused without a debit.
        tap(buy,buy,buy,buy,buy,buy);
        balance(29000);
        assert.equal(r[0xe8c],7);
        // A replacement costs full price and clears the previous upgrades.
        tap(up,left,left);
        step(buy);
        menu(garage,i);
        tap(right,right);
        step(buy);
        menu(dealer,i);
        tap(right,right,down);
        sale();
        menu(garage,i);
        balance(5000);
        assert.deepEqual([r[0x2a1],r[0xdf7],r[0xe8c]],[2,0,1]);
        game.restore(19);
        history.truncate(start);
        balance(58000);
        assert.equal(upgrade(),end,'Upgrade restore double-charged P3');
        tap(up,left,left);
      }else{
        tap(buy); // P4's car has armor in the first position.
        balance(48000);
        assert.equal(r[0xdff],1);
        tap(left);
      }
      assert.equal(cursor(),0);
      step(buy);
      menu(garage,i);
      tap(left);
    }
    assert.equal(cursor(),0);
    step(buy);
  }
  wait(()=>game.status.driving,'No starting grid');
  assert.ok(m._rnr_race_active());
  assert.deepEqual(game.career.drivers.map(d=>[d.model,d.paint,d.cash,...d.levels]),[
    [3,2,49000,1,0,0,0,0,0,1],
    [2,5,48000,0,0,1,0,0,0,0]
  ]);
  assert.deepEqual([cash(r,0xe06),cash(r,0xe0a)],[58000,56000]);
  await replay();
  console.log('PASS four-player edited prices, paint exclusions, rollback, grid and cold replay');
});

await play(2,original(),async({m,game,history,step,wait,active,menu,replay})=>{
  // Disable before the first dealer fade reaches full brightness. Switch
  // mid-card, where an older saved journal can end inside one idle run.
  m._rnr_native_shop(0);
  for(let i=0;i<60;i++)step();
  assert.ok(!active());
  const cutoff=history.ticks;
  m._rnr_native_shop(1);
  for(let i=0;i<20;i++)step();
  assert.ok(!active(),'Took over a legacy purchase mid-card');
  step(buy);
  wait(()=>game.status.turn===1,'Legacy purchase did not finish');
  menu(dealer,1);
  await replay(cutoff);
  assert.ok(active());
  console.log('PASS legacy dealer to native P2, replay boundary',cutoff);
},true);
