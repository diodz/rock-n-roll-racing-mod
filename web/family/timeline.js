// One module per simulation worker. The native timeline owns all tick decisions.
// Only the channel supplies the authenticated seat mask. Never truncate JSON
// numbers to u32 before validating them, including the high half of a pad word.
const uint=n=>Number.isInteger(n) && n>=0 && n<=0xffffffff;
const clamp=(n,low,high)=>Math.max(low,Math.min(high,Math.round(n)));
const noop=()=>{};
const columns=Array.from({length:16},(_,mask)=>[0,1,2,3].filter(i=>mask&(1<<i)));
const INPUT=1, REPAIR=2, HASH=3, UNKNOWN_LAG=99;

export class RollbackTimeline {
  constructor({module:m,pool=0,seats,localSeatMask,startTick=0,delay=2,window=10,menuDelay=16,
    epoch=0,observer=false,adaptive=true,send=noop,onMismatch=noop,onRewind=noop,onSample=noop,
    onRuns=noop,onAnchor=noop,frame=noop,corrections,resetViews=noop,
    // Regression tests can supply a synthetic machine without a game or slot pool.
    retainLog=true,save,restore,advance,racing,hash,onConfirm=noop}) {
    if(!Number.isInteger(seats) || seats<2 || seats>4) throw Error('Invalid player count.');
    if(!m?._rnr_timeline_open) throw Error('Rebuild the family engine with rollback support.');
    Object.assign(this,{m,pool,seats,adaptive,send,onMismatch,onRewind,onSample,onRuns,onAnchor,
      frame,corrections,resetViews,retainLog,save,restore,advance,racing,hash,onConfirm});
    this.initialDelay=clamp(delay,1,3);
    this.window=clamp(window,1,12);
    this.menuDelay=clamp(menuDelay,this.initialDelay,16);
    this.controls=this.words(m._rnr_timeline_controls(),8);
    this.packet=this.words(m._rnr_timeline_packet(),46);
    this.reset({startTick,epoch,localSeatMask,observer});
  }

  words(ptr,count){return new Uint32Array(this.m.HEAPU8.buffer,ptr,count);}
  reset({startTick=0,epoch=this.epoch+1,localSeatMask=this.localSeatMask,observer=this.observer}={}) {
    if(!uint(startTick) || !uint(localSeatMask) || localSeatMask>=(1<<this.seats))
      throw Error('Invalid timeline checkpoint or seat assignment.');
    this.observer=observer || !localSeatMask;
    const ptr=this.m._rnr_timeline_open(this.pool,this.seats,localSeatMask,startTick,
      this.delay,this.window,this.menuDelay,this.observer,this.adaptive,typeof this.corrections==='function');
    if(!ptr) throw Error('Could not initialize the rollback timeline.');
    this.status=this.words(ptr,16);
    this.localSeatMask=localSeatMask;
    this.epoch=epoch;
    this.log=[];
    this.m.rnrTimeline=this;
  }
  get tick(){return this.status[0];}
  get confirmed(){return this.status[1];}
  get agreed(){return this.status[2];}
  get agreedHash(){return this.status[3];}
  get delay(){return this.status?.[4]??this.initialDelay;}
  get frozen(){return !!this.status[5];}
  get stats(){
    const s=this.status;
    return {rollbacks:s[6],replayed:s[7],maxDepth:s[8],predicted:s[9],stalls:s[10],
      repairs:s[11],mismatches:s[12],paced:s[13]};
  }

