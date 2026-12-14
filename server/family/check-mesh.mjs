// Isolated profiles and a toy private build. Only --cloudflare-turn uses
// external ICE servers. Pass the two Worker TURN bindings as JSON via stdin.
import {createRequire} from 'node:module';
import {liveTurnBindings} from './test-turn-bindings.mjs';
import {once} from 'node:events';
import {copyFile, mkdir, mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {makeFamilyServer} from './server.mjs';
import {digest} from './credentials.mjs';

const {chromium} = createRequire(import.meta.url)('playwright');
const env = liveTurnBindings();
const cloud = !!env.FAMILY_TURN_KEY_ID;
const forceRelay = cloud || process.argv.includes('--relay');
const temp = await mkdtemp(join(tmpdir(), 'family-mesh-'));
const webDir = join(temp,'public'), buildDir = join(temp,'private');
await mkdir(join(webDir,'family'), {recursive:true});
await mkdir(buildDir);
await writeFile(join(webDir,'family','index.html'), '<!doctype html><title>Room</title><link rel="icon" href="data:,">');
await copyFile(new URL('../../web/family/net.js',import.meta.url), join(webDir,'family','net.js'));
await writeFile(join(buildDir,'rnr.wasm'), 'toy');
const server = await makeFamilyServer({webDir, buildDir, stateDir:temp, env});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
let url = 'http://127.0.0.1:' + server.address().port;
let browser, worker, relay;
try {
  if(process.argv.includes('--relay'))relay=await (await import('./test-relay.mjs')).localRelay();
  if (process.argv.includes('--worker')) {
    const assets = url;
    const {Miniflare, convertV4MiniflareOptions} = createRequire(import.meta.url)('miniflare');
    worker = new Miniflare(convertV4MiniflareOptions({
      cf:false, host:'127.0.0.1', modulesRoot:fileURLToPath(new URL('..', import.meta.url)),
      modules:['../cloudflare/family.mjs','assets.mjs','coordinator.mjs','credentials.mjs']
        .map(path => ({type:'ESModule',path:fileURLToPath(new URL(path,import.meta.url))})),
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
  async function joinPage(link, name) {
    const page = await browser.newPage();
    page.setDefaultTimeout(cloud ? 35_000 : 15_000);
    page.on('pageerror', e => errors.push(e.message));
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
    }, {name,iceServers:relay?.iceServers});
    assert.equal(page.url(), entry);
    return page;
  }
  const access = page => page.evaluate(async () => (await fetch('/family/build/rnr.wasm')).status);
  const entry = url + (forceRelay ? '/?relay=1' : '/');
  const host = await joinPage(entry + '#admin=' + server.adminToken, 'Host');
  assert.equal(await access(host), 200);
  await host.evaluate(() => net.create({mask:1, seats:4, rules:{randomSeed:7}}));
  const links = await host.evaluate(() => Promise.all([2,4,8].map(mask => net.invite(mask))));
  const guests = await Promise.all(links.map((link,index) => joinPage(link.url, 'Player ' + (index+2))));
  assert.equal(await access(guests[0]), 403);
  await Promise.all(guests.map(page => page.evaluate(() => net.claim())));
  const players = [host, ...guests];
  const linked = () => Promise.all(players.map(page => page.waitForFunction(() =>
    net.peers.size === 3 && [...net.peers.values()].every(peer => peer.connected))));
  try { await linked(); } catch (e) {
    for (const page of players) console.error(await page.evaluate(() =>
      events.filter(e => e.type === 'error' || e.type === 'peer')));
    throw e;
  }
  assert.equal(await access(guests[0]), 200);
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
    assert.ok(stats.every(p => p.route === (forceRelay?'relay':'direct')));
  }
  // Break one peer connection while the lobby and the other five stay up.
  const first = await guests[0].evaluate(() => net.device.id);
  await host.evaluate(id => net.peers.get(id).control.close(), first);
  await host.waitForFunction(id => net.generation(id) === 1, first);
  await linked();
  assert.equal(await host.evaluate(() => Object.keys(net.room.links).length), 1);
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
  await host.evaluate(() => net.leave());
  await Promise.all(guests.map(page => page.waitForFunction(() => net.room === null)));
  assert.equal(await access(guests[0]), 403);
  const problems = (await Promise.all(players.map(page =>
    page.evaluate(() => events.filter(e => e.type === 'error'))))).flat();
  assert.deepEqual([...errors,...problems], []);
  const route = cloud ? 'Cloudflare TURN' : relay ? 'local TURN' : 'direct';
  console.log('PASS four isolated browsers, six '+route+' links, both channels, reconnect, private build gate');
} finally {
  await browser?.close();
  await worker?.dispose();
  await relay?.close();
  server.closeFamily();
  await rm(temp, {recursive:true, force:true});
}
