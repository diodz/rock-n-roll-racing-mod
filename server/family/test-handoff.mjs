// Injected only into disposable loopback profiles by the Family checks.
// No test endpoints or hooks are present in the production client.
import assert from 'node:assert/strict';

export function instrument(trackSeats=false){
  const h=window.handoff={links:[],runs:0,holds:0,aligned:[],mismatches:0,checkpoints:[],sockets:0,
    prefer:'direct',gaps:0,active:null,consecutive:0};
  window.AudioWorkletNode=class extends AudioWorkletNode{
    constructor(...args){
      super(...args);
      this.port.addEventListener('message',e=>{if(e.data==='underrun')h.gaps++;});
    }
  };
  const connection=new EventTarget();
  connection.type='wifi';
  Object.defineProperty(navigator,'connection',{value:connection});
  window.WebSocket=class extends WebSocket{
    constructor(...args){
      super(...args);
      h.sockets++;
      h.current=this;
    }
    send(data){if(!this.silent)return super.send(data);}
    close(...args){if(!this.silent)return super.close(...args);}
  };
  window.Worker=class extends Worker{
    constructor(...args){
      super(...args);
      this.addEventListener('message',({data:d})=>{
        if(d.type==='mismatch')h.mismatches++;
        if(d.type==='aligned')h.aligned.push([d.session,d.ticks,d.hash]);
        if(d.type==='pausedSave')h.checkpoints.push([d.session,d.ticks,d.hash]);
      });
    }
    postMessage(data,...rest){
      if(data.type==='run')h.runs++;
      if(data.type==='hold')h.holds++;
      return super.postMessage(data,...rest);
    }
  };
  window.RTCPeerConnection=class extends RTCPeerConnection{
    constructor(...args){
      super(...args);
      this.path=this.getConfiguration().iceTransportPolicy==='relay'?'relay':'direct';
      h.links.push(this);
    }
    createDataChannel(label,options){
      const channel=super.createDataChannel(label,options);
      if(label==='control'){
        this.control=channel;
        const send=channel.send.bind(channel);
        channel.send=data=>{if(!channel.silent)send(data);};
      }
      if(label!=='inputs')return channel;
      this.inputs=channel;
      if(trackSeats){
        // Identify a transport by the first incoming seat mask. Don't retain
        // the packet, device identifiers, SDP, candidates or addresses.
        const identify=({data})=>{
          if(!(data instanceof ArrayBuffer))return;
          const packet=JSON.parse(new TextDecoder().decode(data));
          if(packet.type!=='input')return;
          this.remote=packet.mask;
          channel.removeEventListener('message',identify);
        };
        channel.addEventListener('message',identify);
      }
      const send=channel.send.bind(channel);
      channel.send=data=>{
        if(channel.silent)return;
        // Observe the actual path carrying steering, independently of which
        // transport is open or what the Network panel says was selected.
        if(typeof data!=='string'){
          h.consecutive=h.active===this.path?h.consecutive+1:1;
          h.active=this.path;
          return send(data);
        }
        // Delay only setup and in-race probes. Gameplay uses real WebRTC.
        if(!h.prefer || this.path===h.prefer)return send(data);
        setTimeout(()=>{if(channel.readyState==='open')send(data);},65);
      };
      return channel;
    }
  };
}

