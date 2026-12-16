const keys = [
  // Up, down, left, right, B (gas), A, Y, X, L, R, Start, Select.
  ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','KeyD','KeyF','KeyA','KeyS','KeyE','KeyR','KeyG','KeyT'],
  ['KeyI','KeyK','KeyJ','KeyL','KeyZ','KeyX','KeyC','KeyV','KeyU','KeyO','Enter','Space'],
  ['Digit8','Digit5','Digit4','Digit6','Digit1','Digit2','Digit3','Digit0','Digit7','Digit9','Minus','Equal'],
  ['Numpad8','Numpad5','Numpad4','Numpad6','Numpad1','Numpad2','Numpad3','Numpad0','Numpad7','Numpad9','NumpadEnter','NumpadDecimal']
];
const mask = [2048,1024,512,256,32768,128,16384,64,32,16,4096,8192];
const buttons = [12,13,14,15,0,1,2,3,4,5,9,8];
const slots = [null,null,null,null];
const keyboard=[0,0,0,0];
const pads=[0,0,0,0];
const disabled=new Set();
let local=[true,true,false,false];
let guestIndex=null, previousMasks=new Map(), sticks=new Set();

// Only the held word carries this preference. The simulation decides whether
// a particular tick is racing, including when it is replayed after rollback.
export const AUTO_GAS=8;
const gasKey=i=>'rnr.autoGas.'+i;
const automatic=slots.map((_,i)=>{
  try {return localStorage.getItem(gasKey(i))!=='off';} catch {return true;}
});
export function autoGas(i) {return automatic[i];}
export function setAutoGas(i,enabled) {
  if(!Number.isInteger(i) || i<0 || i>=slots.length) return;
  automatic[i]=!!enabled;
  try {localStorage.setItem(gasKey(i),enabled?'on':'off');} catch { /* Session only. */ }
}
export function driver(i,bits) {return bits|(automatic[i]?AUTO_GAS:0);}

export function gasLabel(i,seat) {
  return (seat?'P'+seat+' · ':'')+'Auto gas '+(autoGas(i)?'on':'off');
}
export function gasButton(i,seat,onChange) {
  const b=document.createElement('button');
  b.type='button';
  b.className='auto-gas';
  function refresh() {
    b.textContent=gasLabel(i,seat);
    b.setAttribute('aria-pressed',String(autoGas(i)));
  }
  b.onclick=()=>{setAutoGas(i,!autoGas(i));refresh();onChange?.();};
  refresh();
  return b;
}
let gasTimer;
export function toggleGas(i,seat) {
  setAutoGas(i,!autoGas(i));
  const status=document.getElementById('gasStatus');
  status.textContent=gasLabel(i,seat);
  status.hidden=false;
  clearTimeout(gasTimer);
  gasTimer=setTimeout(()=>status.hidden=true,1800);
}

function stickClicks(devices) {
  const held=new Set(), clicks=new Set();
  for(const p of devices) if(p.mapping==='standard' && buttonDown(p.buttons[10])) {
    held.add(p.index);
    if(!sticks.has(p.index)) clicks.add(p.index);
  }
  sticks=held;
  return clicks;
}

export function player(n) { return keyboard[n]|pads[n]; }
export function clear() { keyboard.fill(0); pads.fill(0); }
export function key(e) {
  if (e.type==='keydown' && (e.metaKey || e.ctrlKey || e.altKey)) return false;
  for (let n=0;n<keys.length;n++) {
    if (!local[n]) continue;
    const index=keys[n].indexOf(e.code);
    if (index===-1) continue;
    if (e.type==='keydown') keyboard[n]|=mask[index];
    else keyboard[n]&=~mask[index];
    return true;
  }
  return false;
}
function readPads() {
  try {
    if(typeof navigator.getGamepads!=='function') return null;
    return Array.from(navigator.getGamepads()).filter(p=>p?.connected && p.buttons?.length &&
      (p.mapping==='standard' || (!p.mapping && (p.buttons.length>=4 || /xbox|xinput/i.test(p.id)))));
  } catch {
    // A browser can block the Gamepad API. Keyboard and touch must still work.
    return null;
  }
}
function buttonDown(button) {
  return typeof button==='number'?button>.5:!!button?.pressed || button?.value>.5;
}
function gamepadMask(p) {
  if(!p) return 0;
  const axes=p.axes || [];
  let bits=0;
  for(let i=0;i<mask.length;i++) if(buttonDown(p.buttons[buttons[i]])) bits|=mask[i];
  const directions=(x,y)=>{
    if(x<-.45) bits|=512;
    if(x>.45) bits|=256;
    if(y<-.45) bits|=2048;
    if(y>.45) bits|=1024;
  };
  directions(axes[0],axes[1]);
  // Some raw layouts expose the D-pad as a pair of hat axes.
  if(!p.mapping && p.buttons.length<16 && axes.length===8) directions(axes[6],axes[7]);
  return bits;
}

// A guest has one seat. Keep the controller they actually use even when a
// second Bluetooth device occupied a lower gamepad index on the phone.
export function pollGuest() {
  const devices=readPads();
  const available=devices || [];
  const clicks=stickClicks(available);
  const states=new Map(available.map(p=>[p.index,gamepadMask(p)]));
  let selected=available.find(p=>p.index===guestIndex) || available[0];
  for(const p of available) {
    const current=states.get(p.index);
    if((current && current!==previousMasks.get(p.index)) || clicks.has(p.index)) selected=p;
  }
  previousMasks=states;
  guestIndex=selected?.index ?? null;
  pads[0]=states.get(guestIndex) || 0;
  pads.fill(0,1);
  return {available:devices!==null, connected:!!selected, name:selected?.id || 'Gamepad',
    standard:selected?.mapping==='standard', bits:pads[0], autoToggle:clicks.has(guestIndex)};
}

