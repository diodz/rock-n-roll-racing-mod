import {digest, iceConfig, secret, verifyDevice} from './credentials.mjs';
import {autoGame, headers, validTeam} from './assets.mjs';
import {SharedError} from './shared-settings.mjs';
import {validOpponents,validateHiddenDrivers,selectableCount} from '../../web/family/rules.js';
import {validateWeaponDamage} from '../../web/motorsport.js';
import {maxDrivers} from '../../web/characters.js';

const linkTTL = 15 * 60_000, grace = 90_000, sessionTTL = 8 * 3600_000;
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data),
  {status, headers: {...headers, 'Content-Type':'application/json', ...extra}});
const deny = () => json({message:'This link or session is unavailable.'}, 403);
// A hint for distinguishing connected browsers in Devices. Keep it out of
// the saved registry and never use a browser's self-description for access.
function platform(request) {
  const agent = request.headers.get('User-Agent') || '';
  if (/Android/i.test(agent)) return 'Android';
  if (/iPhone|iPod/i.test(agent)) return 'iPhone';
  if (/iPad/i.test(agent)) return 'iPad';
  if (/Windows/i.test(agent)) return 'Windows';
  if (/Macintosh/i.test(agent)) return 'Mac';
  return '';
}
const send = (socket, data) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(data));
};
const valid = (condition, reason = 'This action is unavailable.') => {
  if (!condition) throw Error(reason);
};
const maskOK = (room, mask) => Number.isInteger(mask) && mask >= 0 && mask < 1 << room.seats;
function validateRules(rules,seats){
  valid(rules && typeof rules === 'object' && !Array.isArray(rules) &&
    (!Object.hasOwn(rules.rules??{},'opponents') || validOpponents(rules.rules.opponents)) &&
    JSON.stringify(rules).length <= (rules.rules?.drivers ? 190_000 : 20_480), 'Invalid room settings.');
  if(Object.hasOwn(rules.rules??{},'weaponDamage'))validateWeaponDamage(rules.rules.weaponDamage);
  if(Object.hasOwn(rules.rules??{},'hiddenDrivers')){
    const {drivers,hiddenDrivers}=rules.rules;
    valid(drivers===undefined || Array.isArray(drivers),'Invalid driver roster.');
    validateHiddenDrivers(hiddenDrivers,drivers?.length??0);
    valid(seats<=selectableCount(rules.rules),'Make a driver available for every player.');
  }
}

// Login and identity responses preview the lineup. Portraits and voice clips
// travel only in the room after claim. Keep the full rulesId to bind the
// preview to the exact roster and settings that the guest agreed to join.
function publicPreview(preview) {
  const manifest = preview?.rules, rules = manifest?.rules;
  if (!Array.isArray(rules?.drivers)) return preview;
  const {drivers,...basic} = rules;
  return {...preview, rules:{...manifest,rules:basic},
    ...(drivers.some(d=>d?.ability)?{abilities:drivers.slice(0,maxDrivers).map(d=>Number(d?.ability)||0)}:{}),
    names:drivers.slice(0,maxDrivers).map(d=>String(d?.name??'').slice(0,15))};
}
const tokenPattern = /^[\w-]{43}$/;
const pair = (a,b) => [a,b].sort().join(':');

// A browser or the gateway may omit Content-Length. Always apply the
// same limit to the actual body, including multi-chunk requests.
async function loginPayload(request) {
  const bytes=new Uint8Array(2048);
  if(!request.body || Number(request.headers.get('Content-Length'))>bytes.length)return;
  const reader=request.body.getReader();
  let used=0;
  try {
    for(;;) {
      const {done,value}=await reader.read();
      if(done)break;
      if(value.byteLength>bytes.length-used){
        await reader.cancel();
        return;
      }
      bytes.set(value,used);
      used+=value.byteLength;
    }
    if(used)return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(0,used)));
  } finally { reader.releaseLock(); }
}

// One coordinator for this private family. Device approvals and the shared
// preset persist. Rooms, challenges, links, credentials and leases expire.
export class FamilyCoordinator {
  constructor({env = {}, registry = [], save = async () => {}, readTeam = async () => null,
    sharedSettings, now = Date.now, inviteOnly = false}) {
    this.env = env;
    this.readTeam = readTeam;
    this.sharedSettings = sharedSettings;
    this.settingsIO = Promise.resolve();
    this.inviteOnly = inviteOnly;
    this.registry = new Map(registry.map(device => [device.id, device]));
    this.save = save;
    this.now = now;
    this.challenges = new Map();
    this.sessions = new Map();
    this.rooms = new Map();
    this.links = new Map();
    this.live = new Map();
    this.limits = new Map();
    this.writes = Promise.resolve();
  }

