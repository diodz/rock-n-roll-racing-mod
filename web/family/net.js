import {RouteHealth,RouteTrial,configurations,routeMode} from './routes.js';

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
  constructor({onEvent = () => {}, onData = () => {}, iceServers, relayOnly = false, directOnly = false} = {}) {
    this.onEvent = onEvent;
    this.onData = onData;
    this.iceServers = iceServers;
    this.relayOnly = relayOnly;
    this.directOnly = directOnly && !relayOnly;
    this.pending = new Map();
    this.peers = new Map();
    this.failures = new Map();
    this.available = false;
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
  record(reason) {
    this.onEvent?.({type:'network-event',reason});
  }

  async connect(name = 'Driver') {
    if (this.socket) throw Error('A family connection is already active.');
    this.name = name;
    this.closed = false;
    this.offline = false;
    this.key ||= await deviceKey();
    const identity = await this.open();
    if (!this.closed && this.available) this.watchNetwork();
    return identity;
  }

  watchNetwork() {
    this.watcher?.abort();
    this.watcher = new AbortController();
    const options = {signal:this.watcher.signal};
    const connection = navigator.connection;
    let kind = connection?.type, lastCheck = -Infinity;
    addEventListener('offline', () => {
      this.offline = true;
      if (this.available) this.disconnect('offline');
    }, options);
    addEventListener('online', () => {
      this.offline = false;
      kind = connection?.type;
      if (this.waitingOnline || this.reconnect) this.retry(true);
      else if (this.available) this.checkSocket();
    }, options);
    connection?.addEventListener?.('change', () => {
      const previous = kind;
      kind = connection.type;
      if (!this.available || !this.room) return;
      // A real interface switch can leave the old TCP socket half-open.
      // effectiveType, downlink and rtt also change on a healthy connection.
      if (previous && kind && previous !== kind && previous !== 'unknown' && kind !== 'unknown') this.disconnect('network-change');
      else if (performance.now() - lastCheck > 5000) {
        lastCheck = performance.now();
        this.checkSocket();
      }
    }, options);
  }

  checkSocket() {
    const ws = this.socket;
    if (!ws || !this.available) return;
    this.request('ping', {}, 4000).catch(() => {
      if (this.socket === ws) this.disconnect();
    });
  }

  async open(retryProof = true) {
    const {challenge} = await json('challenge');
    const publicKey = encode(await crypto.subtle.exportKey('raw', this.key.publicKey));
    const signature = encode(await crypto.subtle.sign({name:'ECDSA', hash:'SHA-256'},
      this.key.privateKey, new TextEncoder().encode(challenge)));
    let identity;
    try {
      identity = await json('login', {challenge, publicKey, signature, name:this.name,
        routes:this.relayOnly?'forced':this.directOnly?'direct':'auto', ...this.link});
    } catch (e) {
      // The address can change between challenge and signature during a
      // handoff. Request one fresh proof only for an existing seat.
      if (retryProof && e.status===403 && !this.closed && !this.offline && !this.link &&
          this.room?.peers.some(p=>p.id===this.device?.id)) return this.open(false);
      throw e;
    }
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
      const deadline = setTimeout(() => disconnect(), 12_000);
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
          if (!ready) {
            clearTimeout(deadline);
            ready = this.available = true;
            this.attempt = 0;
            this.pulse = setInterval(() => this.checkSocket(), 20_000);
            resolve({...identity, devices:this.devices, room:msg.room});
          }
          this.setRoom(msg.room);
        } else if (msg.type === 'signal') this.signal(msg);
        else if (msg.type === 'familyChanged') this.onEvent(msg);
      };
      const lost = ws.onclose = event => {
        clearTimeout(deadline);
        if (!ready) reject(Error('Could not connect to the family lobby.'));
        if (this.socket !== ws) return;
        if(ready && !this.closed && this.room?.started)this.record(event.localCause||'signaling');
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
      // Don't wait on the closing handshake across an interface that vanished.
      // A late close or rejected ping from this socket cannot retire its successor.
      const disconnect = this.disconnect = localCause => {
        if (this.socket !== ws) return;
        lost({localCause});
        ws.close();
      };
    });
  }

  retry(immediate = false) {
    if (this.closed) return;
    clearTimeout(this.reconnect);
    this.waitingOnline = this.offline;
    if (this.waitingOnline) {
      this.reconnect = null;
      return;
    }
    this.reconnect = setTimeout(async () => {
      this.reconnect = null;
      if (this.offline || this.closed) return this.retry();
      try { await this.open(); }
      catch (e) {
        if (this.closed) return;
        if (this.attempt < 22 && ![401,403,429].includes(e.status)) this.retry();
        else this.error(e);
      }
    }, immediate ? 0 : Math.min(500 * 2 ** this.attempt++, 5000));
  }

  reset() {
    this.monitor(false);
    clearInterval(this.pulse);
    clearTimeout(this.reconnect);
    this.reconnect = null;
    this.waitingOnline = false;
    this.available = false;
    this.socket = null;
    this.failures.clear();
    for (const {timer, reject} of this.pending.values()) {
      clearTimeout(timer);
      reject(Error('Disconnected from the family service.'));
    }
    this.pending.clear();
    for (const id of this.peers.keys()) this.drop(id);
  }

  close() {
    this.closed = true;
    this.watcher?.abort();
    this.socket?.close();
    this.reset();
  }

  request(type, body = {}, timeout = 10_000) {
    return new Promise((resolve, reject) => {
      if (this.socket?.readyState !== WebSocket.OPEN) throw Error('The family service is offline.');
      const seq = ++this.seq;
      const text = JSON.stringify({...body, type, seq});
      if (text.length > 196608) throw Error('This request is too large.');
      this.socket.send(text);
      const timer = setTimeout(() => {
        this.pending.delete(seq);
        reject(Error('The family service timed out.'));
      }, timeout);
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
    const path = this.relayOnly ? '/?relay=1' : this.directOnly ? '/?direct=1' : '/';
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
  repair(id){
    const peer=this.peers.get(id);
    if(peer?.connected)peer.failed(Error('No reply during synchronization.'));
  }
  // ICE can remain "connected" after the network stops carrying data.
  // The existing link carries binary game packets continuously during play.
  // Count only silent intervals, sleeping entirely during pauses and setup.
  monitor(playing) {
    if (!playing) {
      clearInterval(this.watchdog);
      this.watchdog = null;
      for (const peer of this.peers.values()) {
        peer.bridge=0;
        peer.votes=[];
        peer.copies=0;
        for(const link of peer.paths?.values()||[])link.health.history.length=0;
      }
      return;
    }
    if (this.watchdog) return;
    for (const peer of this.peers.values()) {
      peer.quiet = 0;
      peer.controlQuiet = 0;
      peer.bridge = 0;
      peer.votes = [];
      peer.copies = 0;
      peer.unconfirmed = 0;
      peer.probeIn = 1;
    }
    this.watchdog = setInterval(() => {
      for (const peer of this.peers.values()) {
        if(!peer.connected)continue;
        ++peer.quiet;
        ++peer.controlQuiet;
        // One check always increments from zero, even if a packet just
        // arrived. Two checks indicate a full interval without inputs.
        if(peer.quiet===2){
          this.record('inputs-late');
          peer.requestBridge?.();
        }
        // Prefer an already tested path over rebuilding a whole session.
        // One attempt per outage prevents two dead links switching forever.
        if(!peer.unconfirmed && (peer.quiet>=3 || peer.controlQuiet>=6) &&
           peer.swap?.(peer.quiet>=3?'inputs-lost':'control-lost'))continue;
        // Keep using repair copies briefly if reliable traffic still flows.
        // Silence on both channels keeps the original two-second deadline.
        if(peer.quiet>=12 || peer.controlQuiet>=12 || (peer.quiet>=4 && peer.controlQuiet>=4)){
          this.record(peer.quiet>=4?'inputs-lost':'control-lost');
          peer.failed(Error('Lost race traffic. Reconnecting…'));
          if(!this.watchdog)return;
        }else if(--peer.probeIn<=0){
          peer.probeIn=2;
          peer.probe?.();
        }
      }
    }, 500);
  }
  // A repair request means the receiver exhausted its input history.
  // Bridge just that peer for up to two seconds. Repeating every third
  // history covers intervening ticks without blocking healthy datagrams.
  bridgeInputs(id) {
    const peer=this.peers.get(id);
    if(this.watchdog && peer?.connected && !peer.bridge)peer.bridge=120;
  }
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
    const peer={id,mode,connected:false,generation:this.generation(id),paths,revision:0,votes:[],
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
      if(count>8)return this.error(error);
      peer.timer=setTimeout(()=>{
        if(this.peers.get(id)!==peer||!this.room)return;
        this.request('relink',{room:this.room.id,epoch:this.room.epoch,to:id,generation:peer.generation},4000)
          .catch(()=>{if(this.peers.get(id)===peer)this.disconnect();});
      },Math.min(500*2**(count-1),5000));
    };
    const open=link=>link?.inputs?.readyState==='open'&&link.control?.readyState==='open';
    const use=link=>Object.assign(peer,{path:link.path,pc:link.pc,control:link.control,inputs:link.inputs});
    const other=()=>paths.get(peer.path==='direct'?'relay':'direct');
    // Both ends can detect a one-way failure. A sequence on the new
    // reliable channel makes simultaneous requests for the same path safe.
    const switchTo=(link,revision,local)=>{
      if(!active()||!peer.connected||!open(link)||link.path===peer.path||revision!==peer.revision+1)return false;
      peer.revision=revision;
      use(link);
      peer.quiet=peer.controlQuiet=0;
      peer.bridge=0;
      peer.unconfirmed=3;
      for(const p of paths.values())p.health.history.length=0;
      try{
        if(local)link.control.send('use:'+revision);
        // Ordered delivery belongs to one SCTP connection. Re-send the
        // few recent votes that may have died in flight on the old one.
        // The timeline accepts at most one vote per seat and boundary.
        for(const bytes of peer.votes)link.control.send(bytes);
      }catch(e){failed(e);return true;}
      this.record('switch-'+link.path);
      this.onEvent({type:'routes',id});
      return true;
    };
    peer.swap=reason=>{
      const backup=other();
      if(!this.watchdog || !open(backup) || backup.stale)return false;
      if(reason)this.record(reason);
      return switchTo(backup,peer.revision+1,true);
    };
    const lose=(link,error,reason='channel-closed')=>{
      if(!active()||!paths.has(link.path))return;
      if(peer.connected){
        if(link.path!==peer.path){
          closePath(link);
          if(paths.size)this.record('backup-lost');
          return;
        }
        if(peer.swap(reason)){closePath(link);return;}
        this.record(reason);
        return failed(error);
      }
      if(!peer.trial)return failed(error);
      closePath(link);
      peer.trial.remove(link.path);
    };
    peer.writeFailed=error=>lose(paths.get(peer.path),error);
    const note=(link,reliable,text)=>{
      if(!open(link))return;
      const channel=reliable?link.control:link.inputs;
      if(channel.bufferedAmount>=8192)return;
      try{channel.send(text);}catch(e){lose(link,e);}
    };
    peer.requestBridge=()=>note(paths.get(peer.path),true,'bridge');
    peer.probe=()=>{
      if(!offerer || paths.size!==2)return;
      const main=paths.get(peer.path),backup=other();
      if(!peer.unconfirmed && backup.health.preferableTo(main.health) && peer.swap())return;
      const now=performance.now();
      for(const link of paths.values())note(link,false,link.health.probe(now));
    };
    const routeMessage=(link,reliable,text)=>{
      if(text.length>32)return;
      if(reliable){
        if(text==='bridge' && link.path===peer.path)this.bridgeInputs(id);
        else if(/^use:[1-9]\d{0,8}$/.test(text)){
          const revision=Number(text.slice(4));
          if(revision!==peer.revision+1 || peer.path===link.path)return;
          // A switch sent just before a pause can arrive after it. Never
          // split an ordered checkpoint transfer across two connections.
          if(!this.watchdog)return failed(Error('Route changed during synchronization.'));
          switchTo(link,revision,false);
        }
      }else if(!offerer && /^ping:[1-9]\d{0,8}$/.test(text))note(link,false,'pong:'+text.slice(5));
      else if(offerer && /^pong:[1-9]\d{0,8}$/.test(text))link.health.reply(Number(text.slice(5)),performance.now());
    };
    const select=({path,comparison,standby})=>{
      if(!active()||peer.connected)return;
      const winner=paths.get(path);
      if(!open(winner))
        return failed(Error('Selected route closed during setup.'));
      clearTimeout(peer.timer);
      peer.trial?.close();
      // Old clients close the other transport. Only keep it if *both*
      // peers measured it successfully and support in-race changes.
      for(const link of paths.values())if(link!==winner &&
          (!standby || !comparison[link.path] || !open(link)))closePath(link);
      use(winner);
      Object.assign(peer,{connected:true,comparison});
      peer.stable=setTimeout(()=>this.failures.delete(id),15_000);
      this.onEvent({type:'peer',id,connected:true});
    };
    const prepare=async()=>{
      const servers=await this.configuration();
      if(!active())return;
      const configs=configurations(servers,mode,this.relayOnly,this.directOnly);
      if(!configs.length){
        peer.retrying=true;
        return this.error('Relay-only mode requires TURN credentials. Open the normal room link to try a direct connection.');
      }
      for(const {path} of configs)paths.set(path,{path,pending:[],health:new RouteHealth()});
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
              else routeMessage(link,reliable,event.data);
              return;
            }
            if(!peer.connected||!(event.data instanceof ArrayBuffer)||
              event.data.byteLength>(reliable?65536:16384))return;
            if(peer.path!==path){
              // During a switch each side can still be sending on a
              // different path for one RTT. Accept only redundant inputs,
              // never control messages, votes or liveness on the standby.
              if(this.watchdog && event.data.byteLength<=2048)
                this.onData(id,new Uint8Array(event.data),reliable,true);
              return;
            }
            if(reliable)peer.controlQuiet=0;
            else peer.quiet=0;
            // Do not bounce back until traffic on BOTH replacement
            // channels is proven. Probe echoes never satisfy the watchdog.
            if(peer.unconfirmed)peer.unconfirmed&=reliable?1:2;
            this.onData(id,new Uint8Array(event.data),reliable);
          };
          channel.onopen=()=>{
            if(!live()||link.inputs.readyState!=='open'||link.control.readyState!=='open')return;
            if(peer.trial)peer.trial.open(path);
            else select({path,comparison:peer.comparison});
          };
          channel.onclose=()=>lose(link,Error('A peer link closed. Reconnect to continue.'));
          channel.onerror=()=>lose(link,Error('A peer link stopped working. Reconnecting…'));
          return channel;
        };
        const init=async()=>{
          const pc=link.pc=new RTCPeerConnection(config);
          link.inputs=wire(pc.createDataChannel('inputs',{negotiated:true,id:0,ordered:false,maxRetransmits:0}),false);
          link.control=wire(pc.createDataChannel('control',{negotiated:true,id:1,ordered:true}),true);
          pc.onicecandidate=e=>{
            if(e.candidate)tell({type:'ice',candidate:e.candidate.toJSON()}).catch(e=>lose(link,e));
          };
          pc.onconnectionstatechange=pc.oniceconnectionstatechange=()=>{
            if(!live())return;
            const states=[pc.connectionState,pc.iceConnectionState];
            if(states.includes('failed')||states.includes('closed'))
              return lose(link,Error('Peer connection failed. Check relay availability.'),'ice-failed');
            if(states.includes('disconnected'))
              link.stale??=setTimeout(()=>lose(link,Error('Peer connection interrupted.'),'ice-failed'),3500);
            else {clearTimeout(link.stale);link.stale=null;}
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

  send(bytes, reliable = false, peerId = null, kind = null) {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength > (reliable ? 65536 : 16384))
      throw Error('Invalid family packet.');
    let sent = false;
    for (const [id, peer] of this.peers) {
      if (!peer.connected || (peerId && id !== peerId)) continue;
      if(reliable && kind==='hash' && this.watchdog && peer.paths?.size===2){
        peer.votes.push(bytes);
        if(peer.votes.length>8)peer.votes.shift();
      }
      const channel = reliable ? peer.control : peer.inputs;
      if (channel?.readyState !== 'open') {
        peer.writeFailed?.(Error('Channel closed while sending.'));
        continue;
      }
      if (channel.bufferedAmount > (reliable ? 2**20 : 32768)) {
        if (reliable) peer.writeFailed(Error('Peer is too slow to receive recovery data.'));
        continue;
      }
      try {
        channel.send(bytes);
        if(!reliable && peer.bridge>0 && peer.bridge--%3===0 &&
           peer.control.readyState==='open' && peer.control.bufferedAmount<8192)
          peer.control.send(bytes);
      }
      catch (e) { peer.writeFailed(e); continue; }
      sent = true;
      // Each packet covers nine ticks. One copy in six on the other
      // transport supplies overlapping history before a repair round trip.
      // Use its ordered channel so copies in flight during a route change
      // still cannot affect input age or the datagram watchdog.
      if(!reliable && kind==='input' && this.watchdog && peer.paths?.size===2 &&
         ++peer.copies%6===0 && bytes.byteLength<=2048){
        const spare=peer.paths.get(peer.path==='direct'?'relay':'direct');
        if(spare?.control?.readyState==='open' && spare.control.bufferedAmount<8192){
          try{spare.control.send(bytes);}catch{/* Best effort. The primary remains healthy. */}
        }
      }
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