const snapshot=page=>page.evaluate(()=>{
  const {links,runs,holds,aligned,mismatches,checkpoints,sockets,active:path}=window.handoff;
  const active=links.filter(l=>l.signalingState!=='closed');
  return {runs,holds,path,gaps:window.handoff.gaps,aligned:aligned.at(-1),mismatches,checkpoints,sockets,
    paths:active.map(l=>l.path).sort(),trials:links.length,
    transports:active.map(l=>({remote:l.remote,index:links.indexOf(l),open:l.inputs.readyState==='open'&&l.control.readyState==='open'})),
    agreed:Number(document.querySelector('#stage').dataset.agreed)};
});
const change=page=>page.evaluate(()=>{
  navigator.connection.type='cellular';
  navigator.connection.dispatchEvent(new Event('change'));
});
const prefer=(pages,path)=>Promise.all(pages.map(p=>p.evaluate(path=>{window.handoff.prefer=path;},path)));
function scenario(pages){
  return async(label,target,preferred,trigger,signaling,affected)=>{
    const before=await Promise.all(pages.map(snapshot));
    await prefer(pages,preferred);
    const start=Date.now();
    await trigger(target);
    await Promise.all(pages.map((p,i)=>p.waitForFunction(({runs,agreed})=>{
      const stage=document.querySelector('#stage').dataset;
      const aligned=window.handoff.aligned.at(-1);
      return window.handoff.runs>runs && stage.racing==='true' && Number(stage.agreed)>agreed &&
        Number(stage.agreed)>=aligned[1]+60;
    },before[i],{timeout:30000})));
    const after=await Promise.all(pages.map(snapshot));
    console.log('Audio gaps',label,'before',before.map(p=>p.gaps),'during',after.map((p,i)=>p.gaps-before[i].gaps));
    const [a]=after;
    assert.equal(a.checkpoints.length,before[0].checkpoints.length+1,'expected one confirmed checkpoint');
    const [oldSession,ticks,hash]=a.checkpoints.at(-1);
    assert.equal(oldSession,before[0].aligned[0]);
    assert.ok(ticks>=before[0].agreed && ticks>0);
    assert.notEqual(a.aligned[0],oldSession);
    assert.deepEqual(a.aligned.slice(1),[ticks,hash]);
    for(const [i,report] of after.entries()){
      if(i)assert.equal(report.checkpoints.length,0,'guests must never publish local checkpoints');
      assert.deepEqual(before[i].aligned,before[0].aligned);
      assert.deepEqual(report.aligned,a.aligned);
      assert.equal(report.mismatches,0);
      assert.equal(report.runs,before[i].runs+1);
      assert.equal(report.sockets,before[i].sockets+Number(signaling&&pages[i]===target));
      assert.equal(report.path,preferred,'Unexpected route after '+label);
      assert.deepEqual(report.paths,pages.length===2?['direct','relay']:Array(pages.length-1).fill(preferred));
      assert.ok(report.transports.every(t=>t.open),'Missing data channel after '+label);
      if(affected===false){
        assert.equal(report.trials,before[i].trials,'Visibility change recreated the transports');
        assert.deepEqual(report.transports,before[i].transports);
      }else if(affected){
        for(let j=0;j<pages.length;j++){
          if(i===j)continue;
          const old=before[i].transports.find(t=>t.remote===(1<<j));
          const now=report.transports.find(t=>t.remote===(1<<j));
          const pair='P'+(i+1)+' to P'+(j+1);
          assert.ok(old?.open && now?.open,pair+' input link missing');
          assert.equal(old.index!==now.index,affected(i,j),pair+' unexpected transport replacement');
        }
      }else assert.ok(report.trials>=before[i].trials+2,'expected fresh direct and relay trials');
    }
    console.log('PASS',label,'via',preferred,'restored tick',ticks,'and advanced in',Date.now()-start,'ms');
  };
}

// A successful failover must never reach the lobby or change the timeline.
// Wait for sustained steering on the destination and new agreed frames on
// both devices, so a few duplicated packets cannot count as a switch.
async function switchPath(pages,path,target,fault){
  const before=await Promise.all(pages.map(snapshot));
  const from=path==='relay'?'direct':'relay';
  for(const b of before){
    assert.deepEqual(b.paths,['direct','relay']);
    assert.equal(b.path,from);
  }
  const start=Date.now();
  // Keep both paths at loopback speed for a fault. An adaptive latency
  // switch must not accidentally satisfy a missing-channel test.
  await prefer(pages,target?null:path);
  if(target)await target.evaluate(({from,fault})=>{
    const pc=window.handoff.links.find(l=>l.path===from && l.signalingState!=='closed');
    if(fault==='ice'){
      Object.defineProperty(pc,'iceConnectionState',{value:'failed'});
      pc.dispatchEvent(new Event('iceconnectionstatechange'));
    }else pc[fault].silent=true;
  },{from,fault});
  await Promise.all(pages.map(p=>p.waitForFunction(path=>
    window.handoff.active===path && window.handoff.consecutive>=12,path,{timeout:15000})));
  if(target)await prefer(pages,path);
  if(target && fault!=='ice')await target.evaluate(({from,fault})=>{
    window.handoff.links.find(l=>l.path===from && l.signalingState!=='closed')[fault].silent=false;
  },{from,fault});
  const moved=await Promise.all(pages.map(snapshot));
  await Promise.all(pages.map((p,i)=>p.waitForFunction(agreed=>
    Number(document.querySelector('#stage').dataset.agreed)>agreed,moved[i].agreed,{timeout:6000})));
  const after=await Promise.all(pages.map(snapshot));
  console.log('Audio gaps',fault,'during',after.map((p,i)=>p.gaps-before[i].gaps));
  for(const [i,a] of after.entries()){
    const b=before[i];
    assert.equal(a.path,path);
    assert.deepEqual(a.paths,fault==='ice'?[path]:['direct','relay']);
    assert.ok(a.transports.every(t=>t.open));
    assert.deepEqual(a.aligned,before[0].aligned);
    assert.ok(a.agreed>b.agreed);
    assert.equal(a.mismatches,0);
    assert.deepEqual(a.checkpoints,b.checkpoints);
    for(const k of ['runs','holds','sockets','trials'])assert.equal(a[k],b[k],fault+' changed '+k);
  }
  console.log('PASS',fault,from,'to',path,'without a pause, advanced in',Date.now()-start,'ms');
}

