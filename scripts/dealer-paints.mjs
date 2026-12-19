// Native dealer checks using real controller inputs and the private test
// library. --screenshots writes local-only PNGs beneath .cache.
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {crc32,deflateSync} from 'node:zlib';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {dealerPaints,familyVehicles} from '../web/motorsport.js';
import {libraryView} from '../web/library.js';
import {dealerPalettes} from '../web/showroom.js';
import {hatchbackPose} from '../web/coachwork.js';
import {createRaceViews} from '../web/race-views.js';
import {racePads} from './fixtures/race-pads.mjs';

const library=readFileSync(new URL('../.local/build/game.rnrlib',import.meta.url));
const paints=dealerPalettes(libraryView(library));
const ok=0x8000,up=0x800,down=0x400,left=0x200,right=0x100;
function screenshot(name,frame){
  if(!process.argv.includes('--screenshots'))return;
  const dir=new URL('../.cache/paint20/',import.meta.url);
  mkdirSync(dir,{recursive:true});
  const word=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b;};
  function chunk(name,data){
    const body=Buffer.concat([Buffer.from(name),data]);
    return Buffer.concat([word(data.length),body,word(crc32(body))]);
  }
  const image=Buffer.alloc(224*1025);
  for(let y=0;y<224;y++)Buffer.from(frame,y*1024,1024).copy(image,y*1025+1);
  writeFileSync(new URL(name+'.png',dir),Buffer.concat([
    Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',Buffer.concat([word(256),word(224),Buffer.from([8,6,0,0,0])])),
    chunk('IDAT',deflateSync(image)),chunk('IEND',Buffer.alloc(0))]));
}

