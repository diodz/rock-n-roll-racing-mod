import test from 'node:test';
import assert from 'node:assert/strict';
import {RaceReport} from '../web/family/race-report.js';
import {Diagnostics} from '../web/family/diagnostics.js';
import {compare,summarize} from '../web/family/compare-network.js';

test('bounded session keeps active totals, input distribution and recoveries across segments',()=>{
  const r=new RaceReport();
  r.start(0);
  r.frame(5,true);r.frame(85,true);
  r.update({simFps:52,displayFps:30,depth:3,maxDepth:0,peakDepth:9,rollbacks:2,underruns:1,delay:2},1000,true,0,true);
  for(let i=0;i<100;i++)r.input.add(i<95?15.1:200);
  r.interrupt(1010);r.interrupt(2030);r.stop();
  assert.equal(r.report().recovery.pending,true);
  r.start(3510);
  r.frame(3600,true);
  r.update({simFps:60,displayFps:60,depth:2,maxDepth:12,rollbacks:1,underruns:2},1000,true,1);
  r.update({simFps:60,displayFps:60,depth:1,rollbacks:4,underruns:2},1000,false,1);
  let s=r.report();
  assert.equal(s.segments,2);
  assert.equal(s.input.p95Ms,16);
  assert.equal(s.input.presses,100);
  assert.equal(s.totals.durationMs,3000);
  assert.equal(s.totals.drivingMs,2000);
  assert.equal(s.totals.frameGaps,1);
  assert.equal(s.totals.longestFrameMs,80);
  assert.equal(s.totals.limitedMs,1000);
  assert.equal(s.totals.saverMs,1000);
  assert.equal(s.totals.slowMs,1000);
  assert.equal(s.totals.rollbacks,6);
  assert.equal(s.totals.underruns,3);
  assert.equal(s.totals.peakPrediction,9);
  assert.equal(s.totals.drawFps,50);
  assert.equal(s.windows[1].peakPrediction,2);
  assert.deepEqual(s.recovery,{interruptions:1,resumed:1,pending:false,totalMs:2500,longestMs:2500});
  r.stop();r.start(4000);
  r.frame(4000,true);r.frame(4080,true);r.stop();r.start(4200);
  for(let i=0;i<240;i++)r.update({simFps:60,displayFps:60},30000,true,0);
  r.update({simFps:60,displayFps:60},500,true,0);
  s=r.report();
  assert.equal(s.windows.length,240);
  assert.equal(s.droppedWindows,3);
  assert.equal(s.windows.at(-1).durationMs,500);
  assert.equal(s.windows[0].frameGaps,0);
  assert.equal(s.totals.durationMs,7203500);
  assert.equal(s.totals.frameGaps,2);
  assert.equal(s.totals.underruns,3);
});

test('network history keeps only recent fixed codes and relative times across recoveries',()=>{
  const h=new RaceReport();
  const t=h.eventOrigin;
  h.start(t);
  h.event('offline',t+100);
  h.interrupt(t+200);h.stop();
  h.event('recovering',t+200);
  h.event('switch-relay',t+1250);
  h.event('resumed',t+2200);
  h.start(t+2200);
  const {events}=h.report();
  assert.deepEqual(events,[
    {reason:'offline',elapsedMs:100},
    {reason:'recovering',elapsedMs:200},
    {reason:'switch-relay',elapsedMs:1250},
    {reason:'resumed',elapsedMs:2200,recoveryMs:2000}
  ]);
  events[0].reason='mutated';
  assert.equal(h.report().events[0].reason,'offline');
  for(let i=0;i<32;i++)h.event('inputs-late',t+3000+i);
  const s=h.report();
  assert.equal(s.events.length,32);
  assert.equal(s.droppedEvents,4);
  assert.deepEqual(s.events[0],{reason:'inputs-late',elapsedMs:3000});
  assert.equal(s.events.at(-1).elapsedMs,3031);
});

test('event labels are local, ignore arbitrary reasons and reset when leaving',async t=>{
  const original=globalThis.document;
  globalThis.document={createElement:()=>({})};
  t.after(()=>{if(original)globalThis.document=original;else delete globalThis.document;});
  const panel={replaceChildren(...nodes){this.text=nodes.map(n=>n.textContent).join('\n');}};
  const sent=[],device={id:'secret',mask:1},peer={id:'another',mask:2};
  const net={device,room:{peers:[device,peer]},stats:async()=>[]};
  const d=new Diagnostics(panel,net,data=>sent.push(data));
  d.start();
  for(const reason of ['constructor','toString','__proto__','secret',null,{},['offline']])d.event(reason);
  d.network({reason:'switch-direct',events:[{reason:'secret'}]},peer.id);
  assert.deepEqual(d.report().session.events,[]);
  d.event('inputs-lost');
  assert.match(panel.text,/Last event at [\d.]+ s · Driver inputs stopped/);
  d.interrupt();d.stop();
  d.event('resumed');d.start();
  assert.match(panel.text,/Race resumed after [\d.]+ s/);
  await d.metrics({stats:{},fps:60});
  assert.equal(sent.length,1);
  assert.doesNotMatch(JSON.stringify(sent),/reason|events|elapsedMs|recoveryMs|inputs-lost|resumed/);
  assert.deepEqual(d.report().session.events.map(e=>e.reason),['inputs-lost','resumed']);
  assert.doesNotMatch(JSON.stringify(d.report()),/secret/);
  net.room=null;d.reset();d.event('offline');
  assert.deepEqual(d.report().session.events,[]);
  assert.equal(d.report().session.droppedEvents,0);
  assert.doesNotMatch(panel.text,/Last event/);
});

