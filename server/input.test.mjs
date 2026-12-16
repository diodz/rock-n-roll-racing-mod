import test from 'node:test';
import assert from 'node:assert/strict';

// Fresh module state and a controllable set of connected gamepads per test.
let count=0;
async function fixture(t, ...devices) {
  const input=await import('../web/input.js?case='+ ++count);
  const navigator={getGamepads:()=>devices};
  const original=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{value:navigator,configurable:true});
  t.after(()=>{
    if (original) Object.defineProperty(globalThis,'navigator',original);
    else delete globalThis.navigator;
  });
  return {
    ...input,devices,navigator,
    bits:()=>[0,1,2,3].map(input.player),
    seats:()=>input.gamepads().map(device=>device.seat),
  };
}
function pad(index,button,mapping='standard') {
  return {
    index,connected:true,id:'Gamepad '+index,mapping,axes:[0,0],
    buttons:Array.from({length:17},(_,i)=>({pressed:i===button})),
  };
}

test('default controls remain two-player and retain the second controller on disconnect',async t=>{
  const i=await fixture(t,pad(7,0),pad(3,14));
  assert.equal(i.poll(),'P1 connected · P2 connected');
  assert.deepEqual(i.gamepads(),[
    {index:7,name:'Gamepad 7',seat:1}, {index:3,name:'Gamepad 3',seat:2},
  ]);
  assert.equal(i.key({type:'keydown',code:'Digit1'}),false);
  i.key({type:'keydown',code:'KeyG'});
  i.key({type:'keydown',code:'KeyZ'});
  assert.deepEqual(i.bits(),[0x9000,0x8200,0,0]);
  i.clear();
  i.devices.shift();
  assert.equal(i.poll(),'P2 connected');
  assert.deepEqual(i.bits(),[0,0x200,0,0]);
});

test('all 48 physical keys are distinct and map to the correct player and button',async t=>{
  const i=await fixture(t);
  i.configureSeats(4);
  const layouts=[
    'ArrowUp ArrowDown ArrowLeft ArrowRight KeyD KeyF KeyA KeyS KeyE KeyR KeyG KeyT',
    'KeyI KeyK KeyJ KeyL KeyZ KeyX KeyC KeyV KeyU KeyO Enter Space',
    'Digit8 Digit5 Digit4 Digit6 Digit1 Digit2 Digit3 Digit0 Digit7 Digit9 Minus Equal',
    'Numpad8 Numpad5 Numpad4 Numpad6 Numpad1 Numpad2 Numpad3 Numpad0 Numpad7 Numpad9 NumpadEnter NumpadDecimal',
  ];
  const masks=[0x800,0x400,0x200,0x100,0x8000,0x80,0x4000,0x40,0x20,0x10,0x1000,0x2000];
  for (const [player,layout] of layouts.entries()) {
    for (const [button,code] of layout.split(' ').entries()) {
      assert.equal(i.key({type:'keydown',code}),true);
      assert.deepEqual(i.bits(),[0,1,2,3].map(n=>n===player?masks[button]:0),code);
      i.key({type:'keyup',code,ctrlKey:true});
      assert.deepEqual(i.bits(),[0,0,0,0]);
    }
  }
  for (const code of ['KeyD','KeyZ','Digit1','Numpad1','Numpad6']) i.key({type:'keydown',code});
  assert.deepEqual(i.bits(),[0x8000,0x8000,0x8000,0x8100]);
  i.configureSeats(4,[2,4]);
  assert.deepEqual(i.bits(),[0x8000,0,0x8000,0]);
  assert.equal(i.key({type:'keydown',code:'KeyZ'}),false);
  i.configureSeats(2);
  assert.deepEqual(i.bits(),[0x8000,0,0,0]);
});

test('pads fill local seats only and remote transitions release stale state',async t=>{
  const i=await fixture(t,pad(3,0),pad(6,15),pad(10,14),pad(15,9));
  assert.equal(i.configureSeats(4,[2]),true);
  assert.deepEqual(i.seats(),[1,3,4,0]);
  assert.equal(i.assignPad(6,2),false);
  assert.equal(i.assignPad(44,3),false);
  assert.deepEqual(i.bits(),[0x8000,0,0x100,0x200]);
  assert.equal(i.configureSeats(4,[]),true);
  assert.deepEqual(i.seats(),[1,3,4,2]);
  assert.equal(i.configureSeats(3,[3]),true);
  assert.deepEqual(i.bits(),[0x8000,0x1000,0,0]);
  assert.deepEqual(i.seats(),[1,0,0,2]);
  for (const bad of [[1],[5],[2.5],[4,[0]],[3,[4]],[3,['3']],[4,null]]) {
    assert.equal(i.configureSeats(...bad),false);
  }
  assert.deepEqual(i.seats(),[1,0,0,2]);
});

test('P1 can move online without losing the host setup controller',async t=>{
  const i=await fixture(t,pad(7,0),pad(3,14));
  i.poll();
  assert(i.configureSeats(3,[1,2]));
  assert.deepEqual(i.bits(),[0,0,0x8000,0]);
  assert.equal(i.key({type:'keydown',code:'KeyD'}),false);
  assert(i.configureSeats(4,[1,2,3,4]));
  assert.deepEqual(i.seats(),[0,0]);
  assert.deepEqual(i.bits(),[0,0,0,0]);
  assert.equal(i.menuPad(7),0x8000);
  assert.equal(i.menuPad(123),0);
});

