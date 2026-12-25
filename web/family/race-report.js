// In-memory room totals. Only the Network download receives these details.
// Keep fixed-size bins and 2 hours of 30-second windows even in a long career.
const round=n=>Math.round(n*10)/10;
const maxWindows=240;
const maxEvents=32;
// Fixed codes only. Raw socket errors can contain room or device identifiers.
export const networkEvents=Object.freeze({
  offline:'Device went offline',
  'network-change':'Network changed',
  signaling:'Room connection interrupted',
  'inputs-late':'Driver inputs delayed',
  'inputs-lost':'Driver inputs stopped',
  'control-lost':'Control messages stopped',
  'channel-closed':'Data channel closed',
  'ice-failed':'Peer connection failed',
  'backup-lost':'Backup connection lost',
  'switch-direct':'Switched to direct connection',
  'switch-relay':'Switched to relay',
  'link-rebuilt':'Connection restored',
  hidden:'Game moved to background',
  'peer-away':'Waiting for another player',
  recovering:'Recovering race',
  resumed:'Race resumed',
  'manual-pause':'Player paused',
  'state-mismatch':'Game states differed',
  reloaded:'Player rejoined separately',
  'save-unavailable':'Last checkpoint unavailable',
  'recovery-timeout':'Recovery timed out'
});
const counters=['rollbacks','replayed','stalls','repairs','paced'];
const zeros=()=>Object.fromEntries(counters.map(k=>[k,0]));
const empty=()=>({durationMs:0,drivingMs:0,updates:0,simTicks:0,draws:0,limitedMs:0,saverMs:0,
  slowMs:0,frameGaps:0,longestFrameMs:0,underruns:0,peakPrediction:0,peakDelay:0,...zeros()});
const summary=({durationMs,simTicks,draws,...rest})=>({...rest,durationMs:Math.round(durationMs),
  simHz:durationMs?round(simTicks*1000/durationMs):null,drawFps:durationMs?round(draws*1000/durationMs):null});
class Latencies {
  // Round up to 1 ms through 1 second, then 100 ms. Long stalls should
  // remain visible without retaining a timestamp or one entry per press.
  bins=new Uint32Array(1591);
  count=0;
  add(ms){
    if(!Number.isFinite(ms)||ms<0||ms>60000)return;
    ++this.bins[ms<=1000?Math.ceil(ms):990+Math.ceil(ms/100)];
    ++this.count;
  }
  p95(){
    if(!this.count)return null;
    let remaining=Math.ceil(this.count*.95);
    for(let i=0;i<this.bins.length;i++)if((remaining-=this.bins[i])<=0)return i<=1000?i:(i-990)*100;
  }
}