test('no device ID, arbitrary remote data, manual battery readings or route details in broadcasts',async()=>{
  const active={id:'secret-a',mask:1},remote={id:'secret-b',mask:2},observer={id:'secret-c',mask:0};
  const sent=[];
  let route='direct';
  const net={device:active,room:{peers:[active,remote,observer]},
    stats:async()=>[{id:remote.id,route,rttMs:140,address:'secret-address',comparison:{mode:'direct',reason:'direct',host:'secret-host'}}]};
  const d=new Diagnostics(null,net,m=>sent.push(m));
  d.start();
  d.sample(10,performance.now()-14);d.frame(11,true);
  const metrics=()=>{
    d.last-=1000;
    return d.metrics({stats:{replayed:4,delay:2},fps:60,status:{driving:true}});
  };
  await metrics();
  d.network({sessionRaceP95Ms:200,sessionRacePresses:250,unknown:'secret-extra',raceP95Ms:150},remote.id);
  d.network({sessionRaceP95Ms:900,sessionRacePresses:140,raceP95Ms:900},observer.id);
  assert.equal(d.report().worstRaceP95Ms,150);
  assert.equal(d.report().drivers,2);
  d.peers.get(remote.id).at-=6000; // live reading expires
  d.stop();assert.equal(d.report().worstSessionRaceP95Ms,200);
  assert.equal(d.report().devices[1].metrics,null);
  d.start();route='relay';await metrics();
  const s=d.report();
  assert.equal(s.worstSessionRaceP95Ms,200);
  assert.equal(s.sessionDevicesSampled,2);
  assert.deepEqual(s.session.routes,[{players:'P2',changes:1,direct:1,relay:1,last:'relay',rttSamples:2,rttP95Ms:140}]);
  assert.equal(s.session.totals.replayed,8);
  assert.doesNotMatch(JSON.stringify(s),/secret/);
  d.history.batteryStart(92,10);
  assert.throws(()=>d.history.batteryEnd(120,11));
  assert.throws(()=>d.history.batteryEnd(93,11));
  d.history.batteryEnd(86,1800010);await metrics();
  assert.equal(d.report().session.battery.usedPoints,6);
  assert.equal(d.report().session.battery.elapsedMs,1800000);
  assert.doesNotMatch(JSON.stringify(sent),/secret|direct|relay|battery|usedPoints|elapsedMs|windows/i);
  net.room.peers[1]={id:'replacement',mask:2};
  assert.equal(d.report().sessionDevicesSampled,1);
  d.reset();
  assert.equal(d.report().worstSessionRaceP95Ms,null);
  assert.equal(d.report().session.battery,undefined);
});

test('hourly battery estimates use elapsed time and omit short, idle, mixed and imprecise readings',()=>{
  function check(minutes,driving,saver,end=75){
    const h=new RaceReport();
    h.start(0);
    h.update({},60000,true,0,true);
    h.batteryStart(80,60000);
    h.update({},(driving-saver)*60000,true,0,false);
    h.update({},saver*60000,true,0,true);
    h.batteryEnd(end,(minutes+1)*60000);
    return h.report().battery;
  }
  assert.equal(check(30,30,0).pointsPerHour,10);
  assert.equal(check(35,30,30).pointsPerHour,8.6);
  for(const reading of [check(29,29,0),check(40,30,0),check(30,30,4),check(30,30,0,79),check(30,30,0,80)]){
    assert.equal(reading.pointsPerHour,undefined);
    assert.equal(reading.drivingMs>0,true);
  }
});

test('an audio gap immediately before pause survives the report and does not count twice',async()=>{
  const d=new Diagnostics(null,{stats:async()=>[]});
  d.start();
  d.underrun();
  await d.metrics({status:{driving:true},fps:60});
  d.underrun();
  d.stop();
  d.underrun();
  assert.equal(d.report().session.totals.underruns,2);
  d.start();
  d.underrun();
  assert.equal(d.report().session.totals.underruns,3);
});

