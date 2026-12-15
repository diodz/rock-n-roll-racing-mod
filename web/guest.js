import * as input from './input.js';
import { joinOnline } from './net/relay.js';
import {displaySettings,presenter} from './display.js';

const $ = id => document.getElementById(id);
const canvas = $('game');
const screenFilter=presenter(canvas,{guest:true,onRestore:()=>graphics.update(),onFailure(){
  graphics.readout.textContent='GPU filter unavailable. Showing the incoming picture.';
}});
const graphics=displaySettings($('displaySettings'),{guest:true,change(prefs,held){
  graphics.readout.textContent='Display filter on this device. The host sets the race view.';
  screenFilter.paint(prefs,null,held);
  if(screenFilter.failed&&prefs.mode!=='original')graphics.readout.textContent='GPU filter unavailable. Showing the incoming picture.';
}});
canvas.addEventListener('rnr-frame',()=>{
  canvas.parentElement.dataset.aspect=canvas.dataset.aspect;
  screenFilter.paint(graphics.prefs,null,graphics.comparing);
});
graphics.update();
let session, secret, frame, connected = false, muted = false;
const mobile = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer:coarse)').matches;
let hasPad=false, showTouch=mobile, hostPaused=false, waiting=false, blurred=false, wasDriving=false, lastBits=-1;
let padLost=false, gasTimer;
const held=new Map();
const padKeys={up:2048,down:1024,left:512,right:256,gas:32768,b:128,x:16384,y:64,
  lb:32,rb:16,start:4096,select:8192};
const targets=Array.from($('touch').querySelectorAll('[data-key]'));
const buttons=targets.map(node=>[node,padKeys[node.dataset.key]]);
const describe=bits=>Object.entries(padKeys).filter(([,bit])=>bits&bit)
  .map(([name])=>name==='gas'?(input.autoGas(0)?'A / Coast':'A / Gas'):name.toUpperCase()).join(' + ');
document.body.classList.toggle('compact',mobile);
if(typeof AudioContext!=='function') {
  $('volume').disabled=true;
  $('volume').setAttribute('aria-label','Audio unavailable in this browser');
  $('volume').querySelector('use').setAttribute('href','#quiet');
}
// Ordinary link previews never receive the fragment. Avoid consuming the
// single-use invitation in scripted previews, prerenders or background tabs.
const preview = /facebookexternalhit|linkpreview|skypeuripreview|bot\b/i.test(navigator.userAgent);
function openWhenVisible() {
  if (!secret || session || preview || window.top !== window || document.prerendering ||
      document.visibilityState !== 'visible') return;
  requestAnimationFrame(connect);
}

// A fresh invitation can change only the fragment of an already open tab.
function readInvitation() {
  if (!location.hash) return;
  const match = /^#play=([A-Za-z0-9_-]{43})$/.exec(location.hash);
  history.replaceState(null, '', location.pathname + location.search);
  if (session) return;
  if (!match) {
    secret = null;
    $('hint').textContent = 'Invalid invitation. Ask your host for a fresh link.';
    return;
  }
  secret = match[1];
  $('hint').textContent = 'Connecting to your host…';
  $('mode').textContent = 'Connecting…';
  notice('');
  openWhenVisible();
}
window.addEventListener('hashchange', readInvitation);
document.addEventListener('prerenderingchange', openWhenVisible);
window.addEventListener('pageshow', openWhenVisible);

function notice(message) {
  $('notice').textContent = message || '';
  $('notice').hidden = !message;
}

function showGasStatus(text) {
  clearTimeout(gasTimer);
  $('gasStatus').textContent=text;
  $('gasStatus').hidden=false;
  gasTimer=setTimeout(()=>$('gasStatus').hidden=true,2400);
}
function gasLabels() {
  const auto=input.autoGas(0);
  $('autoGas').checked=auto;
  const label=auto?'Coast / confirm':'Accelerate / confirm';
  $('gasKey').textContent=label;
  $('gasAction').textContent=label;
  const button=document.querySelector('[data-key=gas]');
  const shopping=document.body.classList.contains('shopping');
  button.querySelector('small').textContent=shopping?'Select':auto?'Coast':'Gas';
  button.setAttribute('aria-label',shopping?'A, select':auto?'A, coast or confirm':'A, accelerate or confirm');
}
function setAuto(enabled) {
  input.setAutoGas(0,enabled);
  gasLabels();
  if(canDrive()) {
    showGasStatus(enabled?'Auto gas on · Hold A to coast':'Auto gas off · Hold A to accelerate');
    sample();
  }
}
$('autoGas').onchange=event=>setAuto(event.target.checked);
gasLabels();