export class RaceReport {
  totals=empty();
  window=empty();
  windows=[];
  dropped=0;
  events=[];
  droppedEvents=0;
  eventOrigin=performance.now();
  links=new Map();
  input=new Latencies();
  segments=0;
  interruptions=0;
  recovered=0;
  recovering=null;
  recoveryMs=0;
  longestRecoveryMs=0;
  mismatches=0;
  active=false;
  // Manual readings work on Safari too. Keep them local to this report.
  batteryStart(percent,now){
    if(!Number.isInteger(percent)||percent<1||percent>100)throw Error('Enter the starting battery percentage from 1 to 100.');
    this.battery={startPercent:percent};
    this.startedAt=now;
    this.startDriving=this.totals.drivingMs;
    this.startSaver=this.totals.saverMs;
  }
  batteryEnd(percent,now){
    const b=this.battery;
    if(!b || b.endPercent!=null)throw Error('Start a new battery check.');
    if(!Number.isInteger(percent)||percent<0||percent>b.startPercent)throw Error('Enter the current percentage. If you plugged in, start a new check.');
    Object.assign(b,{endPercent:percent,elapsedMs:Math.max(0,Math.round(now-this.startedAt)),
      usedPoints:b.startPercent-percent,drivingMs:this.totals.drivingMs-this.startDriving,
      saverMs:this.totals.saverMs-this.startSaver});
    // Phone readings are whole percentages. Short intervals, mixed picture
    // rates or long stretches outside the race make extrapolation misleading.
    // Use wall time since the battery also powers the menus between races.
    const steady=b.saverMs===0 || b.saverMs===b.drivingMs;
    if(steady && b.drivingMs>=1800000 && b.elapsedMs>=1800000 &&
        b.drivingMs>=.8*b.elapsedMs && b.usedPoints>1)
      b.pointsPerHour=round(b.usedPoints*3600000/b.elapsedMs);
  }
  start(now){
    if(this.recovering!=null){
      const ms=Math.max(0,Math.round(now-this.recovering));
      this.recoveryMs+=ms;
      this.longestRecoveryMs=Math.max(ms,this.longestRecoveryMs);
      this.recovered++;
      this.recovering=null;
    }
    this.active=true;
    this.segments++;
    this.previous={};
    this.audioCount=0;
    this.lastFrame=null;
  }
  stop(){
    this.active=false;
    this.lastFrame=null;
    this.flush();
    this.window=empty();
  }
  interrupt(now){
    if(this.segments && this.recovering==null){
      this.interruptions++;
      this.recovering=now;
    }
  }
  event(reason,now){
    if(typeof reason!=='string'||!Object.hasOwn(networkEvents,reason))return false;
    const event={reason,elapsedMs:Math.max(0,Math.round(now-this.eventOrigin))};
    if(reason==='resumed' && this.recovering!=null)
      event.recoveryMs=Math.max(0,Math.round(now-this.recovering));
    if(this.events.length===maxEvents){this.events.shift();this.droppedEvents++;}
    this.events.push(event);
    return true;
  }
  frame(now,racing){
    if(!this.active||!racing){this.lastFrame=null;return;}
    if(this.lastFrame!=null){
      const elapsed=now-this.lastFrame;
      if(elapsed>50){
        ++this.window.frameGaps;
        ++this.totals.frameGaps;
      }
      if(elapsed>this.window.longestFrameMs)this.window.longestFrameMs=round(elapsed);
      if(elapsed>this.totals.longestFrameMs)this.totals.longestFrameMs=round(elapsed);
    }
    this.lastFrame=now;
  }
  route(players,link){
    if(!this.active || players==='Observer' || !['direct','relay'].includes(link?.route))return;
    let entry=this.links.get(players);
    if(!entry){
      entry={players,changes:0,direct:0,relay:0,rtt:new Latencies()};
      this.links.set(players,entry);
    }
    if(entry.last && entry.last!==link.route)entry.changes++;
    entry.last=link.route;
    ++entry[link.route];
    entry.rtt.add(link.rttMs);
  }
  // A pause may follow a gap before the next one-second worker update.
  audio(count){
    if(!this.active || !Number.isInteger(count) || count<=this.audioCount)return;
    this.window.underruns+=count-this.audioCount;
    this.totals.underruns+=count-this.audioCount;
    this.audioCount=count;
  }
  update(metrics,elapsed,racing,limited,powerSaver){
    if(!this.active)return;
    this.audio(metrics.underruns);
    const ms=Math.round(elapsed);
    if(ms<=0)return;
    for(const bucket of [this.window,this.totals]){
      bucket.durationMs+=ms;
      ++bucket.updates;
      bucket.draws+=(metrics.displayFps??0)*ms/1000;
      bucket.simTicks+=(metrics.simFps??0)*ms/1000;
      if(racing){
        bucket.drivingMs+=ms;
        if(powerSaver)bucket.saverMs+=ms;
        if(limited)bucket.limitedMs+=ms;
        if(metrics.simFps!=null && metrics.simFps<55)bucket.slowMs+=ms;
      }
      bucket.peakPrediction=Math.max(bucket.peakPrediction,metrics.peakDepth??metrics.depth??0);
      bucket.peakDelay=Math.max(bucket.peakDelay,metrics.delay??0);
      for(const k of counters)bucket[k]+=Math.max(0,(metrics[k]??0)-(this.previous[k]??0));
    }
    this.previous=metrics;
    if(this.window.durationMs>=30000)this.flush();
  }
  flush(){
    if(!this.window.updates)return;
    if(this.windows.length===maxWindows){this.windows.shift();this.dropped++;}
    this.windows.push(summary(this.window));
    this.window=empty();
  }
  report(){
    const windows=this.windows.slice();
    if(this.window.updates)windows.push(summary(this.window));
    const trim=windows.length>maxWindows;
    if(trim)windows.shift();
    return {segments:this.segments,totals:summary(this.totals),mismatches:this.mismatches,
      events:this.events.map(event=>({...event})),droppedEvents:this.droppedEvents,
      input:{presses:this.input.count,p95Ms:this.input.p95()},
      recovery:{interruptions:this.interruptions,resumed:this.recovered,pending:this.recovering!=null,
        totalMs:this.recoveryMs,longestMs:this.longestRecoveryMs},
      routes:[...this.links.values()].map(({rtt,...d})=>({...d,rttSamples:rtt.count,rttP95Ms:rtt.p95()})),
      ...(this.battery?.endPercent!=null?{battery:{...this.battery}}:{}),
      droppedWindows:this.dropped+Number(trim),windows};
  }
}