test('solo play measures acknowledged presses and handles absent and invalid samples',async()=>{
  const d=new Diagnostics(null,{stats:async()=>[]},()=>assert.fail('solo network send'));
  d.start();
  d.history.input.add(null);d.history.input.add(60001);
  d.sample(42,performance.now()-33);
  d.frame(41,true);
  assert.equal(d.report().session.input.presses,0);
  d.frame(43,true);
  d.last-=1000;
  await d.metrics({status:{driving:true},fps:60});
  assert.equal(d.report().session.input.presses,1);
  assert.ok(d.report().worstSessionRaceP95Ms>=33);
  assert.ok(d.report().session.totals.drivingMs>=1000);
  d.history.input.add(1234);
  assert.equal(d.report().session.input.p95Ms,1300);
});

test('comparison needs fresh paired input and display counters even when session history survives',async()=>{
  const local={id:'local-key',mask:1},peer={id:'peer-key',mask:2};
  const room={peers:[local,peer]};
  const a=new Diagnostics(null,{device:local,room,stats:async()=>[]});
  const b=new Diagnostics(null,{device:peer,room,stats:async()=>[]},data=>a.network(data,peer.id));
  const metric={status:{driving:true},fps:60,stats:{}};
  for(const d of [a,b]){
    d.start();
    for(let i=0;i<30;i++)d.history.input.add(d===a?33:66);
    d.last-=61000;
    await d.metrics(metric,0,d===b);
  }
  for(let i=0;i<30;i++)a.history.route('P2',{route:'direct'});
  const first=a.report();
  const remote=first.devices[1].metrics;
  assert.equal(remote.sessionDrivingMs,b.history.totals.drivingMs);
  assert.equal(remote.sessionSaverMs,remote.sessionDrivingMs);
  assert.equal(summarize(first).worstDriverP95Ms,66);
  assert.deepEqual(summarize(first).saverMasks,[2]);
  a.peers.get(peer.id).at-=6000;
  assert.equal(a.report().worstSessionRaceP95Ms,66);
  assert.throws(()=>summarize(a.report()),/stale/);
  b.last-=1000;await b.metrics(metric,0,false);
  assert.throws(()=>summarize(a.report()),/Battery saver/);
});

test('route comparison needs matching, uninterrupted runs with enough steering on every device',()=>{
  const run=(route,p95Ms)=>({version:2,secret:'do-not-print',devices:[
    {local:true,players:'P1',driving:{presses:92,p95Ms:55}},
    {local:false,players:'P2 + P3',driving:{presses:45,p95Ms},
      metrics:{sessionRacePresses:45,sessionRaceP95Ms:p95Ms,sessionDrivingMs:65000,sessionSaverMs:0}},
    {local:false,players:'Observer',driving:{presses:0,p95Ms:5000}}],
    session:{segments:1,mismatches:0,recovery:{interruptions:0},
      totals:{durationMs:79000,drivingMs:65000,simHz:60,drawFps:55,stalls:0,saverMs:0,replayed:120,
        peakPrediction:4,frameGaps:2,underruns:0},
      routes:[{players:'P2 + P3',changes:0,direct:0,relay:0,[route]:78}]}});
  const direct=run('direct',74),relay=run('relay',57);
  const measured=compare(relay,direct);
  assert.equal(measured.relayMinusDirectMs,-17);
  assert.doesNotMatch(JSON.stringify(measured),/do-not-print/);
  assert.throws(()=>compare(relay,relay));
  for(const invalidate of [
    r=>r.session.totals.drivingMs=59999,
    r=>r.session.recovery.interruptions++,
    r=>r.session.segments++,
    r=>r.session.totals.saverMs=3000,
    r=>r.session.routes[0].relay++,
    r=>r.session.routes[0].direct=29,
    r=>r.devices[1].driving.presses=19,
    r=>r.devices[1].players='P1 + P2',
    r=>r.devices[1].driving.p95Ms='x',
    r=>r.devices[1].local='false',
    r=>r.devices[1].metrics.sessionRacePresses--,
    r=>r.devices[1].metrics.sessionRaceP95Ms++,
    r=>r.devices[1].metrics.sessionDrivingMs=59999,
    r=>delete r.devices[1].metrics.sessionSaverMs,
    r=>r.session.mismatches++
  ]){
    const bad=structuredClone(direct);
    invalidate(bad);
    assert.throws(()=>summarize(bad));
  }
  relay.devices[1].metrics.sessionSaverMs=65000;
  assert.throws(()=>compare(relay,direct),/Battery saver/);
  direct.devices[1].metrics.sessionSaverMs=65000;
  assert.deepEqual(compare(relay,direct).relay.saverMasks,[6]);
  relay.session.totals.saverMs=65000;
  assert.throws(()=>compare(relay,direct),/Battery saver/);
});
