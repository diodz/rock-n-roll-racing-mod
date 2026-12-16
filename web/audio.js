// Web Audio runs on its own clock. Resample the core's 32,040 Hz stereo
// output to the actual device rate and absorb small scheduling variations.
class RaceAudio extends AudioWorkletProcessor {
  constructor(options) {
    super();
    // Solo Family play sends untagged PCM. Only a page that listens for
    // underruns should receive messages for these plain buffers.
    this.reportPlain=options?.processorOptions?.reportPlain===true;
    this.samples = new Int16Array(32768);
    this.tags=new Map();
    this.source=null;
    this.clear();
    this.port.onmessage=({data})=>this.receive(data);
  }
  connect(source) {
    if(source!==null && typeof source?.close!=='function')return;
    if(this.source){
      this.source.onmessage=null;
      this.source.close();
    }
    this.source=source;
    if(!source)return this.clear();
    // Keep queued audio during handoff. Ignore any callbacks already
    // scheduled for a previous worker, even if it used the same tick IDs.
    source.onmessage=({data})=>{
      if(source===this.source)this.receive(data);
    };
  }
  receive(data) {
    if(data===null)return this.connect(null);
    if(data?.source!==undefined)return this.connect(data.source);
    if(data?.corrections!==undefined)return this.correct(data.corrections);
    const tagged=data?.audio instanceof ArrayBuffer;
    const buffer=tagged?data.audio:data;
    if(!(buffer instanceof ArrayBuffer) || !buffer.byteLength || buffer.byteLength%4)return;
    const chunk=new Int16Array(buffer);
    if(tagged){
      if(data.replace)return this.replace(data.tick,chunk,0,chunk.length);
      this.tags.set(data.tick,{start:this.written,length:chunk.length});
      if(this.tags.size>32)this.tags.delete(this.tags.keys().next().value);
      this.tracking=true;
    }
    for(let i=0;i<chunk.length;i++)this.samples[(this.written*2+i)&32767]=chunk[i];
    this.written+=chunk.length/2;
    if(this.written-this.pos>5200)this.pos=this.written-2400;
  }
  correct(buffer) {
    if(!(buffer instanceof ArrayBuffer) || !buffer.byteLength || buffer.byteLength%4)return;
    // A record holds two header words (tick, stereo frame count) followed
    // by one word per stereo frame. Validate the whole batch before applying.
    const words=new Uint32Array(buffer);
    for(let i=0,count=0;i<words.length;){
      const frames=words[i+1];
      if(++count>12 || !frames || frames>8192 || i+2+frames>words.length)return;
      i+=2+frames;
    }
    const pcm=new Int16Array(buffer);
    for(let i=0;i<words.length;){
      const frames=words[i+1];
      this.replace(words[i],pcm,2*(i+2),2*frames);
      i+=2+frames;
    }
  }
  replace(tick,pcm,offset,length) {
    const tag=this.tags.get(tick);
    if(!tag || tag.length!==length)return;
    // Fix only the future part of the queue. Never replay audio
    // already passed to the sound card or re-trigger a voice.
    const first=Math.max(0,(Math.ceil(this.pos)-tag.start)*2);
    for(let i=first;i<length;i++)this.samples[(tag.start*2+i)&32767]=pcm[offset+i];
  }
  clear() {
    this.tags.clear();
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
        if(this.tracking || this.reportPlain)this.port.postMessage('underrun');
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