// The configuration API uses one-based player numbers. The simulation
// continues to call player(0) for P1, player(1) for P2, and so on.
export function configureSeats(count, remoteSeats=[]) {
  if (!Number.isInteger(count) || count<2 || count>4 || !Array.isArray(remoteSeats) ||
      remoteSeats.some(seat=>!Number.isInteger(seat) || seat<1 || seat>count)) return false;
  local=slots.map((_,i)=>i<count && !remoteSeats.includes(i+1));
  for (let i=0;i<slots.length;i++) {
    if (local[i]) continue;
    slots[i]=null;
    keyboard[i]=pads[i]=0;
  }
  poll();
  return true;
}

function updatePads(detected) {
  // Keep a controller in its seat when another controller disconnects.
  const devices=new Map(detected.map(p=>[p.index,p]));
  for (const id of disabled) if (!devices.has(id)) disabled.delete(id);
  for (let i=0;i<slots.length;i++) if (!devices.has(slots[i])) slots[i]=null;
  for(const p of detected) {
    if (disabled.has(p.index) || slots.includes(p.index)) continue;
    const free=slots.findIndex((id,i)=>local[i] && id===null);
    if (free===-1) break;
    slots[free]=p.index;
  }
  for (let i=0;i<slots.length;i++) pads[i]=gamepadMask(devices.get(slots[i]));
}

// 0 keeps a controller unused until disconnected. null restores automatic
// assignment. Moving a seated controller onto another swaps their places.
export function assignPad(index,seat) {
  if (seat!==null && seat!==0 && (!Number.isInteger(seat) || !local[seat-1])) return false;
  const detected=readPads() || [];
  updatePads(detected);
  if (!detected.some(p=>p.index===index)) return false;
  const old=slots.indexOf(index);
  if (old!==-1) slots[old]=seat ? slots[seat-1] : null;
  if (seat===0) disabled.add(index);
  else disabled.delete(index);
  if (seat) slots[seat-1]=index;
  updatePads(detected);
  return true;
}

export function gamepads() {
  const detected=readPads() || [];
  updatePads(detected);
  return detected.map(p=>({index:p.index,name:p.id || 'Gamepad',seat:slots.indexOf(p.index)+1}));
}

// Keep the host's menu controller usable even when its driver moves online.
// This reads the physical device without routing it to a reserved seat.
export function menuPad(index) {
  return gamepadMask(readPads()?.find(p=>p.index===index));
}

// The Family lobby is controlled on the creator's device. Bluetooth pads may
// reconnect at a different index. Don't assign seats or consume the L3 edge
// while checking Start. null allows the lobby to stop polling between events.
export function lobbyStart() {
  const devices=readPads();
  return devices?.length ? devices.some(p=>buttonDown(p.buttons[9])) : null;
}

// One pointer per finger, not one pointer per button. Releasing a finger
// must leave the others intact even if both were pressing the same action.
export function touchController(root,onChange) {
  const fingers=new Map();
  const buttons=Array.from(root.querySelectorAll('[data-bit]'));
  let bits=0;
  function update(notify=true) {
    let next=0;
    for(const finger of fingers.values())next|=finger.bit;
    if(next===bits)return;
    bits=next;
    for(const b of buttons)b.classList.toggle('held',!!(bits&Number(b.dataset.bit)));
    if(notify)onChange();
  }
  for(const b of buttons)b.addEventListener('pointerdown',e=>{
    if(root.hidden || e.button!==0)return;
    e.preventDefault();
    try{b.setPointerCapture(e.pointerId);}catch{/* Window still sees pointerup/cancel. */}
    const bit=Number(b.dataset.bit);
    fingers.set(e.pointerId,{bit,cross:bit&0xf00?b.closest('.cross'):null});
    update();
  });
  root.addEventListener('contextmenu',e=>e.preventDefault());
  // Allow one thumb to steer across the D-pad. Action buttons remain held
  // during a small drift so a steering change can't interrupt a second thumb.
  window.addEventListener('pointermove',e=>{
    const finger=fingers.get(e.pointerId);
    if(!finger?.cross)return;
    const hit=document.elementFromPoint(e.clientX,e.clientY);
    const bit=hit && finger.cross.contains(hit)?Number(hit.dataset.bit)||0:0;
    if(bit!==finger.bit){finger.bit=bit;update();}
  },true);
  for(const name of ['pointerup','pointercancel','lostpointercapture']){
    window.addEventListener(name,e=>{if(fingers.delete(e.pointerId))update();},true);
  }
  return {
    get bits(){return bits;},
    clear(){fingers.clear();update(false);}
  };
}

export function poll(onToggle) {
  const devices=readPads() || [];
  updatePads(devices);
  for(const id of stickClicks(devices)) {
    const seat=slots.indexOf(id);
    if(seat>=0) onToggle?.(seat);
  }
  return slots.map((id,i)=>id!==null ? 'P'+(i+1)+' connected' : '').filter(Boolean).join(' · ');
}
