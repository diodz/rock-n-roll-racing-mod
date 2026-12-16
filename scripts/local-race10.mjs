// Private local build only. All quicksaves live in memory. Exercise the
// same local input, worker restore and worker save paths as the browser.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {sessionView} from '../web/new-game.js';
import {racePads} from './fixtures/race-pads.mjs';

const read=path=>new Uint8Array(readFileSync(new URL('../'+path,import.meta.url)));
const native=process.argv.includes('--native'),dir=native?'native/':'';
const {default:create}=await import('../web/build/'+dir+'rnr.js');
const wasm=read('.local/build/'+dir+'rnr.wasm'), title=read('.cache/'+(native?'native-':'')+'title.scsnap');
const m=await create({wasmBinary:wasm});
const check=ok=>assert.ok(ok,m.UTF8ToString(m._rnr_error())||'Local engine error');
check(m._rnr_boot());
const session=sessionView(m);
const bytes=(p,n)=>Buffer.from(m.HEAPU8.buffer,p,n);
const career=()=>bytes(m._rnr_career_ram(),0x20000);
function track() {
  const p=m._rnr_race_ram();
  assert.ok(m._rnr_race_active() && p && p!==m._rnr_career_ram());
  return bytes(p,0x20000);
}
function step(a=0,b=0) {
  m._rnr_native_race(m._rnr_race_active());
  m._rnr_play_input(a,b,0,0);
  const flags=m._rnr_play_local();
  check(flags>=0 && (flags&1));
  const count=m._rnr_read_audio();
  assert.ok(count);
  return bytes(m._rnr_pcm(),4*count);
}
function reset(legacy=false) {
  m._rnr_play_release();
  check(m._rnr_reset());
  if(legacy) advanceToTitle(m);
  else{
    m.FS.writeFile('/race.scsnap',title);
    check(m._rnr_title());
  }
  assert.equal(m._rnr_frame(),1045);
  assert.equal(m._rnr_race_active(),0);
  assert.equal(m._rnr_render_count(),0);
  assert.equal(m._rnr_race_ram(),0);
}
function save() {
  const size=m._rnr_state_size(), p=m._malloc(size);
  check(p);
  try {
    check(m._rnr_state_write(p,size));
    return {version:2,engine:native?'native15':undefined,seats:session.seats,series:null,bytes:m.HEAPU8.slice(p,p+size),
      pixels:Uint8Array.from(bytes(m._rnr_pixels(),256*224*4))};
  } finally {m._free(p);}
}
function resume(slot) {
  const p=m._malloc(slot.bytes.length);
  check(p);
  try {
    m.HEAPU8.set(slot.bytes,p);
    check(m._rnr_play_resume(p,slot.bytes.length,slot.seats));
    if(!native)m.HEAPU8.set(slot.pixels,m._rnr_pixels());
  } finally {m._free(p);}
}
function cameras(seats) {
  m._rnr_camera_reset();
  assert.equal(m._rnr_camera_begin(0,0,0),seats);
  return Array.from({length:seats},(_,i)=>{
    const p=m._rnr_camera_draw(i);
    check(p);
    const view=new Int32Array(m.HEAPU8.buffer,p,221);
    assert.equal(view[0],i);
    return Buffer.from(bytes(view[12],4*view[3]*view[4]));
  });
}

// A second Wasm instance lives behind the actual offline worker handlers.
// No timers, personal browser storage or network are needed for this path.
const messages=[];
globalThis.self=globalThis;
globalThis.postMessage=msg=>messages.push(structuredClone(msg));
const {advanceToTitle}=await import('../web/engine.js');
async function send(type,payload={},rejected=false) {
  messages.length=0;
  await self.onmessage({data:{...payload,type}});
  const get=name=>messages.find(x=>x.type===name);
  assert.ok(!get('error'),get('error')?.message);
  assert.equal(!!get('restoreFailed'),rejected,get('restoreFailed')?.message);
  return get;
}
const ready=(await send('load',native?{wasm,title}:{wasm,title,engine:'recovery'}))('ready');
assert.equal(ready.engine,native?'native15':'recovery');
const startup=(await send('save'))('saved');
assert.equal(startup.engine,native?'native15':undefined);
assert.equal(!!startup.pixels,!native);
await send('restore',{...startup,engine:native?undefined:'native15'},true);
assert.deepEqual((await send('save'))('saved').bytes,startup.bytes);