test('one pad can drive P3 alongside two keyboards, swap, disable and return to auto',async t=>{
  const i=await fixture(t,pad(9,0));
  i.configureSeats(3);
  i.key({type:'keydown',code:'ArrowLeft'});
  i.key({type:'keydown',code:'KeyL'});
  assert.equal(i.assignPad(9,3),true);
  i.poll();
  assert.deepEqual(i.bits(),[0x200,0x100,0x8000,0]);
  i.devices.push(pad(2,9));
  assert.deepEqual(i.seats(),[3,1]);
  assert.equal(i.assignPad(2,3),true);
  assert.deepEqual(i.seats(),[1,3]);
  assert.equal(i.assignPad(9,0),true);
  i.poll();
  assert.deepEqual(i.seats(),[0,3]);
  assert.deepEqual(i.bits(),[0x200,0x100,0x1000,0]);
  assert.equal(i.assignPad(9,null),true);
  assert.deepEqual(i.seats(),[1,3]);
  assert.equal(i.assignPad(2,null),true);
  assert.deepEqual(i.seats(),[1,2]);
});

test('guest can change active controllers and continue with keyboard when access is blocked',async t=>{
  const i=await fixture(t,pad(0),pad(1,0,''));
  const first=i.pollGuest();
  assert.equal(first.name,'Gamepad 1');
  assert.equal(first.bits,0x8000);
  assert.deepEqual(i.bits(),[0x8000,0,0,0]);
  i.devices[0]=pad(0,15);
  assert.equal(i.pollGuest().bits,0x100);
  i.navigator.getGamepads=()=>{ throw Error('Unavailable'); };
  i.key({type:'keydown',code:'KeyD'});
  assert.equal(i.pollGuest().available,false);
  assert.deepEqual(i.bits(),[0x8000,0,0,0]);
});

test('auto gas is per local slot and never appears on physical controls',async t=>{
  const i=await fixture(t,pad(7,0),pad(3));
  i.configureSeats(4,[2]);
  assert.deepEqual([0,1,2,3].map(i.autoGas),[true,true,true,true]);
  assert.equal(i.driver(0,i.player(0)),0x8008);
  i.setAutoGas(0,false);
  assert.equal(i.driver(0,i.player(0)),0x8000);
  assert.equal(i.driver(2,i.player(2)),8);
  assert.equal(i.menuPad(7),0x8000);
  assert.deepEqual(i.bits(),[0x8000,0,0,0]);
  i.clear();
  assert.equal(i.autoGas(0),false);
});

test('L3 follows the assigned seat, triggers once per press and ignores raw or disabled pads',async t=>{
  const i=await fixture(t,pad(4),pad(9),pad(6,undefined,''));
  i.configureSeats(4,[2]);
  const clicks=[], poll=()=>i.poll(n=>clicks.push(n));
  for(const p of i.devices)p.buttons[10].pressed=true;
  poll();poll();
  assert.deepEqual(clicks,[0,2]);
  i.assignPad(4,0);
  i.assignPad(9,1);
  poll();
  for(const p of i.devices)p.buttons[10].pressed=false;
  poll();
  for(const p of i.devices)p.buttons[10].pressed=true;
  poll();
  assert.deepEqual(clicks,[0,2,0]);
  assert.deepEqual(i.bits(),[0,0,0,0]);
});

test('single-seat guest can select an idle gamepad with L3',async t=>{
  const i=await fixture(t,pad(1),pad(2));
  assert.equal(i.pollGuest().autoToggle,false);
  i.devices[1].buttons[10].pressed=true;
  const selected=i.pollGuest();
  assert.equal(selected.name,'Gamepad 2');
  assert.equal(selected.autoToggle,true);
  assert.equal(selected.bits,0);
  assert.equal(i.pollGuest().autoToggle,false);
});

test('lobby accepts sparse hot-plugged pads without spending an L3 edge or assigning seats',async t=>{
  const i=await fixture(t,null,pad(1),null,pad(3,9));
  assert.equal(i.lobbyStart(),true);
  assert.deepEqual(i.bits(),[0,0,0,0]);
  i.devices[3].buttons[10].pressed=true;
  assert.equal(i.lobbyStart(),true);
  assert.equal(i.pollGuest().autoToggle,true);
  i.devices[3].connected=false;
  assert.equal(i.lobbyStart(),false);
  assert.equal(i.pollGuest().bits,0);
  i.devices[1]=null;
  assert.equal(i.lobbyStart(),null);
  i.devices[2]=pad(2,9,'');
  assert.equal(i.lobbyStart(),true);
  assert.equal(i.pollGuest().bits,4096);
  i.navigator.getGamepads=()=>{throw Error('Browser permission denied');};
  assert.equal(i.lobbyStart(),null);
  assert.equal(i.pollGuest().connected,false);
});

test('a raw controller can reconnect on another index with a hat axis and numerical buttons',async t=>{
  const i=await fixture(t,null,pad(1,14));
  assert.equal(i.pollGuest().bits,512);
  i.devices[1]={...pad(1),buttons:[]};
  assert.equal(i.pollGuest().connected,false);
  i.devices.push({...pad(2,undefined,''),buttons:[1,0,0,0],axes:[0,0,0,0,0,0,1,-1]});
  assert.equal(i.pollGuest().bits,32768|256|2048);
  i.devices.pop();
  assert.equal(i.pollGuest().bits,0);
});
