// Convert one spoken take into a reusable, name-independent announcer cue.
// Pass the start, end of "spin", and end of "for" in seconds. The source
// can continue with a name for natural intonation. Never store that name.
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {encodeVoice,decodeVoice} from '../web/creator.js';

const [source,...times]=process.argv.slice(2);
const [start,short,end]=times.map(Number);
if(!source || times.length!==3 || !(0<=start && start<short && short<end))
  throw Error('Usage: node scripts/comeback-voice.mjs take.mp3 startSec endSpinSec endForSec');

const rate=8988;
const result=spawnSync(process.env.FFMPEG||'ffmpeg',[
  '-v','error','-nostdin','-i',source,'-ss',String(start),'-t',String(end-start),
  '-vn','-ac','1','-af','highpass=f=130,equalizer=f=950:t=q:w=1:g=2,equalizer=f=2200:t=q:w=1:g=3,lowpass=f=3800',
  '-ar',String(rate),'-f','f32le','pipe:1'
]);
if(result.error)throw result.error;
if(result.status)throw Error(result.stderr.toString());
const x=new Float32Array(Uint8Array.from(result.stdout).buffer);
if(Math.abs(x.length-rate*(end-start))>rate*.03)throw Error('Check the source duration.');
const cut=Math.round((short-start)*rate/16);
if(cut<6 || cut*16+100>=x.length)throw Error('Mark the gap just before “for”.');
// Keep the break between clips short. Leave enough time for the longest
// driver name even when the player presses B immediately.
const samples=new Float32Array(x.length+200);
if(Math.ceil(samples.length/16)>1020)throw Error('Choose a take shorter than 1.79 seconds.');
const power=new Float64Array(x.length+1);
for(let i=0;i<x.length;i++)power[i+1]=power[i]+x[i]*x[i];
const rms=Math.sqrt(power.at(-1)/x.length);
if(!(rms>.0005))throw Error('No speech in the selected range.');
for(let i=0;i<x.length;i++){
  const a=Math.max(0,i-144),b=Math.min(i+144,x.length);
  const level=Math.sqrt((power[b]-power[a])/(b-a));
  const fade=Math.min(1,i/22,(x.length-i-1)/78,Math.abs(i-16*cut)/26);
  samples[i]=fade*x[i]/rms*Math.min(3,(rms/(level+.025*rms))**.65);
}
// Match the active level of the Family name clips after BRR encoding.
let gain=.36,encoded;
for(let pass=0;pass<4;pass++){
  encoded=encodeVoice(Int16Array.from(samples,v=>Math.round(29900*Math.tanh(gain*v))));
  const y=decodeVoice(encoded);
  if(y.some(v=>Math.abs(v)>=1))throw Error('Clipped sample in converted call.');
  const level=Math.sqrt(y.reduce((sum,v)=>sum+v*v,0)/y.length);
  gain*=.269/level;
}
const header=Buffer.alloc(2);
header.writeUInt16LE(cut);
const clip=Buffer.concat([header,Buffer.from(encoded,'base64')]);
writeFileSync(new URL('../game/content/comeback-spin.brr',import.meta.url),clip);
console.log('Comeback Spin BRR',clip.length-2,'bytes,',cut,'blocks before “for”.');
