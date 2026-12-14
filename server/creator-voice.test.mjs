import assert from 'node:assert/strict';
import test from 'node:test';
import {masterVoice,decodeVoice} from '../web/creator.js';

// Synthetic voiced harmonics with a gap between two syllables. Check the
// decoded game sample, so the BRR quantizer is part of every measurement.
function recording(level,length=4500){
  return Float32Array.from({length},(_,i)=>{
    if(i>1800 && i<2300)return 0;
    const phase=2*Math.PI*180*i/8988;
    return level*(.65*Math.sin(phase)+.23*Math.sin(3*phase)+.12*Math.sin(5*phase));
  });
}
const rms=pcm=>Math.sqrt(pcm.reduce((sum,x)=>sum+x*x,0)/pcm.length);

test('quiet and hot name recordings reach comparable decoded levels and retain a quiet pause',()=>{
  const levels=[.008,.95].map(level=>{
    const pcm=decodeVoice(masterVoice(recording(level)));
    assert.ok(rms(pcm.subarray(1900,2200))<.002);
    assert.ok(rms(pcm)>.30 && rms(pcm)<.50);
    return rms(pcm);
  });
  assert.ok(Math.abs(20*Math.log10(levels[0]/levels[1]))<.5,'levels differ by more than half a dB');
});

test('transient peaks retain polarity without clipping or silencing the surrounding audio',()=>{
  for(const level of [.1,.008]){
    const clip=recording(level);
    clip[1003]=1;
    clip[3100]=-1;
    const pcm=decodeVoice(masterVoice(clip));
    assert.ok(pcm.every(x=>Math.abs(x)<.99));
    assert.ok(pcm[1003]>.65 && pcm[3100]<-.65);
    assert.ok(rms(pcm.subarray(100,900))>.25);
    assert.ok(rms(pcm.subarray(3400,4200))>.25);
  }
});

test('empty, too long, silent, inaudible and non-finite excerpts are rejected',()=>{
  for(const size of [0,7281])assert.throws(()=>masterVoice(recording(.5,size)),/0\.81 seconds/);
  for(const level of [0,.00001])assert.throws(()=>masterVoice(recording(level)),/audible speech/);
  for(const value of [NaN,Infinity,-Infinity]){
    const clip=recording(.5);
    clip[800]=value;
    assert.throws(()=>masterVoice(clip),/audible speech/);
  }
});

test('the full 7280-sample name fits the 4095-byte budget and ends on its last BRR block',()=>{
  const voice=masterVoice(recording(.4,7280));
  const bytes=Buffer.from(voice,'base64');
  assert.equal(bytes.length,4095);
  for(let i=0;i<bytes.length;i+=9)assert.equal(bytes[i]&3,i===bytes.length-9?1:0);
  assert.equal(decodeVoice(voice).length,7280);
});