function highlight(bits) {
  if(bits===lastBits) return;
  lastBits=bits;
  for(const [node,bit] of buttons) node.classList.toggle('held',!!(bits&bit));
}
function release() {
  input.clear();
  held.clear();
  highlight(0);
  if (connected) session?.sendInput(0,false);
}

function canDrive() {
  return connected && !document.hidden && !blurred && (mobile || document.hasFocus()) && !$('help').open;
}
function sample() {
  if(!canDrive()) return;
  let bits=input.player(0);
  for(const bit of held.values()) bits|=bit;
  highlight(bits);
  if(hostPaused || waiting || (padLost && !bits)) {
    session?.sendInput(0,false);
    return;
  }
  if(padLost) {
    padLost=false;
    $('gasStatus').hidden=true;
  }
  session?.sendInput(bits,input.autoGas(0));
}
function updateText(id,value) {
  if($(id).textContent!==value) $(id).textContent=value;
}
function layout() {
  const showing=connected && showTouch;
  if(!showing) held.clear();
  document.body.classList.toggle('touch',showing);
  $('touch').hidden=!showing;
  $('toggleTouch').hidden=!connected;
  $('toggleTouch').setAttribute('aria-pressed',String(showing));
  $('toggleTouch').title=showing?'Hide touch controls':'Show touch controls';
  $('padState').hidden=!connected;
}
function checkPad() {
  const pad=input.pollGuest();
  // Keep a manual Touch choice until a controller connects or disconnects.
  // Only clear hidden touch input. The first gamepad press still goes through.
  if(pad.connected!==hasPad) {
    hasPad=pad.connected;
    showTouch=mobile && !hasPad;
    if(!hasPad && connected) {
      // A dropped Bluetooth controller must not leave the car accelerating.
      padLost=true;
      release();
      showGasStatus('Controller lost · Press a control to resume');
    }
    layout();
  }
  if(pad.autoToggle && !blurred) setAuto(!input.autoGas(0));
  const xbox=/xbox|045e|xinput/i.test(pad.name);
  const title=xbox?'Xbox':'Controller';
  const label=pad.connected ? (pad.bits?describe(pad.bits):title+' connected')
    : pad.available?(showTouch?'Touch controls':'Press a controller button'):'Gamepad unavailable';
  updateText('padState',label);
  $('padState').classList.toggle('detected',pad.connected);
  if($('help').open) {
    updateText('padName',pad.connected?pad.name:pad.available?'No controller detected':'Browser gamepad access unavailable');
    updateText('padTest',pad.connected?(describe(pad.bits) || (pad.standard?'Ready · Press a button':'Basic layout · Press a button'))
      :pad.available?'Press Xbox A or move the stick.':'Use the on-screen controls.');
  }
}

function poll() {
  if(!document.hidden && (!blurred || $('help').open)) checkPad();
  const driving=canDrive();
  if(driving) sample();
  else if(wasDriving) release();
  wasDriving=driving;
  if (connected || $('help').open) frame = requestAnimationFrame(poll);
}
function onPause(value) {
  hostPaused=value;
  $('paused').hidden=!value;
  $('gridWait').hidden=value || !waiting;
  if(value) release();
}

function onGridWait(value,shopping=false) {
  document.body.classList.toggle('shopping',shopping);
  gasLabels();
  waiting=value;
  $('gridWait').hidden=hostPaused || !value;
  if(value) release();
}

function onState({ status, message, seat=2, seats=2 }) {
  connected = status === 'connected';
  const joining = status === 'connecting';
  const finished = !connected && !joining;
  document.body.classList.toggle('active', connected);
  $('stage').hidden = !connected;
  $('hero').hidden = connected;
  $('dot').hidden = !connected;
  $('full').hidden = !connected || !document.fullscreenEnabled;
  $('leave').hidden = finished;
  $('mode').textContent = connected ? 'Player '+seat : joining ? 'Connecting…' :
    status === 'error' ? 'Connection failed' : 'Disconnected';
  if(connected) {
    const help=seat===1?'You drive P1. After the host continues, choose the difficulty. Pick a driver, buy a car and select Start Race on your turns. Use A or D to confirm.':
      seats>2?'Choose a driver, buy a car and select Start Race on your turns. Steer with the arrows. Use A or D to confirm, B or F to go back.':
      'Choose your driver and car in turn with P1. Select Start Race. Your own view appears at the grid.';
    $('seatHelp').textContent=help;
    canvas.setAttribute('aria-label','Player '+seat+' race view');
    if(seats>2 || seat===1) {
      message=help;
    }
  }
  hostPaused=false;
  padLost=false;
  $('gasStatus').hidden=true;
  $('paused').hidden=true;
  $('gridWait').textContent='P'+seat+' · Waiting for your turn';
  onGridWait(false);
  if(connected) checkPad();
  layout();
  notice(connected && mobile && seats===2 && seat===2?'Press A to confirm. Steer with the left stick or arrows. Toggle Auto gas in Controls or with L3.':message);
  cancelAnimationFrame(frame);
  if (connected || $('help').open) frame = requestAnimationFrame(poll);
  if (finished) {
    session = null;
    release();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    $('hint').textContent = 'Open a fresh link from your host to reconnect.';
  }
}

