import {createStreamHost,createStreamGuest} from './stream.js';

const HOST_URL='ws://127.0.0.1:8091/host';
const INSTRUCTIONS='Start Play online.cmd on this laptop, then select Retry.';
const BASE64URL=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const encoder=new TextEncoder();
const KEYS=16;
const READY=17;
const HOST_PAUSE=18;
const WAITING_FOR_GRID=19;
const ADAPTIVE_VIDEO=20;
// Physical buttons occupy the high twelve bits. Older hosts already
// discard the spare bits and older guests send zero for manual gas.
const AUTO_GAS=8;

// Use a fresh 256-bit credential per room. Only a derived verifier goes to
// the relay. The invitation fragment is never sent in an HTTP request.
async function keys(secret) {
  const raw=encoder.encode(secret);
  const verifier=await crypto.subtle.digest('SHA-256',encoder.encode('rnr-room-v1/'+secret));
  const material=await crypto.subtle.importKey('raw',raw,'HKDF',false,['deriveKey']);
  const key=await crypto.subtle.deriveKey({name:'HKDF',hash:'SHA-256',
    salt:encoder.encode('rnr-online-v1'),info:encoder.encode('packets')},
    material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  return {key,proof:BASE64URL(new Uint8Array(verifier))};
}

// WebSockets preserve packet order. Counters have different prefixes per
// direction, and start over only when a new secret has been generated.
function sequence(host) {
  let counter=0;
  return ()=>{
    if(counter>=0xffffffff) throw Error('Room limit reached.');
    const iv=new Uint8Array(12);
    iv[0]=host?1:2;
    new DataView(iv.buffer).setUint32(8,counter++);
    return {name:'AES-GCM',iv};
  };
}

function validSeat(seat,seats) {
  return Number.isInteger(seat) && Number.isInteger(seats) &&
    seats>=2 && seats<=4 && seat>=1 && seat<=seats;
}

function start({canvas,onState,getAudioStream,onInput,secret,isPaused,onPause,waitingForGrid,onGridWait,inGarage,seat,seats},host) {
  // Older hosts assigned their only guest P2. Omit seat metadata only
  // for that exact configuration, even in a two-player game.
  const legacy=seat===2 && seats===2;
  let socket,media,key,done=false,paired=false,playing=false,hold=null,waiting,heartbeat;
  let queued=0,lastMask=-1,lastTime=-Infinity,sendQueue=Promise.resolve(),readQueue=Promise.resolve();
  const sendIV=sequence(host),readIV=sequence(!host);
  function report(status,message,invite='') {
    onState({role:['closed','error'].includes(status)?'none':host?'host':'guest',
      status,message,invite,online:true,seat,seats});
  }
  function finish(message='Disconnected.',status='closed'){
    if(done) return;
    done=true;
    clearTimeout(waiting);
    clearInterval(heartbeat);
    media?.close();
    socket?.close();
    if(host) onInput(0,false);
    window.removeEventListener('pagehide',leave);
    report(status,message);
  }
  function fail(message){finish(message,'error');}
  function leave(){finish();}
  function transportError(){
    if(!done) fail(host && !key ? INSTRUCTIONS : 'Connection lost. Create a new invitation.');
  }
  function sendPacket(bytes) {
    if(done || !paired || socket.readyState!==1 || queued>=6 ||
        socket.bufferedAmount>128*1024) return false;
    ++queued;
    sendQueue=sendQueue.then(async()=>{
      if(done) return;
      const packet=await crypto.subtle.encrypt(sendIV(),key,bytes);
      if(!done) socket.send(packet);
    }).catch(transportError).finally(()=>--queued);
    return true;
  }
  function sendInput(mask,auto=true) {
    if(host || !playing || done) return;
    const time=performance.now();
    mask=(mask&0xfff0) | (auto?AUTO_GAS:0);
    if(mask===lastMask && time-lastTime<80) return;
    if(sendPacket(Uint8Array.of(KEYS,mask>>8,mask&255))) {
      lastMask=mask;lastTime=time;
    }
  }
  function streamError(){fail('The game stream stopped. Check browser audio and try a new invitation.');}
  async function receive(data) {
    if(done) return;
    if(typeof data==='string') {
      const msg=JSON.parse(data);
      if(msg.type==='error') return fail(msg.message);
      if(msg.type==='ended') return finish(msg.message);
      if(msg.type==='waiting' && host && !paired) {
        if(!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(msg.origin) &&
           !/^http:\/\/127\.0\.0\.1:\d+$/.test(msg.origin)) return fail('Unexpected guest address.');
        clearTimeout(waiting);
        const until=new Date(msg.expires).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
        report('waiting','Share this link privately with player '+seat+'. Join by '+until+'.',
          msg.origin+'/#play='+secret);
        return;
      }
      if(msg.type!=='paired' || paired) return transportError();
      paired=true;
      clearTimeout(waiting);
      waiting=setTimeout(()=>fail('Player could not connect. Create a new invitation.'),15000);
      report('connecting','Connecting to the other player…');
      if(!host) sendPacket(Uint8Array.of(READY,1));
      return;
    }
    if(!paired || data.byteLength>65536) return transportError();
    const bytes=new Uint8Array(await crypto.subtle.decrypt(readIV(),key,data));
    if(done) return;
    if(!playing){
      // Only the trusted host assigns a seat. The guest's READY is always
      // exactly two bytes and contains no player number or routing hint.
      if(bytes[0]!==READY || bytes[1]!==1) return transportError();
      if(host) {
        if(bytes.length!==2) return transportError();
      } else if(bytes.length===2) {
        seat=2;
        seats=2;
      } else {
        if(bytes.length!==4 || !validSeat(bytes[2],bytes[3])) return transportError();
        seat=bytes[2];
        seats=bytes[3];
      }
      clearTimeout(waiting);
      playing=true;
      if(host) {
        sendPacket(legacy?Uint8Array.of(READY,1):Uint8Array.of(READY,1,seat,seats));
        media=createStreamHost({canvas,getAudioStream,sendPacket,onError:streamError});
        let sentPause, sentWait;
        heartbeat=setInterval(()=>{
          if(hold!==null && performance.now()-hold>350) {hold=null;onInput(0,false);}
          const paused=!!isPaused?.();
          if(paused!==sentPause && sendPacket(Uint8Array.of(HOST_PAUSE,Number(paused)))) sentPause=paused;
          if(seat>2) {
            const phase=inGarage?.()?2:Number(!!waitingForGrid?.());
            if(phase!==sentWait && sendPacket(Uint8Array.of(WAITING_FOR_GRID,phase))) sentWait=phase;
          }
        },80);
      } else {
        // Keep READY byte-for-byte compatible with old hosts. This optional
        // two-byte record fits the same guest packet limit as an ACK.
        sendPacket(Uint8Array.of(ADAPTIVE_VIDEO,1));
      }
      report('connected',host?'Player '+seat+' joined online. Keep this tab visible.':
        'You are player '+seat+'. Use D to confirm and the arrow keys to steer.');
      return;
    }
    if(host && bytes[0]===KEYS && bytes.length===3) {
      hold=performance.now();
      onInput(((bytes[1]<<8)|bytes[2])&0xfff0,!!(bytes[2]&AUTO_GAS));
    } else if(host && bytes[0]===ADAPTIVE_VIDEO && bytes.length===2 && bytes[1]===1) {
      media.enableAdaptive();
    } else if(!host && bytes[0]===HOST_PAUSE && bytes.length===2) {
      onPause?.(!!bytes[1]);
    } else if(!host && seat>2 && bytes[0]===WAITING_FOR_GRID && bytes.length===2) {
      onGridWait?.(bytes[1]===1,bytes[1]===2);
    } else if(bytes[0]>=1 && bytes[0]<=15) media?.receive(bytes);
  }

  report('connecting',host?'Creating an online invitation…':'Joining the race…');
  window.addEventListener('pagehide',leave);
  waiting=setTimeout(()=>fail(host?INSTRUCTIONS:'Connection timed out. Ask for a fresh invitation.'),15000);
  try {
    if(!host) {
      media=createStreamGuest({canvas,sendPacket,onError:streamError});
      media.resume();
    }
    socket=new WebSocket(host?HOST_URL:location.origin.replace(/^http/,'ws')+'/play');
    socket.binaryType='arraybuffer';
    socket.onopen=async()=>{
      try {
        const derived=await keys(secret);
        if(done) return;
        key=derived.key;
        socket.send(host && !legacy ? JSON.stringify({seat,seats,proof:derived.proof}) : derived.proof);
      } catch {transportError();}
    };
    socket.onmessage=({data})=>{
      readQueue=readQueue.then(()=>receive(data)).catch(transportError);
    };
    socket.onerror=transportError;
    socket.onclose=()=>{if(!done) finish(playing?'The other player disconnected.':
      host?INSTRUCTIONS:'Invitation expired or already used. Ask for a new link.','error');};
  } catch {transportError();}
  return {leave,sendInput,
    setMuted(value){if(!host)media?.setMuted(value);},
    resume(){if(!host)media?.resume();}
  };
}

export function hostOnline(options) {
  const {seat=2,seats=2}=options;
  if(!validSeat(seat,seats)) throw Error('Invalid player seat.');
  const secret=BASE64URL(crypto.getRandomValues(new Uint8Array(32)));
  return start({...options,seat,seats,secret},true);
}
export function joinOnline(options) {
  if(!/^[\w-]{43}$/.test(options.secret)) throw Error('Invalid invitation.');
  return start({...options,seat:undefined,seats:undefined},false);
}
