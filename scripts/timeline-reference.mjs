// Frozen Phase 1 comparison for scripts/phase2-parity.mjs. Test use only.
// Frame numbers count simulation calls, including JS-only menu actions. tick,
// confirmed and agreed are exclusive boundaries, so a checkpoint at N contains
// inputs [0,N). Only this device's snapshot slots ever hold machine state.
const SLOTS=16, HISTORY=9, HASH_PERIOD=60, MAX_LEAD=16, OBSERVER=16;
const zeros=()=>[0,0,0,0];
const noop=()=>{};
const uint=n=>Number.isInteger(n) && n>=0 && n<=0xffffffff;
const validHash=h=>uint(h) || (typeof h==='string' && h.length>0 && h.length<=128);
const seatsOf=mask=>[0,1,2,3].filter(i=>mask&(1<<i));
const blank=()=>({known:0, held:zeros(), tapped:zeros()});
const clamp=(n,low,high)=>Math.max(low,Math.min(high,Math.round(n)));

export class RollbackTimeline {
  constructor({seats,localSeatMask,startTick=0,delay=2,window=10,menuDelay=16,
    epoch=0,observer=false,adaptive=true,retainLog=true,save,restore,advance,racing,hash,
    send=noop,onConfirm=noop,onMismatch=noop,onRewind=noop,onSample=noop}) {
    if(!Number.isInteger(seats) || seats<2 || seats>4) throw Error('Invalid player count.');
    this.seats=seats;
    this.all=(1<<seats)-1;
    this.delay=clamp(delay,1,3);
    this.window=clamp(window,1,12);
    this.menuDelay=clamp(menuDelay,this.delay,MAX_LEAD);
    this.adaptive=adaptive;
    this.retainLog=retainLog;
    Object.assign(this,{save,restore,advance,racing,hash,send,onConfirm,onMismatch,onRewind,onSample});
    this.reset({startTick,epoch,localSeatMask,observer});
  }

  reset({startTick=0,epoch=this.epoch+1,localSeatMask=this.localSeatMask,observer=this.observer}={}) {
    if(!uint(startTick) || !uint(localSeatMask) || localSeatMask>this.all)
      throw Error('Invalid timeline checkpoint or seat assignment.');
    this.localSeatMask=localSeatMask;
    this.local=seatsOf(localSeatMask);
    this.observer=observer || !localSeatMask;
    this.epoch=epoch;
    this.tick=this.confirmed=this.agreed=this.startTick=startTick;
    this.clock=0;
    this.log=[];
    this.stats={rollbacks:0,replayed:0,maxDepth:0,predicted:0,stalls:0,repairs:0,mismatches:0,paced:0};
    this.frozen=false;
    this.rows=new Map();
    this.checks=new Map();
    this.progress=new Map();
    this.ages=new Map();
    this.replies=new Map();
    this.lastRequest=-10;
    this.rewind=Infinity;
    this.sampled=zeros();
    this.pending=zeros();
    this.nextSample=startTick;
    this.slow=this.stable=0;
    // Prime only seats we own. Peers may independently choose 1-3 delay ticks.
    for(let i=0;i<this.delay;i++) this.writeLocal(this.sampled,zeros());
  }

  row(t) {
    let r=this.rows.get(t);
    if(!r) this.rows.set(t,r=blank());
    return r;
  }

  writeLocal(held,tapped) {
    const row=this.row(this.nextSample++);
    for(const i of this.local) {
      row.held[i]=held[i]&0xfff0;
      row.tapped[i]=tapped[i]&0xfff0;
    }
    row.known|=this.localSeatMask;
  }

  sample(held,tapped) {
    for(const i of this.local) {
      const h=held[i]&0xfff0;
      this.pending[i]|=(tapped ? tapped[i] : h&~this.sampled[i])&0xfff0;
      this.sampled[i]=h;
    }
    // Lockstep menus keep sampling while waiting for the other side. The queue
    // grows only on stalls and drains to the short local delay upon race entry.
    const target=this.tick+this.delay;
    const limit=this.racing() ? target : Math.max(target,this.tick+this.menuDelay);
    while(this.nextSample<target) this.writeLocal(this.row(this.nextSample-1).held,zeros());
    if(this.nextSample<=limit) {
      this.writeLocal(this.sampled,this.pending);
      if(this.pending.some(Boolean)) this.onSample(this.nextSample-1);
      this.pending.fill(0);
    }
    this.inputs(Math.max(this.startTick,this.nextSample-HISTORY),false);
  }

  transmit(type,body,reliable=true) {
    this.send({type,epoch:this.epoch,mask:this.localSeatMask,...body},reliable);
  }

