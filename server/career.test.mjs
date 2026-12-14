import test from 'node:test';
import assert from 'node:assert/strict';
import {newCareer,beginRound,completeRound,resizeRound,navigate,pack,partList,inventory,
  heroes,abilities,heroOwner,setCharacters,readGameplay} from '../scripts/career-reference.mjs';
import {drawPit} from '../web/pit.js';
import {original,rulePack} from '../web/family/rules.js';

const gas=0x8000, back=0x80, right=0x100, left=0x200;
const tap=(c,i,...buttons)=>buttons.forEach(key=>navigate(c,i,key));
const ram=()=>new Uint8Array(0x20000);
function round() {
  const c=newCareer();
  beginRound(c,4,ram());
  tap(c,0,gas,gas,gas);
  tap(c,1,right,gas,gas,gas);
  return c;
}
function podium() {
  const r=ram();
  r[0x355]=0x12;
  r[0x356]=6;
  r.set([2,3,0,1],0xc39);
  return r;
}
test('separate drivers and balances, confirmation and blocking unaffordable purchases',()=>{
  const c=round();
  assert.deepEqual(c.drivers.map(d=>[d.hero,d.model,d.cash]),[[2,2,2000],[4,3,2000]]);
  tap(c,1,right,gas,gas);
  assert.equal(c.menus[1].message,'Need $38,000 more');
  assert.equal(c.drivers[1].cash,2000);
  tap(c,0,gas);
  assert.equal(c.menus[0].page,'ready');
  tap(c,1,back,gas);
  assert.equal(c.menus,null);
});
test('one award per race, restoring an existing save and spending only the purchaser’s prize',()=>{
  const c=round();
  tap(c,0,gas);tap(c,1,gas);
  assert.equal(completeRound(c,ram()),false);
  const r=podium();
  assert(completeRound(c,r));
  const saved=structuredClone(c);
  assert.equal(completeRound(saved,r),false);
  assert.deepEqual(saved.drivers.map(d=>[d.cash,d.points,d.wins,d.total]),[[12000,4,1,4],[9000,2,0,2]]);
  beginRound(saved,4,r);
  tap(saved,0,right,gas,left,left,gas);
  assert(saved.menus[0].confirm);
  tap(saved,0,back);
  assert.equal(saved.drivers[0].cash,12000);
  tap(saved,0,gas,gas);
  assert.equal(pack(saved.drivers[0]),1<<14);
  assert.equal(saved.drivers[0].cash,6000);
  assert.equal(pack(saved.drivers[1]),0);
  assert.equal(saved.drivers[1].cash,9000);
});
test('the original quit counter never withholds third place from P3 or P4',()=>{
  for(const third of [2,3]) {
    const c=round(),r=podium();
    tap(c,0,gas);tap(c,1,gas);
    r.set(third===2?[0,1,2,3]:[0,1,3,2],0xc39);
    r[0xe1e]=r[0xe1f]=1;
    assert(completeRound(c,r));
    assert.equal(c.drivers[third-2].cash,6000);
    assert.equal(c.drivers[third-2].points,1);
    assert.equal(c.drivers[3-third].points,0);
  }
});
test('replacement cars reset installed parts and respect planet inventory and capacity',()=>{
  const c=round(),d=c.drivers[0];
  d.cash=999000;
  tap(c,0,right,gas);
  for(let i=0;i<8;i++) tap(c,0,gas,gas);
  assert.equal(d.levels[0],3);
  assert.equal(d.cash,779000);
  tap(c,0,left,left);
  for(let i=0;i<8;i++) tap(c,0,gas,gas);
  assert.equal(d.levels[6],6);
  assert.equal(d.cash,743000);
  tap(c,0,back,left,gas,left,gas,gas);
  assert.deepEqual([d.model,pack(d),d.cash],[4,0,673000]);
  assert.deepEqual(inventory({planet:4},d),[4,0,1]);
  assert.deepEqual(partList({...d,model:1}).map(p=>p.i),[0,2,4,5,6]);
});
test('seat changes while shopping do not erase a driver or pay a retired seat',()=>{
  const c=round();
  resizeRound(c,3);
  tap(c,0,gas);
  assert.equal(c.menus,null);
  assert(completeRound(c,podium()));
  assert.equal(c.drivers[1].races,0);
  beginRound(c,4,ram());
  assert.equal(c.menus[1].page,'garage');
  assert.equal(c.drivers[1].model,3);
  resizeRound(c,2);
  assert.equal(c.menus,null);
  resizeRound(c,4);
  assert.equal(c.entrants,4);
  assert.deepEqual(c.menus.map(m=>m.page),['garage','garage']);
});

test('rival IDs follow the original heroes and share their driving bonuses',()=>{
  assert.deepEqual(heroes.slice(0,7),['Snake Sanders','Cyberhawk','Ivanzypher','Katarina Lyons',
    'Jake Badlands','Tarquinn','Olaf']);
  assert.deepEqual(heroes.slice(7),['Viper Mackay','Grinder X19','Ragewortt','Roadkill Kelly',
    'Butcher Icebone','J.B. Slash','Rip','Shred']);
  assert.deepEqual(abilities.slice(7),[0,1,2,3,4,5,1,4].map(i=>abilities[i]));
});

