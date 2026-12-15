import {RouteTrial,configurations,routeMode} from './routes.js';

// The coordinator owns seats and signaling. Race packets travel exclusively
// over authenticated WebRTC peer links, including when using TURN.
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const json = async (path, body = {}) => {
  const res = await fetch('/family/' + path, {method:'POST', cache:'no-store',
    headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
    signal:AbortSignal.timeout(12_000)});
  const data = await res.json();
  if (!res.ok) throw Object.assign(Error(data.message || 'Family service unavailable.'), {status:res.status});
  return data;
};

function storage() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('rnr-family-identity', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('devices');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function deviceKey() {
  const db = await storage();
  try {
    const read = () => new Promise((resolve, reject) => {
      const req = db.transaction('devices').objectStore('devices').get('key');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const existing = await read();
    if (existing) return existing;
    const key = await crypto.subtle.generateKey({name:'ECDSA', namedCurve:'P-256'}, false, ['sign','verify']);
    await new Promise((resolve, reject) => {
      const tx = db.transaction('devices', 'readwrite');
      tx.oncomplete = resolve;
      tx.onabort = () => tx.error?.name === 'ConstraintError' ? resolve() : reject(tx.error);
      tx.objectStore('devices').add(key, 'key');
    });
    return await read();
  } finally { db.close(); }
}

export class FamilyNet {
  constructor({onEvent = () => {}, onData = () => {}, iceServers, relayOnly = false} = {}) {
    this.onEvent = onEvent;
    this.onData = onData;
    this.iceServers = iceServers;
    this.relayOnly = relayOnly;
    this.pending = new Map();
    this.peers = new Map();
    this.failures = new Map();
    this.seq = 0;
    this.devices = [];
    this.device = this.preview = this.room = null;
    const match = /^#(admin|device|race)=([\w-]{43})$/.exec(location.hash);
    if (match) {
      this.link = {kind:match[1], token:match[2]};
      history.replaceState(null, '', location.pathname + location.search);
    }
  }

  error(error) {
    this.onEvent({type:'error', message:error?.message || String(error)});
  }

  async connect(name = 'Driver') {
    if (this.socket) throw Error('A family connection is already active.');
    this.name = name;
    this.closed = false;
    this.key ||= await deviceKey();
    return this.open();
  }

  async open() {
    const {challenge} = await json('challenge');
    const publicKey = encode(await crypto.subtle.exportKey('raw', this.key.publicKey));
    const signature = encode(await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'},
      this.key.privateKey, new TextEncoder().encode(challenge)));
    const identity = await json('login', {challenge, publicKey, signature, name:this.name,
      routes:this.relayOnly?'forced':'auto', ...this.link});
    this.autoGame = identity.autoGame === true;
    if (this.link?.kind !== 'race') this.link = null;
    if (this.closed) return;
    if (identity.offline) {
      this.device = identity.device;
      this.devices = [];
      this.preview = null;
      this.onEvent({type:'identity', ...identity, devices:[]});
      this.setRoom(null);
      return {...identity, devices:[], room:null};
    }
    const ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/family/rooms', 'rnr-family-v1');
    this.socket = ws;
    this.ice = null;
    return new Promise((resolve, reject) => {
      let ready = false;
      const deadline = setTimeout(() => ws.close(), 12_000);
      ws.onmessage = event => {
        if (ws !== this.socket) return;
        const msg = JSON.parse(event.data);
        if (msg.seq) {
          const item = this.pending.get(msg.seq);
          if (item) {
            clearTimeout(item.timer);
            this.pending.delete(msg.seq);
            if (msg.error) item.reject(Error(msg.error));
            else item.resolve(msg.data);
          }
        } else if (msg.type === 'identity') {
          this.device = msg.device;
          this.devices = msg.devices;
          this.preview = msg.preview;
          this.onEvent(msg);
        } else if (msg.type === 'room') {
          this.setRoom(msg.room);
          if (!ready) {
            clearTimeout(deadline);
            ready = true;
            this.attempt = 0;
            this.pulse = setInterval(() => this.request('ping').catch(() => ws.close()), 20_000);
            resolve({...identity, devices:this.devices, room:this.room});
          }
        } else if (msg.type === 'signal') this.signal(msg);
        else if (msg.type === 'familyChanged') this.onEvent(msg);
      };
      ws.onclose = event => {
        clearTimeout(deadline);
        if (!ready) reject(Error('Could not connect to the family lobby.'));
        if (this.socket !== ws) return;
        this.reset();
        if (this.closed) return;
        if (event.code === 4004) {
          this.preview = this.link = null;
          this.setRoom(null);
          return;
        }
        this.onEvent({type:'disconnected', message:event.reason});
        if ([4001, 4003, 1008].includes(event.code)) {
          this.closed = true;
          this.error(event.reason || 'Connection closed.');
        } else if (ready) this.retry();
      };
    });
  }

  retry() {
    if (this.closed) return;
    this.reconnect = setTimeout(async () => {
      try { await this.open(); }
      catch (e) {
        if (this.attempt < 12 && ![401,403,429].includes(e.status)) this.retry();
        else this.error(e);
      }
    }, Math.min(500 * 2 ** this.attempt++, 5000));
  }

  reset() {
    clearInterval(this.pulse);
    clearTimeout(this.reconnect);
    this.socket = null;
    for (const {timer, reject} of this.pending.values()) {
      clearTimeout(timer);
      reject(Error('Disconnected from the family service.'));
    }
    this.pending.clear();
    for (const id of this.peers.keys()) this.drop(id);
  }

  close() {
    this.closed = true;
    this.socket?.close();
    this.reset();
    this.failures.clear();
  }

  request(type, body = {}) {
    return new Promise((resolve, reject) => {
      if (this.socket?.readyState !== WebSocket.OPEN) throw Error('The family service is offline.');
      const seq = ++this.seq;
      const text = JSON.stringify({...body, type, seq});
      if (text.length > 196608) throw Error('This request is too large.');
      this.socket.send(text);
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        reject(Error('The family service timed out.'));
      }, 10_000);
      this.pending.set(seq, {timer, resolve, reject});
    });
  }

  create({mask, seats, rules}) { return this.request('create', {mask, seats, rules}); }
  assign(mask) { return this.request('assign', {mask}); }
  leave() { return this.request('leave'); }
  update(rules) { return this.request('update', {rules}); }
  start() { return this.request('start'); }
  approve(id) { return this.request('approve', {id}); }
  revoke(id) { return this.request('revoke', {id}); }
  async approvalLink() {
    const {token, expires} = await this.request('approvalLink');
    return {url:location.origin + '/#device=' + token, expires};
  }
  async invite(mask) {
    const {token, expires} = await this.request('invite', {mask});
    const path = this.relayOnly ? '/?relay=1' : '/';
    return {url:location.origin + path + '#race=' + token, expires};
  }
  async claim() {
    const room = await this.request('claim', {token:this.link?.token});
    this.preview = this.link = null;
    return room;
  }

  setRoom(room) {
    const old = this.room;
    this.room = room;
    const ids = room?.peers.filter(p => p.online && p.id !== this.device.id).map(p => p.id) || [];
    for (const id of this.failures.keys()) if (!ids.includes(id)) this.failures.delete(id);
    for (const [id, peer] of this.peers)
      if (!ids.includes(id) || old?.id !== room?.id || this.generation(id) !== peer.generation ||
          (peer.mode==='legacy' && !peer.connected && old?.epoch !== room?.epoch))
        this.drop(id);
    if (room) this.preview = this.link = null;
    for (const id of ids) if (!this.peers.has(id)) this.add(id);
    this.onEvent({type:'room', room});
  }

  connected(id) { return this.peers.get(id)?.connected === true; }
  generation(id) { return this.room?.links?.[[id,this.device.id].sort().join(':')] || 0; }
  drop(id) {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    peer.dispose();
    if (peer.connected) this.onEvent({type:'peer', id, connected:false});
  }

  async configuration() {
    if (this.iceServers) return this.iceServers;
    // Share concurrent peer setup. Only the coordinator caches credentials
    // across connections, so a reconnect can't extend an old key's lifetime.
    if (this.ice) return this.ice;
    const pending = this.ice = json('ice').then(result => {
      if (result.warning) this.error(result.warning);
      return result.iceServers;
    }).catch(e => {
      this.error(e);
      return [];
    });
    try { return await pending; }
    finally { if (this.ice === pending) this.ice = null; }
  }

  add(id) {
    const mode=routeMode(this.room,this.device.id,id),offerer=this.device.id<id;
    const paths=new Map();
    const peer={id,mode,connected:false,generation:this.generation(id),paths,
      comparison:{mode,reason:mode==='auto'?'testing':mode,direct:null,relay:null}};
    this.peers.set(id,peer);
    const active=()=>this.peers.get(id)===peer&&!peer.retrying;
    const closePath=link=>{
      if(!link)return;
      paths.delete(link.path);
      clearTimeout(link.stale);
      link.pc?.close();
    };
    peer.dispose=()=>{
      clearTimeout(peer.timer);
      clearTimeout(peer.stable);
      peer.trial?.close();
      for(const link of paths.values())closePath(link);
    };
    const failed=peer.failed=error=>{
      if(!active())return;
      peer.retrying=true;
      peer.dispose();
      if(peer.connected){
        peer.connected=false;
        this.onEvent({type:'peer',id,connected:false});
      }
      const count=(this.failures.get(id)||0)+1;
      this.failures.set(id,count);
      if(count>4)return this.error(error);
      peer.timer=setTimeout(()=>{
        if(this.peers.get(id)!==peer||!this.room)return;
        this.request('relink',{room:this.room.id,epoch:this.room.epoch,to:id,generation:peer.generation})
          .catch(e=>{if(this.peers.get(id)===peer)this.error(e);});
      },750*2**(count-1));
    };
    const lose=(link,error)=>{
      if(!active()||!paths.has(link.path))return;
      if(peer.connected||!peer.trial)return failed(error);
      closePath(link);
      peer.trial.remove(link.path);
    };
    const select=({path,comparison})=>{
      if(!active()||peer.connected)return;
      const winner=paths.get(path);
      if(winner?.inputs?.readyState!=='open'||winner.control.readyState!=='open')
        return failed(Error('Selected route closed during setup.'));
      clearTimeout(peer.timer);
      peer.trial?.close();
      // Detach the losing path before closing it. Its late ICE replies and
      // channel close notifications must never interrupt the chosen link.
      for(const link of paths.values())if(link!==winner)closePath(link);
      Object.assign(peer,{connected:true,path,comparison,pc:winner.pc,control:winner.control,inputs:winner.inputs});
      peer.stable=setTimeout(()=>this.failures.delete(id),15_000);
      this.onEvent({type:'peer',id,connected:true});
    };
    const prepare=async()=>{
      const servers=await this.configuration();
      if(!active())return;
      const configs=configurations(servers,mode,this.relayOnly);
      if(!configs.length){
        peer.retrying=true;
        return this.error('Relay-only mode requires TURN credentials. Open the normal room link to try a direct connection.');
      }
      for(const {path} of configs)paths.set(path,{path,pending:[]});
      if(mode==='auto'){
        peer.trial=new RouteTrial({paths:[...paths.keys()],offerer,selected:select,failed,
          send:(path,reliable,data)=>{
            const link=paths.get(path);
            if(!active()||!link||peer.connected)return;
            try{(reliable?link.control:link.inputs).send(data);}
            catch(e){lose(link,e);}
          }});
        this.onEvent({type:'routes',id});
      }
      peer.timer=setTimeout(()=>failed(Error('Peer link timed out. Check relay availability.')),25_000);
      for(const {path,...config} of configs){
        const link=paths.get(path);
        if(!link||!active())continue;
        const live=()=>active()&&paths.get(path)===link;
        // A seat change can advance the room epoch mid-offer. Retry a
        // rejected message only for this same room, pair and generation.
        const tell=async signal=>{
          const body={room:this.room?.id,to:id,generation:peer.generation,
            signal:mode==='legacy'?signal:{...signal,path}};
          for(let attempt=0;live();attempt++){
            const epoch=this.room.epoch;
            try{return await this.request('signal',{...body,epoch});}
            catch(e){
              if(!live())return;
              if(attempt>=3||this.room.id!==body.room||this.room.epoch===epoch)throw e;
            }
          }
        };
        const wire=(channel,reliable)=>{
          channel.binaryType='arraybuffer';
          channel.onmessage=event=>{
            if(!live())return;
            if(typeof event.data==='string'){
              if(!peer.connected)peer.trial?.message(path,reliable,event.data);
              return;
            }
            if(!peer.connected||peer.path!==path||!(event.data instanceof ArrayBuffer)||
              event.data.byteLength>(reliable?65536:16384))return;
            this.onData(id,new Uint8Array(event.data),reliable);
          };
          channel.onopen=()=>{
            if(!live()||link.inputs.readyState!=='open'||link.control.readyState!=='open')return;
            if(peer.trial)peer.trial.open(path);
            else select({path,comparison:peer.comparison});
          };
          channel.onclose=()=>lose(link,Error('A peer link closed. Reconnect to continue.'));
          return channel;
        };
        const init=async()=>{
          const pc=link.pc=new RTCPeerConnection(config);
          link.inputs=wire(pc.createDataChannel('inputs',{negotiated:true,id:0,ordered:false,maxRetransmits:0}),false);
          link.control=wire(pc.createDataChannel('control',{negotiated:true,id:1,ordered:true}),true);
          pc.onicecandidate=e=>{
            if(e.candidate)tell({type:'ice',candidate:e.candidate.toJSON()}).catch(e=>lose(link,e));
          };
          pc.onconnectionstatechange=()=>{
            if(!live())return;
            clearTimeout(link.stale);
            if(pc.connectionState==='disconnected')
              link.stale=setTimeout(()=>lose(link,Error('Peer connection interrupted.')),3500);
            if(pc.connectionState==='failed')lose(link,Error('Peer connection failed. Check relay availability.'));
          };
          if(offerer){
            const offer=await pc.createOffer();
            if(!live())return;
            await pc.setLocalDescription(offer);
            await tell({type:'offer',sdp:offer.sdp});
          }
        };
        link.chain=init().catch(e=>lose(link,e));
        link.signal=signal=>{
          link.chain=link.chain.then(async()=>{
            if(!live())return;
            const {pc}=link;
            if(signal.type==='ice'){
              if(pc.remoteDescription)await pc.addIceCandidate(signal.candidate);
              else link.pending.push(signal.candidate);
              return;
            }
            await pc.setRemoteDescription({type:signal.type,sdp:signal.sdp});
            for(const candidate of link.pending.splice(0))await pc.addIceCandidate(candidate);
            if(signal.type==='offer'){
              const answer=await pc.createAnswer();
              if(!live())return;
              await pc.setLocalDescription(answer);
              await tell({type:'answer',sdp:answer.sdp});
            }
          }).catch(e=>lose(link,e));
        };
      }
    };
    peer.prepared=prepare().catch(failed);
  }

  signal({from,room,epoch,generation,signal}) {
    const peer=this.peers.get(from);
    if(!peer||peer.retrying||generation!==peer.generation||
       room!==this.room?.id||epoch!==this.room.epoch)return;
    peer.prepared.then(()=>{
      if(this.peers.get(from)!==peer||peer.retrying)return;
      peer.paths.get(signal.path??'legacy')?.signal(signal);
    });
  }

  async drain(peerId) {
    const peer = this.peers.get(peerId), channel = peer?.control;
    const start = performance.now();
    while (peer?.connected && channel?.readyState === 'open' && this.peers.get(peerId) === peer) {
      if (channel.bufferedAmount < 256 * 1024) return;
      if (performance.now() - start > 15_000) throw Error('History transfer stalled.');
      await new Promise(resolve => setTimeout(resolve, 15));
    }
    throw Error('Reconnect before transferring race history.');
  }

  send(bytes, reliable = false, peerId = null) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > (reliable ? 65536 : 16384))
      throw Error('Invalid family packet.');
    let sent = false;
    for (const [id, peer] of this.peers) {
      if (!peer.connected || (peerId && id !== peerId)) continue;
      const channel = reliable ? peer.control : peer.inputs;
      if (channel?.readyState !== 'open') continue;
      if (channel.bufferedAmount > (reliable ? 2**20 : 32768)) {
        if (reliable) peer.failed(Error('Peer is too slow to receive recovery data.'));
        continue;
      }
      try { channel.send(bytes); }
      catch (e) { peer.failed(e); continue; }
      sent = true;
    }
    return sent;
  }

  stats() {
    return Promise.all([...this.peers.values()].map(async peer => {
      const {id,pc,path,comparison}=peer;
      const result = {id, route:'connecting', rttMs:null, protocol:null, comparison};
      if (!peer.connected || !pc) return result;
      if(path!=='legacy')result.route=path;
      let report;
      try { report=await pc.getStats(); } catch { return result; }
      let selected;
      for (const stat of report.values()) {
        if (stat.type === 'transport' && stat.selectedCandidatePairId)
          selected = report.get(stat.selectedCandidatePairId);
        else if (!selected && stat.type === 'candidate-pair' && stat.nominated && stat.state === 'succeeded')
          selected = stat;
      }
      if (!selected) return result;
      const local = report.get(selected.localCandidateId), remote = report.get(selected.remoteCandidateId);
      if([local,remote].some(c => c?.candidateType === 'relay'))result.route='relay';
      else if(path==='legacy' && local && remote)result.route='direct';
      result.protocol = local?.relayProtocol || local?.protocol || null;
      for (const key of ['bytesSent', 'bytesReceived', 'packetsSent', 'packetsReceived'])
        if (Number.isFinite(selected[key])) result[key] = selected[key];
      if (Number.isFinite(selected.currentRoundTripTime)) result.rttMs = Math.round(selected.currentRoundTripTime*1000);
      return result;
    }));
  }
}
