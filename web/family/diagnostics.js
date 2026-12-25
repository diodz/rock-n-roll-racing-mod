import {RaceReport,networkEvents} from './race-report.js';
// This is an application-level estimate. Input times come from the browser
// that owns the pad. Count the first drawn frame at or after the assigned tick,
// even if rendering skipped that exact frame. No clocks are shared between
// hosts. Physical controller polling and display scanout are outside the span.
const samples=120;
const finite=(v,max=1e9)=>Number.isFinite(v) && v>=0 && v<=max ? Math.round(v*10)/10 : null;
const push=(list,n)=>{
  list.push(n);
  if(list.length>samples) list.shift();
};
const percentile=(list,p=.95)=>{
  if(!list.length) return null;
  return finite([...list].sort((a,b)=>a-b)[Math.ceil(list.length*p)-1]);
};
const show=(n,unit='')=>n==null?'—':n+unit;
const seats=mask=>[1,2,3,4].filter(i=>mask&(1<<(i-1))).map(i=>'P'+i).join(' + ')||'Observer';
const path=route=>['relay','direct','connecting'].includes(route)?route:'unknown';
const transport=protocol=>['udp','tcp','tls'].includes(protocol)?protocol:null;
const describe={
  events:'Last 32 events on this device. Elapsed time starts when joining the room and includes pauses. Recovery time starts when play is interrupted.',
  session:'This device across resumes. Windows cover about 30 seconds of play. Driving uses the mode at each update. Slow time is below 55 Hz. Frame gaps exceed 50 ms. Route counts are readings. Session latency rounds up to milliseconds, then 100 ms above one second.',
  input:'Last 120 sampled presses per category to first drawn frame. Menus wait for all seats. Excludes Bluetooth and display scanout. A dash means no samples.',
  comparison:'Setup compares median round-trip times, slower replies and packet loss for each pair, using the worse result from either end.',
  link:'RTT is the browser’s recent round-trip estimate. Jitter is the 95th percentile of absolute changes between readings.',
  gaps:'Input gaps count datagrams missing nine sends later. Repeated history and reliable repair can recover these inputs.',
};

// Explicit allowlist both for broadcasting small per-device aggregates and
// for exports. Never serialize WebRTC objects, room secrets or device IDs.
function probe(v) {
  if(!v || typeof v!=='object')return null;
  return {medianMs:finite(v.medianMs,60000),p90Ms:finite(v.p90Ms,60000),
    lossPercent:finite(v.lossPercent,100),samples:Number.isInteger(v.samples)?finite(v.samples,1000):null};
}
function comparison(v) {
  if(!v || !['auto','forced','direct','legacy'].includes(v.mode) ||
    !['testing','faster','close','only','forced','direct','legacy'].includes(v.reason))return null;
  return {mode:v.mode,reason:v.reason,direct:probe(v.direct),relay:probe(v.relay)};
}
function setupLine({comparison:c,route}) {
  if(c.mode==='forced')return 'Relay-only mode';
  if(c.mode==='direct')return 'Direct-only mode';
  if(c.mode==='legacy')return 'Browser chose the route. A player is using an older version.';
  if(c.reason==='testing')return 'Checking available connections…';
  if(c.reason==='only')return route==='relay'?'Only the relay was usable during setup.':'Only the direct route was usable during setup.';
  const reading=v=>show(v?.medianMs,' ms')+(v?.lossPercent>0?' ('+v.lossPercent+'% loss)':'');
  return 'Setup median · Direct '+reading(c.direct)+' · Relay '+reading(c.relay)+
    (c.reason==='close'?' · Similar results, direct preferred':'');
}

