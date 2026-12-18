// Local-only. Drive the real menu, garage, settlement and automatic division
// reviews. Shorten races by supplying the finish order after the grid.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import createLocal from '../web/build/rnr.js';
import {loadCompatibilityModule} from './fixtures/family-module.mjs';
import {atCount,prepare} from '../web/family/game.js';
import {original} from '../web/family/rules.js';
import {installMotorsport} from '../web/coachwork.js';
import {designs,tourTitle} from '../web/motorsport.js';
import {SERIES,exampleSeries,installSeries} from '../web/track-data.js';

const read=file=>readFileSync(new URL('../'+file,import.meta.url));
const library=read('.local/build/game.rnrlib');
const gas=0x8000, blank=[0,0,0,0];
const results=process.argv.includes('--results');
function cash(r,seat){
  let amount=0;
  for(let i=3;i>=0;i--){
    const value=r[0xe06+seat*4+i];
    amount=100*amount+10*(value>>4)+(value&15);
  }
  return amount;
}
async function run(seats,tour,orders,winner,lateStart=false){
  const local=seats===1;
  const m=local?await createLocal({wasmBinary:read('.local/build/rnr.wasm')}):await loadCompatibilityModule();
  const rules={...original(),tour,circuit:SERIES,series:exampleSeries(),
    fleet:{seats:[1,2,3,1],cars:designs.slice(0,3)}};
  if(seats===3)rules.drivers=Array.from({length:8},(_,i)=>({
    name:'NOVA '+i,planet:'EARTH',role:0,ability:1+i%2,bonus:[1,16,0,0],
    portrait:Buffer.alloc(2080,2).toString('base64'),voice:''
  }));
  const check=n=>assert.ok(n,m.UTF8ToString(m._rnr_error())||'Engine call failed');
  let game,frame;
  if(local){
    check(m._rnr_boot());
    if(results){
      check(m._rnr_independent(1));
      check(m._rnr_native_results(1) && m._rnr_native_review(1) && m._rnr_native_opening(1));
      m._rnr_independent(0);
    }
    installMotorsport(m,rules);
    installSeries(m,rules.series);
    check(m._rnr_mods(SERIES,100));
    for(let i=0;i<1044;i++){
      check(m._rnr_step(0,0));
      m._rnr_read_audio();
    }
  }else{
    // Reserve full save slots for the native podium. Keep the scripted
    // finish order in the compatibility race to force ties and promotions.
    game=prepare(m,library,rules,null,results);
    if(results){
      check(m._rnr_native_results(1) && m._rnr_native_review(1) && m._rnr_native_opening(1));
      m._rnr_independent(0);
    }
    // This fixture injects standings in the older race runner. Keep
    // native results and review, including their historical handoffs.
    atCount(game,seats,false,results);
    globalThis.postMessage=msg=>{
      if(msg.type==='frame'){frame=msg;game.ack();}
    };
  }
  const words=(p,n)=>new Uint32Array(m.HEAPU8.buffer,p,n);
  const session=words(m._rnr_play_view(),86),view=words(m._rnr_tour_view(),28);
  const r=m.HEAPU8.subarray(m._rnr_career_ram(),m._rnr_career_ram()+0x20000);
  const u=m.HEAPU8.subarray(m._rnr_menu(),m._rnr_menu()+82);
  const n=m._rnr_state_size(),slot=m._malloc(n),title=m._malloc(n);
  check(slot);check(title);
  check(m._rnr_state_write(title,n));
  const hash=()=>m._rnr_state_hash();
  const initial=hash();
  assert.equal(m._rnr_tour(3,4),0);
  assert.equal(m._rnr_tour(0,1),0);
  check(m._rnr_tour(tour.mode,12));
  assert.notEqual(hash(),initial);
  assert.equal(m._rnr_state_read(title,n),0);
  check(m._rnr_tour(tour.mode,tour.target));
  check(m._rnr_state_read(title,n));
  assert.equal(hash(),initial);

  function advance(pads){
    if(!local)return game.advance(pads,pads,true,0,true);
    m._rnr_play_input(...pads);
    const flags=m._rnr_play_local();
    check(flags>=0);
    if(flags&1)m._rnr_read_audio();
  }
  function rewind(pads){
    check(m._rnr_state_write(slot,n));
    const before=hash();
    m.HEAPU8[slot+n-1]^=1;
    assert.equal(m._rnr_state_read(slot,n),0);
    assert.equal(hash(),before);
    m.HEAPU8[slot+n-1]^=1;
    advance(pads);
    const expected=hash();
    check(m._rnr_state_read(slot,n));
    assert.equal(hash(),before);
    advance(pads);
    assert.equal(hash(),expected);
  }

  let key='',entered=0,age=0,raceFrames=0,settled=0,nativeRounds=0,reviews=0;
  const standings=Array.from({length:4},()=>[0,0,0,0]);
  const wallets=[2000,2000,2000,2000];
  for(let t=1045;t<40000&&!view[3];++t){
    const mode=r[0x355],turn=u[1]||r[0x33c];
    const next=[mode,turn,u[2],session[75]].join('/');
    if(key!==next){key=next;age=0;}
    const pads=blank.slice();
    if(local&&t===1200)pads[0]=0x1000;
    if(mode===12&&(!local||t>=1300)&&age%100===70)pads[0]=gas;
    if(mode===24&&turn===2&&age===70)pads[2]=seats===3?0x200:0x100;
    if(mode===6&&turn===3&&age===70)pads[3]=0x200;
    if([6,10,24].includes(mode)&&age===140)pads[turn]=gas;
    if([14,18].includes(mode)&&age%40===35)pads.fill(gas);
    age++;
    if(m._rnr_render_count()){
      if(++raceFrames===1){
        assert.equal(m._rnr_render_count(),seats);
        assert.equal(view[24],seats);
        assert.equal(view[25],1);
        assert.equal(m._rnr_tour(0,0),0);
        assert.equal(r[0x13bf],rules.series.rounds[entered%3].track);
        if(lateStart&&entered===1){
          assert.deepEqual([...r.slice(0x299,0x29c)],[2,0,0],'Replay final Rookie division');
          assert.equal(m._rnr_event(5),0,'No early career trophy');
          assert.equal(view[2],1,'Keep the first round in the standings');
        }
        if(entered===8)assert.equal(r[0x29a],0,'Team promotion');
        if(entered===16){
          assert.equal(r[0x299],1,'Planet advance');
          assert.equal(view[14],8,'Next boss inherits the computer team standings');
        }
        if(seats===3)assert.equal(view[14],22,'Eighth custom driver is on the grid');
      }
      if(raceFrames===205){
        assert.ok(orders[entered],'Unexpected extra round');
        const order=orders[entered++];
        r.set([0,1,2,3].map(car=>order.indexOf(car)),0xefd);
        r.fill(0,0xef1,0xef5);
        // Both native drivers quit. The official third-place finisher
        // still earns placement points but must lose the podium streak.
        if(lateStart&&entered===2)r.fill(1,0xe1c,0xe1e);
      }
    }else raceFrames=0;
    const podium=results && m._rnr_results_active() && mode===18 && nativeRounds<entered;
    if(podium)nativeRounds++;
    const review=results && mode===14 && age===20;
    if(review){
      assert.ok(m._rnr_review_active(),'Missing native tour division review');
      reviews++;
    }
    if(raceFrames===64||(mode===18&&age===5)||podium||review)rewind(pads);
    else advance(pads);
    if(view[2]!==settled){
      assert.equal(view[2],settled+1);
      assert.equal(view[25],2);
      assert.equal(view[3],0,'Wait for native settlement');
      assert.equal(session[67],1);
      const order=orders[settled++];
      if(lateStart&&settled===1){
        // Simulate an original password near the end of Rookie. Keep all
        // four wallets and the actual finishing order for the next grid.
        r.set([2,0,11],0x299);
        r[0x336]=0;
        r[0x2ab]=1;
      }
      for(let i=0;i<4;i++){
        const rank=order.indexOf(i),row=standings[i];
        const quit=lateStart&&settled===2&&i<2;
        row[0]+=[4,2,1,0][rank];
        row[1]+=Number(rank===0);
        row[2]=rank===3||quit?0:row[2]+1;
        if(i<seats && row[2]>=2){row[3]+=5000;wallets[i]+=5000;}
        if(!quit)wallets[i]+=[10000,7000,4000,0][rank];
        assert.deepEqual([...view.slice(5+i*5,9+i*5)],row);
      }
      if(game){
        game.show();
        assert.deepEqual(frame.standings,view);
      }
    }
  }
  assert.equal(view[2],orders.length);
  if(results)assert.equal(nativeRounds,orders.length,'Missing native podium');
  assert.equal(view[3],winner);
  assert.equal(session[68],view[4+5*(winner-1)]);
  for(let i=0;i<seats;i++)
    assert.equal(i<2?cash(r,i):session[21*(i-2)+3],wallets[i],'P'+(i+1)+' money');
  if(results)assert.equal(reviews,lateStart?1:Math.floor((orders.length-1)/8));
  assert.equal(view[25],0);
  if(game){
    game.show();
    assert.deepEqual(frame.standings,view);
  }
  check(m._rnr_state_write(slot,n));
  const finished=hash();
  advance([gas,gas,gas,gas]);
  assert.equal(hash(),finished,'Keep final standings visible');
  check(m._rnr_reset());
  assert.deepEqual([...view.slice(0,4)],[tour.mode,tour.target,0,0]);
  if(local)check(m._rnr_play_resume(slot,n,2));
  else check(m._rnr_state_read(slot,n));
  assert.equal(hash(),finished,'Restore winner');
  check(m._rnr_state_read(title,n));
  assert.equal(hash(),initial,'Rewind to the start');
  m._free(slot);m._free(title);
  game?.dispose();
  console.log('PASS',local?'local':'family',seats+'P',tourTitle(tour),'winner',winner,
    results?'native results':'classic results');
}

// Force a solo promotion with zero division points. The second case gives
// both drivers six points and a win, so the second race breaks the tie.
await run(1,{mode:1,target:9},Array(9).fill([3,2,1,0]),4);
await run(2,{mode:1,target:2},[[0,1,2,3],[1,0,2,3]],2);
await run(3,{mode:2,target:2},[[2,0,1,3],[2,1,0,3]],3);
await run(4,{mode:2,target:2},[[3,2,0,1],[1,2,3,0],[3,0,2,1]],4);
await run(4,{mode:1,target:2},[[0,1,2,3],[2,3,0,1]],3,true);
// Four-way tie after two complete divisions. The winner is decided on the
// next career planet with the next boss in the third seat.
await run(2,{mode:2,target:5},Array.from({length:17},(_,n)=>[0,1,2,3].map(i=>(n+i)%4)),1);
