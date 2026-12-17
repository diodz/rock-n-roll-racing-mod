// Offline end-to-end Family checks. Supply a disposable MP3, never a public asset.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {familyEmulator} from './family-emulator.mjs';
const {chromium}=createRequire(import.meta.url)('playwright');
const buffer=await readFile(process.argv[2]);
const library=await readFile(new URL('../../.local/build/game.rnrlib',import.meta.url));
const {site,token,emulator}=await familyEmulator();
let browser;
try{
  browser=await chromium.launch(process.env.CHROME_CHANNEL?{channel:process.env.CHROME_CHANNEL}:{});
  const errors=[];
  const shot=async(page,name)=>{
    if(process.env.RNR_SCREENSHOTS)await page.screenshot({path:join(process.env.RNR_SCREENSHOTS,name+'.png')});
  };
  async function tab(path){
    const page=await browser.newPage({viewport:{width:1260,height:820}});
    page.setDefaultTimeout(9000);
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error' && !m.text().startsWith('Failed to load resource'))errors.push(m.text());});
    await page.goto(site+path);
    await page.locator('#select').waitFor();
    assert.equal(page.url(),site+'/');
    assert.match(await page.title(),/Family play/);
    return page;
  }
  assert.equal((await fetch(site+'/family/music')).status,403);
  const host=await tab('/#admin='+token);
  await host.locator('#devices').click();
  await host.getByText('Create approval link').click();
  const link=await host.getByLabel('Private invitation').inputValue();
  const guest=await tab(link.slice(site.length));
  await host.locator('#close').click();
  assert.equal(await guest.locator('#music').isVisible(),false);
  await host.locator('#music').click();
  const songs=host.locator('.library-songs section');
  await host.locator('#body input[type=file]').setInputFiles(['Afterburner','Last Lap'].map(name=>({name:name+'.mp3',mimeType:'audio/mpeg',buffer})));
  await songs.nth(1).waitFor();
  await songs.first().getByText('Preview').click();
  await songs.first().getByText('Stop').click();
  await songs.first().getByLabel('Song title').fill('Overdrive');
  await songs.first().getByText('Save').click();
  await host.getByText('Saved.',{exact:true}).waitFor();
  await songs.nth(1).getByRole('checkbox').uncheck();
  await host.getByText('Family library · 1 enabled').waitFor();
  await shot(host,'music-desktop');
  await host.setViewportSize({width:390,height:844});
  await shot(host,'music-mobile');
  assert.ok(await host.evaluate(()=>document.documentElement.scrollWidth<=innerWidth && document.querySelector('#body').scrollWidth<=document.querySelector('#body').clientWidth+1));
  const id=await guest.evaluate(async()=>{
    const url='/family/music';
    const {songs}=await (await fetch(url)).json();
    if(songs.length!==1 || songs[0].title!=='Overdrive')throw Error('Wrong guest catalog');
    const r=await fetch(url+'/'+songs[0].id,{headers:{Range:'bytes=2-15'}});
    if(r.status!==206 || (await r.arrayBuffer()).byteLength!==14)throw Error('Broken media range');
    for(const method of ['POST','PATCH','DELETE']){
      const response=await fetch(url+(method==='POST'?'':'/'+songs[0].id),{method});
      if(response.status!==403)throw Error('Unauthorized edit');
    }
    return songs[0].id;
  });
  await songs.nth(1).getByRole('checkbox').check();
  await host.getByText('Family library · 2 enabled').waitFor();
  await host.locator('#close').click();
  await host.locator('#options').click();
  await host.getByLabel('Soundtrack',{exact:true}).selectOption('original');
  await host.getByLabel('Soundtrack',{exact:true}).selectOption('family');
  await host.locator('#close').click();
  await host.setViewportSize({width:1260,height:820});
  if(process.argv.includes('--grid')){
    await host.addInitScript(()=>{
      window.tracks=[];window.scenes=[];window.volumes=[];
      const Media=Audio;
      window.Audio=class extends Media{constructor(){super();tracks.push(this);}};
      const NativeWorker=Worker;
      window.Worker=class extends NativeWorker{
        constructor(...args){
          super(...args);
          this.addEventListener('message',({data})=>{
            if(data.type==='music')scenes.push(data);
          });
        }
        postMessage(data,...rest){
          if(data.type==='musicVolume')volumes.push(data.gain);
          super.postMessage(data,...rest);
        }
      };
    });
    await host.reload();
    await host.locator('#select').waitFor();
    await host.locator('#gameFile').setInputFiles({name:'game.rnrlib',mimeType:'application/octet-stream',buffer:library});
    await host.locator('#sound').waitFor({timeout:60000});
    const tap=async(key,ms)=>{await host.waitForTimeout(ms);await host.keyboard.press(key,{delay:85});};
    await tap('g',550);await tap('d',1700);await tap('d',1800);
    for(let i=0;i<55 && !await host.locator('#stage[data-racing="true"]').isVisible();i++)await tap('d',720);
    await host.waitForFunction(()=>scenes.some(d=>d.scene===1) && volumes.at(-1)===0 &&
      tracks.some(t=>!t.paused && t.currentTime>0.1));
    await shot(host,'music-grid');
    console.log('PASS real Family game grid, looped upload and mixer handoff');
    await host.reload();
    await host.locator('#sound').waitFor({timeout:60000});
  }
  // Exercise the real session decoder, picker, both playback paths and
  // pad interception on two isolated browser devices with synthetic frames.
  const peers=[host,guest];
  for(const [i,page] of peers.entries()){
    await page.locator('#options').click();
    await page.locator('#close').click();
    await page.evaluate(async({i,library})=>{
      const {createSoundtrack}=await import('/family/soundtrack.js');
      const {Session}=await import('/family/session.js');
      const room={id:'test',epoch:1,leader:'host',peers:[{id:'host',mask:1,online:true},{id:'guest',mask:2,online:true}]};
      window.sent=[];window.levels=[];window.failures=[];
      const net={device:room.peers[i],room,send:bytes=>sent.push(JSON.parse(new TextDecoder().decode(bytes)))};
      window.goLocal=()=>{net.room=null;};
      const session=new Session(net,{});session.id='epoch';session.phase='playing';
      window.receive=d=>session.receive(room.peers[1-i].id,new TextEncoder().encode(JSON.stringify(d)),true);
      const stage=document.querySelector('#stage');document.querySelector('#welcome').hidden=true;
      const ctx=new AudioContext(),gain=ctx.createAnalyser(),mute=ctx.createGain();
      gain.connect(mute);mute.gain.value=0;mute.connect(ctx.destination);await ctx.resume();
      const samples=new Float32Array(gain.fftSize);
      window.hasSignal=()=>{
        gain.getFloatTimeDomainData(samples);
        return samples.some(x=>Math.abs(x)>0.00001);
      };
      window.audioTime=()=>ctx.currentTime;
      const media=window.media=[];
      const AudioClass=window.Audio;
      window.Audio=class extends AudioClass{constructor(){super();media.push(this);}};
      const data=Uint8Array.from(atob(library),c=>c.charCodeAt(0));
      const music=window.soundtrack=createSoundtrack({net,session,stage,
        library:()=>data,audio:()=>({ctx,gain}),post:(_,d)=>levels.push(d.gain),error:e=>failures.push(e)});
      music.route(true,true);
      window.frame=(scene,grid,winner=0,tick=0,paused=0,duck=0)=>music.frame({scene,grid,winner,tick,paused,duck,off:0});
      frame(4,0);await music.refresh();
    },{i,library:library.toString('base64')});
  }
  const flush=async(a,b)=>{
    const sent=await a.evaluate(()=>window.sent.splice(0));
    await b.evaluate(messages=>messages.forEach(receive),sent);
    return sent;
  };
  await flush(guest,host);await flush(host,guest);
  for(const p of peers)await p.evaluate(()=>frame(1,111));
  const race=(await flush(host,guest)).find(d=>d.action==='state' && d.live);
  assert.ok(race?.id);
  for(const p of peers){
    await p.waitForFunction(()=>media.some(a=>!a.paused && a.loop && a.currentTime>0));
    assert.equal(await p.evaluate(()=>levels.at(-1)),0);
    await p.evaluate(()=>frame(1,111,0,10,1));
    assert.equal(await p.evaluate(()=>media.every(a=>a.paused)),true);
    if(p===guest){
      const now=Date.now();
      await guest.clock.install({time:now});
      await guest.clock.pauseAt(now+1000);
    }
    assert.ok(await p.evaluate(async()=>{
      frame(1,111,0,11);
      const song=window.raceSong=media.find(a=>!a.paused);
      const tick=Math.min(90,Math.floor(song.duration*30));
      frame(1,111,0,tick);
      const before=song.currentTime;
      frame(2,111,2,tick+1,0,1024);
      await soundtrack.refresh();
      return !song.paused && song.currentTime>=before-0.1 && levels.at(-1)===0;
    }),'Keep the same MP3 playing through awards and library refresh');
    assert.equal(await p.locator('.jukebox:visible').count(),0);
  }
  await flush(guest,host);
  const awards=(await flush(host,guest)).filter(d=>d.action==='state');
  assert.ok(awards.length && awards.every(d=>d.grid===111 && d.live && d.id===race.id));
  for(const p of peers){
    // A leader already in the garage must not interrupt a guest still on the podium.
    assert.equal(await p.evaluate(()=>raceSong.paused),false);
    await p.evaluate(()=>frame(3,111,2));
    assert.equal(await p.evaluate(()=>raceSong.paused),true);
    assert.equal(await p.evaluate(()=>levels.at(-1)),100);
    if(p===host)await flush(host,guest);
  }
  await flush(guest,host);await flush(host,guest);
  assert.equal(await host.locator('.song-option').count(),0);
  assert.equal(await guest.locator('.song-option').count(),7);
  await shot(guest,'music-picker');
  assert.equal(await guest.evaluate(()=>soundtrack.input(0,32768)),32768);
  // Another seat and a catalog refresh should neither cancel nor restart the timer.
  await guest.clock.fastForward(3000);
  await guest.evaluate(()=>soundtrack.refresh());
  await guest.clock.fastForward(1999);
  assert.equal(await guest.locator('.song-option').count(),7);
  await guest.clock.fastForward(1);
  assert.equal(await guest.locator('.song-option').count(),0);
  assert.equal(await guest.locator('.jukebox').getByText(/Shuffle.*Change/).isVisible(),true);
  assert.equal(await guest.evaluate(()=>soundtrack.input(1,1024)),1024);
  await shot(guest,'music-dismissed');
  await guest.evaluate(()=>{soundtrack.input(1,0);soundtrack.input(1,32);soundtrack.input(1,0);});
  await guest.clock.fastForward(6000);
  assert.equal(await guest.locator('.song-option').count(),7);
  await guest.clock.resume();
  assert.equal(await guest.evaluate(()=>soundtrack.input(1,128)),0);
  assert.equal(await guest.locator('.song-option').count(),0);
  await guest.evaluate(()=>{soundtrack.input(1,0);soundtrack.input(1,32);soundtrack.input(1,0);});
  await guest.getByText('Overdrive',{exact:true}).click();
  await flush(guest,host);await flush(host,guest);
  await host.locator('.jukebox').getByText(/Overdrive/).waitFor();
  await guest.locator('.jukebox').getByText(/Change/).click();
  await guest.getByText('Peter Gunn',{exact:true}).click();
  await flush(guest,host);await flush(host,guest);
  for(const p of peers)await p.evaluate(()=>frame(1,222));
  await flush(host,guest);
  for(const p of peers){
    await p.waitForFunction(()=>levels.at(-1)===0 || failures.length);
    assert.deepEqual(await p.evaluate(()=>failures),[]);
    assert.equal(await p.evaluate(()=>levels.at(-1)),0);
    await p.evaluate(()=>{window.started=audioTime();frame(2,222,1,1);});
  }
  // Listen past the initial three seconds buffered by the SNES music worker.
  await Promise.all(peers.map(p=>p.waitForFunction(()=>{
    const elapsed=audioTime()-started;
    frame(2,222,1,1+Math.floor(elapsed*60));
    return elapsed>3.5 && levels.at(-1)===0 && hasSignal();
  },null,{polling:100})));
  console.log('PASS shared MP3 and SNES playback through awards on host and guest');
  // The next winner can take their time once they start navigating.
  await host.clock.install();
  await host.evaluate(()=>frame(3,222,1));
  assert.equal(await host.evaluate(()=>levels.at(-1)),100);
  const cursor=host.locator('.song-option.cursor');
  const before=await cursor.textContent();
  assert.equal(await host.evaluate(()=>soundtrack.input(0,1024)),0);
  assert.notEqual(await cursor.textContent(),before);
  await host.evaluate(()=>soundtrack.refresh());
  await host.clock.fastForward(5500);
  assert.equal(await cursor.isVisible(),true);
  await host.evaluate(()=>soundtrack.input(0,128));

  // Local split-screen uses the same timeout and accepts pointer and touch input.
  await guest.setViewportSize({width:390,height:844});
  await guest.evaluate(()=>goLocal());
  const options=guest.locator('.song-options');
  for(const [i,event] of ['pointermove','wheel','pointerdown',null].entries()){
    await guest.evaluate(async grid=>{
      frame(1,grid);frame(2,grid,2);frame(3,grid,2);await soundtrack.refresh();
    },333+i);
    assert.equal(await options.isVisible(),true);
    if(event==='pointermove'){
      await options.hover();
      await shot(guest,'music-picker-mobile');
    }
    if(event==='wheel')await options.dispatchEvent('wheel',{deltaY:80});
    if(event==='pointerdown')await options.dispatchEvent('pointerdown',{pointerType:'touch'});
    await guest.clock.fastForward(5500);
    assert.equal(await options.isVisible(),!!event,event||'idle local winner');
  }
  console.log('PASS five-second idle dismissal, garage input, manual reopen and winner navigation');
  await host.locator('#music').click();
  host.once('dialog',d=>d.accept());
  await songs.first().getByText('Delete').click();
  await host.getByText('Song deleted.').waitFor();
  assert.equal(await guest.evaluate(async id=>(await fetch('/family/music/'+id)).status,id),404);
  assert.deepEqual(errors,[]);
  console.log('PASS private library, range playback, admin edits, mobile layout, winner controls, shared MP3 and SNES playback');
}finally{await browser?.close();await emulator.dispose();}