  async register(device, remove = false) {
    // Finish writes in order, including when the storage operation yields.
    const write = this.writes.then(async () => {
      if (device.admin) valid(![...this.registry.values()].some(d => d.admin));
      const next = new Map(this.registry);
      if (remove) next.delete(device.id);
      else next.set(device.id, device);
      valid(next.size <= 64, 'Family device limit reached.');
      await this.save([...next.values()]);
      this.registry = next;
      if (this.live.has(device.id)) this.live.get(device.id).device = device;
    });
    this.writes = write.catch(() => {});
    await write;
  }

  session(request) {
    const key = request.headers.get('Cookie')?.match(/(?:^|; *)rnrFamily=([\w-]{43})(?:;|$)/)?.[1];
    const session = this.sessions.get(key);
    if (session?.expires > this.now()) return session;
  }

  authorized(session) {
    return Boolean(session && session.expires > this.now() && this.live.get(session.device.id) === session &&
      (this.registry.has(session.device.id) || this.roomFor(session.device.id)));
  }

  canReadFamily(session) {
    return !session.preview && session.socket?.readyState === 1 && this.authorized(session) &&
      this.registry.get(session.device.id)?.approved;
  }

  async familySettings(session, {type, seq, ...request}) {
    const save = type === 'familySave';
    const check = () => {
      if (!this.canReadFamily(session) || (save && this.roomFor(session.device.id)))
        throw new SharedError(403,'This action is unavailable.');
    };
    check();
    valid(save || !Object.keys(request).length,'Invalid Family settings.');
    valid(this.sharedSettings, 'Family settings unavailable. Try again.');
    // Keep compare-and-save atomic within the lobby while allowing approval
    // revocations and disconnects to take effect during a storage read.
    const operation = this.settingsIO.then(async () => {
      check();
      const result = save
        ? await this.sharedSettings.save(request,check)
        : await this.sharedSettings.read(check);
      if (save) {
        for (const peer of this.live.values()) {
          if (peer !== session && this.canReadFamily(peer))
            send(peer.socket,{type:'familyChanged',revision:result.revision});
        }
      }
      check();
      return result;
    });
    // The queue only needs completion, not a reference to the last roster.
    this.settingsIO = operation.then(() => {}, () => {});
    try { return await operation; }
    catch (e) {
      if (e instanceof SharedError) throw e;
      throw Error('Family settings unavailable. Try again.');
    }
  }

