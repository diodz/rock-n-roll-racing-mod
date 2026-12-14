// Web Audio runs on its own clock. Resample the core's 32,040 Hz stereo
// output to the actual device rate and absorb small scheduling variations.
class RaceAudio extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(32768);
    this.clear();
    this.tags=new Map();
    this.port.onmessage = ({data}) => {
      if (!data) return this.clear();
      const tagged=data.audio instanceof ArrayBuffer;
      const chunk = new Int16Array(tagged?data.audio:data);
      if(tagged) {
        if(data.replace) {
          const tag=this.tags.get(data.tick);
          if(!tag || tag.length!==chunk.length) return;
          // Fix only the future part of the queue. Never replay audio
          // already passed to the sound card or re-trigger a voice.
          const first=Math.max(0,(Math.ceil(this.pos)-tag.start)*2);
          for(let i=first;i<chunk.length;i++) this.samples[(tag.start*2+i)&32767]=chunk[i];
          return;
        }
        this.tags.set(data.tick,{start:this.written,length:chunk.length});
        if(this.tags.size>32)this.tags.delete(this.tags.keys().next().value);
        this.tracking=true;
      }
      for (let i=0; i<chunk.length; i++) this.samples[(this.written*2+i)&32767]=chunk[i];
      this.written += chunk.length/2;
      if (this.written-this.pos>5200) this.pos=this.written-2400;
    };
  }
  clear() {
    this.tags?.clear();
    this.tracking=false;
    this.written=0;
    this.pos=0;
    this.ready=false;
  }
  process(inputs,outputs) {
    const [l,r]=outputs[0];
    const queued=this.written-this.pos;
    if (!this.ready && queued<2150) return true;
    this.ready=true;
    const step=32040/sampleRate*(1+Math.min(.01,Math.max(-.01,(queued-2100)/90000)));
    for (let i=0;i<l.length;i++) {
      const idx=Math.floor(this.pos);
      if (idx+1>=this.written) {
        if(this.tracking)this.port.postMessage('underrun');
        this.ready=false; break;
      }
      const a=(idx*2)&32767, b=(a+2)&32767, part=this.pos-idx, s=this.samples;
      l[i]=(s[a]+(s[b]-s[a])*part)/32768;
      r[i]=(s[a+1]+(s[b+1]-s[a+1])*part)/32768;
      this.pos+=step;
    }
    return true;
  }
}
registerProcessor('race-audio',RaceAudio);