function numeric(v) {
  return {
    simFps:finite(v?.simFps,1000), displayFps:finite(v?.displayFps,1000),
    p95Ms:finite(v?.p95Ms,60000), presses:finite(v?.presses,samples),pressCount:finite(v?.pressCount),
    raceP95Ms:finite(v?.raceP95Ms,60000),racePresses:finite(v?.racePresses,samples),
    sessionRaceP95Ms:finite(v?.sessionRaceP95Ms,60000),sessionRacePresses:finite(v?.sessionRacePresses),
    sessionDrivingMs:finite(v?.sessionDrivingMs),sessionSaverMs:finite(v?.sessionSaverMs),
    menuP95Ms:finite(v?.menuP95Ms,60000),menuPresses:finite(v?.menuPresses,samples),
    delay:finite(v?.delay,3),depth:finite(v?.depth,12),maxDepth:finite(v?.maxDepth,12),
    peakDepth:finite(v?.peakDepth,12),predicted:finite(v?.predicted),paced:finite(v?.paced),
    rollbacks:finite(v?.rollbacks),replayed:finite(v?.replayed),stalls:finite(v?.stalls),
    repairs:finite(v?.repairs),mismatches:finite(v?.mismatches),underruns:finite(v?.underruns),
    tick:finite(v?.tick),agreed:finite(v?.agreed)
  };
}

class Link {
  constructor(){
    this.rtts=[]; this.changes=[]; this.resetSequence();
  }
  resetSequence() {
    this.next=null;
    this.received=new Set();
    this.duplicates=this.missing=this.delivered=0;
  }
  packet({seq,epoch}) {
    // Number original transmissions independently of the game tick, which
    // can be held during a stall. seq=null identifies a reliable repair.
    if(!Number.isInteger(seq)||seq<1||seq>0xffffffff)return;
    if(this.epoch!==epoch){this.resetSequence();this.epoch=epoch;}
    if(this.next===null)this.next=seq;
    if(seq<this.next || this.received.has(seq)) { this.duplicates++;return; }
    if(seq>this.next+1024) {
      // Bound the per-packet work during recovery from a network outage.
      this.missing+=seq-this.next-this.received.size;
      this.delivered+=this.received.size;
      this.received.clear();
      this.next=seq;
    }
    this.received.add(seq);
    const end=seq-9;
    while(this.next<=end){
      if(this.received.delete(this.next))this.delivered++;
      else this.missing++;
      this.next++;
    }
  }
  update({route,protocol,rttMs,bytesSent,bytesReceived,comparison:setup}) {
    this.route=path(route);
    this.comparison=comparison(setup);
    this.protocol=transport(protocol);
    this.sent=finite(bytesSent,Number.MAX_SAFE_INTEGER);
    this.receivedBytes=finite(bytesReceived,Number.MAX_SAFE_INTEGER);
    const value=finite(rttMs,60000);
    this.current=value;
    if(value===null)return;
    if(this.rtts.length)push(this.changes,Math.abs(value-this.rtts[this.rtts.length-1]));
    push(this.rtts,value);
  }
  report() {
    const total=this.missing+this.delivered;
    return {route:path(this.route),protocol:transport(this.protocol),comparison:this.comparison??null,
      rttMs:this.current??null,medianMs:percentile(this.rtts,.5),p95Ms:percentile(this.rtts),
      jitterMs:percentile(this.changes),missing:this.missing,
      gapPercent:total?finite(100*this.missing/total):null,duplicatesOrLate:this.duplicates,
      bytesSent:this.sent??null,bytesReceived:this.receivedBytes??null};
  }
}