// Write an actual classic-sized session before enabling the larger slots.
// A menu in progress makes a mistaken reset to the title observable.
let legacy,legacyFrame;
if(!native) {
  reset(true);
  for(let f=1045;f<=1410;f++)step(f===1200?0x1000:f===1310||f===1330?0x400:0);
  legacy=save();
  legacyFrame=m._rnr_frame();
  assert.equal(legacy.bytes.length,m._rnr_classic_size());
}
check(m._rnr_independent(1));
check(m._rnr_native_flow(1));
check(m._rnr_native_menu(1));
check(m._rnr_native_shop(1));
check(m._rnr_native_results(1) && m._rnr_native_review(1) && m._rnr_native_opening(1));
if(!native) {
  assert.ok(m._rnr_state_size()>legacy.bytes.length);
  const migrated=await send('restore',legacy);
  assert.equal(migrated('frame').frame,legacyFrame);
  assert.equal(migrated('frame').cameras,undefined);
  assert.ok(bytes(m._rnr_menu_pixels(0,0),legacy.pixels.length).equals(Buffer.from(migrated('frame').pixels)));
  const upgraded=(await send('save'))('saved');
  assert.equal(upgraded.bytes.length,m._rnr_state_size());
  assert.deepEqual(upgraded.bytes.subarray(0,legacy.bytes.length),legacy.bytes);
  assert.ok(!upgraded.bytes.subarray(legacy.bytes.length).some(Boolean));
}

// A full save taken just before selecting the difficulty must rebuild
// its visible cursor even if the compatibility framebuffer was discarded.
reset();
const titleCPU=m._rnr_instructions();
for(let f=1045;f<=1500;f++)step(f===1200?0x1000:f===1350 || f===1400?0x8000:f===1490?0x800:0);
assert.equal(m._rnr_opening_active(),4);
assert.equal(m._rnr_instructions(),titleCPU);
assert.equal(career()[0x13b8],2);
const opening=save(),level=Buffer.from(bytes(m._rnr_menu_pixels(0,0),opening.pixels.length));
opening.pixels.fill(0);
const cold=await send('restore',opening);
assert.ok(level.equals(Buffer.from(cold('frame').pixels)));
assert.deepEqual((await send('save'))('saved').bytes,opening.bytes);
console.log('PASS local difficulty menu restore without a previous frame');

// Restore an in-progress career choice into the actual offline worker.
// Its parked frame still contains the first portrait. The visible card
// must be redrawn from the saved cursor, including mid-slide.
reset();
for(let f=1045;!m._rnr_menu_active();f++) {
  assert.ok(f<2500,'Career selection timeout');
  step(f===1200?0x1000:f===1350 || (f>=1400 && f%90===50)?0x8000:0);
}
const choosing=m._rnr_instructions();
step(0x100);
step();
assert.equal(m._rnr_instructions(),choosing);
assert.equal(m._rnr_play_status()>>>16&255,1);
const card=save(), offset=m._rnr_classic_size(), length=card.pixels.length;
const picture=Buffer.from(bytes(m._rnr_menu_pixels(0,0),length));
const viewed=await send('restore',card);
assert.ok(picture.equals(Buffer.from(viewed('frame').pixels)));
const held=(await send('save'))('saved');
assert.deepEqual(held.bytes,card.bytes);
// A malformed ID should fail before changing the live machine even
// with a valid checksum. Start from a different tick to detect mutation.
step();
const bad=save();
const data=new DataView(bad.bytes.buffer,bad.bytes.byteOffset,bad.bytes.byteLength);
data.setUint8(offset+7,255);
let hash=data.getUint32(0,true);
const sessionOffset=offset-88*4;
assert.equal(data.getUint32(sessionOffset+4,true),6);
for(let i=sessionOffset+8;i<offset+12;i+=4)hash=Math.imul(hash^data.getUint32(i,true),16777619);
data.setUint32(sessionOffset,hash,true);
await send('restore',bad,true);
assert.deepEqual((await send('save'))('saved').bytes,held.bytes);
console.log('PASS local driver selection restore, picture and invalid card rejection');

