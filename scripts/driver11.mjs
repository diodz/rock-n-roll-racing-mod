// Local integration test. Only inputs cross the session boundary. The
// private library, frames and audio never leave this process.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import create from '../.local/family/rnr.js';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {atCount,catchUp,createTitle,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {InputLog} from '../web/family/storage.js';
import {menuView} from '../web/new-game.js';

const read=file=>readFileSync(new URL('../.local/'+file,import.meta.url));
const wasmBinary=read('family/rnr.wasm'),library=read('build/game.rnrlib');
const left=0x200,right=0x100,confirm=0x8000,idle=[0,0,0,0];
const pad=(seat,mask)=>idle.map((_,i)=>i===seat?mask:0);

// Distinct two-colour tiled faces with a transparent column on each edge.
// An opaque box or the previous driver's palette cannot satisfy the mask.
function driver(i){
  const face=Buffer.alloc(2080);
  face.writeUInt16LE(31|(i+1)<<5,2050);
  face.writeUInt16LE(31<<10|(i+1)<<5,2052);
  for(let y=0;y<64;y++)for(let x=1;x<63;x++){
    const tile=(y>>3)*8+(x>>3);
    face[32*tile+2*(y&7)+((x+y)&1)]|=128>>(x&7);
  }
  return {name:'TEST '+i,planet:'EARTH',role:0,bonus:[1,16,0,0],
    portrait:face.toString('base64'),hd:Buffer.alloc(8192,0x12).toString('base64'),voice:''};
}

