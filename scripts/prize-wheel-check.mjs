// Run against the built Family engine or the local browser build (--local).
// Real controller races, then checkpoint forks for individual prize outcomes.
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {loadFamilyModule} from './fixtures/family-module.mjs';
import {racePads,raceRoute} from './fixtures/race-pads.mjs';
import {atCount,prepare} from '../web/family/game.js';
import {original,rulePack} from '../web/family/rules.js';
import {familyEngine} from '../web/engine.js';
import {prizeView} from '../web/new-game.js';
import {stockVehicles} from '../web/motorsport.js';
import {builtInDrivers,maxDrivers} from '../web/characters.js';

const local=process.argv.includes('--local');
const read=name=>readFileSync(new URL('../.local/build/'+name,import.meta.url));
const B=0x8000,zero=[0,0,0,0];
const customCommand=40+maxDrivers-1,comeback=48,whoa=8,none=255;
const customWord=customCommand+Number(customCommand>=comeback);
const lead=existsSync(new URL('../game/content/comeback-spin.brr',import.meta.url));
const intro=name=>lead?[comeback,name]:[name,none];
// Flow.voice is a checkpointed RnrCallouts, separate from the podium's queue.
function words(r){
  const voice=r.subarray(0x1fd00+8);
  return voice[16]?[voice[27],voice[28]]:[none,none];
}
async function open(seats,item=2,tour,drivers){
  const vehicles=stockVehicles();
  for(const car of vehicles)car.equipment=[1,item,7];
  const rules={...original(),vehicles,laps:[[1,2],[2,2],[3,2]]};
  if(tour)rules.tour=tour;
  if(drivers){
    // Keep the first three stock choices and the last custom slot.
    rules.drivers=drivers;
    rules.hiddenDrivers=Array.from({length:builtInDrivers.length+drivers.length-4},(_,i)=>3+i);
  }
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
  const spin=()=>prizeView(m);
  const step=(pads=zero)=>game.advance(pads,pads,true,-1,true);
  const press=(seat,key=B)=>{const pads=zero.slice();pads[seat]=key;step(pads);};
  const tap=(seat=game.status.turn,key=B)=>{press(seat,key);step();};
  function wait(n){while(n-->0)step();}
  function until(test,limit=800){
    while(limit-->0 && !test())step();
    assert.ok(test(),test+' '+JSON.stringify(game.status));
  }
  function grid(){
    for(let t=0;t<2400 && !game.status.driving;t++){
      assert.ok(!spin(),'Unexpected wheel');
      if(t%20===0)press(game.status.turn);else step();
    }
    assert.ok(game.status.driving,'No grid '+JSON.stringify(game.status));
  }
  function race(){
    const view=()=>m.HEAPU8.subarray(m._rnr_race_ram());
    const route=raceRoute(view());
    for(let t=0;t<9000 && game.status.driving;t++){
      const pads=racePads(view(),route);
      for(let i=1;i<4;i++)if(i>=seats || t<[0,260,350,550][i])pads[i]=0;
      step(pads);
    }
    until(()=>game.status.results);
  }
  function wallets(){
    const port=i=>parseInt([...r.slice(0xe06+4*i,0xe0a+4*i)].reverse().map(x=>x.toString(16).padStart(2,'0')).join(''),10);
    return [port(0),port(1),...game.career.drivers.map(d=>d.cash)].slice(0,seats);
  }
  function settle(){
    wait(60);tap();until(()=>!game.status.results);
  }
  function launch(){
    until(()=>m._rnr_launch_active());
    wait(40);tap(game.status.turn,0x1000);
    until(()=>!m._rnr_launch_active());
    until(()=>spin() || game.status.mode===10);
  }
  // Explore legal B timings from the same pre-spin state, without
  // rewriting the wheel, RNG, money or inventory.
  function win(id){
    game.save(18);
    const before=wallets();
    for(let i=0;i<100;i++){
      game.restore(18);
      wait(i);
      press(spin().player-1);
      assert.equal(spin().phase,2);
      if(spin().prizes[spin().winner]!==id)continue;
      wait(161);
      assert.deepEqual(wallets(),before);
      game.save(19);
      step();
      assert.equal(spin().phase,3);
      const hash=game.hash();
      game.restore(19);
      step();
      assert.equal(game.hash(),hash,'Payment changed on resume');
      game.save(19);
      game.restore(19);
      wait(150);
      assert.ok(!spin());
      return;
    }
    assert.fail('Could not win prize '+id);
  }
  return {win,settle,launch,game,m,r,spin,step,press,tap,wait,until,grid,race,wallets};
}

