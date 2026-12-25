// Isolated profiles and a toy private build. Only --cloudflare-turn uses
// external ICE servers. Pass the two Worker TURN bindings as JSON via stdin.
// --compare races the paths. Use --relay for a full local comparison, or
// omit both relay flags to give the final player no TURN credentials.
// --compare --relay --blocked-direct drops P4's direct probe traffic.
// --legacy omits the route capability on P4's login in a direct room.
import {createRequire} from 'node:module';
import {liveTurnBindings} from './test-turn-bindings.mjs';
import {once} from 'node:events';
import {copyFile, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {familyModules} from '../cloudflare/family-modules.mjs';
import assert from 'node:assert/strict';
import {makeFamilyServer} from './server.mjs';
import {digest} from './credentials.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const env = liveTurnBindings();
const cloud = !!env.FAMILY_TURN_KEY_ID;
const compare = process.argv.includes('--compare');
const localTurn = process.argv.includes('--relay');
const forceRelay = !compare && (cloud || localTurn);
const asymmetric = compare && !cloud && !localTurn;
const blocked = process.argv.includes('--blocked-direct');
if(blocked && !(compare && localTurn))throw Error('Use --blocked-direct with --compare --relay.');
const legacy = process.argv.includes('--legacy');
if(legacy && (compare || forceRelay))throw Error('Use --legacy without relay or comparison flags.');
const temp = await mkdtemp(join(tmpdir(), 'family-mesh-'));
const webDir = join(temp,'public'), buildDir = join(temp,'private');
await mkdir(join(webDir,'family'), {recursive:true});
await mkdir(buildDir);
await writeFile(join(webDir,'family','index.html'), '<!doctype html><title>Room</title><link rel="icon" href="data:,">');
for(const file of ['net.js','routes.js'])
  await copyFile(new URL('../../web/family/'+file,import.meta.url), join(webDir,'family',file));
await writeFile(join(buildDir,'rnr.wasm'), 'toy');
const server = await makeFamilyServer({webDir, buildDir, stateDir:temp, env});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let url = 'http://127.0.0.1:' + server.address().port;
let browser, worker, relay;
try {
  if(localTurn || asymmetric)relay=await (await import('./test-relay.mjs')).localRelay();
  if (process.argv.includes('--worker')) {
    const assets = url;
    const {Miniflare, convertV4MiniflareOptions} = createRequire(import.meta.url)('miniflare');
    worker = new Miniflare(convertV4MiniflareOptions({
      cf:false, host:'127.0.0.1', ...familyModules(),
      compatibilityDate:'2026-10-01',
      durableObjects:{FAMILY:{className:'Family',useSQLite:true}},
      bindings:{...env, FAMILY_ADMIN_HASH:await digest(server.adminToken)},
      serviceBindings:{ASSETS:request => fetch(assets + new URL(request.url).pathname)},
      r2Buckets:['FAMILY_BUILD']
    }));
    const bucket = await worker.getR2Bucket('FAMILY_BUILD');
    await bucket.put('rnr.wasm','toy');
    url = (await worker.ready).origin;
  }
  const options = process.env.CHROME_CHANNEL ? {channel:process.env.CHROME_CHANNEL} : {};
  browser = await chromium.launch({headless:true, ...options});
  const errors = [];
  async function joinPage(link, name, index=0) {
    const page = await browser.newPage();
    page.setDefaultTimeout(cloud ? 35_000 : 15_000);
    page.on('pageerror', e => errors.push(e.message));
    if(legacy && index===3)await page.route(url+'/family/login',route=>{
      const payload=route.request().postDataJSON();
      delete payload.routes;
      return route.continue({postData:JSON.stringify(payload)});
    });
    if(compare)await page.addInitScript(({host,simulate,blockDirect})=>{
      // Use real STUN/ICE, DTLS and SCTP. Delay only measurement strings.
      // Game traffic, reliable control messages and real TURN stay untouched.
      const Peer=window.RTCPeerConnection;
      const test=window.routeTest={links:[],peak:0,reverse:false};
      window.RTCPeerConnection=class extends Peer {
        constructor(...args) {
          super(...args);
          test.links.push(this);
          test.peak=Math.max(test.peak,test.links.filter(p=>p.signalingState!=='closed').length);
        }
        createDataChannel(label,options){
          const channel=super.createDataChannel(label,options);
          if(!simulate || label!=='inputs')return channel;
          const relay=this.getConfiguration().iceTransportPolicy==='relay';
          const send=channel.send.bind(channel);
          channel.send=data=>{
            if(typeof data==='string' && blockDirect && !relay)return;
            const ms=host ? (relay===test.reverse ? 100 : 0) : (relay ? 30 : 0);
            if(typeof data!=='string'||!ms)return send(data);
            setTimeout(()=>{if(channel.readyState==='open')send(data);},ms);
          };
          return channel;
        }
      };
    },{host:index===0,simulate:!cloud,blockDirect:blocked && index===3});
    await page.goto(link);
    await page.evaluate(async ({name,iceServers}) => {
      const {FamilyNet} = await import('/family/net.js');
      window.events = [];
      window.received = [];
      window.net = new FamilyNet({
        iceServers, relayOnly:new URLSearchParams(location.search).get('relay') === '1',
        onEvent:e => window.events.push(e),
        onData:(id, bytes, reliable) => window.received.push({id, value:bytes[0], reliable})
      });
      await net.connect(name);
    }, {name,iceServers:asymmetric && index===3 ? [] : relay?.iceServers});
    assert.equal(page.url(), entry);
    return page;
  }
  const access = page => page.evaluate(async () => (await fetch('/family/build/rnr.wasm')).status);
  const entry = url + (forceRelay ? '/?relay=1' : '/');
  const host = await joinPage(entry + '#admin=' + server.adminToken, 'Host');
  assert.equal(await access(host), 200);
  await host.evaluate(() => net.create({mask:1, seats:4, rules:{randomSeed:7}}));
  const links = await host.evaluate(() => Promise.all([2,4,8].map(mask => net.invite(mask))));
  const guests = await Promise.all(links.map((link,index) => joinPage(link.url, 'Player ' + (index+2),index+1)));
  assert.equal(await access(guests[0]), 403);
  await Promise.all(guests.map(page => page.evaluate(() => net.claim())));
  const players = [host, ...guests];
  const legacyId = legacy && await players[3].evaluate(()=>net.device.id);
  const linked = () => Promise.all(players.map(page => page.waitForFunction(() =>
    net.peers.size === 3 && [...net.peers.values()].every(peer => peer.connected))));
  try { await linked(); } catch (e) {
    for (const page of players) console.error(await page.evaluate(() =>
      events.filter(e => e.type === 'error' || e.type === 'peer')));
    throw e;
  }
  assert.equal(await access(guests[0]), 200);
  async function checkComparison(repaired=false){
    const reports=await Promise.all(players.map(p=>p.evaluate(async()=>{
      const live=routeTest.links.filter(pc=>pc.signalingState!=='closed');
      const stats=await net.stats();
      // Verify the actual browser connection's nominated ICE candidates,
      // not just the display label or the test's configured preference.
      for(const link of stats){
        const peer=net.peers.get(link.id),pc=peer.pc;
        link.openPaths=[...peer.paths.values()].filter(path=>
          live.includes(path.pc) && path.inputs.readyState==='open' && path.control.readyState==='open'
        ).map(path=>path.path).sort();
        const report=await pc.getStats();
        const transport=[...report.values()].find(s=>s.type==='transport' && s.selectedCandidatePairId);
        const selected=report.get(transport?.selectedCandidatePairId);
        link.candidates=[selected?.localCandidateId,selected?.remoteCandidateId]
          .map(id=>report.get(id)?.candidateType);
      }
      return {id:net.device.id,live:live.length,peak:routeTest.peak,stats};
    })));
    for(const [i,report] of reports.entries()){
      assert.equal(report.stats.length,3);
      assert.equal(report.live,report.stats.reduce((sum,p)=>sum+p.openPaths.length,0),
        'Transport leaked outside the selected and standby paths');
      if(!i)assert.ok(report.peak>=4,'The host should try both paths concurrently');
      for(const {id,route,comparison,candidates,openPaths} of report.stats){
        const j=reports.findIndex(p=>p.id===id);
        assert.ok(j>=0 && j!==i);
        assert.ok(candidates.every(Boolean),'No nominated ICE candidate pair');
        assert.equal(route,candidates.includes('relay')?'relay':'direct');
        const opposite=reports[j].stats.find(p=>p.id===report.id);
        assert.equal(route,opposite.route,'Peers must agree on the winner');
        assert.deepEqual(comparison,opposite.comparison,'Peers must share the measurements');
        assert.equal(comparison.mode,'auto');
        assert.deepEqual(openPaths,['direct','relay'].filter(path=>comparison[path]),
          'Only measured paths should stay open');
        const finalPlayer=i===3 || j===3;
        const unavailable=finalPlayer && (asymmetric?'relay':blocked?'direct':null);
        for(const path of ['direct','relay']){
          if(path===unavailable){
            assert.equal(comparison[path],null);
            continue;
          }
          const metrics=comparison[path];
          assert.ok(metrics?.samples>0,path+' did not return a sample');
          assert.ok(Number.isFinite(metrics.medianMs) && metrics.medianMs>=0);
          assert.ok(metrics.p90Ms>=metrics.medianMs);
          assert.ok(metrics.lossPercent>=0 && metrics.lossPercent<=100);
        }
        if(unavailable)assert.equal(comparison.reason,'only');
        if(!cloud){
          const hostPair=i===0||j===0;
          const changed=repaired && hostPair && (i===1||j===1);
          const expected=unavailable==='direct' || (hostPair && !changed && !unavailable)?'relay':'direct';
          assert.equal(route,expected,'Unexpected route for P'+(i+1)+' and P'+(j+1));
        }
      }
    }
  }
  if(compare)await checkComparison();
  await host.evaluate(() => net.start());
  await Promise.all(players.map(page => page.waitForFunction(() => net.room.started)));
  await Promise.all(players.map((page, index) => page.evaluate(index => {
    net.send(Uint8Array.of(index), true);
    net.send(Uint8Array.of(index));
  }, index)));
  for (const [index,page] of players.entries()) {
    await page.waitForFunction(() => received.length >= 6);
    const received = await page.evaluate(() => window.received);
    for (const reliable of [true,false]) assert.deepEqual(
      received.filter(p => p.reliable === reliable).map(p => p.value).sort(), [0,1,2,3].filter(i => i !== index));
    const stats = await page.evaluate(() => net.stats());
    assert.equal(stats.length, 3);
    if(!compare)assert.ok(stats.every(p => p.route === (forceRelay?'relay':'direct')));
    if(legacy)for(const {id,comparison} of stats){
      const old=index===3 || id===legacyId;
      assert.equal(comparison.mode,old?'legacy':'auto');
      if(old)assert.equal(comparison.reason,'legacy');
    }
  }
  // Break both paths to one peer while the lobby and the other five stay up.
  const first = await guests[0].evaluate(() => net.device.id);
  if(compare)await host.evaluate(()=>{routeTest.reverse=true;routeTest.peak=0;});
  await host.evaluate(id => {
    for(const link of [...net.peers.get(id).paths.values()])link.control.close();
  },first);
  await host.waitForFunction(id => net.generation(id) === 1, first);
  await linked();
  assert.equal(await host.evaluate(() => Object.keys(net.room.links).length), 1);
  if(compare)await checkComparison(true);
  await host.evaluate(async id => {
    for (let i=0; i<130; i++) {
      await net.drain(id);
      net.send(new Uint8Array(10000), true, id);
    }
  }, first);
  await guests[0].waitForFunction(() => received.length === 136);
  await guests[0].evaluate(() => net.socket.close());
  await host.waitForFunction(() => net.room.peers.some(p => !p.online));
  await linked();
  assert.equal(await guests[0].evaluate(() => net.room.started), true);
  if(compare)await checkComparison(true);
  await host.evaluate(() => net.leave());
  await Promise.all(guests.map(page => page.waitForFunction(() => net.room === null)));
  assert.equal(await access(guests[0]), 403);
  if(compare)for(const p of players)assert.ok(await p.evaluate(()=>
    routeTest.links.every(pc=>pc.signalingState==='closed')),'Room departure left a transport open');
  const problems = (await Promise.all(players.map(page =>
    page.evaluate(() => events.filter(e => e.type === 'error'))))).flat();
  assert.deepEqual([...errors,...problems], []);
  const service = cloud ? 'Cloudflare TURN' : relay ? 'local TURN' : 'direct';
  const scenario = asymmetric?' (one player without TURN)':blocked?' (one player without direct probes)':'';
  const route = compare ? 'direct vs '+service+scenario : legacy?'direct (one legacy player)':service;
  console.log('PASS four isolated browsers, six '+route+' links, both channels, reconnect, private build gate');
} finally {
  await browser?.close();
  await worker?.dispose();
  await relay?.close();
  server.closeFamily();
  await rm(temp, {recursive:true, force:true});
}