  inputs(start,reliable) {
    const rows=[];
    for(let t=start;t<Math.min(this.nextSample,start+HISTORY);t++) {
      const r=this.rows.get(t);
      if(!r) return;
      // A u32 per owned seat keeps four-seat packets under the usual MTU.
      rows.push(this.local.map(i=>r.held[i]+65536*r.tapped[i]));
    }
    if(rows.length) this.transmit('input',{tick:this.tick,ack:this.confirmed,start,rows,
      seq:reliable?null:this.clock,lag:this.oldest()},reliable);
  }

  oldest() {
    let lag=null;
    for(const link of this.ages.values()) if(link.samples>=16)
      lag=Math.max(lag??-MAX_LEAD,Math.round(link.age));
    return lag;
  }

  // Compare incoming frame ages instead of wall clocks. A stalled tab, clock
  // drift or an asymmetric path can leave one peer spending the entire race
  // replaying much deeper corrections than the others. Wait at most one tick
  // per half second until the difference is less than three frames.
  pace() {
    if(this.clock%30 || !this.racing())return false;
    const worst=this.oldest();
    if(worst===null || worst<=this.delay+1)return false;
    for(const link of this.ages.values()) {
      if(link.samples>=16 && link.remote!==null && Math.round(link.age)===worst && worst-link.remote>=3)
        return true;
    }
    return false;
  }

  // fromMask is supplied by the authenticated channel, never by the payload.
  receive(packet,fromMask) {
    if(this.frozen || !packet || packet.epoch!==this.epoch || packet.mask!==fromMask ||
       !uint(fromMask) || fromMask>this.all || (fromMask&this.localSeatMask) ||
       (!fromMask && (!this.observer || !this.localSeatMask))) return false;
    const {type,start,tick,ack,rows}=packet;
    if(type==='hash') {
      if(!uint(tick) || tick<=this.agreed || tick%HASH_PERIOD ||
         tick>this.tick+64 || !validHash(packet.hash)) return false;
      const check=this.check(tick);
      check.peers.set(fromMask,packet.hash);
      this.compare(tick,check);
      return true;
    }
    if(!uint(start) || start<this.startTick) return false;
    if(type==='repair') {
      if(!uint(packet.missing) || packet.missing>this.all ||
         !(packet.missing&this.localSeatMask) || start>=this.nextSample || !this.rows.has(start) ||
         this.replies.get(fromMask)===this.clock) return false;
      this.replies.set(fromMask,this.clock);
      this.inputs(start,true);
      return true;
    }
    if(type!=='input' || !uint(tick) || !uint(ack) || ack>tick || ack<this.startTick ||
       tick>this.tick+64 || !Array.isArray(rows) || rows.length<1 || rows.length>HISTORY ||
       start+rows.length>tick+MAX_LEAD+1) return false;
    const owners=seatsOf(fromMask);
    // Validate the complete batch before applying it. Overlapping, reordered
    // histories must agree with every original input already accepted.
    for(let j=0;j<rows.length;j++) {
      const data=rows[j], old=this.rows.get(start+j);
      if(!Array.isArray(data) || data.length!==owners.length) return false;
      for(let k=0;k<owners.length;k++) {
        const i=owners[k], n=data[k];
        if(!uint(n) || (n&0x000f000f)) return false;
        if(old && (old.known&(1<<i)) && n!==old.held[i]+65536*old.tapped[i]) return false;
      }
    }
    this.progress.set(fromMask,Math.max(this.progress.get(fromMask)??this.startTick,tick));
    if(fromMask && uint(packet.seq) && packet.seq>0 && tick<=this.tick+MAX_LEAD &&
       tick>=this.tick-MAX_LEAD) {
      const lag=packet.lag;
      const age=this.tick-tick;
      const link=this.ages.get(fromMask)??{seq:0,samples:0,age};
      // Ignore repeated or out-of-order datagrams for pacing only.
      if(packet.seq>link.seq) {
        link.seq=packet.seq;
        link.samples++;
        link.age+=(age-link.age)/8;
        link.remote=Number.isInteger(lag) && Math.abs(lag)<=MAX_LEAD ? lag : null;
        this.ages.set(fromMask,link);
      }
    }
    for(let j=0;j<rows.length;j++) {
      const t=start+j;
      if(t<this.confirmed) continue;
      const row=this.row(t);
      for(let k=0;k<owners.length;k++) {
        const i=owners[k], n=rows[j][k];
        if(t<this.tick && (row.held[i]!== (n&65535) || row.tapped[i]!== (n>>>16)))
          this.rewind=Math.min(this.rewind,t);
        row.held[i]=n&65535;
        row.tapped[i]=n>>>16;
      }
      row.known|=fromMask;
    }
    return true;
  }

  check(tick) {
    let check=this.checks.get(tick);
    if(!check) this.checks.set(tick,check={peers:new Map()});
    return check;
  }

