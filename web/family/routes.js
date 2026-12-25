// Two independent transports are necessary: a nominated ICE pair cannot be
// instructed to carry a particular test packet. Each side times its own
// round trips on the same unordered, zero-retry channel used by controller
// inputs. Setup messages are strings, all game packets are binary.
const count=12, spacing=55, lastReply=800, otherPathGrace=1800;
const round=n=>Math.round(n*10)/10;

export function routeMode(room,me,other){
  const a=room.peers.find(p=>p.id===me)?.routes;
  const b=room.peers.find(p=>p.id===other)?.routes;
  if(!a||!b)return 'legacy';
  if(a==='forced'||b==='forced')return 'forced';
  return a==='direct'||b==='direct'?'direct':'auto';
}

export function configurations(servers,mode,relayOnly=false,directOnly=false){
  const only=(re,credentials=false)=>servers.flatMap(server=>{
    const urls=[server.urls].flat().filter(url=>typeof url==='string'&&re.test(url));
    return urls.length?[credentials?{...server,urls}:{urls}]:[];
  });
  const turn=only(/^turns?:/i,true);
  if(mode==='forced'||relayOnly){
    if(!turn.length)return [];
    return [{path:mode==='legacy'?'legacy':'relay',iceServers:turn,iceTransportPolicy:'relay'}];
  }
  if(mode==='legacy')return [{path:'legacy',iceServers:directOnly?only(/^stuns?:/i):servers,iceTransportPolicy:'all'}];
  const routes=[{path:'direct',iceServers:only(/^stuns?:/i),iceTransportPolicy:'all'}];
  if(mode!=='direct'&&turn.length)routes.push({path:'relay',iceServers:turn,iceTransportPolicy:'relay'});
  return routes;
}

export function summarize(times){
  const sorted=times.filter(n=>Number.isFinite(n)&&n>=0&&n<=lastReply).sort((a,b)=>a-b);
  const samples=sorted.length;
  if(!samples||samples>count)return null;
  const mid=(samples-1)/2;
  return {medianMs:round((sorted[Math.floor(mid)]+sorted[Math.ceil(mid)])/2),
    p90Ms:round(sorted[Math.ceil(samples*.9)-1]),lossPercent:round(100*(count-samples)/count),samples};
}
function reading(v){
  const {medianMs,p90Ms,lossPercent,samples}=v||{};
  if(!Number.isInteger(samples)||samples<1||samples>count||!Number.isFinite(medianMs)||
    !Number.isFinite(p90Ms)||medianMs<0||p90Ms<medianMs||p90Ms>lastReply||
    lossPercent!==round(100*(count-samples)/count))return null;
  return {medianMs,p90Ms,lossPercent,samples};
}
export function worst(a,b){
  if(!a||!b)return null;
  return {medianMs:Math.max(a.medianMs,b.medianMs),p90Ms:Math.max(a.p90Ms,b.p90Ms),
    lossPercent:Math.max(a.lossPercent,b.lossPercent),samples:Math.min(a.samples,b.samples)};
}
// Halfway between typical and tail latency, with a 3 ms penalty per
// percentage point lost. A route losing a majority of probes shouldn't
// win on the strength of a few fast replies.
const score=m=>(m.medianMs+m.p90Ms)/2 + m.lossPercent*3 + (m.samples<count/2?lastReply:0);
export function choose(direct,relay){
  if(!direct&&!relay)return null;
  let path=direct?'direct':'relay',reason='only';
  if(direct&&relay){
    const advantage=score(direct)-score(relay);
    const margin=Math.max(6,Math.min(score(direct),score(relay))*.04);
    if(advantage>margin)path='relay';
    reason=Math.abs(advantage)<=margin?'close':'faster';
  }
  return {path,comparison:{mode:'auto',reason,direct,relay}};
}

