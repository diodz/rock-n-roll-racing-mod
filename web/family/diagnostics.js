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
  if(!v || !['auto','forced','legacy'].includes(v.mode) ||
    !['testing','faster','close','only','forced','legacy'].includes(v.reason))return null;
  return {mode:v.mode,reason:v.reason,direct:probe(v.direct),relay:probe(v.relay)};
}
function setupLine({comparison:c,route}) {
  if(c.mode==='forced')return 'Relay-only mode';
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
    menuP95Ms:finite(v?.menuP95Ms,60000),menuPresses:finite(v?.menuPresses,samples),
    delay:finite(v?.delay,3),depth:finite(v?.depth,12),maxDepth:finite(v?.maxDepth,12),
    predicted:finite(v?.predicted),paced:finite(v?.paced),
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
    while(this.queued.length && this.queued[0].tick<=tick){
      const ms=finite(now-this.queued.shift().time,60000);
      if(ms!==null){push(this.latency,ms);push(racing?this.race:this.menu,ms);}
    }
  }
  underrun() {this.glitches++;}
  link(id) {
    if(!this.channels.has(id))this.channels.set(id,new Link());
    return this.channels.get(id);
  }
  packet(id,d) {
    if(d?.type==='input')this.link(id).packet(d);
  }
  network(d,id){
    if(d && typeof d==='object' && this.net.room?.peers.some(p=>p.id===id))
      this.peers.set(id,{value:numeric(d),at:performance.now()});
  }
  async metrics({stats,fps}){
    const now=performance.now();
    const displayFps=this.frames*1000/Math.max(now-this.last,1);
    this.frames=0; this.last=now;
    this.data=numeric({...stats,simFps:fps,displayFps,underruns:this.glitches,
      raceP95Ms:percentile(this.race),racePresses:this.race.length,
      menuP95Ms:percentile(this.menu),menuPresses:this.menu.length,
      p95Ms:percentile(this.latency),presses:this.latency.length,pressCount:this.changes});
    if(this.net.room && stats)this.send(this.data);
    return this.refreshLinks();
  }
  async refreshLinks(){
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
      for(const link of links)this.link(link.id).update(link);
    }
    this.render();
  }
  report() {
    const me=this.net.device?.id,now=performance.now();
    const devices=(this.net.room?.peers||[{id:me,mask:1}]).map(({id,mask})=>{
      const local=me===id, sample=this.peers.get(id);
      const fresh=sample && now-sample.at<5000;
      return {players:seats(mask),local,metrics:local?this.data:fresh?sample.value:null,
        link:local?null:this.channels.get(id)?.report()??null};
    });
    const times=devices.map(p=>p.metrics?.p95Ms).filter(Number.isFinite);
    const racing=devices.map(p=>p.metrics?.raceP95Ms).filter(Number.isFinite);
    return {version:1,devices,worstP95Ms:times.length?Math.max(...times):null,
      worstRaceP95Ms:racing.length?Math.max(...racing):null,raceDevicesSampled:racing.length,
      devicesSampled:times.length,notes:describe};
  }
  render() {
    const element=typeof this.element==='function'?this.element():this.element;
    if(!element)return;
    const {devices,worstP95Ms,devicesSampled,worstRaceP95Ms,raceDevicesSampled}=this.report();
    const nodes=[];
    const line=(tag,text)=>{
      const el=document.createElement(tag);
      el.textContent=text;
      nodes.push(el);
    };
    line('strong','Slowest driving p95 · '+show(worstRaceP95Ms,' ms')+' · '+raceDevicesSampled+'/'+devices.length+' devices sampled');
    line('small','All input p95 · '+show(worstP95Ms,' ms')+' · '+devicesSampled+'/'+devices.length+' devices sampled');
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
    line('small',describe.link+' '+describe.gaps);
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
