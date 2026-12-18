// Exercise both dealers through the controllers, with actual rendered pixels
// and stereo effects from the Family engine. No edits to game state.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';

const library=readFileSync(new URL('../.local/build/game.rnrlib',import.meta.url));
const buy=0x8000,left=0x200,right=0x100;
for(const versus of [false,true]){
  const m=await loadFamilyModule();
  const game=prepare(m,library,original());
  const r=m.HEAPU8.subarray(m._rnr_career_ram());
  function step(key=0,seat=0){
    const taps=[0,0,0,0];
    taps[seat]=key;
    const flags=m._rnr_play_step(0,0,0,0,...taps,1);
    assert.ok(flags>0 && flags&1,'Dealer stalled');
    const n=m._rnr_read_audio();
    assert.ok(n>500);
    return Buffer.from(m.HEAPU8.slice(m._rnr_pcm(),m._rnr_pcm()+4*n));
  }
  function wait(done){
    for(let i=0;i<600 && !done();i++)step();
    assert.ok(done(),'Missing screen '+JSON.stringify(game.status));
  }
  const visit=(mode,seat=0)=>wait(()=>r[0x355]===mode && r[0x35f]===15 && r[0x33c]===seat);
  const samples=n=>Buffer.concat(Array.from({length:n},()=>step()));
  const audible=pcm=>pcm.some(byte=>byte!==0);
  function settled(){
    samples(45); // The stop has its own short release.
    assert.ok(!audible(samples(30)),'Motor continued playing while parked');
  }
  // The carriage at scanline 92 is opaque. Track the actual pixels
  // instead of accepting a moving coordinate with a stationary sprite.
  function rail(){
    const p=m._rnr_menu_pixels(0,0);
    assert.ok(p);
    return Buffer.from(m.HEAPU8.slice(p+92*1024,p+93*1024));
  }
  try{
    if(versus){
      game.restore(16);
      step(0x1000);
      wait(()=>m._rnr_opening_active()===2);
      step(0x800); step(buy);
      wait(()=>m._rnr_opening_active()===3);
      step(buy);
      wait(()=>m._rnr_opening_active()===4);
      step(buy);
      visit(24);
      step(buy);
    }else{
      atCount(game,2);
      for(let t=0;t<1200 && r[0x355]!==6;t++)
        step(t===70 || m._rnr_menu_active()?buy:0,game.status.turn);
    }
    visit(6);
    m._rnr_music_volume(0); // Isolate effects without stopping the score.
    settled();
    const carriage=rail().subarray(141*4,165*4);
    const position=x=>assert.equal(rail().indexOf(carriage)/4-1,x,'Carriage position');
    step(left);
    position(140);
    let heard=false;
    for(let x=138;x>=82;x-=2){
      if(audible(step()))heard=true;
      position(x);
    }
    assert.ok(heard,'Silent slide');
    settled();
    step(left);
    assert.ok(!audible(samples(12)),'Blocked direction started the motor');
    position(82);

    step(right);
    samples(9);
    step(left);
    position(102);
    game.save(18);
    const reverse=()=>{
      const sound=[];
      for(let x=100;x>=82;x-=2){sound.push(step());position(x);}
      settled();
      return [game.hash(),Buffer.concat(sound)];
    };
    const expected=reverse();
    game.restore(18);
    assert.deepEqual(reverse(),expected,'Reversal changed after restore');

    // Cross two bays, confirm in motion, then try changing the paid order.
    step(right);
    for(let i=1;i<=57;i++){
      step(i===10?right:i===13?buy:i===14?left:0);
      position(82+2*i);
      if(i>=13)assert.equal(r[0x2a0],r[0xdf4]);
    }
    wait(()=>r[0x2c9]>196);
    assert.ok(audible(samples(12)),'Silent delivery');
    wait(()=>r[0x35f]<15);
    assert.equal(r[0x2c9],254);
    if(!versus){
      visit(6,1);
      settled();
      step(buy,1);
    }
    visit(10);
    settled();
    step(left); step(left); step(buy);
    visit(6);
    assert.equal(r[0x13b8],0);
    step(r[0x2c8]===0?right:left);
    step();
    step(buy); // Exit on the tick immediately after starting the motor.
    visit(10);
    settled();
    m._rnr_music_volume(100);
    assert.ok(audible(samples(45)),'Stopping the claw also silenced the music');
    console.log('PASS',versus?'Versus':'Career','claw motion, reversal, restore, purchase, early exit and motor stop');
  }finally{game.dispose();}
}