async function four(){
  const {game,m,r,spin,win,tap,wait,until,grid,race,wallets,settle,launch}=await open(4);
  try{
    grid();race();settle();
    assert.equal(game.status.mode,10);
    grid();race();
    // Fork just below the trigger. Scores are stored in hundreds.
    game.save(17);
    r[0x2a8]--;
    settle();
    assert.equal(r[0x2a8],7);
    assert.equal(game.status.mode,10);
    assert.deepEqual(words(r),[none,none]);
    game.restore(17);
    settle();
    const view=spin();
    assert.deepEqual([view.player,view.leader,view.travel,view.gap],[4,1,false,800]);
    assert.deepEqual(words(r),intro(16),'Expected Katarina, the fourth player');
    assert.deepEqual(view.prizes,[0,1,2,3,4]);
    assert.equal(view.nitroButton,'B');
    assert.ok(view.jets && view.guns);
    const before=wallets();
    assert.equal(view.cash,before[0]);
    game.save(17);
    tap(0);
    assert.equal(spin().phase,1,'Another player spun');
    wait(297);
    assert.equal(spin().phase,1);
    wait(1);
    assert.equal(spin().phase,2,'No automatic spin at five seconds');
    wait(162);
    assert.deepEqual(words(r),[whoa,none],'Missing automatic spin reaction');
    wait(150);
    assert.equal(game.status.mode,10);
    for(const id of [0,1,2,4,3]){
      game.restore(17);
      win(id);
      const expected=before.slice();
      if(id===0)expected[3]+=75000;
      if(id===1){expected[3]+=expected[0];expected[0]=0;}
      assert.deepEqual(wallets(),expected);
      assert.equal(m._rnr_prize_button(3),id===3?2:0);
      grid();
      assert.deepEqual(wallets(),expected);
      assert.equal(r[0xdfe+3],id===4?3:0);
      const ammo=type=>r[0xe91+4*type+3];
      assert.equal(ammo(1),id===2?7:1);
      assert.equal(ammo(7),id===2?7:1);
      assert.equal(r[0xe37+3],id===3?6:2);
      assert.equal(ammo(6),id===3?3:0);
    }
    // The Nitro branch continues through another podium and a launch.
    race();
    r[0x29b]=7;
    r[0x2ab]=1;
    settle();
    until(()=>m._rnr_review_active());
    tap();tap();launch();
    assert.equal(r[0x299],1);
    assert.equal(game.status.mode,10,'Duplicate departure wheel');
    grid();
    assert.equal(r[0xe37+3],6);
    assert.equal(r[0xe91+4*6+3],3);
    console.log('PASS 4P 700/800, owner, timeout, five prizes, restore, one spin per world, Nitro across travel');
  }finally{game.dispose();}
}

async function departure(n){
  const {game,m,r,spin,win,tap,until,grid,race,wallets,settle,launch}=await open(n,10);
  try{
    grid();race();
    // Model the last round with P2 ahead on career totals but P1
    // winning this world. The AI finishes behind all three humans.
    r[0x29b]=7;
    r[0x2ab]=1;
    r[0x2ae]=0x32;
    if(n===2)r[0x2a8]=10;
    settle();
    until(()=>m._rnr_review_active());
    const before=wallets();
    tap();tap();launch();
    assert.equal(r[0x299],1);
    if(n===2){
      assert.equal(game.status.mode,10,'Two players must never spin');
      console.log('PASS 2P no wheel at 800+ or on departure');
      return;
    }
    const view=spin();
    assert.deepEqual([view.player,view.leader,view.gap,view.travel],[3,2,300,true]);
    assert.deepEqual(words(r),intro(14),'Departure should announce the third player');
    assert.equal(view.cash,before[1]);
    assert.equal(view.nitroButton,'B');
    assert.ok(view.prizes.includes(3),'Hook is eligible');
    assert.deepEqual([r[0x2a8],r[0x2a9],game.career.drivers[0].points],[0,0,0]);
    win(1);
    grid();
    assert.deepEqual(wallets(),[before[0],0,before[2]+before[1]]);
    console.log('PASS 3P departure, AI excluded, steal from cumulative leader, fresh world scores');
  }finally{game.dispose();}
}