function connect() {
  if (!secret || session || document.prerendering || document.visibilityState !== 'visible') return;
  try {
    const joined = joinOnline({ canvas, secret, onState, onPause, onGridWait });
    // A setup failure can fire onState synchronously.
    if (!$('leave').hidden) {
      session = joined;
      session.setMuted(muted);
    }
  } catch {
    onState({ status: 'error', message: 'Could not join. Ask the host for a new link.' });
  } finally {
    secret = null;
  }
}

function leave() {
  if (!session) return;
  release();
  session?.leave();
  if (session) onState({ status: 'closed' });
}

$('leave').onclick = leave;
window.addEventListener('pagehide', leave);
window.addEventListener('blur', () => {blurred=true;release();});
window.addEventListener('focus', () => {blurred=false;});
window.addEventListener('pointerdown',()=>{blurred=false;},true);
// On iOS, returning to Safari after an interruption can require a fresh
// user gesture before the audio context will run again.
window.addEventListener('pointerup',()=>{if(!muted) session?.resume();},true);
window.addEventListener('keydown',e=>{if(!e.repeat && !muted) session?.resume();},true);
document.addEventListener('visibilitychange', () => {
  if(document.hidden) release();
  else {
    openWhenVisible();
    if(mobile) blurred=false;
    if(!muted) session?.resume();
  }
});
$('toggleTouch').onclick=()=>{
  showTouch=!showTouch;
  layout();
  sample();
};
$('touch').addEventListener('contextmenu',e=>e.preventDefault());
$('touch').addEventListener('pointerdown',e=>{
  const node=e.target.closest('[data-key]');
  if(!node || !canDrive() || e.button!==0) return;
  e.preventDefault();
  node.setPointerCapture(e.pointerId);
  held.set(e.pointerId,padKeys[node.dataset.key]);
  sample();
});
$('touch').addEventListener('pointermove',e=>{
  if(!held.has(e.pointerId)) return;
  // Roll a thumb from left to right without releasing the throttle.
  const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-key]');
  const next=target?padKeys[target.dataset.key]:0;
  if(next!==held.get(e.pointerId)) {held.set(e.pointerId,next);sample();}
});
for (const name of ['pointerup','pointercancel','lostpointercapture']) {
  $('touch').addEventListener(name,e=>{if(held.delete(e.pointerId)) sample();});
}
document.addEventListener('fullscreenchange',release);
window.addEventListener('orientationchange',release);
$('controls').onclick = () => {
  release();
  $('help').showModal();
  cancelAnimationFrame(frame);
  poll();
};
$('help').onclose=()=>release();
$('volume').onclick = () => {
  muted = !muted;
  $('volume').setAttribute('aria-label', muted ? 'Unmute audio' : 'Mute audio');
  $('volume').querySelector('use').setAttribute('href', muted ? '#quiet' : '#speaker');
  session?.setMuted(muted);
  if(!muted) session?.resume();
};
$('full').onclick = async () => {
  try { await $('stage').requestFullscreen(); }
  catch { notice('Full screen is unavailable in this browser.'); }
};

function key(event) {
  if (!canDrive() || event.code === 'Space' || event.code === 'Enter') return;
  if (event.repeat) {
    if (event.code.startsWith('Arrow')) event.preventDefault();
    return;
  }
  // Honor key releases even if a modifier was pressed after the game key.
  const change = event.type === 'keyup' ? { type: event.type, code: event.code } : event;
  if (input.key(change)) {
    event.preventDefault();
    sample();
  }
}
window.addEventListener('keydown', key);
window.addEventListener('keyup', key);
readInvitation();