// Emulate a mobile visibilitychange without navigating or refreshing the
// document. Real browsers may independently revoke native fullscreen, so
// exercise CSS fullscreen, which remains entirely under the app's control.
const visibility=(page,hidden)=>page.evaluate(hidden=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:hidden});
  Object.defineProperty(document,'visibilityState',{configurable:true,value:hidden?'hidden':'visible'});
  document.dispatchEvent(new Event('visibilitychange'));
},hidden);
async function recovering(pages){
  await Promise.all(pages.map(async p=>{
    await p.locator('#recovery').waitFor({timeout:8000});
    assert.ok(await p.locator('#lobby').isHidden());
    assert.ok(await p.locator('#start').isDisabled());
  }));
}

export async function checkFour(pages){
  assert.equal(pages.length,4);
  const next=scenario(pages);
  await next('P4 changes interface',pages[3],'direct',change,true,(i,j)=>i===3||j===3);
  await next('P2 and P3 lose their link',pages[1],'direct',page=>page.evaluate(()=>{
    const link=window.handoff.links.find(l=>l.remote===4 && l.signalingState!=='closed');
    link.inputs.close();
  }),false,(i,j)=>(i===1&&j===2)||(i===2&&j===1));
  console.log('PASS all six links in both directions, only affected links replaced, four matching workers');
}

export async function check(host,guest,captureRecovery){
  const pages=[host,guest];
  const next=scenario(pages);
  const original=await snapshot(host);
  await host.evaluate(()=>navigator.connection.dispatchEvent(new Event('change')));
  await host.waitForFunction(n=>Number(document.querySelector('#stage').dataset.agreed)>n,original.agreed);
  assert.equal((await snapshot(host)).sockets,original.sockets,'RTT change restarted the room');
  let denied=0;
  await guest.route('**/family/login',route=>{
    denied++;
    return route.fulfill({status:403,json:{message:'The address changed during login.'}});
  },{times:1});
  await next('guest changes interface',guest,'relay',change,true);
  assert.equal(denied,1,'expected the guest to request a new proof');
  await next('creator offline and online',host,'direct',async p=>{
    await p.context().setOffline(true);
    try{await recovering(pages);}
    finally{await p.context().setOffline(false);}
  },true);
  await next('both phones away, creator returns first',host,'direct',async()=>{
    await Promise.all(pages.map(p=>visibility(p,true)));
    try{
      await recovering(pages);
      await visibility(host,false);
      // The creator can receive pongs from the hidden player. They must
      // never count as permission to start while that player is away.
      await new Promise(resolve=>setTimeout(resolve,1000));
      await recovering(pages);
    }finally{await visibility(guest,false);}
  },false,false);
  await switchPath(pages,'relay',null,'sustained latency');
  await switchPath(pages,'direct',guest,'inputs');
  await switchPath(pages,'relay',host,'control');
  await switchPath(pages,'direct',host,'ice');
  await next('last working path closed',host,'direct',page=>page.evaluate(()=>{
    window.handoff.links.find(l=>l.signalingState!=='closed').control.close();
  }),false);
  await next('half-open guest signaling socket',guest,'relay',page=>page.evaluate(()=>{
    window.handoff.current.silent=true;
    navigator.connection.dispatchEvent(new Event('change'));
  }),true);
  await guest.evaluate(()=>{document.querySelector('#stage').requestFullscreen=undefined;});
  await guest.locator('#full').tap();
  await guest.locator('#stage.expanded').waitFor();
  await next('phone hidden then visible',guest,'relay',async page=>{
    await visibility(page,true);
    try{
      await recovering(pages);
      assert.ok(await page.locator('#stage.expanded').isVisible());
      await captureRecovery?.();
    }finally{await visibility(page,false);}
  },false,false);
  assert.ok(await guest.locator('#stage.expanded').isVisible());
  await guest.locator('#unfull').tap();
}

export async function manualOverride(host,guest){
  await visibility(guest,true);
  try{
    await recovering([host,guest]);
    await host.locator('#pauseRecovery').click();
    await Promise.all([host,guest].map(p=>p.locator('#lobby').waitFor({timeout:5000})));
  }finally{await visibility(guest,false);}
  await host.locator('#start:enabled').waitFor({timeout:8000});
  // Stay paused across more than a complete readiness polling interval.
  await new Promise(resolve=>setTimeout(resolve,900));
  assert.ok(await guest.locator('#lobby').isVisible());
  assert.equal(await host.locator('#start:enabled').innerText(),'Resume');
}