  compare(tick,check) {
    if(check.mine===undefined || this.frozen) return;
    let seen=this.localSeatMask||OBSERVER;
    for(const [mask,h] of check.peers) {
      if(h!==check.mine) {
        this.frozen=true;
        this.stats.mismatches++;
        this.onMismatch(tick,check.mine,h,mask);
        return;
      }
      seen|=mask||OBSERVER;
    }
    check.complete=seen===(this.all|(this.observer?OBSERVER:0));
    let next=this.agreed+HASH_PERIOD-this.agreed%HASH_PERIOD;
    while(this.checks.get(next)?.complete) {
      this.agreed=next;
      this.checks.delete(next);
      next+=HASH_PERIOD;
    }
  }

  confirm() {
    while(!this.frozen && this.confirmed<Math.min(this.tick,this.rewind)) {
      const t=this.confirmed, row=this.row(t);
      if(row.known!==this.all) break;
      if(this.retainLog) this.log.push([...row.held,...row.tapped]);
      this.confirmed++;
      this.onConfirm(t,row.held,row.tapped);
      if(this.confirmed%HASH_PERIOD===0) {
        const boundary=this.confirmed, check=this.check(boundary);
        check.mine=row.hash;
        this.transmit('hash',{tick:boundary,hash:row.hash});
        this.compare(boundary,check);
      }
      this.rows.delete(t-120);
    }
  }

  run(replay) {
    const t=this.tick, row=this.row(t);
    const speculative=row.known!==this.all || t>this.confirmed;
    if(speculative) {
      if(!this.racing() || t-this.confirmed>=this.window) return false;
      this.save(t%SLOTS);
      const prior=this.rows.get(t-1);
      for(let i=0;i<this.seats;i++) if(!(row.known&(1<<i))) {
        // Continue steering, gas, braking and shoulder turns. A tap never
        // becomes a second press, a menu confirmation or a new action.
        row.held[i]=(prior?.held[i]??0)&0x8f30;
        row.tapped[i]=0;
      }
      if(!replay) this.stats.predicted++;
    }
    this.advance(row.held,row.tapped,replay,t);
    this.tick++;
    if(this.tick%HASH_PERIOD===0) {
      row.hash=this.hash();
      if(!validHash(row.hash)) throw Error('Invalid simulation hash.');
    }
    return true;
  }

  rewindToConfirmed() {
    if(this.tick>this.confirmed) {
      this.restore(this.confirmed%SLOTS);
      this.tick=this.confirmed;
      this.onRewind(this.tick);
    }
    // The resume handshake starts a new epoch with a fresh neutral lead.
    this.rewind=Infinity;
    this.frozen=true;
    this.pending.fill(0);
    this.sampled.fill(0);
    for(const t of this.rows.keys()) if(t>=this.tick) this.rows.delete(t);
    return this.tick;
  }

  step(held=zeros(),tapped) {
    const result={advanced:false,replayed:0,waiting:true};
    if(this.frozen) return result;
    this.clock++;
    this.confirm();
    if(this.frozen) return result;
    if(this.rewind<this.tick) {
      // Correct all packets delivered since the previous call in one pass.
      const end=this.tick, depth=end-this.rewind;
      this.tick=this.rewind;
      this.rewind=Infinity;
      this.restore(this.tick%SLOTS);
      this.onRewind(this.tick);
      this.stats.rollbacks++;
      this.stats.maxDepth=Math.max(this.stats.maxDepth,depth);
      if(depth>=6) this.slow++;
      while(this.tick<end && !this.frozen && this.run(true)) {
        result.replayed++;
        this.stats.replayed++;
        this.confirm();
      }
    }
    if(this.frozen) return result;
    this.sample(held,tapped);
    // Slow the fastest peer before it outruns a stalled device's receive
    // window. Lost progress reports are redundant in the next datagram.
    const ahead=[...this.progress.values()].some(t=>this.tick-t>=MAX_LEAD);
    if(!ahead && this.pace()) {
      this.stats.paced++;
    } else if(!ahead && this.run(false)) {
      result.advanced=true;
      result.waiting=false;
      this.confirm();
    } else {
      this.stats.stalls++;
      if(this.racing()) this.slow++;
    }
    if(this.frozen) return result;
    const missing=this.all&~this.row(this.confirmed).known;
    if(missing && (this.tick-this.confirmed>=Math.min(this.window,HISTORY-1) || (result.waiting && !this.racing())) &&
       this.clock-this.lastRequest>=8) {
      this.lastRequest=this.clock;
      this.stats.repairs++;
      this.transmit('repair',{start:this.confirmed,missing});
    }
    if(this.adaptive && this.clock%120===0) {
      // Use hysteresis so a single late packet cannot change the input delay.
      if(this.slow>=4) this.delay=Math.min(3,this.delay+1);
      this.stable=this.slow===0 && this.racing() ? this.stable+1 : 0;
      if(this.stable===3) { this.delay=Math.max(1,this.delay-1); this.stable=0; }
      this.slow=0;
    }
    return result;
  }
}