export class Diagnostics {
  constructor(element,net,send=()=>{}){
    Object.assign(this,{element,net,send});
    this.reset();
  }
  reset(){
    this.history=new RaceReport();
    this.driverHistory=new Map();
    this.resetSegment();
  }
  start(){
    this.history.start(performance.now());
    this.resetSegment();
  }
  stop(){this.history.stop();}
  interrupt(){this.history.interrupt(performance.now());}
  event(reason){
    if(this.net.room && this.history.event(reason,performance.now()))this.render();
  }
  mismatch(){this.history.mismatches++;}
  resetSegment(){
    this.channels=new Map();this.peers=new Map();
    this.frames=this.glitches=this.changes=0;
    this.latency=[];this.race=[];this.menu=[];this.queued=[];this.prev=[0,0,0,0];
    this.last=performance.now();this.data=numeric({});
    this.render();
  }
  input(masks) {
    // Fallback count for local-only testing. An input-to-frame duration
    // always requires the simulation's explicit acknowledgment via sample().
    for(let i=0;i<4;i++) {
      const m=masks[i]||0;
      if(m&~this.prev[i])this.changes++;
      this.prev[i]=m;
    }
  }
  sample(tick,time) {
    if(!Number.isInteger(tick) || tick<0 || !Number.isFinite(time))return;
    push(this.queued,{tick,time});
  }
  frame(tick,racing=false) {
    this.frames++;
    const now=performance.now();
    this.history.frame(now,racing);
    while(this.queued.length && this.queued[0].tick<=tick){
      const ms=finite(now-this.queued.shift().time,60000);
      if(ms!==null){push(this.latency,ms);push(racing?this.race:this.menu,ms);}
      if(racing && this.history.active)this.history.input.add(ms);
    }
  }
  underrun() {this.history.audio(++this.glitches);}
  link(id) {
    if(!this.channels.has(id))this.channels.set(id,new Link());
    return this.channels.get(id);
  }
  packet(id,d) {
    if(d?.type==='input')this.link(id).packet(d);
  }
  network(d,id){
    const peers=this.net.room?.peers;
    if(!d || typeof d!=='object' || !peers?.some(p=>p.id===id))return;
    const value=numeric(d);
    this.peers.set(id,{value,at:performance.now()});
    for(const key of this.driverHistory.keys())if(!peers.some(p=>p.id===key))this.driverHistory.delete(key);
    if(value.sessionRacePresses>0 && value.sessionRaceP95Ms!=null)
      this.driverHistory.set(id,{presses:value.sessionRacePresses,p95Ms:value.sessionRaceP95Ms});
  }
  async metrics({stats,fps,status},limited=0,powerSaver=false){
    const now=performance.now();
    const elapsed=now-this.last,displayFps=this.frames*1000/Math.max(elapsed,1);
    this.frames=0; this.last=now;
    this.data=numeric({...stats,simFps:fps,displayFps,underruns:this.glitches,
      sessionRaceP95Ms:this.history.input.p95(),sessionRacePresses:this.history.input.count,
      raceP95Ms:percentile(this.race),racePresses:this.race.length,
      menuP95Ms:percentile(this.menu),menuPresses:this.menu.length,
      p95Ms:percentile(this.latency),presses:this.latency.length,pressCount:this.changes});
    if(stats || !this.net.room)
      this.history.update(this.data,elapsed,status?.driving,limited,powerSaver);
    // Match input totals to this update's driving time. Do not pass the full
    // report to peers (it includes private battery readings and route data).
    this.data.sessionDrivingMs=finite(this.history.totals.drivingMs);
    this.data.sessionSaverMs=finite(this.history.totals.saverMs);
    if(this.net.room && stats)this.send(this.data);
    return this.refreshLinks(!!stats);
  }
  async refreshLinks(sample=false){
    // The lobby has no simulation frames. Refresh routes there independently
    // and discard results from a previous room, reset or overlapping read.
    const request=this.linkRequest=Symbol(),channels=this.channels,room=this.net.room,epoch=room?.epoch;
    let links;
    try {
      links=await this.net.stats();
    } catch { /* A peer may close while the browser is reading its stats. */ }
    if(request!==this.linkRequest || channels!==this.channels || room!==this.net.room || epoch!==room?.epoch)return;
    if(links){
      const active=new Set(links.map(link=>link.id));
      for(const id of channels.keys())if(!active.has(id))channels.delete(id);
      for(const link of links){
        const state=this.link(link.id);
        state.update(link);
        const peer=sample && room?.peers.find(p=>p.id===link.id);
        if(peer)this.history.route(seats(peer.mask),{route:state.route,rttMs:state.current});
      }
    }
    this.render();
  }
  report() {
    const me=this.net.device?.id,now=performance.now();
    const session=this.history.report();
    const devices=(this.net.room?.peers||[{id:me,mask:1}]).map(({id,mask})=>{
      const local=me===id, sample=this.peers.get(id);
      const fresh=sample && now-sample.at<5000;
      return {players:seats(mask),local,metrics:local?this.data:fresh?sample.value:null,
        driving:local?session.input:this.driverHistory.get(id)??null,
        link:local?null:this.channels.get(id)?.report()??null};
    });
    const drivers=devices.filter(p=>p.players!=='Observer');
    const times=drivers.map(p=>p.metrics?.p95Ms).filter(Number.isFinite);
    const racing=drivers.map(p=>p.metrics?.raceP95Ms).filter(Number.isFinite);
    const all=drivers.map(p=>p.driving).filter(m=>m?.presses>0 && m.p95Ms!=null);
    return {version:2,devices,drivers:drivers.length,session,
      worstSessionRaceP95Ms:all.length?Math.max(...all.map(m=>m.p95Ms)):null,
      sessionDevicesSampled:all.length,worstP95Ms:times.length?Math.max(...times):null,
      worstRaceP95Ms:racing.length?Math.max(...racing):null,raceDevicesSampled:racing.length,
      devicesSampled:times.length,notes:describe};
  }
  render() {
    const element=typeof this.element==='function'?this.element():this.element;
    if(!element)return;
    const {devices,drivers,worstP95Ms,devicesSampled,worstRaceP95Ms,raceDevicesSampled,
      session,worstSessionRaceP95Ms,sessionDevicesSampled}=this.report();
    const nodes=[];
    const line=(tag,text)=>{
      const el=document.createElement(tag);
      el.textContent=text;
      nodes.push(el);
    };
    line('strong','Slowest driving p95 · '+show(worstRaceP95Ms,' ms')+' · '+raceDevicesSampled+'/'+drivers+' devices sampled');
    line('small','All input p95 · '+show(worstP95Ms,' ms')+' · '+devicesSampled+'/'+drivers+' devices sampled');
    if(session.segments){
      const {totals:t,recovery:r}=session;
      line('strong','Since joining · Slowest driving p95 '+show(worstSessionRaceP95Ms,' ms')+' · '+sessionDevicesSampled+'/'+drivers+' devices sampled');
      line('small','This screen · '+Math.round(t.drivingMs/1000)+' s driving · '+t.frameGaps+' frame gaps · '+t.underruns+' audio gaps');
      if(r.interruptions)line('small',r.resumed+' recoveries · '+(r.totalMs/1000).toFixed(1)+' s lost'+(r.pending?' · Waiting to resume':''));
    }
    const last=session.events.at(-1);
    if(last)line('small','Last event at '+(last.elapsedMs/1000).toFixed(1)+' s · '+networkEvents[last.reason]+
      (last.recoveryMs==null?'':' after '+(last.recoveryMs/1000).toFixed(1)+' s'));
    if(this.data.tick!==null)
      line('small','Verified tick '+show(this.data.agreed)+' · Input delay '+show(this.data.delay,this.data.delay===1?' tick':' ticks')+
        ' · Prediction '+show(this.data.depth,' ticks'));
    for(const {local,players,metrics:m,link:l} of devices){
      line('strong',players+(local?' · This device':' · '+(l?.route||'connecting')));
      if(l?.comparison)line('small',setupLine(l));
      if(m){
        line('span','Driving '+show(m.raceP95Ms,' ms')+' ('+show(m.racePresses)+') · Menus '+show(m.menuP95Ms,' ms')+' ('+show(m.menuPresses)+')');
        line('span','Input p95 '+show(m.p95Ms,' ms')+' · Draw '+show(m.displayFps,' fps')+' · Simulation '+show(m.simFps,' Hz'));
        line('small','Rewinds '+show(m.rollbacks)+' · Max '+show(m.maxDepth,' ticks')+' · Waits '+show(m.stalls)+' · Audio gaps '+show(m.underruns));
      }
      if(l)line('small','RTT '+show(l.rttMs,' ms')+' · Jitter '+show(l.jitterMs,' ms')+' · Input gaps '+show(l.gapPercent,'%'));
    }
    if(devices.some(d=>d.link?.comparison?.mode==='auto' && d.link.comparison.direct && d.link.comparison.relay))
      line('small',describe.comparison);
    line('small',describe.input);
    if(this.net.room)line('small',describe.link+' '+describe.gaps);
    element.replaceChildren(...nodes);
  }
  export() {
    const report=this.report();
    const blob=new Blob([JSON.stringify(report,null,2)],{type:'application/json'});
    const a=document.createElement('a');
    a.href=URL.createObjectURL(blob);
    a.download='family-race-network.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    return report;
  }
}