  step(held=[],tapped) {
    for(let i=0;i<4;i++){
      this.controls[i]=held[i];
      if(tapped)this.controls[i+4]=tapped[i];
    }
    const result=this.m._rnr_timeline_step_frame(tapped?1:0);
    if(result<0)throw Error('Rollback simulation failed. Rejoin from the last agreed checkpoint.');
    return {advanced:!!(result&1),replayed:result>>>1,waiting:!(result&1)};
  }
  rewindToConfirmed(){
    if(!this.m._rnr_timeline_stop()) throw Error('Could not restore the confirmed game.');
    return this.tick;
  }
  rewound(tick){this.resetViews();this.onRewind(tick);}
  archive(ptr,count){
    const data=this.words(ptr,count*9),rows=[];
    for(let i=0;i<data.length;i+=9)rows.push(Array.from(data.subarray(i,i+9)));
    this.onRuns(rows);
  }

  // Wire rows are compact, while RnrPacket uses absolute seat indices.
  receive(packet,fromMask) {
    if(!packet || packet.epoch!==this.epoch || packet.mask!==fromMask ||
       !uint(fromMask) || fromMask>15)return false;
    const {type,start,tick,ack,rows,seq,lag,missing,hash}=packet;
    const w=this.packet;
    w.fill(0);
    w[1]=fromMask;
    if(type==='hash'){
      if(!uint(tick) || !uint(hash))return false;
      w[0]=HASH; w[2]=tick; w[9]=hash;
    }else if(type==='repair'){
      if(!uint(start) || !uint(missing))return false;
      w[0]=REPAIR; w[4]=start; w[8]=missing;
    }else if(type==='input'){
      if(!uint(start) || !uint(tick) || !uint(ack) || !Array.isArray(rows) ||
         !rows.length || rows.length>9)return false;
      w[0]=INPUT; w[2]=tick; w[3]=ack; w[4]=start; w[5]=rows.length;
      w[6]=uint(seq)?seq:0;
      w[7]=Number.isInteger(lag) && Math.abs(lag)<=16?lag:UNKNOWN_LAG;
      const seats=columns[fromMask];
      for(let j=0;j<rows.length;j++){
        const row=rows[j];
        if(!Array.isArray(row) || row.length!==seats.length)return false;
        for(let k=0;k<seats.length;k++){
          if(!uint(row[k]))return false;
          w[10+4*j+seats[k]]=row[k];
        }
      }
    }else return false;
    return !!this.m._rnr_timeline_accept(fromMask);
  }
  transmit(ptr,reliable) {
    const w=this.words(ptr,46),mask=w[1],epoch=this.epoch;
    if(w[0]===INPUT){
      const rows=[];
      for(let j=0;j<w[5];j++)rows.push(columns[mask].map(i=>w[10+4*j+i]));
      this.send({type:'input',epoch,mask,tick:w[2],ack:w[3],start:w[4],rows,
        seq:reliable?null:w[6],lag:w[7]===UNKNOWN_LAG?null:w[7]|0},reliable);
    }else if(w[0]===REPAIR){
      this.send({type:'repair',epoch,mask,start:w[4],missing:w[8]},reliable);
    }else if(w[0]===HASH){
      this.send({type:'hash',epoch,mask,tick:w[2],hash:w[9]},reliable);
    }
  }

  // Diagnostics and the synthetic machine only. Live ticks stay in Wasm.
  readRow(ptr){
    const w=this.words(ptr,9);
    return {held:Array.from(w.subarray(0,4)),tapped:Array.from(w.subarray(4,8)),known:w[8]};
  }
  get rows(){
    return {size:this.status[14],get:t=>{
      const ptr=this.m._rnr_timeline_inspect(t);
      return ptr?this.readRow(ptr):undefined;
    }};
  }
  simulate(ptr,replay,tick){
    const {held,tapped}=this.readRow(ptr);
    this.advance(held,tapped,replay,tick);
  }
  checkedHash(){
    const hash=this.hash();
    if(!uint(hash))throw Error('Invalid state hash.');
    return hash;
  }
  confirmedInput(tick,ptr){
    const {held,tapped}=this.readRow(ptr);
    if(this.retainLog)this.log.push([...held,...tapped]);
    this.onConfirm(tick,held,tapped);
  }
}