// A comparison owns no game state. The offerer chooses once per link
// generation. The answerer acknowledges on the winning reliable channel
// before either end hands that link to the game.
export class RouteTrial {
  constructor({paths,offerer,send,selected,failed}){
    Object.assign(this,{offerer,send,selected,failed});
    this.paths=new Map(paths.map(path=>[path,{path,echoed:new Set(),sent:[],times:[]}]));
    this.closed=false;
  }
  close(){
    this.closed=true;
    clearTimeout(this.grace);
    for(const p of this.paths.values())clearTimeout(p.timer);
  }
  remove(path){
    if(this.closed)return;
    const p=this.paths.get(path);
    if(!p)return;
    clearTimeout(p.timer);
    this.paths.delete(path);
    if(this.choice?.path===path||!this.paths.size)return this.abort();
    this.consider();
  }
  abort(){
    this.close();
    this.failed(Error('No working route. Reconnecting…'));
  }
  control(p,op,data){
    this.send(p.path,true,JSON.stringify({op,...data}));
  }
  open(path){
    const p=this.paths.get(path);
    if(!p||p.open||this.closed)return;
    p.open=true;
    this.control(p,'hello',{dual:this.paths.size===2,standby:true});
    this.start(p);
  }
  start(p){
    if(this.closed||p.started||!p.open||!p.hello)return;
    p.started=true;
    const ping=()=>{
      if(this.closed||!this.paths.has(p.path))return;
      const i=p.sent.length;
      p.sent.push(performance.now());
      this.send(p.path,false,'?'+i);
      if(this.closed||!this.paths.has(p.path))return;
      if(p.sent.length<count)p.timer=setTimeout(ping,spacing);
      else if(!p.finished)p.timer=setTimeout(()=>this.finish(p),lastReply);
    };
    ping();
  }
  finish(p){
    if(this.closed||p.finished||!this.paths.has(p.path))return;
    clearTimeout(p.timer);
    p.finished=true;p.local=summarize(p.times);
    if(!this.offerer)this.control(p,'report',{value:p.local});
    this.consider();
  }
  message(path,reliable,text){
    const p=this.paths.get(path);
    if(this.closed||!p||typeof text!=='string'||text.length>512)return;
    if(!reliable){
      if(!/^[?!](?:[0-9]|1[01])$/.test(text))return;
      const index=Number(text.slice(1));
      if(text[0]==='?'){
        if(!p.open||p.echoed.has(index))return;
        p.echoed.add(index);
        this.send(path,false,'!'+index);
      }else if(!p.finished&&index<p.sent.length&&p.times[index]===undefined){
        p.times[index]=performance.now()-p.sent[index];
        if(p.times.filter(Number.isFinite).length===count)this.finish(p);
      }
      return;
    }
    let msg;
    try{msg=JSON.parse(text);}catch{return;}
    if(msg?.op==='hello'&&!p.hello){
      p.hello=true;p.dual=msg.dual===true;p.standby=msg.standby===true;
      this.start(p);
    }else if(msg?.op==='report'&&this.offerer&&p.hello&&p.remote===undefined){
      const remote=reading(msg.value);
      if(!remote&&msg.value!==null)return;
      p.remote=remote;
      this.consider();
    }else if(msg?.op==='choose'&&!this.offerer&&p.finished&&p.local){
      const chosen=choose(reading(msg.direct),reading(msg.relay));
      if(chosen?.path!==path||chosen.comparison[path].samples>p.local.samples)return;
      this.close();
      this.control(p,'ack');
      this.selected({...chosen,standby:p.standby});
    }else if(msg?.op==='ack'&&this.offerer&&this.choice?.path===path){
      this.close();
      this.selected({...this.choice,standby:p.standby});
    }
  }
  consider(expired=false){
    if(!this.offerer||this.choice||this.closed)return;
    const available=[...this.paths.values()].filter(p=>p.finished&&p.remote!==undefined);
    const measurements=Object.fromEntries(available.map(p=>[p.path,worst(p.local,p.remote)]));
    const chosen=choose(measurements.direct||null,measurements.relay||null);
    const waiting=available.length<this.paths.size && !available.some(p=>!p.dual);
    if(!chosen){
      if(!waiting)this.abort();
      return;
    }
    if(waiting&&!expired){
      this.grace??=setTimeout(()=>{this.grace=null;this.consider(true);},otherPathGrace);
      return;
    }
    this.choice=chosen;
    clearTimeout(this.grace);
    const {direct,relay}=chosen.comparison;
    this.control(this.paths.get(chosen.path),'choose',{direct,relay});
  }
}

// Probe both directions in one round trip over the same unordered
// channel as the controls. Only the offerer initiates quality switches.
// A solitary late or lost probe must not move a healthy race.
export class RouteHealth {
  constructor(){
    this.history=[];
    this.serial=0;
  }
  probe(now){
    this.history.push({at:now,id:++this.serial});
    if(this.history.length>4)this.history.shift();
    return 'ping:'+this.serial;
  }
  reply(id,now){
    const last=this.history.at(-1);
    if(last && last.id===id && last.ms===undefined && now>=last.at)
      last.ms=Math.min(1000,now-last.at);
  }
  preferableTo(active){
    const recent=this.history,current=active.history;
    if(recent.length<4 || current.length!==recent.length)return false;
    if(recent.some(p=>p.ms===undefined))return false;
    const lost=current.filter(p=>p.ms===undefined).length;
    if(lost>=2)return true;
    return recent.every(({ms},i)=>current[i].ms>ms+Math.max(30,ms*.2));
  }
}