  async endpoint(request, remote) {
    const {origin, pathname, protocol} = new URL(request.url);
    if (request.method !== 'POST' || request.headers.get('Origin') !== origin ||
        request.headers.get('Content-Type') !== 'application/json') return deny();
    this.tick();
    const now = this.now();
    if (pathname === '/family/challenge') {
      const limit = this.limits.get(remote) || {n:0, expires:now + 60_000};
      if (++limit.n > 40 || this.limits.size >= 256 || this.challenges.size >= 256 ||
          this.sessions.size >= 128) return json({message:'Please try again in a minute.'}, 429);
      this.limits.set(remote, limit);
      const challenge = 'rnr-family-v1 ' + origin + ' ' + secret();
      this.challenges.set(challenge, {remote, expires:now + 30_000});
      return json({challenge});
    }
    if (pathname === '/family/ice') {
      const session = this.session(request);
      if (!this.authorized(session) || !this.roomFor(session.device.id)) return deny();
      if (!session.ice || session.ice.until <= now) {
        session.ice = {issued:now, until:now + 45 * 60_000, result:iceConfig(this.env, session.device.id)};
      }
      const entry = session.ice;
      try {
        const ice = await entry.result;
        const age = Math.ceil((this.now() - entry.issued) / 1000);
        return json({...ice, ttl:Math.max(0, ice.ttl - age)});
      } catch {
        entry.until = Math.min(entry.until, now + 30_000);
        const direct = await iceConfig({FAMILY_STUN_URLS:this.env.FAMILY_STUN_URLS},session.device.id);
        return json({...direct, warning:'TURN unavailable. Trying a direct connection.'});
      }
    }
    if (pathname !== '/family/login') return deny();
    try {
      const body = await loginPayload(request);
      if(!body)return deny();
      const proof = this.challenges.get(body.challenge);
      this.challenges.delete(body.challenge);
      if (!proof || proof.remote !== remote || this.now() >= proof.expires) return deny();
      const id = await verifyDevice(body, body.challenge);
      if (!id) return deny();
      const name = String(body.name || '').replace(/[\x00-\x1f\x7f]/g,'').trim().slice(0,40) || 'Driver';
      let device = this.registry.get(id) || {id, name, approved:false, admin:false};
      let preview = null;
      const {kind, token} = body;
      if (kind) {
        if (!tokenPattern.test(token)) return deny();
        const hash = await digest(token);
        if (kind === 'admin') {
          if (this.env.FAMILY_ADMIN_HASH !== hash) return deny();
          device = {id, name, approved:true, admin:true};
          await this.register(device);
        } else {
          const link = this.links.get(hash);
          if (link?.kind !== kind || link.expires <= this.now()) return deny();
          if (kind === 'device') {
            this.links.delete(hash);
            if (!device.approved) {
              device = {id, name, approved:true, admin:false};
              await this.register(device);
            }
          } else preview = this.preview(link);
        }
      }
      if (device.approved && device.name !== name) {
        // Re-check membership inside the write sequence. A rename must never
        // bring back a concurrently revoked approval.
        const rename = this.writes.then(async () => {
          const current = this.registry.get(id);
          valid(current);
          device = {...current, name};
          const next = new Map(this.registry).set(id, device);
          await this.save([...next.values()]);
          this.registry = next;
        });
        this.writes = rename.catch(() => {});
        await rename;
      }
      if (this.inviteOnly && !device.approved && !preview && !this.roomFor(id))
        return json({device, preview:null, offline:true});
      const key = secret();
      // Route selection belongs to this browser connection, never to the
      // permanent device record. Older tabs still use single-link signaling.
      const routes = ['auto','forced','direct'].includes(body.routes) ? body.routes : undefined;
      this.sessions.set(key, {key, device, preview, routes, platform:platform(request), expires:now + 60_000});
      const cookie = 'rnrFamily=' + key + '; HttpOnly; Path=/family; SameSite=Strict; Max-Age=' +
        sessionTTL / 1000 + (protocol === 'https:' ? '; Secure' : '');
      return json({device, preview:publicPreview(preview), autoGame:autoGame(this.env)}, 200, {'Set-Cookie':cookie});
    } catch { return deny(); }
  }

  preview(link) {
    const room = this.rooms.get(link.room);
    valid(room && room.peers.every(p => !(p.mask & link.mask)));
    return {id:room.id, seats:room.seats, rules:room.rules, mask:link.mask, expires:link.expires,
      leader:room.peers[0].name};
  }

  roomFor(id) {
    return [...this.rooms.values()].find(r => r.peers.some(p => p.id === id));
  }

  identity(session) {
    const {device, preview} = session;
    const devices = device.admin ? [...this.registry.values(),
      ...[...this.live.values()].filter(s => !s.device.approved).map(s => s.device)].map(d => {
        const active = this.live.get(d.id);
        return {...d, online:!!active, platform:active?.platform || ''};
      }) : [];
    send(session.socket, {type:'identity', device, devices, preview:publicPreview(preview)});
  }

  refreshAdmin() {
    for (const s of this.live.values()) if (s.device.admin) this.identity(s);
  }

  broadcast(room) {
    for (const {id} of room.peers) send(this.live.get(id)?.socket, {type:'room', room});
  }

  attach(session, socket) {
    const {id} = session.device;
    const old = this.live.get(id);
    if (old) {
      this.detach(old);
      old.socket.close(4001, 'Opened on another tab');
    }
    session.socket = socket;
    session.device = this.registry.get(id) || {...session.device, approved:false, admin:false};
    session.expires = this.now() + sessionTTL;
    session.rate = {n:0, actions:0, expires:this.now() + 10_000};
    this.live.set(id, session);
    const room = this.roomFor(id);
    if (!session.device.admin) this.identity(session);
    this.refreshAdmin();
    if (room) {
      // A new signaling socket owns fresh ICE transports. Keep the seats and
      // room epoch intact but reject delayed offers from the old interface.
      for (const p of room.peers) if (p.id !== id && p.online) {
        const key = pair(id, p.id);
        room.links[key] = (room.links[key] || 0) + 1;
      }
      Object.assign(room.peers.find(p => p.id === id), {name:session.device.name, online:true, until:null, routes:session.routes});
      this.broadcast(room);
    } else send(socket, {type:'room', room:null});
  }

  detach(session) {
    const {id} = session.device;
    this.sessions.delete(session.key);
    if (this.live.get(id) !== session) return;
    this.live.delete(id);
    const room = this.roomFor(id);
    if (room) {
      Object.assign(room.peers.find(p => p.id === id), {online:false, until:this.now() + grace});
      this.broadcast(room);
    }
    this.refreshAdmin();
  }