test('the pit uses hero points for standard, edited and custom drivers without changing save data',t=>{
  const driver={name:'NOVA',planet:'EARTH',role:0,bonus:[1,16,8,1],
    portrait:Buffer.alloc(2080).toString('base64'),voice:''};
  t.after(()=>setCharacters(null));
  setCharacters(rulePack({...original(),drivers:[driver,{...driver,name:'ASH',bonus:[0,1,9,0]}]}));
  const HEAPU8=new Uint8Array(153);
  HEAPU8.set([4,23,1,3],1+55+4*2);
  const gameplay=readGameplay({HEAPU8,_rnr_gameplay:()=>1},new Uint8Array(0xac10));
  const before=JSON.stringify(gameplay);
  const c=newCareer(gameplay);
  beginRound(c,4,ram());
  const labels=id=>{
    const rows=[];
    c.menus[0].choice=id;
    drawPit({fillRect(){},fillText(text){if(text.includes(' +'))rows.push(text);}},
      {hero(){}},c,0,true);
    return rows;
  };
  assert.deepEqual(labels(6).sort(),['Accel +1','Jump +1','Speed +1','Turn +1']);
  assert.deepEqual(labels(15),['Speed +1','Accel +1','Jump +1','Turn +1']);
  assert.deepEqual(labels(16),['Accel +0.0625','Jump +1.125']);
  assert.deepEqual(labels(2),['Speed +4','Accel +1.4375','Jump +0.125','Turn +3']);
  assert.deepEqual(gameplay.bonuses[2],['Speed +4','Accel +23','Jump +1','Turn +3']);
  assert.equal(JSON.stringify(gameplay),before);
});

test('the fallback carousel wraps, shows the chosen portrait and skips both original players',()=>{
  const c=newCareer(), r=ram();
  r.set([2,8],0x29c);
  beginRound(c,4,r);
  const seen=[], previews=[], labels=[];
  const art={hero(ctx,id){previews.push(id);}};
  const ctx={fillRect(){},fillText(label){labels.push(label);}};
  for(let step=0;step<13;step++) {
    const id=c.menus[0].choice;
    seen.push(id);
    previews.length=labels.length=0;
    drawPit(ctx,art,c,0,true);
    assert.equal(previews[3],id);
    assert.equal(previews.at(-1),id);
    assert(previews.every(n=>n>=0 && n<heroes.length));
    assert(labels.includes(heroes[id].toUpperCase()));
    tap(c,0,right);
  }
  assert.deepEqual(seen,[3,4,5,6,7,9,10,11,12,13,14,0,1]);
  assert.equal(c.menus[0].choice,3);
  tap(c,0,left,left,left,gas);
  assert.equal(c.drivers[0].hero,14);
});

test('simultaneous previews cannot commit the same driver and Back releases the pick',()=>{
  const c=newCareer(), r=ram();
  r.set([0,1],0x29c);
  beginRound(c,4,r);
  tap(c,0,right);
  assert.deepEqual(c.menus.map(m=>m.choice),[3,3]);
  tap(c,0,gas);
  assert.equal(heroOwner(c,1,3),3);
  assert.equal(navigate(c,1,gas),false);
  assert.equal(c.drivers[1].hero,-1);
  tap(c,0,back);
  assert.equal(heroOwner(c,1,3),0);
  tap(c,1,gas);
  assert.equal(heroOwner(c,0,3),4);
  tap(c,0,gas,right,left,gas);
  assert.deepEqual(c.drivers.map(d=>d.hero),[2,3]);
});

test('a restored older shop reserves P1, P2 and a previously chosen native P3',()=>{
  const c=newCareer(), r=ram();
  c.nativeCount=3;
  c.drivers[0].hero=14;
  beginRound(c,4,r);
  delete c.round.originalHeroes;
  c.menus[1].choice=3;
  c.drivers[1].hero=3; // The old shop left this set after Back.
  r.set([3,4],0x29c);
  const saved=structuredClone(c);
  resizeRound(saved,4,r);
  assert.equal(saved.menus[1].choice,5);
  assert.equal(saved.drivers[1].hero,-1);
  assert.equal(heroOwner(saved,1,3),1);
  assert.equal(heroOwner(saved,1,4),2);
  assert.equal(heroOwner(saved,1,14),3);
  tap(saved,1,left,left,left,left,gas);
  assert.equal(saved.drivers[1].hero,13);
});

test('P4 can return after a seat change without losing their chosen driver to P3',()=>{
  const c=newCareer(), r=ram();
  r.set([0,1],0x29c);
  beginRound(c,4,r);
  tap(c,1,gas,gas,gas);
  resizeRound(c,3);
  tap(c,0,right,gas);
  resizeRound(c,4);
  assert.deepEqual(c.drivers.map(d=>d.hero),[4,3]);
  assert.equal(c.menus[1].page,'garage');
});
