import test from 'node:test';
import assert from 'node:assert/strict';
import {RouteHealth,RouteTrial,choose,configurations,routeMode,summarize,worst} from '../web/family/routes.js';

const sample=(time,n=12)=>summarize(Array(n).fill(time));

test('standby requires a sustained advantage or repeated missing probes',()=>{
  function compare(times){
    const direct=new RouteHealth(),relay=new RouteHealth();
    for(const [i,[a,b]] of times.entries()){
      const now=1000*i;
      for(const [health,ms] of [[direct,a],[relay,b]]){
        const id=Number(health.probe(now).split(':')[1]);
        health.reply(id-1,now+1); // A late reply belongs to a different probe.
        if(ms!==null)health.reply(id,now+ms);
        assert.ok(health.history.length<=4);
      }
    }
    return relay.preferableTo(direct);
  }
  assert.equal(compare(Array(3).fill([300,150])),false);
  assert.equal(compare(Array(10).fill([300,150])),true);
  assert.equal(compare(Array(4).fill([190,165])),false);
  assert.equal(compare([[200,100],[200,100],[110,100],[200,100]]),false);
  assert.equal(compare([[null,100],[100,100],[100,100],[100,100]]),false);
  assert.equal(compare([[null,100],[110,100],[null,100],[100,100]]),true);
  assert.equal(compare([[null,100],[110,100],[null,null],[100,100]]),false);
});

test('automatic links isolate discovery and relay credentials, including mixed URL lists',()=>{
  const urls=['stun:example.org','turn:example.org','turns:example.org'];
  const servers=[{urls,username:'u',credential:'c'},{urls:'stun:example.net'}];
  const [direct,relay]=configurations(servers,'auto');
  assert.deepEqual(direct,{path:'direct',iceTransportPolicy:'all',
    iceServers:[{urls:urls.slice(0,1)},{urls:['stun:example.net']}]});
  assert.deepEqual(relay,{path:'relay',iceTransportPolicy:'relay',
    iceServers:[{urls:urls.slice(1),username:'u',credential:'c'}]});
  assert.deepEqual(configurations(servers,'forced'),[relay]);
  assert.deepEqual(configurations(servers,'legacy'),[{path:'legacy',iceTransportPolicy:'all',iceServers:servers}]);
  assert.deepEqual(configurations(servers,'legacy',true),[{...relay,path:'legacy'}]);
  assert.deepEqual(configurations([],'forced'),[]);
  assert.deepEqual(configurations([],'auto'),[{path:'direct',iceServers:[],iceTransportPolicy:'all'}]);
});

test('every pair negotiates its own mode, including a relay-only device and older browsers',()=>{
  const room={peers:['auto','auto','forced',undefined].map((routes,id)=>({id,routes}))};
  for(const [a,b,expected] of [[0,1,'auto'],[0,2,'forced'],[1,3,'legacy'],[2,3,'legacy']]){
    assert.equal(routeMode(room,a,b),expected);
    assert.equal(routeMode(room,b,a),expected);
  }
});

test('late replies count as loss, and selection uses the worse measurement in each direction',()=>{
  assert.equal(summarize([]),null);
  assert.equal(sample(55,13),null);
  assert.equal(summarize([NaN,-1,Infinity,801]),null);
  assert.deepEqual(summarize([10,80,20,30,40,50,60,70,90,100,801,NaN]),
    {medianMs:55,p90Ms:90,lossPercent:16.7,samples:10});
  const poorTail=summarize([...Array(10).fill(50),180,200]);
  const slow=worst(poorTail,sample(75,11));
  assert.deepEqual(slow,{medianMs:75,p90Ms:180,samples:11,lossPercent:8.3});
  assert.equal(choose(poorTail,sample(90)).path,'relay');
  assert.equal(choose(sample(65,11),sample(80)).path,'relay');
  assert.equal(choose(sample(20,2),sample(400)).path,'relay');
  assert.equal(choose(sample(400),sample(20,2)).path,'direct');
  assert.equal(choose(worst(sample(90),null),null),null);
});

test('similar results favor direct, large improvements favor the faster link and a sole route works',()=>{
  for(const [direct,relay,path,reason] of [
    [60,54,'direct','close'],[200,193,'direct','close'],[140,100,'relay','faster'],
    [50,70,'direct','faster'],[null,120,'relay','only'],[120,null,'direct','only']
  ]){
    const choice=choose(direct&&sample(direct),relay&&sample(relay));
    assert.equal(choice.path,path);
    assert.equal(choice.comparison.reason,reason);
  }
});

function trial(t){
  t.mock.timers.enable({apis:['setTimeout']});
  const sent=[],selected=[],errors=[];
  const link=new RouteTrial({paths:['direct','relay'],offerer:true,
    send:(...args)=>sent.push(args),selected:v=>selected.push(v),failed:e=>errors.push(e)});
  const receive=(path,msg)=>link.message(path,true,JSON.stringify(msg));
  const tick=ms=>t.mock.timers.tick(ms);
  function measure(path,dual=true){
    link.open(path);
    receive(path,{op:'hello',dual});
    for(let i=0;i<12;i++){
      if(i)tick(55);
      link.message(path,false,'!'+i);
    }
    receive(path,{op:'report',value:sample(40)});
  }
  return {link,sent,selected,errors,receive,tick,measure};
}

test('a hanging path has a bounded wait, and only an acknowledgement on the winner unlocks game data',t=>{
  const {link,sent,selected,errors,receive,tick,measure}=trial(t);
  receive('direct',{op:'report',value:sample(700)});
  measure('direct');
  const choices=()=>sent.filter(([,reliable,text])=>reliable&&JSON.parse(text).op==='choose');
  tick(1799);
  assert.equal(choices().length,0);
  tick(1);
  assert.equal(choices().length,1);
  receive('relay',{op:'ack'});
  assert.deepEqual(selected,[]);
  receive('direct',{op:'ack'});
  receive('direct',{op:'ack'});
  link.remove('direct');
  tick(5000);
  assert.equal(selected.length,1);
  assert.equal(selected[0].path,'direct');
  assert.equal(selected[0].comparison.direct.medianMs,40);
  assert.equal(selected[0].comparison.relay,null);
  assert.deepEqual(errors,[]);
});

test('a remote with only one route skips the grace period and losing the winner triggers one retry',t=>{
  const {link,selected,errors,tick,measure}=trial(t);
  measure('direct',false);
  assert.equal(link.choice.path,'direct');
  link.remove('direct');
  link.remove('relay');
  tick(5000);
  assert.equal(errors.length,1);
  assert.deepEqual(selected,[]);
});

test('a cancelled trial ignores duplicate and malformed probes and stops scheduling work',t=>{
  const {link,sent,selected,errors,receive,tick}=trial(t);
  link.open('direct');
  receive('direct',{op:'hello',dual:true});
  for(const msg of ['?0','?0','?12','?-1','?0more','!12','?'.repeat(513)])link.message('direct',false,msg);
  assert.equal(sent.filter(([,reliable,text])=>!reliable&&text.startsWith('!')).length,1);
  receive('direct',{op:'report',value:{...sample(50),lossPercent:-1}});
  assert.equal(link.paths.get('direct').remote,undefined);
  link.close();
  const length=sent.length;
  link.open('relay');
  link.message('direct',false,'?2');
  tick(5000);
  assert.equal(sent.length,length);
  assert.deepEqual(errors,[]);
  assert.deepEqual(selected,[]);
});