// Restore a moving claw without repurchasing the car. The legacy
// screenshot in this save still shows the parking position.
step(0x8000);
for(let t=0;!m._rnr_shop_active();t++) {
  assert.ok(t<500,'Dealer entry timeout');
  step();
}
assert.equal(career()[0x355],6);
const parked=m._rnr_instructions();
step(0x100);
step(0x100);
step();
step(0x8000);
for(let t=0;t<72;t++)step();
assert.equal(m._rnr_instructions(),parked);
assert.equal(career()[0x2a0],2);
const sold=save(), claw=Buffer.from(bytes(m._rnr_menu_pixels(0,0),length));
assert.ok(claw.equals(Buffer.from((await send('restore',sold))('frame').pixels)));
assert.deepEqual((await send('save'))('saved').bytes,sold.bytes);
step();
const damaged=save(), record=new DataView(damaged.bytes.buffer,damaged.bytes.byteOffset,damaged.bytes.byteLength);
assert.equal(record.getUint32(sessionOffset+4,true),8);
record.setUint8(offset+13,3); // no fourth showroom slot
hash=record.getUint32(0,true);
for(let i=sessionOffset+8;i<offset+20;i+=4)hash=Math.imul(hash^record.getUint32(i,true),16777619);
record.setUint32(sessionOffset,hash,true);
await send('restore',damaged,true);
assert.deepEqual((await send('save'))('saved').bytes,sold.bytes);
console.log('PASS local dealer purchase restore, picture and invalid slot rejection');

// Keep the garage visit and test a real offline worker restore on the
// manual review page. The player cannot promote with zero division points.
for(let t=0;!m._rnr_shop_active()||career()[0x355]!==10;t++){
  assert.ok(t<800,'Garage timeout');
  step();
}
step(0x100);step();step(0x100);step();step(0x8000);
for(let t=0;!m._rnr_review_active();t++){
  assert.ok(t<800,'Division review timeout');
  step();
}
step(0x100);step();
const review=save(),dock=Buffer.from(bytes(m._rnr_menu_pixels(0,0),length));
assert.ok(dock.equals(Buffer.from((await send('restore',review))('frame').pixels)));
assert.deepEqual((await send('save'))('saved').bytes,review.bytes);
step();
const broken=save(),v=new DataView(broken.bytes.buffer,broken.bytes.byteOffset,broken.bytes.byteLength);
assert.equal(v.getUint32(sessionOffset+4,true),12);
v.setUint8(offset+18,1); // forged qualification mask, with a matching checksum
hash=v.getUint32(0,true);
for(let i=sessionOffset+8;i<offset+28;i+=4)hash=Math.imul(hash^v.getUint32(i,true),16777619);
v.setUint32(sessionOffset,hash,true);
await send('restore',broken,true);
assert.deepEqual((await send('save'))('saved').bytes,review.bytes);
console.log('PASS local review restore, picture and forged qualification rejection');

function enter(seats) {
  reset();
  for(let f=1045;!m._rnr_race_active();f++) {
    assert.ok(f<3800,'Versus grid timeout');
    const confirm=f>=1400 && f%90===50?0x8000:0;
    const down=f===1310 || f===1330 || (seats===2 && f===1450);
    step(f===1200?0x1000:down?0x400:confirm,confirm);
  }
  assert.equal(career()[0x31c],1,'Expected Versus');
  assert.equal(career()[0xbff],seats);
  assert.equal(m._rnr_render_count(),seats);
  assert.equal(track()[0xbef],48);
}