async function check(picks,voices,visible,late=false){
  const seats=picks.length,local=seats===1,full=seats===4;
  const rules=original();
  if(full){
    rules.drivers=Array.from({length:8},(_,i)=>driver(i));
    // Exercise the tour trailer alongside the saved cursor. The private
    // worker test covers the standard career layout.
    rules.tour={mode:1,target:3};
  }
  const roster=Array.from({length:15+(rules.drivers?.length??0)},(_,i)=>i);
  if(visible)rules.hiddenDrivers=roster.filter(id=>!visible.includes(id));
  const m=await create({wasmBinary});
  const game=prepare(m,library,rules,visible?createTitle(m,library):null);
  const ram=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  let history=new InputLog();
  let frame;
  globalThis.postMessage=(message,transfer)=>{
    frame=structuredClone(message,{transfer});
    game.ack();
  };
  function tick(held=idle,edges=idle,replay=true,record=true){
    let flags;
    if(local){
      if(edges.some(Boolean))m._rnr_play_input(...edges);
      m._rnr_play_input(...held);
      flags=m._rnr_play_local();
    }else{
      if(full && record)history.append(held,edges);
      flags=m._rnr_play_step(...held,...edges,+replay);
    }
    assert.ok(flags>=0 && flags&1,m.UTF8ToString(m._rnr_error())||'Menu stalled');
    const n=m._rnr_read_audio();
    assert.ok(n>0,'Audio stream stopped');
    if(m._rnr_menu_active())assert.ok(n<=640,'Native menu produced too many samples');
    return Buffer.from(m.HEAPU8.buffer,m._rnr_pcm(),n*4);
  }
  function portrait(seat,id){
    assert.equal(m._rnr_menu_active(),1);
    const view=menuView(m);
    assert.deepEqual([game.status.turn,game.status.hero,view.mode,view.player,view.hero],
      [seat,id,24,seat,id]);
    game.show();
    const {scene}=frame;
    assert.deepEqual([scene.mode,scene.player,scene.hero],[24,seat,id]);
    const art=scene.art.find(a=>a.id==='hero-'+id);
    assert.ok(art,'Missing HD portrait for driver '+id);
    assert.deepEqual([art.x,art.y,art.width,art.height],[view.sprites[4],view.sprites[5],64,64]);
    assert.ok(art.mask.includes(1));
    const pixels=new Uint32Array(frame.pixels);
    assert.equal(pixels[105*256]&255,148,'Incorrect bezel brightness for custom globe lighting');
    if(id>=15){
      for(let j=0;j<4096;j++){
        const x=j%64,y=j>>6;
        assert.equal(art.mask[j],Number(x>0 && x<63),'Incorrect portrait mask at '+j);
        if(art.mask[j]){
          const g=id-14;
          const color=((x+y)&1?0xff0000:0xff)|((g<<3|g>>2)<<8);
          assert.equal(pixels[(art.y+y)*256+art.x+x]&0xffffff,color,'Stale custom portrait');
        }
      }
    }
  }
  function navigate(seat,button){
    const held=pad(seat,button);
    const instructions=m._rnr_instructions();
    // Compare two branches of the same music timeline, then restore while
    // still holding the direction. No fresh press edge follows the restore.
    if(full && !seat){
      game.save(18);
      const quiet=Array.from({length:20},()=>Buffer.from(tick(idle,idle,true,false)));
      game.restore(18);
      const sound=[],positions=[];
      for(let i=0;i<20;i++){
        if(i===5)game.save(19);
        sound.push(Buffer.from(tick(held,i?idle:held,false)));
        positions.push(menuView(m).globeLeft);
      }
      assert.ok(positions[0]<81 && positions.slice(14).every(x=>x===81),'Globe failed to settle');
      assert.ok(sound.some((b,i)=>!b.equals(quiet[i])),'No audible menu navigation effect');
      const hash=game.hash();
      game.restore(19);
      assert.equal(m._rnr_menu_active(),1);
      for(let i=5;i<20;i++){
        assert.ok(tick(held,idle,true,false).equals(sound[i]),'Audio mismatch after restore');
        assert.equal(menuView(m).globeLeft,positions[i],'Globe moved on restore');
      }
      assert.equal(game.hash(),hash,'Held input diverged after restore');
    }else tick(held,held,false);
    for(let i=0;i<120;i++)tick(held,idle,false);
    tick(idle,idle,false);
    assert.equal(m._rnr_instructions(),instructions,'Compatibility CPU advanced during navigation');
  }
  function joinLate(){
    // Late seats share a garage with independent cursors. Their input
    // changes the session without advancing a frame or producing audio.
    const tap=(p3,p4)=>{
      const edges=[0,0,p3,p4];
      game.advance(idle,edges,true,history.ticks,true);
      history.append(idle,edges);
    };
    const menus=()=>game.career.menus.map(({page,choice})=>[page,choice]);
    assert.deepEqual(menus(),[['hero',16],['hero',16]]);
    tap(left,left);
    assert.deepEqual(menus(),[['hero',18],['hero',18]]);
    tap(confirm,confirm);
    assert.deepEqual(menus(),[['cars',0],['hero',18]],'P4 took P3’s driver');
    tap(0,right);
    assert.deepEqual(menus(),[['cars',0],['hero',16]]);
    tap(0,confirm);
    assert.deepEqual(menus(),[['cars',0],['cars',1]]);
    for(let i=0;i<3;i++)tap(confirm,confirm); // buy, confirm price, ready
    assert.equal(game.career.menus,null);
  }
  try{
    if(!local)atCount(game,late?2:seats);
    let selected=0,last,age=0,checkedLimit=false;
    for(let t=local?1045:0;t<6500;t++){
      const {mode,turn,phase,choice,driving}=game.status;
      if(late && mode===6 && game.status.seats===2){
        assert.equal(selected,2);
        assert.ok(m._rnr_play_drivers(4));
        // Resizing the controller set is outside the input journal.
        game.save(17);
        history=new InputLog();
      }
      if(late && game.career.menus){
        joinLate();
        selected+=2;
      }
      if(full?driving:mode===6)break;
      if(visible?.length===1 && game.countScreen() && !checkedLimit){
        assert.equal(m._rnr_play_select(2),0,'Started 2P with one available driver');
        assert.equal(m._rnr_play_drivers(3),0);
        tick(idle,pad(0,0x400));
        assert.equal(game.status.choice,1);
        checkedLimit=true;
      }
      if(m._rnr_menu_active()){
        assert.equal(turn,selected,'Skipped or repeated a seat');
        const first=game.status.hero;
        if(seats===2)tick(pad(turn,confirm),idle,false);
        tick(idle,idle,false);
        // Another controller cannot move the cursor or accept this seat.
        if(!local)tick(idle,pad((turn+1)%seats,right|confirm),false);
        tick(idle,pad(turn,right|left),false);
        tick(idle,idle,false);
        portrait(turn,first);
        if(visible)assert.equal(first,visible.find(id=>!picks.slice(0,turn).includes(id)));
        if((full || visible) && !turn){
          // Distinct complete taps on consecutive frames, without any
          // held sample or extra idle frame between presses.
          const cycle=visible??roster, instructions=m._rnr_instructions();
          for(const id of [...cycle.slice(1),cycle[0]]){
            tick(idle,pad(turn,right),false);
            assert.equal(menuView(m).globeLeft>81,cycle.length>1,'Incorrect globe motion');
            portrait(turn,id);
          }
          tick(idle,idle,false);
          assert.equal(m._rnr_instructions(),instructions);
        }
        if(visible?.length===turn+1){
          tick(idle,pad(turn,left),false);
          portrait(turn,first);
          assert.equal(menuView(m).globeLeft,81,'Only remaining driver should not move');
        }
        if(first!==picks[turn])navigate(turn,local?right:left);
        portrait(turn,picks[turn]);
        // A complete tap may arrive between two display frames.
        tick(idle,pad(turn,[confirm,0x80,0x1000,0x40][turn]),false);
        if(full && turn===3){
          game.save(18);
          for(let i=0;i<22;i++)tick(idle,idle,false);
          const departed=game.hash();
          game.restore(18);
          for(let i=0;i<22;i++)tick(idle,idle,true,false);
          assert.equal(game.hash(),departed,'Confirmation changed across fade restore');
        }
        ++selected;
        continue;
      }
      const key=[mode,turn,phase,choice].join('/');
      if(last!==key){last=key;age=0;}
      ++age;
      let button=0;
      if(local && t===1200)button=0x1000;
      if((local && t===1350) || (mode===12 && (!local || t>=1400) && age%100===70) ||
         ([6,10].includes(mode) && age===140))button=confirm;
      // Keep confirm down across both fade-ins. Accepting after a release
      // must not be suppressed by a parked controller sample.
      const pads=pad(turn,button);
      // New visits start at full brightness. Begin holding on the outgoing
      // fade, when the next player has no card yet.
      if(seats===2 && selected<seats && (mode===0 || mode===24))pads[selected]=confirm;
      tick(pads,pads);
    }
    assert.equal(checkedLimit,visible?.length===1);
    assert.equal(selected,seats);
    assert.equal(m._rnr_menu_active(),0);
    assert.equal(game.status.mode,full?2:6,'Expected dealership or starting grid');
    assert.deepEqual([...ram.slice(0x29c,0x29c+Math.min(2,seats))],picks.slice(0,2));
    assert.deepEqual([...ram.slice(0x212,0x212+Math.min(2,seats))],voices.slice(0,2));
    assert.deepEqual(game.career.drivers.slice(0,Math.max(0,seats-2)).map(d=>d.hero),picks.slice(2));
    if(full){
      assert.ok(m._rnr_race_active());
      assert.deepEqual([...ram.slice(0x20c,0x210)],voices,'Wrong race announcer assignments');
      const expected=game.hash();
      game.restore(17);
      assert.equal(await catchUp(game,history.rows,0),history.ticks);
      assert.equal(game.hash(),expected,'Replaying menu inputs changed the grid');
    }
    console.log('PASS',seats+'P',picks.join('/'),late?'late joins and replay':
      full?'grid and cold replay':'dealership',visible?'filtered roster':'unfiltered roster');
  }finally{
    game.dispose();
    delete globalThis.postMessage;
  }
}