async function earlyTravel(){
  const {game,m,r,spin,win,tap,wait,until,grid,race,wallets,settle,launch}=await open(4,10);
  try{
    grid();race();
    r[0x2ae]=0x32;
    settle();
    const before=wallets();
    // P4 calls for travel while using the borrowed second garage slot.
    for(let i=0;i<3;i++){
      tap();
      until(()=>m._rnr_shop_active() && game.status.turn===i+1);
    }
    r[0x2ab]=1;
    function leave(){
      tap(3,0x100);tap(3,0x100);tap();
      until(()=>m._rnr_review_active());
      tap(3,0x100);tap();
      launch();
    }
    // The real P2 can also be the recipient while P4 owns the garage.
    game.save(17);
    m.HEAPU8[m._rnr_menu()+4+23]=0;
    m._rnr_points(2,3);
    leave();
    assert.equal(spin().player,2);
    assert.deepEqual(words(r),intro(15),'P2 received the garage owner’s name');
    game.restore(17);
    leave();
    assert.deepEqual([spin().player,spin().leader,spin().cash],[4,2,before[1]]);
    assert.deepEqual(words(r),intro(16),'Borrowed P2 port changed the recipient');
    game.save(17);
    win(1);
    grid();
    assert.deepEqual(wallets(),[before[0],0,before[2],before[3]+before[1]]);
    game.restore(17);
    win(3);
    assert.equal(game.status.turn,3);
    assert.equal(r[0xe38],6);
    assert.equal(m._rnr_prize_button(3),2);
    // Fund the borrowed wallet, visit the dealer and buy another model.
    r[0xe0d]=1;
    const old=r[0x2a1];
    for(let i=0;i<3;i++)tap(3,0x100);
    tap();
    until(()=>game.status.mode===6 && m._rnr_shop_active());
    tap(3,0x400);tap(3,r[0x2c8]?0x200:0x100);wait(48);
    assert.equal(m._rnr_prize_button(3),2,'Opening the dealer lost Nitro');
    tap();
    assert.notEqual(r[0x2a1],old);
    assert.equal(m._rnr_prize_button(3),0);
    assert.equal(r[0xe38],10,'Dealer should restore the factory hook');
    console.log('PASS P4 manual launch, P2 wallet, hook to Nitro, trade-in ends swap');
  }finally{game.dispose();}
}

async function edgeCases(){
  const {game,m,r,spin,win,tap,until,grid,race,wallets,settle,launch}=await open(4);
  try{
    grid();race();game.save(17);
    // Put P2 and P4 last on equal points. The lower race finish loses the tie.
    // P4 already owns the maximum levels and leads the career. There is
    // nobody to steal from and the wheel must still have three sectors.
    const bank=m.HEAPU8.subarray(m._rnr_menu()+4+2*26);
    const d=new Uint32Array(m.HEAPU8.buffer,m._rnr_play_view()+21*4,21);
    d[13]=1;d[14]=32;
    m._rnr_points(2,1);
    d[6]=bank[6]=3;
    d[8]=d[10]=6;bank[12]=bank[18]=7;
    bank[9]=6;
    r[0x2a8]=5;
    settle();
    assert.deepEqual([spin().player,spin().leader,spin().prizes],[4,4,[0,6,5]]);
    const before=wallets()[3];
    win(6);
    assert.equal(wallets()[3],before+50000);

    // A failed review restarts the same world. Keep the spin spent.
    game.restore(17);
    r[0x29b]=7;
    r[0x2a8]=4;
    settle();
    assert.equal(spin().gap,800);
    win(0);
    until(()=>m._rnr_review_active());
    tap();tap();until(()=>game.status.mode===10);
    assert.deepEqual([r[0x299],r[0x29b]],[0,0]);
    grid();race();
    r[0x2a8]=10;
    settle();
    assert.equal(game.status.mode,10,'Retry gave out a second spin');

    // A departure spin on the last Rookie world returns to the Hall.
    game.restore(17);
    r[0x299]=2;r[0x29b]=11;r[0x2ab]=1;
    settle();until(()=>m._rnr_review_active());tap();tap();launch();
    assert.equal(spin().travel,true);
    win(0);
    until(()=>m._rnr_champion_active());
    until(()=>r[0x35f]===15);
    assert.equal(game.status.champion,r[0x29c]);
    console.log('PASS points tie, maximum upgrades, no self-steal, retry, trophy');
  }finally{game.dispose();}
}

