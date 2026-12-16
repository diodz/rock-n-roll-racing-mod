// Compare the same driver's two local downloads. Inputs are untrusted, so
// emit only aggregated numbers and fixed labels. Never upload a report.

export const requireValue=(valid,message)=>{if(!valid)throw Error(message);};
const range=(n,max=1e9)=>Number.isFinite(n)&&n>=0&&n<=max;
const count=(n,max)=>Number.isInteger(n)&&range(n,max);
const seats=label=>{
  if(typeof label!=='string'||!/^P[1-4](?: \+ P[1-4]){0,3}$/.test(label))return 0;
  let mask=0;
  for(const p of label.split(' + ')){
    const bit=1<<(Number(p[1])-1);
    if(mask>=bit)return 0;
    mask|=bit;
  }
  return mask;
};
export function summarize(report){
  const {devices,session}=report??{};
  requireValue(report?.version===2 && Array.isArray(devices) && devices.length<=5 &&
    Array.isArray(session?.routes) && session.routes.length<=15,'Expected a version 2 Race network report.');
  const drivers=devices.filter(d=>d?.players!=='Observer');
  const me=drivers.filter(d=>d?.local===true);
  requireValue(me.length===1&&drivers.length>=2 && drivers.length<=4,'Download on a driving device with a remote driver.');
  let mask=0;
  const t=session.totals;
  const samples=[],paths=new Set(),saverMasks=[];
  for(const d of drivers){
    const bits=seats(d?.players);
    requireValue(bits && !(mask&bits) && typeof d.local==='boolean','Invalid or overlapping seats.');
    mask|=bits;
    requireValue(count(d.driving?.presses)&&d.driving.presses>=20&&range(d.driving.p95Ms,60000),
      'Each screen needs at least 20 driving presses. Keep steering and wait for an update.');
    samples.push(d.driving.p95Ms);
    if(!d.local){
      // Since-joining totals survive a pause or a silent connection. Only a
      // fresh peer update can confirm they still represent this driver's run.
      requireValue(d.metrics?.sessionRacePresses===d.driving.presses &&
        d.metrics.sessionRaceP95Ms===d.driving.p95Ms,
        'A remote reading is missing or stale. Download again while every driver is connected.');
      const link=session.routes.find(link=>link?.players===d.players);
      requireValue(link && count(link.changes) && link.changes===0 && count(link.direct) && count(link.relay)
        && Math.max(link.direct,link.relay)>=30 && (!link.direct||!link.relay),
        'A path changed, is missing or lacks 30 readings. Use a new room for each run.');
      paths.add(link.direct?'direct':'relay');
    }
    const driving=d.local?t?.drivingMs:d.metrics.sessionDrivingMs;
    const saver=d.local?t?.saverMs:d.metrics.sessionSaverMs;
    requireValue(count(driving) && driving>=60000,
      'Every screen needs a minute of driving. Wait for all drivers to update before downloading.');
    requireValue(saver===0 || saver===driving,'Keep Battery saver unchanged on every screen while driving.');
    if(saver)saverMasks.push(bits);
  }
  requireValue(paths.size===1 && session.routes.length===drivers.length-1,'Use a single route type and the same seats throughout.');
  requireValue(session.mismatches===0 && session.recovery?.interruptions===0 && session.segments===1,
    'Repeat in a fresh room without pauses or interruptions.');
  requireValue(count(t.durationMs) && t.drivingMs<=t.durationMs &&
    [t.stalls,t.replayed,t.underruns,t.frameGaps].every(v=>count(v)) &&
    range(t.simHz,1000) && range(t.drawFps,1000) && count(t.peakPrediction,12),'Check report metrics.');
  return {route:[...paths][0],localMask:seats(me[0].players),masks:drivers.map(d=>seats(d.players)).sort((a,b)=>a-b),
    saver:t.saverMs>0,saverMasks:saverMasks.sort((a,b)=>a-b),
    worstDriverP95Ms:Math.max(...samples),localP95Ms:me[0].driving.p95Ms,
    drivingSeconds:Math.round(t.drivingMs/1000),durationSeconds:Math.round(t.durationMs/1000),
    simHz:t.simHz,drawFps:t.drawFps,stalls:t.stalls,replayed:t.replayed,peakPrediction:t.peakPrediction,
    audioGaps:t.underruns,frameGaps:t.frameGaps};
}

export function compare(a,b){
  return compareRuns(summarize(a),summarize(b));
}

export function compareRuns(a,b){
  const [direct,relay]=a.route==='direct'?[a,b]:[b,a];
  requireValue(direct.route==='direct' && relay.route==='relay','Provide one direct and one relay report.');
  requireValue(direct.localMask===relay.localMask && direct.masks.join()===relay.masks.join(),
    'Use the same local seat and remote seat groupings.');
  requireValue(direct.saverMasks.join()===relay.saverMasks.join(),
    'Match each screen’s Battery saver setting across both runs.');
  return {direct,relay,relayMinusDirectMs:Math.round(10*(relay.worstDriverP95Ms-direct.worstDriverP95Ms))/10,
    note:'Negative means lower worst-driver p95 over relay. Routes cover only links from this screen. Other performance counts cover the full local run. Compare equal durations, repeat in reverse order and verify locations separately.'};
}