  remove(room, id) {
    if (room.leader === id) {
      this.rooms.delete(room.id);
      for (const [k, link] of this.links) if (link.room === room.id) this.links.delete(k);
      for (const peer of room.peers) send(this.live.get(peer.id)?.socket, {type:'room', room:null});
    } else {
      room.peers = room.peers.filter(peer => peer.id !== id);
      this.pruneLinks(room);
      room.epoch++;
      room.started = false;
      this.broadcast(room);
      send(this.live.get(id)?.socket, {type:'room', room:null});
    }
  }

  pruneLinks(room) {
    const present = new Set(room.peers.map(p => p.id));
    for (const key of Object.keys(room.links))
      if (key.split(':').some(id => !present.has(id))) delete room.links[key];
  }

  tick() {
    const now = this.now();
    if (this.inviteOnly) {
      for (const s of this.live.values()) {
        if (this.authorized(s) || s.preview?.expires > now) {
          s.idle = null;
        } else if (!s.idle) s.idle = now;
        else if (now - s.idle >= 15_000) {
          this.detach(s);
          s.socket.close(4004,'Invitation required');
        }
      }
    }
    for (const map of [this.challenges, this.links, this.limits, this.sessions]) {
      for (const [key, value] of map) if (now >= value.expires) {
        map.delete(key);
        if (value.socket) {
          this.detach(value);
          value.socket.close(4002, 'Please reconnect');
        }
      }
    }
    for (const room of this.rooms.values()) {
      for (const peer of room.peers) if (!peer.online && now >= peer.until) {
        this.remove(room, peer.id);
        if (peer.id === room.leader) break;
      }
    }
  }

  async receive(session, text) {
    if (this.live.get(session.device.id) !== session) return;
    const now = this.now();
    if (session.rate.expires <= now) session.rate = {n:0, actions:0, expires:now + 10_000};
    if (typeof text !== 'string' || text.length > 196608 || ++session.rate.n > 384 ||
        now >= session.expires) return session.socket.close(1008,'Invalid message');
    let msg;
    try {
      msg = JSON.parse(text);
      valid(msg && Number.isSafeInteger(msg.seq) && msg.seq > 0);
      if (msg.type !== 'signal' && ++session.rate.actions > 48)
        return session.socket.close(1008, 'Too many requests');
      const data = await this.action(session, msg);
      send(session.socket, {seq:msg.seq, data});
    } catch (e) {
      if (!Number.isSafeInteger(msg?.seq)) session.socket.close(1008, 'Invalid request');
      else send(session.socket, {seq:msg.seq, error:e.message});
    }
  }