async function tour(mode){
  const {game,r,grid,race,spin,win,settle,wallets}=await open(4,2,{mode,target:3});
  try{
    grid();race();settle();
    grid();race();settle();
    const view=spin();
    assert.deepEqual([view.player,view.leader,view.gap,view.cash],[4,1,800,wallets()[0]]);
    win(0);
    grid();race();settle();
    assert.equal(game.status.champion,r[0x29c]);
    assert.ok(!spin());
    console.log('PASS',mode===1?'Points Cup':'Win Chase','spin, streak cash and final champion');
  }finally{game.dispose();}
}

// Use a long existing name from the private library as the final custom
// recording. No test audio is stored, played or sent to a sound device.
function nameClip(){
  const lib=read('game.rnrlib');
  const directory=12+8*lib.readUInt32LE(8)+lib.readUInt32LE(16)+lib.readUInt32LE(24)+0x10b49;
  const offset=id=>directory+lib.readUIntLE(directory+3*id,3);
  return lib.subarray(offset(18),offset(19)).toString('base64');
}

async function voiceCheck(recorded){
  const drivers=Array.from({length:maxDrivers},(_,i)=>({
    name:'TEST '+i,planet:'EARTH',role:0,bonus:[0,0,0,0],
    portrait:Buffer.alloc(2080).toString('base64'),
    voice:recorded && i===maxDrivers-1?nameClip():''
  }));
  const {game,m,r,grid,race,settle,spin}=await open(4,2,undefined,drivers);
  const expected=[...intro(recorded?customWord:none).filter(id=>id!==none),whoa];
  const tick=(pads,replay)=>{
    const flags=m._rnr_play_step(...pads,...pads,+replay);
    assert.ok(flags>0 && (flags&1),m.UTF8ToString(m._rnr_error()));
    const n=m._rnr_read_audio(),ptr=m._rnr_pcm();
    assert.ok(n>500 && n<560,'Missing stereo output');
    return Buffer.from(m.HEAPU8.subarray(ptr,ptr+4*n));
  };
  function run(muted){
    game.restore(17);
    r[0x335]=+muted;
    settle();
    assert.equal(spin().player,4);
    assert.deepEqual(words(r),muted?[none,none]:intro(recorded?customWord:none));
    const sequence=[],pcm=[];
    let previous=none,age=0;
    for(let t=0;t<260;t++){
      const [word]=words(r);
      if(word!==previous){
        previous=word;age=0;
        if(word!==none)sequence.push(word);
      }
      const view=spin();
      if(view.phase===2 && view.frame===161)
        assert.equal(word,none,'Reaction would cut off the introduction');
      if(view.phase===3 && !view.frame)
        assert.deepEqual(words(r),[muted?none:whoa,none],'Expected reaction on payment');
      // Spin immediately. The complete introduction still needs to fit.
      const pads=t?zero:[0,0,0,B];
      const rewind=word!==none && ++age===5;
      if(rewind)game.save(19);
      const samples=tick(pads,false);
      if(rewind){
        const hash=game.hash();
        game.restore(19);
        assert.ok(samples.equals(tick(pads,true)),'PCM changed when replaying word '+word);
        assert.equal(game.hash(),hash,'Voice cursor changed on restore');
      }
      pcm.push({word,samples,age});
    }
    assert.deepEqual(sequence,muted?[]:expected);
    assert.deepEqual(words(r),[none,none]);
    return pcm;
  }
  try{
    grid();
    assert.equal(r[0x20f],customCommand,'P4 should use the last custom slot');
    race();
    r[0x2a8]=4; // P1 already leads by 400 before this result.
    game.save(17);
    const on=run(false),off=run(true);
    const audible=new Set();
    for(const [i,{word,samples,age}] of on.entries()){
      if(word===none || age<2 || on[i+1]?.word!==word)continue;
      // Once the envelope settles, the mix is 75% backing plus speech.
      // Ducking a silent clip by itself must not count as a spoken word.
      for(let j=0;j<samples.length;j+=2){
        const backing=off[i].samples.readInt16LE(j)*3/4;
        if(Math.abs(samples.readInt16LE(j)-backing)>256){audible.add(word);break;}
      }
    }
    assert.deepEqual([...audible],expected);
    assert.ok(on.at(-1).samples.equals(off.at(-1).samples),'Music did not recover after speech');
    console.log('PASS P4 wheel',recorded?'custom name':'missing name', 'reaction, mute and PCM replay');
  }finally{game.dispose();}
}
await four();
await departure(3);
await departure(2);
await earlyTravel();
await edgeCases();
await tour(1);
await tour(2);
await voiceCheck(true);
await voiceCheck(false);
