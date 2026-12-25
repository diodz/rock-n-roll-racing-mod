import {validateRows,canResume,replayPrefixes} from './storage.js';
import {validateRules,fingerprint} from './rules.js';

const protocol='rnr-sync-v1', encoder=new TextEncoder(), decoder=new TextDecoder();
const uint=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
function validSource({saveBuild,hash,ticks,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hookTicks},{build,rules}){
  return canResume({build:saveBuild,rules,ticks,legacyTicks,menuTicks,shopTicks,resultsTicks,reviewTicks,calloutTicks,legacyOpening,legacyFlow,hookTicks},build) &&
    (uint(hash) || (hash===null && !ticks && !legacyOpening && !legacyFlow && saveBuild===build));
}
export function manifest(build,rules,rulesId) {
  return {protocol,build,rules:validateRules(rules),rulesId,state:1,game:'usa-v1',wide:true};
}
export async function verify(m) {
  if(m?.protocol!==protocol || m.state!==1 || m.game!=='usa-v1'|| m.wide!==true ||
    !/^[a-f0-9]{64}$/.test(m.build)||m.rulesId!==await fingerprint(m.rules))
    throw Error('Incompatible game or rules. Reload the website on every device.');
  return validateRules(m.rules);
}

// Coordinator membership authenticates the sender of every packet. Only
// the creator can offer an input history or start a new timeline generation.
export class Session {
  constructor(net,{post,render,error,persist,hd,diagnostics}){
    Object.assign(this,{net,post,render,error,persist,hd,diagnostics});
    this.ready=new Map(); this.votes=new Map(); this.rtts=new Map();
    this.samples=new Map();this.remoteWorst=new Map();this.rejoining=new Set();
    this.replies=new Map();
    this.replay=new Map();
    this.reset();
  }
  reset(){
    this.net.monitor?.(false);
    clearTimeout(this.timer);
    clearInterval(this.interval);this.interval=null;
    this.pendingSave=null;this.started=false;
    this.roomKey=''; this.phase='lobby'; this.id=null; this.transfer=null;
    this.replay.clear();
    this.ready.clear();this.votes.clear();this.rtts.clear();
    this.samples.clear();this.remoteWorst.clear();this.rejoining.clear();this.recovery=null;
    this.attempts=0;this.suspended=false;this.starting=false;
    this.continuity=null;this.replies.clear();this.restoreRetries=0;
    this.save={log:[],hash:null,ticks:0};
  }
  get room(){return this.net.room;}
  get leader(){return !!this.room&&this.net.device.id===this.room.leader;}
  get me(){return this.room?.peers.find(p=>p.id===this.net.device.id);}
  get others(){return this.room?.peers.filter(p=>p.id!==this.net.device.id)||[];}
  get linked(){return this.net.available!==false && this.others.every(p=>p.online&&this.net.connected(p.id));}
  get complete(){return !!this.me && this.room.peers.reduce((m,p)=>m|p.mask,0)===(1<<this.room.seats)-1;}
  get canStart(){return !document.hidden&&!this.pendingSave&&this.complete&&this.linked&&this.compatible()&&
    this.others.every(p=>performance.now()-this.ready.get(p.id)<4000&&this.samples.get(p.id)?.length>=3);}
  compatible(){
    const r=this.room?.rules;
    return this.loaded && r && r.build===this.loaded.build && r.rulesId===this.loaded.rulesId && r.protocol===protocol;
  }
  send(m,to=null,reliable=true){
    if(!this.room)return;
    this.net.send(encoder.encode(JSON.stringify({...m,room:this.room.id,version:this.room.epoch})),reliable,to,m.type);
  }
  update(){
    const r=this.room;
    if(!r){this.reset();return;}
    const key=r.id+'/'+r.epoch;
    if(this.roomKey!==key){
      if(this.id) this.freeze();
      clearTimeout(this.timer);
      this.ready.clear();this.id=null;this.votes.clear();this.phase='lobby';
      this.rtts.clear();this.remoteWorst.clear();this.samples.clear();
      this.rejoining.clear();this.recovery=null;this.continuity=null;
      this.replies.clear();this.restoreRetries=0;
      this.roomKey=key;this.suspended=false;this.starting=false;this.attempts=0;
    }
    // A WebRTC message can beat the coordinator's WebSocket broadcast.
    // Collect fresh acknowledgments from every guest after the start.
    if(this.started!==r.started){this.started=r.started;this.ready.clear();}
    if(!this.linked && this.phase!=='lobby')this.interrupt();
    this.poll();
  }
  poll(){
    // Wake only for readiness, RTT sampling and recovery deadlines.
    // The WebSocket heartbeat and live race traffic run independently.
    const interval=this.recovery && this.phase==='paused'?150:400;
    if(!this.room || !this.me || this.phase==='playing' || document.hidden){
      clearInterval(this.interval);this.interval=null;
      this.replies.clear();
      return;
    }
    if(this.pollMs!==interval){clearInterval(this.interval);this.interval=null;this.pollMs=interval;}
    this.interval??=setInterval(()=>this.poll(),interval);
    if(this.phase==='restoring'){
      if(performance.now()-this.progressAt>30000){
        this.diagnostics?.event?.('recovery-timeout');
        if(this.recovery && this.restoreRetries++===0)this.interrupt('Retrying synchronization…');
        else this.pause('Recovery timed out. Check each connection, then resume.');
      }
      return;
    }
    for(const [id,time] of this.ready)if(performance.now()-time>=4000){this.ready.delete(id);this.render();}
    if(!this.linked)this.replies.clear();
    if(this.compatible()&&this.linked){
      // A stalled SCTP link may still report open after a phone wakes.
      // Even hidden peers can return a pong without promising readiness.
      if(this.recovery)for(const {id} of this.others){
        const now=performance.now();
        if(!this.replies.has(id))this.replies.set(id,now);
        else if(now-this.replies.get(id)>6000){
          this.replies.delete(id);
          this.diagnostics?.event?.('control-lost');
          this.net.repair(id);
          return;
        }
      }
      this.send({type:'ready',...this.loaded,at:performance.now(),started:this.room.started,recovery:this.recovery,
        paused:this.phase==='paused',session:this.id,
        measured:this.others.every(p=>this.samples.get(p.id)?.length>=3),
        worst:Math.max(0,...this.rtts.values())});
    }
    // A refreshed tab, deliberate pause or changed lineup needs the creator's
    // confirmation. Only live browsers interrupted together may auto-resume.
    const rejoined=this.phase==='paused'&&this.recovery&&this.others.every(p=>this.rejoining.has(p.id));
    if(this.room.started&&this.leader&&this.canStart&&!this.suspended&&!this.starting&&(this.phase==='lobby'||rejoined))
      this.begin(false,this.recovery).catch(this.error);
  }
  peer(id,connected){
    if(!connected){
      this.ready.delete(id);this.rtts.delete(id);this.samples.delete(id);this.remoteWorst.delete(id);
      this.rejoining.delete(id);
      if(this.room?.started)this.interrupt();
    }else if(this.recovery)this.diagnostics?.event?.('link-rebuilt');
    this.poll();
  }
  freeze(){
    this.net.monitor?.(false);
    this.post('hold');
    if(this.leader&&this.id&&this.phase==='playing'){
      this.pendingSave=this.id;
      this.post('checkpoint',{kind:'pausedSave'});
    }
  }
  interrupt(message='Connection interrupted. Reconnecting…',notify=true){
    if(!this.room?.started || !this.id || this.phase==='paused')return;
    if(this.phase==='restoring'&&!this.recovery)return this.pause(message,notify);
    if(!this.recovery){
      this.restoreRetries=0;
      this.diagnostics?.event?.('recovering');
      this.diagnostics?.interrupt?.();
    }
    // A second outage can catch one screen just before "go" and another
    // just after. Keep one proof of continuity across automatic retries.
    this.pause(message,notify,this.recovery||this.continuity||this.id);
  }
  pause(message='Race paused.',notify=true,recovery=null){
    if(!this.room)return;
    if(!recovery && message==='Race paused.')this.diagnostics?.event?.('manual-pause');
    if(this.phase!=='paused')this.freeze();
    clearTimeout(this.timer);
    this.phase='paused';this.recovery=recovery;this.suspended=!recovery;this.starting=false;
    this.rejoining.clear();this.replies.clear();
    this.ready.clear();this.votes.clear();this.transfer=null;
    if(notify)this.send({type:'pause',recovery,session:this.id});
    this.render(message);
    this.poll();
  }
  async begin(repair=false,recovery=null){
    if(!this.leader || !this.canStart || this.starting)return;
    if(this.recovery && recovery!==this.recovery)return;
    if(!this.room.started){await this.net.start();return;}
    this.starting=true;
    this.suspended=false;this.recovery=recovery;
    this.phase='restoring';this.votes.clear();this.progressAt=performance.now();
    this.replay.clear();this.lastProgress=null;
    this.poll();
    this.id=crypto.randomUUID();
    const id=this.id;
    try{await this.transferSave(id,repair);}
    catch(e){
      if(this.id!==id||this.phase!=='restoring')return;
      this.pause('Could not synchronize the race. Check connections or open an earlier save.');
      throw e;
    }
  }
  async transferSave(id,repair){
    const log=this.save.log;
    const ticks=validateRows(log,this.room.seats);
    const worst=Math.max(0,...this.rtts.values(),...this.remoteWorst.values());
    const saveBuild=this.save.build ?? (ticks?null:this.loaded.build);
    const prefixes=replayPrefixes(saveBuild,ticks,this.save.legacyTicks,this.save.menuTicks,this.save.shopTicks,this.save.resultsTicks,this.save.reviewTicks,this.save.calloutTicks,this.save.legacyOpening,this.save.legacyFlow,this.save.hookTicks,this.room.rules.rules);
    const info={type:'begin',id,saveBuild,hash:this.save.hash,ticks,...prefixes,rows:log.length,
      delay:worst>190?3:2,window:worst>190?12:10,repair,recovery:this.recovery};
    if(!validSource(info,this.room.rules))throw Error('Incompatible career history.');
    this.render('Synchronizing drivers…');
    await Promise.all(this.others.map(async peer=>{
      this.send(info,peer.id);
      for(let i=0;i<log.length;i+=160){
        try{await this.net.drain(peer.id);}
        catch(error){
          if(id!==this.id || this.phase!=='restoring')return;
          // A channel can stop accepting the journal before ICE notices
          // the outage. Keep the confirmed save and relink just this pair.
          if(!this.recovery || this.restoreRetries++>0)throw error;
          this.interrupt('Retrying synchronization…');
          this.net.repair(peer.id);
          return;
        }
        if(id!==this.id || this.phase!=='restoring')return;
        this.progressAt=performance.now();
        this.send({type:'rows',id,at:i,rows:log.slice(i,i+160)},peer.id);
      }
      this.send({type:'end',id},peer.id);
    }));
    if(id===this.id && this.phase==='restoring')this.align(info,log);
  }
  align(info,log){
    if(validateRows(log,this.room.seats)!==info.ticks)throw Error('Incomplete race history.');
    this.post('align',{...this.loaded,session:info.id,mask:this.me.mask,owner:this.leader,
      seats:this.room.seats,observer:this.room.peers.some(p=>!p.mask),log,hash:info.hash,saveBuild:info.saveBuild,
      legacyTicks:info.legacyTicks,menuTicks:info.menuTicks,shopTicks:info.shopTicks,resultsTicks:info.resultsTicks,reviewTicks:info.reviewTicks,calloutTicks:info.calloutTicks,
      legacyOpening:info.legacyOpening,legacyFlow:info.legacyFlow,...(info.hookTicks && {hookTicks:info.hookTicks}),
      delay:info.delay,window:info.window,fromStart:!!info.repair,hd:this.hd()});
  }
  vote(id,hash){
    if(!this.leader||this.phase!=='restoring'||!uint(hash))return;
    this.progressAt=performance.now();
    this.votes.set(id,hash);
    if(this.votes.size!==this.room.peers.length)return;
    if(new Set(this.votes.values()).size!==1){this.mismatch();return;}
    const delay=Math.min(400,Math.round(Math.max(0,...this.rtts.values())/2));
    const lead=this.recovery?Math.max(300,2*delay):800;
    for(const p of this.others)this.send({type:'go',id:this.id,wait:lead+delay-Math.round((this.rtts.get(p.id)||0)/2)},p.id);
    this.go(lead+delay);
  }
  go(wait){
    clearTimeout(this.timer);
    this.render('Drivers ready. Starting…');
    this.timer=setTimeout(()=>{
      if(!this.linked||this.phase!=='restoring')return;
      if(document.hidden){this.interrupt('Waiting for all screens…');return;}
      this.continuity=this.recovery||this.id;
      if(this.recovery)this.diagnostics?.event?.('resumed');
      this.phase='playing';this.starting=false;this.recovery=null;this.rejoining.clear();
      this.poll();
      if(this.others.length)this.net.monitor?.(true);
      this.post('run',{session:this.id});
      this.render('');
    },Math.min(1500,Math.max(0,wait)));
  }
  mismatch(){
    this.diagnostics?.event?.('state-mismatch');
    this.diagnostics?.mismatch?.();
    if(!this.leader){
      this.send({type:'mismatch',id:this.id},this.room.leader);
      this.pause('Checking the last agreed frame…',false);return;
    }
    if(this.phase==='paused')return;
    this.pause('Checking the last agreed frame…');
    const attempt=++this.attempts;
    if(attempt>2){this.error(Error('The simulations disagree. Reopen the last verified career revision.'));return;}
    const retry=()=>{
      if(!this.leader||this.phase!=='paused'||attempt!==this.attempts)return;
      if(this.canStart)this.begin(true).catch(this.error);
      else this.timer=setTimeout(retry,500);
    };
    this.timer=setTimeout(retry,1200);
  }
  receive(id,bytes,reliable,standby=false){
    const r=this.room, p=r?.peers.find(p=>p.id===id && p.online);
    if(!p || !this.me)return;
    let d;
    try {d=JSON.parse(decoder.decode(bytes));} catch{return;}
    if(!d || d.room!==r.id || d.version!==r.epoch || typeof d.type!=='string')return;
    if(standby && (d.type!=='input' || this.phase!=='playing'))return;
    // Use the same decoded datagram for metrics and gameplay. Authenticated
    // membership and the current room epoch apply to both.
    if(d.type==='song'){
      if(reliable && this.phase==='playing' && d.epoch===this.id)this.music?.(p,d);
      return;
    }
    if(d.type==='diagnostics'){
      if(reliable && this.phase==='playing' && d.epoch===this.id)this.diagnostics?.network(d.body,id);
      return;
    }
    if(['input','repair','hash'].includes(d.type)){
      if(d.epoch===this.id && (d.type==='input'||reliable) && ['restoring','playing'].includes(this.phase)){
        if(d.type==='input'){
          // A reliable copy may arrive first. Like a normal repair reply, it
          // supplies history but cannot refresh the datagram age estimator.
          if(reliable||standby)d.seq=null;
          else if(this.phase==='playing')this.diagnostics?.packet(id,d);
        }
        this.post('packet',{mask:p.mask,packet:d});
      }
      return;
    }
    if(!reliable)return;
    if(d.type==='ready'){
      if(d.build!==r.rules.build||d.rulesId!==r.rules.rulesId){
        this.error(Error('Incompatible builds. Reload the website on every device.'));return;
      }
      this.send({type:'pong',at:d.at},id);
      // If a mobile browser slept before its pause was delivered, the
      // first readiness message on return can still stop the other end.
      if(this.phase==='playing' && d.session!==this.id)return;
      if(this.phase==='playing' && d.paused && d.started){
        if(d.recovery && d.recovery===(this.continuity||this.id)){
          this.interrupt('Waiting for all screens…');
        }else if(!d.recovery && d.session===this.id)this.pause('Paused by another device.',false);
      }
      if(this.recovery && this.phase==='paused' && id===r.leader && d.paused && !d.recovery)
        this.pause('The creator will resume the race.',false);
      if(d.started!==r.started||!d.measured||!Number.isFinite(d.worst)||d.worst<0||d.worst>3000)return;
      this.remoteWorst.set(id,d.worst);
      if(this.recovery && d.recovery===this.recovery && d.paused!==false)this.rejoining.add(id);
      else {
        this.rejoining.delete(id);
        if(this.leader&&this.phase==='paused'&&this.recovery){
          this.suspended=true;this.recovery=null;
          this.diagnostics?.event?.('reloaded');
          this.send({type:'pause',recovery:null,session:this.id});
          this.render('A driver rejoined separately. Resume when everyone is ready.');
        }
      }
      const first=!this.ready.has(id);
      this.ready.set(id,performance.now());
      if(first)this.render();
      return;
    }
    if(d.type==='pong'){
      const ms=performance.now()-d.at;
      if(ms>=0 && ms<3000){
        if(this.recovery && this.phase==='paused')this.replies.set(id,performance.now());
        const samples=this.samples.get(id)||[];
        samples.push(ms);
        if(samples.length>9)samples.shift();
        this.samples.set(id,samples);
        this.rtts.set(id,[...samples].sort((a,b)=>a-b)[Math.floor(samples.length/2)]);
        if(samples.length===3)this.render();
      }
      return;
    }
    if(!r.started)return;
    if(d.type==='progress' && this.phase==='restoring' && d.id===this.id){
      this.progressAt=performance.now();
      if(uint(d.percent) && d.percent<=100 && this.replay.get(id)!==d.percent){
        this.replay.set(id,d.percent);this.render();
      }
      return;
    }
    if(d.type==='pause'){
      if(this.phase==='playing' && d.session!=null && d.session!==this.id)return;
      if(!d.recovery){
        this.diagnostics?.event?.('manual-pause');
        this.pause('Paused by another device.',false);
      }else if(d.recovery===(this.recovery||this.continuity||this.id)){
        this.ready.delete(id);this.rejoining.delete(id);
        this.diagnostics?.event?.('peer-away');
        this.interrupt('Waiting for a driver to reconnect.',false);
      }
      return;
    }
    if(d.type==='mismatch' && d.id===this.id){this.mismatch();return;}
    if(d.type==='aligned' && d.id===this.id){this.vote(id,d.hash);return;}
    if(id!==r.leader || !this.compatible())return;
    if(d.type==='begin' && typeof d.id==='string' && d.id.length===36 && d.id!==this.id){
      if(!uint(d.rows)||!uint(d.ticks)||d.rows>d.ticks||d.ticks>2000000 ||
         !validSource(d,r.rules) || ![2,3].includes(d.delay) || ![10,12].includes(d.window))return;
      if(d.recovery && (this.phase!=='paused'||this.recovery!==d.recovery)){
        this.pause('Resume when everyone is ready.');return;
      }
      this.net.monitor?.(false);
      this.recovery=d.recovery||null;this.suspended=false;
      this.transfer={info:d,rows:[]};this.phase='restoring';this.id=d.id;
      this.replay.clear();this.lastProgress=null;
      this.progressAt=performance.now();
      if(document.hidden){this.interrupt('Waiting for all screens…');return;}
      this.poll();
      this.render('Synchronizing drivers…');return;
    }
    if(d.id!==this.id || this.phase!=='restoring')return;
    if(d.type==='go' && Number.isFinite(d.wait) && !this.transfer){this.go(d.wait);return;}
    const t=this.transfer;
    if(!t)return;
    try{
      if(d.type==='rows' && d.at===t.rows.length && Array.isArray(d.rows) && d.rows.length &&
         d.rows.length<=160 && t.rows.length+d.rows.length<=t.info.rows){
        validateRows(d.rows,r.seats);t.rows.push(...d.rows);this.progressAt=performance.now();
      }else if(d.type==='end' && t.rows.length===t.info.rows){
        this.transfer=null;this.align(t.info,t.rows);
      }else if(d.type==='rows'||d.type==='end')throw Error('Incomplete input history.');
    }catch(e){
      this.pause('Invalid recovery data. Resume from a verified save.');this.error(e);
    }
  }
  worker(d){
    if(d.type==='loaded'){this.loaded={build:d.build,rulesId:d.rulesId};this.poll();return;}
    if(!this.room)return;
    if(d.type==='progress'&&this.phase==='restoring'&&d.session===this.id){
      this.progressAt=performance.now();
      if(!this.lastProgress||this.progressAt-this.lastProgress>1000){
        this.lastProgress=this.progressAt;
        const percent=uint(d.percent)&&d.percent<=100?d.percent:undefined;
        this.send({type:'progress',id:this.id,percent});
        if(percent!=null){this.replay.set(this.net.device.id,percent);this.render();}
      }
      return;
    }
    if(d.type==='saveUnavailable'&&d.session===this.pendingSave){
      this.diagnostics?.event?.('save-unavailable');
      this.pendingSave=null;
      if(this.recovery)this.pause('Unable to confirm recent progress. Resume from the previous verified save.');
      else this.render('Using the previous verified save.');
      return;
    }
    if(d.type==='pausedSave' || d.type==='checkpoint'){
      const paused=d.type==='pausedSave';
      if(!this.leader || !d.session || d.session!==(paused?this.pendingSave:this.id))return;
      if(paused)this.pendingSave=null;
      this.save=d;
      if(d.ticks)this.persist(d);
      if(paused){this.render();this.poll();}
    }else if(d.type==='packet' && d.packet.epoch===this.id)this.send(d.packet,null,d.reliable);
    else if(d.session===this.id){
      if(d.type==='bridge' && this.phase==='playing'){
        const peer=this.room.peers.find(p=>p.online && p.mask===d.mask && p.id!==this.net.device.id);
        if(peer)this.net.bridgeInputs(peer.id);
      }else if(d.type==='aligned'){
        if(this.replay.has(this.net.device.id)){
          this.replay.set(this.net.device.id,100);
          this.send({type:'progress',id:this.id,percent:100});
          this.render();
        }
        if(this.leader)this.vote(this.net.device.id,d.hash);
        else this.send({type:'aligned',id:this.id,hash:d.hash},this.room.leader);
      }else if(d.type==='mismatch') this.mismatch();
    }
  }
}
