// Injected only into disposable loopback profiles by the Family checks.
// No test endpoints or hooks are present in the production client.
import assert from 'node:assert/strict';

export function instrument(trackSeats=false){
  const h=window.handoff={links:[],runs:0,aligned:[],mismatches:0,checkpoints:[],sockets:0,prefer:'direct',gaps:0};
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
      if(label==='control')this.control=channel;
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
        if(this.silent)return;
        // Delay only route trial probes. The actual race still uses DTLS,
        // SCTP and a local TURN allocation if the relay was selected.
        if(typeof data!=='string'||this.path===h.prefer)return send(data);
        setTimeout(()=>{if(channel.readyState==='open')send(data);},65);
      };
      return channel;
    }
  };
}

const snapshot=page=>page.evaluate(()=>{
  const {links,runs,aligned,mismatches,checkpoints,sockets}=window.handoff;
  const active=links.filter(l=>l.signalingState!=='closed');
  return {runs,gaps:window.handoff.gaps,aligned:aligned.at(-1),mismatches,checkpoints,sockets,paths:active.map(l=>l.path),trials:links.length,
    transports:active.map(l=>({remote:l.remote,index:links.indexOf(l),open:l.inputs.readyState==='open'})),
    agreed:Number(document.querySelector('#stage').dataset.agreed)};
});
const change=page=>page.evaluate(()=>{
  navigator.connection.type='cellular';
  navigator.connection.dispatchEvent(new Event('change'));
});
function scenario(pages){
  return async(label,target,preferred,trigger,signaling,affected)=>{
    const before=await Promise.all(pages.map(snapshot));
    await Promise.all(pages.map(p=>p.evaluate(prefer=>{window.handoff.prefer=prefer;},preferred)));
    const start=Date.now();
    await trigger(target);
    await Promise.all(pages.map((p,i)=>p.waitForFunction(runs=>{
      const stage=document.querySelector('#stage').dataset;
      const aligned=window.handoff.aligned.at(-1);
      return window.handoff.runs>runs && stage.racing==='true' && Number(stage.agreed)>=aligned[1]+60;
    },before[i].runs,{timeout:30000})));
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
      assert.deepEqual(report.paths,Array(pages.length-1).fill(preferred));
      if(affected){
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

export async function check(host,guest){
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
    try{await Promise.all(pages.map(page=>page.locator('#lobby').waitFor({timeout:8000})));}
    finally{await p.context().setOffline(false);}
  },true);
  await next('silent guest input channel',guest,'relay',page=>page.evaluate(()=>{
    window.handoff.links.find(l=>l.signalingState!=='closed').silent=true;
  }),false);
  await next('creator ICE failure',host,'direct',page=>page.evaluate(()=>{
    const pc=window.handoff.links.find(l=>l.signalingState!=='closed');
    Object.defineProperty(pc,'iceConnectionState',{value:'failed'});
    pc.dispatchEvent(new Event('iceconnectionstatechange'));
  }),false);
  await next('half-open guest signaling socket',guest,'relay',page=>page.evaluate(()=>{
    window.handoff.current.silent=true;
    navigator.connection.dispatchEvent(new Event('change'));
  }),true);
  await next('silent creator control channel',host,'direct',page=>page.evaluate(()=>{
    window.handoff.links.find(l=>l.signalingState!=='closed').control.send=()=>{};
  }),false);
}
