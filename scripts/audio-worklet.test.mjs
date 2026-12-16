import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {runInNewContext} from 'node:vm';

// Run the shipped processor with synchronous ports and a fixed output clock.
class Port {
  messages=[];
  send(data){this.onmessage({data});}
  postMessage(data){this.messages.push(data);}
  close(){this.closed=true;}
}
let Processor;
runInNewContext(readFileSync(new URL('../web/audio.js',import.meta.url),'utf8'),{
  ArrayBuffer,Int16Array,Uint32Array,sampleRate:48000,
  AudioWorkletProcessor:class {port=new Port();},
  registerProcessor(name,ctor){assert.equal(name,'race-audio');Processor=ctor;}
});

function pcm(frames,value){
  const samples=new Int16Array(frames*2);
  for(let i=0;i<frames;i++){
    samples[2*i]=value+i;
    samples[2*i+1]=-value-i;
  }
  return samples.buffer;
}
function batch(...pairs){
  const words=new Uint32Array(pairs.reduce((n,[,data])=>n+2+data.byteLength/4,0));
  let i=0;
  for(const [tick,data] of pairs){
    words[i++]=tick;
    words[i++]=data.byteLength/4;
    words.set(new Uint32Array(data),i);
    i+=data.byteLength/4;
  }
  return {corrections:words.buffer};
}
function render(a){
  const out=[new Float32Array(128),new Float32Array(128)];
  assert.equal(a.process([], [out]),true);
  return out;
}

test('a correction changes only unplayed stereo samples across a ring wrap',()=>{
  const a=new Processor(),start=a.samples.length/2-6;
  a.port.send(pcm(start,0));
  for(const [tick,n] of [[3,3],[5,5],[6,2],[10,1]])
    a.port.send({tick,audio:pcm(n,10*tick)});
  a.pos=start+4.5; // tick 3 consumed, tick 5 playing between samples 1 and 2
  a.port.send(batch([3,pcm(3,300)],[5,pcm(5,500)],[6,pcm(1,600)],
    [9,pcm(5,900)],[10,pcm(1,1000)]));
  assert.equal(a.pos,start+4.5);
  assert.equal(a.written,start+11);
  assert.equal(a.tags.size,4);
  const actual=Array.from({length:22},(_,i)=>a.samples[(2*start+i)%a.samples.length]);
  assert.deepEqual(actual,[30,31,32,50,51,502,503,504,60,61,1000].flatMap(v=>[v,-v]));
});

test('bad records reject the entire correction and valid maximum batches still play',()=>{
  const a=new Processor(),tick=0xfffffff1;
  a.port.send({tick,audio:pcm(1,7)});
  const records=Array.from({length:13},(_,i)=>[tick+i,pcm(1,70+i)]);
  const first=records[0],two=batch(first,records[1]).corrections;
  for(const corrections of [null,{},new ArrayBuffer(0),two.slice(0,-1),
    two.slice(0,-4),two.slice(0,-8),batch(...records).corrections,
    batch(first,[1,pcm(0,0)]).corrections,batch(first,[2,pcm(8193,0)]).corrections]){
    a.port.send({corrections});
    assert.equal(a.samples[0],7);
    assert.equal(a.written,1);
  }
  records[1]=[tick+1,pcm(8192,0)];
  a.port.send(batch(...records.slice(0,12)));
  assert.equal(a.samples[0],70);
});

test('worker handoff keeps pending samples and drops messages from detached ports',()=>{
  const a=new Processor(),one=new Port(),two=new Port();
  a.port.send({tick:7,audio:pcm(2,7)});
  a.port.send({source:one});
  one.send(batch([7,pcm(2,8)]));
  assert.equal(a.samples[0],8);
  one.send({tick:8,audio:pcm(1,9)});
  a.port.send({tick:8,replace:true,audio:pcm(1,10)});
  const late=one.onmessage;
  a.port.send({source:two});
  assert.equal(one.closed,true);
  assert.equal(one.onmessage,null);
  late({data:null});
  assert.equal(a.written,3);
  assert.equal(a.samples[4],10);
  for(const reset of [{source:null},null]){
    const old=a.source,stale=old.onmessage;
    a.port.send(reset);
    assert.equal(old.closed,true);
    assert.equal(a.written,0);
    assert.equal(a.tags.size,0);
    assert.equal(a.tracking,false);
    a.port.send({source:new Port()});
    a.source.send({tick:7,audio:pcm(2,99)});
    stale({data:batch([7,pcm(2,33)])});
    stale({data:pcm(4,55)});
    assert.equal(a.samples[0],99);
    assert.equal(a.written,2);
  }
});

test('Family solo reports one gap per starvation without counting startup, pause or a disconnected port',()=>{
  const a=new Processor({processorOptions:{reportPlain:true}}),direct=new Port();
  a.port.send({source:direct});
  const drain=()=>{for(let i=0;i<40;i++)render(a);};
  drain();
  direct.send(pcm(2600,123));
  render(a);
  const stale=direct.onmessage;
  a.port.send(null);
  stale({data:pcm(2600,456)});
  drain();
  assert.deepEqual(a.port.messages,[]);
  const second=new Port();
  a.port.send({source:second});
  second.send(pcm(2600,987));
  drain();drain();
  assert.deepEqual(a.port.messages,['underrun']);
  a.port.send(null);
  a.port.send(pcm(2600,123));
  drain();
  assert.deepEqual(a.port.messages,['underrun','underrun']);
});

test('batch playback matches untagged audio and single replacements through underrun',()=>{
  const raw=new Processor(),legacy=new Processor(),direct=new Processor(),source=new Port();
  direct.port.send({source});
  const records=[];
  for(let tick=0;tick<5;tick++){
    const frames=533+tick%2,audio=pcm(frames,1024*(tick+1));
    raw.port.send(audio);
    legacy.port.send({tick,audio:pcm(frames,0)});
    legacy.port.send({tick,audio,replace:true});
    source.send({tick,audio:pcm(frames,0)});
    records.push([tick,audio]);
    if(tick===3)for(const a of [raw,legacy,direct]){
      assert.ok(render(a).every(channel=>channel.every(v=>v===0)));
      assert.equal(a.pos,0);
    }
  }
  source.send(batch(...records));
  for(let i=0;i<40;i++){
    const reference=render(raw);
    if(i===0)assert.deepEqual(reference.map(c=>c[0]),[1/32,-1/32]);
    assert.deepEqual(render(legacy),reference);
    assert.deepEqual(render(direct),reference);
  }
  assert.deepEqual(direct.port.messages,['underrun']);
  assert.deepEqual(legacy.port.messages,['underrun']);
  assert.deepEqual(raw.port.messages,[]);
});