await check([1],[0x0f]);
await check([14,13],[0x1a,0x19]);
await check([0,1,2],[0x11,0x0f,0x0e]);
await check([22,21,20,19],[47,46,45,44]);
// Hide only Olaf, then test the 1P limit and a sparse custom-only roster.
await check([1],[0x0f],[0,1,2,3,4,5,7,8,9,10,11,12,13,14]);
await check([14],[0x1a],[14]);
for(const late of [false,true])await check([22,20,18,16],[47,45,43,41],[16,18,20,22],late);

// A Phase 10 save can end halfway through a selection, even in the
// middle of one compressed idle run. Preserve that card until it exits.
async function migrate(){
  const m=await loadCompatibilityModule();
  const game=prepare(m,library,original());
  try{
    atCount(game,2,false,true);
    m._rnr_native_menu(0);
    const history=new InputLog();
    function step(button=0){
      const buttons=pad(game.status.turn,button);
      game.advance(buttons,buttons,true,history.ticks,true);
      history.append(buttons,buttons);
    }
    for(let i=0;i<500 && game.status.mode!==24;i++)step(i===70?confirm:0);
    assert.equal(game.status.mode,24);
    for(let i=0;i<50;i++)step();
    assert.equal(m._rnr_menu_active(),0);
    const cutoff=history.ticks;
    m._rnr_native_menu(1);
    for(let i=0;i<30;i++)step();
    assert.equal(m._rnr_menu_active(),0,'Changed ownership during a saved choice');
    step(confirm);
    for(let i=0;i<350 && !m._rnr_menu_active();i++)step();
    assert.equal(m._rnr_menu_active(),1,'New turn did not enter native selection');
    assert.equal(game.status.turn,1);
    step(left);
    step();
    assert.equal(game.status.hero,14);
    const expected=game.hash();
    game.restore(17);
    assert.equal(await catchUp(game,history.rows,0,undefined,undefined,0,cutoff),history.ticks);
    assert.equal(game.hash(),expected,'Mixed menu journal replay changed the active card');
    assert.equal(m._rnr_menu_active(),1);
    console.log('PASS migration from legacy P1 to native P2 at tick',cutoff);
  }finally{
    game.dispose();
  }
}
await migrate();