  async action(session, msg) {
    const {device} = session, {id, name} = device;
    const {type, mask, seats, rules = {}} = msg;
    const room = this.roomFor(id);
    if (type === 'ping') return true;
    if (type === 'familyRead' || type === 'familySave') return this.familySettings(session,msg);
    if (type === 'team') {
      // Room membership alone never grants permission to load the host preset.
      const approved = () => this.authorized(session) && this.registry.get(id)?.approved;
      valid(approved());
      let bytes;
      try { bytes = await this.readTeam(); }
      catch { throw Error('Family drivers unavailable.'); }
      valid(approved());
      if (bytes == null) return null;
      valid(validTeam(bytes), 'Invalid family preset.');
      return new TextDecoder().decode(bytes);
    }
    if (type === 'approve' || type === 'revoke' || type === 'approvalLink') {
      valid(device.admin && this.registry.has(id));
      if (type === 'approvalLink') return this.link({kind:'device'});
      const target = this.live.get(msg.id);
      const other = this.registry.get(msg.id) || target?.device;
      valid(other && !other.admin);
      const revoke = type === 'revoke';
      const updated = {...other, approved:!revoke};
      await this.register(updated, revoke);
      if (revoke) {
        const currentRoom = this.roomFor(msg.id);
        if (currentRoom) this.remove(currentRoom, msg.id);
        for (const item of this.sessions.values()) if (item.device.id === msg.id) {
          if (item.socket) {
            this.detach(item);
            item.socket.close(4003, 'Device access revoked');
          } else this.sessions.delete(item.key);
        }
      } else if (target) this.identity(target);
      this.refreshAdmin();
      return true;
    }
    if (type === 'create') {
      valid(!room && this.registry.has(id), 'Only an approved device can host a new room.');
      valid(Number.isInteger(seats) && seats >= 2 && seats <= 4 && maskOK({seats}, mask));
      validateRules(rules,seats);
      const created = {id:secret().slice(0,16), epoch:1, seats, leader:id, rules, started:false, links:{},
        peers:[{id, name, mask, online:true, until:null, routes:session.routes}]};
      this.rooms.set(created.id, created);
      this.broadcast(created);
      return created;
    }
    if (type === 'claim') {
      valid(!room && tokenPattern.test(msg.token));
      const hash = await digest(msg.token);
      const link = this.links.get(hash);
      valid(this.live.get(id) === session && !this.roomFor(id) && link?.kind === 'race' &&
        link.expires > this.now() && session.preview?.id === link.room &&
        session.preview.mask === link.mask, 'This invitation has expired or was already claimed.');
      const current = this.preview(link);
      valid(JSON.stringify(current.rules) === JSON.stringify(session.preview.rules),
        'The settings changed. Open the invitation again.');
      const target = this.rooms.get(link.room);
      valid(!target.started);
      this.links.delete(hash);
      session.preview = null;
      target.peers.push({id, name, mask:link.mask, online:true, until:null, routes:session.routes});
      target.epoch++;
      this.broadcast(target);
      return target;
    }
    valid(room, 'Join a room first.');
    if (type === 'leave') {
      this.remove(room, id);
      return null;
    }
    if (type === 'signal' || type === 'relink') {
      const peer = room.peers.find(p => p.id === msg.to && p.online);
      valid(peer && peer.id !== id && msg.room === room.id && msg.epoch === room.epoch);
      const key = pair(id, peer.id);
      const generation = room.links[key] || 0;
      if (type === 'relink') {
        // Both endpoints may detect a Wi-Fi transition. Only the first
        // matching request rotates this pair. Other links and the race stay up.
        if (msg.generation === generation) {
          room.links[key] = generation + 1;
          this.broadcast(room);
        }
        return true;
      }
      valid((msg.generation ?? 0) === generation);
      const {signal} = msg;
      valid(signal && (signal.path === undefined || ['direct','relay'].includes(signal.path)));
      valid(signal && (
        (signal.type === 'offer' && id < peer.id && typeof signal.sdp === 'string') ||
        (signal.type === 'answer' && id > peer.id && typeof signal.sdp === 'string') ||
        (signal.type === 'ice' && typeof signal.candidate?.candidate === 'string' &&
          JSON.stringify(signal).length < 4096)));
      send(this.live.get(peer.id).socket, {type:'signal', from:id, room:room.id, epoch:room.epoch, generation, signal});
      return true;
    }
    valid(id === room.leader && this.registry.has(id), 'Only the room creator can do this.');
    if (type === 'start') {
      valid(!room.started && room.peers.every(p => p.online) &&
        room.peers.reduce((m,p) => m | p.mask, 0) === (1 << room.seats) - 1,
      'Connect all drivers first.');
      room.started = true;
    } else if (type === 'update') {
      validateRules(rules,room.seats);
      room.rules = rules;
      room.started = false;
      room.epoch++;
    } else if (type === 'assign' || type === 'invite') {
      valid(maskOK(room, mask) && (type === 'assign' || mask !== 0));
      valid(!room.started || room.peers.some(p => !p.online), 'Pause the room first.');
      valid(room.peers.every(p => !(p.mask & mask) || !p.online || (type === 'assign' && p.id === id)),
        'Another driver holds that seat.');
      for (const [key, link] of this.links)
        if (link.room === room.id && link.mask & mask) this.links.delete(key);
      const changed = room.peers.some(p => !p.online && (p.mask & mask));
      for (const p of room.peers) if (!p.online && p.mask & mask) p.mask &= ~mask;
      room.peers = room.peers.filter(p => p.online || p.mask);
      this.pruneLinks(room);
      if (type === 'assign' || changed || room.started) {
        if (type === 'assign') room.peers[0].mask = mask;
        room.started = false;
        room.epoch++;
        this.broadcast(room);
      }
      if (type === 'invite') return this.link({kind:'race', room:room.id, mask});
      return room;
    } else throw Error('Unknown request.');
    this.broadcast(room);
    return room;
  }

  async link(value) {
    valid(this.links.size < 128, 'Too many pending invitations.');
    const token = secret(), expires = this.now() + linkTTL;
    const hash = await digest(token);
    if (value.room) {
      this.preview(value);
      for (const [key, link] of this.links)
        if (link.room === value.room && link.mask & value.mask) this.links.delete(key);
    }
    this.links.set(hash, {...value, expires});
    return {token, expires};
  }
}
