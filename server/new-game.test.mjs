import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseCount,countScreen,creditMenus,finishTurn,menuSize} from '../scripts/career-reference.mjs';
import {newCareer,beginRound,navigate} from '../scripts/career-reference.mjs';

test('only the New Game count screen expands to four options',()=>{
  const r=new Uint8Array(0x20000);
  r[0x355]=12;
  r[0x1501]=r[0x1502]=0x55;
  assert(!countScreen(r));
  r[0x31b]=1;
  assert(countScreen(r));
  let choice=1;
  for(const next of [2,3,4,1]) {
    choice=chooseCount(r,choice,0x400,false);
    assert.equal(choice,next);
    assert.equal(r[0x13b8],Number(next>1));
  }
  assert.equal(chooseCount(r,1,0x800,false),4);
  assert.equal(chooseCount(r,4,0x800,true),4);
  r[0xbff]=2;
  assert(!countScreen(r));
  r[0xbff]=0;
  r[0x31c]=1;
  assert(!countScreen(r));
});

test('native wallets and parts survive a turn without touching the P2 backup',()=>{
  const u=new Uint8Array(menuSize);
  const c=newCareer();
  c.nativeCount=4;
  u.fill(42,4,30);
  const p=u.subarray(30,56);
  p.set([4,0,2,5,3,1,0,2,1,2,1]);
  p[12]=2;p[13]=4;p[18]=7;
  Object.assign(c.drivers[0],{cash:1345000,total:153,points:9});
  creditMenus(c,u);
  assert.deepEqual([...p.slice(19)],[0,0x50,0x34,1,9,0x53,1]);
  c.drivers[0].cash=0;
  finishTurn(c,u,2);
  assert.equal(c.drivers[0].cash,1345000);
  assert.deepEqual(c.drivers[0].levels,[3,1,0,2,1,3,6]);
  assert(u.subarray(4,30).every(x=>x===42));
  beginRound(c,4,new Uint8Array(0x20000));
  assert.equal(c.menus,null);
});

test('a late P4 can shop without reopening a completed native P3 turn',()=>{
  const c=newCareer();
  c.nativeCount=3;
  beginRound(c,4,new Uint8Array(0x20000));
  assert.equal(navigate(c,0,0x80),false);
  for(let i=0;i<4;i++) navigate(c,1,0x8000);
  assert.equal(c.menus,null);
  assert.equal(c.drivers[1].cash,2000);
});