async function play(versus=false){
  const m=await loadFamilyModule();
  const vehicles=familyVehicles();
  if(!versus)vehicles[4].paints=0x3e0; // Five paints, only green in common with stock.
  const game=prepare(m,library,{...original(),vehicles});
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  let frame;
  globalThis.postMessage=(data,transfer)=>{
    frame=structuredClone(data,{transfer});
    game.ack();
  };
  function step(key=0,seat=game.status.turn){
    const pads=[0,0,0,0];
    if(Array.isArray(key))pads.splice(0,4,...key);
    else pads[seat]=key;
    if(versus){
      const flags=m._rnr_play_step(...pads,0,0,0,0,1);
      assert.ok(flags>0 && flags&1,m.UTF8ToString(m._rnr_error())||'Versus stalled');
      assert.ok(m._rnr_read_audio());
    }else game.advance(Array.isArray(key)?pads:[0,0,0,0],pads,true,-1,true);
  }
  function wait(ready){
    for(let t=0;t<700 && !ready();t++)step();
    assert.ok(ready(),JSON.stringify(game.status));
  }
  function menu(mode,seat){
    wait(()=>r[0x355]===mode && r[0x35f]===15 &&
      (versus?r[0x33c]===seat:game.status.turn===seat && m._rnr_shop_active()));
    step();
  }
  function tap(key,seat=game.status.turn){step(key,seat);step();}
  function cursor(target,seat){
    for(let t=0;t<11 && r[0x13b8]!==target;t++)tap(down,seat);
    assert.equal(r[0x13b8],target);
  }
  function dealer(paint){
    assert.deepEqual([...r.subarray(0xe2d,0xe30)],[paint,paint,paint]);
    game.show();
    const cars=frame.scene.art.filter(a=>a.id.startsWith('frame-'));
    assert.deepEqual(cars.map(a=>a.paint),[paint,paint,paint],'Lost HD dealer paint');
    assert.deepEqual(cars.map(a=>a.x),[56,104,152],'Stock car bays moved');
    const pixels=new Uint32Array(frame.pixels);
    // A parked car faces down-right. The selection rotates through both
    // halves of the same turntable, with its nose facing right at phase 18.
    const phase=frame.scene.model===5?r[0xb33]:22;
    const heading=(24+Math.round(Math.min(phase,24-phase)*4/3))%32;
    const sprite=hatchbackPose(paints,paint,heading);
    let left=48,right=-1,top=48,bottom=-1;
    for(let i=0;i<sprite.length;i++){
      if(!sprite[i])continue;
      const x=phase>12?i%48:47-i%48,y=Math.floor(i/48);
      assert.equal(pixels[(149+y)*256+200+x],sprite[i],'Fourth bay paint or orientation at phase '+phase);
      left=Math.min(left,x);right=Math.max(right,x);
      top=Math.min(top,y);bottom=Math.max(bottom,y);
    }
    if(phase===22)assert.deepEqual([right-left+1,bottom-top+1],[42,31],'Parked Pocket Rocket');
    if(phase===18)assert.equal(right-left+1,39,'Pocket Rocket side profile');
  }
  function lineup(){
    game.save(18);
    const before=game.hash();
    const stock=[...r.slice(0xdf2,0xdf5)];
    const offers=[...stock,5];
    const check=slot=>{
      dealer(r[0xe2d]);
      assert.equal(frame.scene.model,offers[slot]);
      const cars=frame.scene.art.filter(a=>a.id.startsWith('frame-'));
      assert.deepEqual(cars.map(a=>Math.floor(Number(a.id.slice(6))/45)),stock);
      const pixels=new Uint32Array(frame.pixels);
      for(let i=0;i<4;i++)
        assert.equal(pixels[203*256+80+48*i]===0xffffffff,i===slot,'Selection pointer in bay '+i);
    };
    check(1);
    screenshot(versus?'versus-lineup':'career-lineup',frame.pixels);
    for(const slot of [2,3,3]){tap(right,0);check(slot);}
    for(let phase=0;phase<24;phase++){
      for(let i=0;i<4;i++)step();
      check(3);
      if(r[0xb33]===18)screenshot(versus?'versus-side':'career-side',frame.pixels);
    }
    for(const [index,[paint]] of dealerPaints.entries()){
      cursor(index+2,0);
      const previous=r[0xe2d];
      tap(ok,0);
      dealer(paint===r[0x2a3]?previous:paint); // Blue is reserved for P2.
    }
    cursor(1,0);
    for(const slot of [2,1,0,0]){tap(left,0);check(slot);}
    tap(right,0);check(1);
    game.restore(18);
    assert.equal(game.hash(),before);
    check(1);
  }
  try{
    if(versus){
      game.restore(16);
      tap(0x1000);
      wait(()=>m._rnr_opening_active()===2);
      tap(up); tap(ok); tap(down); tap(ok);
      wait(()=>m._rnr_opening_active()===4);
      tap(ok);
      for(let i=0;i<2;i++){menu(24,i);tap(ok,i);}
    }else{
      atCount(game,4);
      for(let t=0;t<1800 && game.status.mode!==6;t++)
        step(t===70 || m._rnr_menu_active()?ok:0);
    }
    const chosen=versus?[8,7]:[6,7,8,9];
    for(const [seat,paint] of chosen.entries()){
      menu(6,seat);
      if(!seat)lineup();
      if(!versus && !seat){
        // Changing chassis must update both the selection and cursor.
        cursor(10,seat);
        tap(left);
        assert.equal(r[0xdf2+r[0x2c8]],4);
        assert.equal(r[0x13b8],1);
        dealer(5);
        tap(up); tap(up);
        assert.equal(r[0x13b8],6);
        tap(ok);
        dealer(9);
        tap(right);
      }
      if(seat){
        if(seat===1){
          cursor(3,seat);tap(ok,seat);
          dealer(0);
        }
        const preview=r[0xe2d];
        cursor(chosen[0]+1,seat);
        tap(ok,seat);
        dealer(preview); // P1 owns that paint.
      }
      cursor(paint+1,seat);
      tap(ok,seat);
      dealer(paint);
      if(!versus)screenshot('dealer-'+paint,frame.pixels);
      game.save(19);
      const before=game.hash();
      tap(up,seat);
      game.restore(19);
      assert.equal(game.hash(),before);
      dealer(paint);
      cursor(1,seat);
      tap(ok,seat);
      assert.equal(r[0x2a2+(seat?1:0)],paint);
    }
    if(versus){
      menu(10,0);
      // Switch the showroom to planet 5 to cover the two late-game
      // chassis that aren't for sale on the first planet.
      tap(right,0); tap(right,0); tap(ok,0);
      menu(24,0);
      for(let i=0;i<4;i++)tap(right,0);
      tap(ok,0);
      for(const [seat,paint] of chosen.entries()){
        menu(10,0);
        tap(left,seat); tap(left,seat); tap(ok,seat);
        menu(6,seat);
        if(seat)tap(right,seat);
        assert.equal(r[0xdf2+r[0x2c8]],1-seat);
        cursor(10,seat); tap(ok,seat);
        dealer(9);
        cursor(paint+1,seat); tap(ok,seat);
        dealer(paint);
        cursor(1,seat); tap(ok,seat);
      }
      menu(10,0);
      tap(ok,0); tap(ok,1);
    }else{
      for(const [seat,paint] of chosen.entries()){
        menu(10,seat);
        tap(right); tap(ok);
        menu(4,seat);
        game.show();
        assert.ok(frame.scene.art.some(a=>a.id==='car-'+r[0xdf5] && a.paint===paint),'Lost HD parts paint');
        screenshot('parts-'+paint,frame.pixels);
        tap(ok);
        menu(10,seat);
        tap(left); tap(ok);
      }
    }
    wait(()=>m._rnr_race_active());
    const colors=[...r.subarray(0xe2d,0xe31)];
    assert.deepEqual(colors.slice(0,chosen.length),chosen);
    assert.deepEqual([...r.subarray(0x2a2,0x2a6)],colors);
    assert.equal(new Set(colors).size,4,'A rival duplicated a player paint');
    game.save(19);
    for(let i=0;i<24;i++)step();
    const expected=game.hash();
    game.restore(19);
    for(let i=0;i<24;i++)step();
    assert.equal(game.hash(),expected,'Race diverged after restoring custom paints');
    const {views,cameras}=createRaceViews(m).render(15,{wide:true,hd:true},[]);
    assert.equal(views.length,chosen.length);
    for(const view of views){
      assert.equal(view.cars.find(c=>c.car===view.car)?.paint,chosen[view.car],'HD camera paint');
      for(const car of view.cars)assert.equal(car.paint,colors[car.car]);
      // Confirm that the indexed car itself uses its new midtone too.
      const channel=c=>(c<<3)|(c>>2);
      const [red,green,blue]=[[31,10,0],[19,21,24],[16,5,21],[25,26,28]][chosen[view.car]-6].map(channel);
      const wanted=(0xff000000|red|green<<8|blue<<16)>>>0;
      const pixels=new Uint32Array(cameras[view.car]);
      assert.ok(pixels.some((c,i)=>c===wanted && view.owners[i]===view.car+1),
        'Missing race paint on P'+(view.car+1));
    }
    for(let t=0;m._rnr_race_active();t++){
      assert.ok(t<18000,'Race did not finish');
      const p=m._rnr_race_ram();
      step(racePads(m.HEAPU8.subarray(p,p+0x20000)));
    }
    if(versus){menu(18,0); tap(ok,0);}
    else {wait(()=>game.status.results); tap(0x1000,3);}
    menu(10,0);
    game.save(19); game.restore(19);
    assert.deepEqual([...r.slice(0x2a2,0x2a4)],chosen.slice(0,2),'Paint changed at the podium');
    if(!versus)assert.deepEqual(game.career.drivers.map(d=>d.paint),chosen.slice(2),'Lost extra seat paint');
    console.log('PASS',versus?'Versus':'four players','dealer, HD masks, reservations, race colors and restore',colors);
  }finally{
    game.dispose();
    delete globalThis.postMessage;
  }
}

await play();
await play(true);