function drive(count) {
  const audio=createHash('sha256');
  const cpu=m._rnr_instructions();
  for(let i=0;i<count;i++) {
    assert.equal(m._rnr_instructions(),cpu);
    audio.update(step(...racePads(track())));
  }
  return {pcm:audio.digest('hex'),hash:m._rnr_state_hash(),frame:m._rnr_frame()};
}

async function roundTrip(seats) {
  const frame=m._rnr_frame(), hash=m._rnr_state_hash(), pixels=cameras(seats);
  const slot=save();
  const restored=await send('restore',slot);
  const image=restored('frame');
  assert.equal(image.frame,frame);
  assert.equal(image.cameras.length,seats);
  image.cameras.forEach((c,i)=>assert.ok(pixels[i].equals(Buffer.from(c)),'P'+(i+1)+' camera mismatch'));
  assert.equal(restored('restored').multiplayer,seats===2);
  const saved=(await send('save'))('saved');
  assert.deepEqual(saved.bytes,slot.bytes);
  const damaged=structuredClone(saved);
  damaged.bytes[m._rnr_classic_size()+8]^=1;
  await send('restore',damaged,true);
  assert.deepEqual((await send('save'))('saved').bytes,saved.bytes,'Failed restore changed live session');
  const restarted=await send('reset');
  assert.equal(restarted('frame').frame,1045);
  assert.equal(restarted('frame').cameras,undefined);
  reset();
  resume(saved);
  assert.equal(m._rnr_state_hash(),hash);
  assert.equal(m._rnr_frame(),frame);
  assert.equal(m._rnr_render_count(),seats);
  return slot;
}

for(const seats of [1,2]) {
  enter(seats);
  drive(231);
  assert.equal(track()[0xbef],0);
  const position=()=>Buffer.from(track().subarray(0xdc,0xfa));
  const before=position();
  const owner=buttons=>seats===1?step(buttons):step(0,buttons);
  owner(0x1000);
  const paused=cameras(seats);
  step();
  owner(0x400);
  const selected=cameras(seats);
  assert.ok(paused.every((p,i)=>!p.equals(selected[i])),'Pause selection did not change');
  await roundTrip(seats);
  for(let f=0;f<24;f++)step(seats===2?0x8000:0);
  assert.ok(position().equals(before),'Paused cars moved');
  owner(0x80); // Cancel retirement and resume.
  drive(48);
  assert.ok(!position().equals(before),'Race did not resume');
  const slot=await roundTrip(seats);
  const trace=drive(123);
  resume(slot);
  assert.deepEqual(drive(123),trace,'Quicksave replay diverged');

  const cpu=m._rnr_instructions();
  let places;
  for(let i=0;m._rnr_race_active();i++) {
    assert.ok(i<18000,'Versus finish timeout');
    assert.equal(m._rnr_instructions(),cpu);
    const r=track();
    if(!r[0xef1] && (seats===1 || !r[0xef2]))places=Array.from(r.subarray(0xefd,0xf01));
    step(...racePads(r));
  }
  assert.equal(m._rnr_instructions(),cpu,'Compatibility CPU ran while returning to the podium');
  assert.deepEqual(places?.toSorted(),[0,1,2,3]);
  const r=career(), podium=()=>r[0x355]===18 && r[0x356]===6;
  for(let i=0;i<400 && !podium();i++)step();
  assert.ok(podium(),'Missing Versus results');
  assert.deepEqual([...r.subarray(0xc39,0xc3d)],places);
  console.log('PASS local Versus',seats+'P, pause, reset, active saves, replay and podium');
}
console.log(native?'PASS native local quicksaves and branch rejection':'PASS classic-sized local quicksave and worker migration');
