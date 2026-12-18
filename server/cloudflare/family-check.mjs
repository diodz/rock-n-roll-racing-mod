// Isolated local Worker and R2. No remote API or account is used.
import {createRequire} from 'node:module';
import {familyModules} from './family-modules.mjs';
import {securitySuite} from '../family/suite.mjs';
import {libraryKey,teamKey} from '../family/assets.mjs';
import {digest, secret} from '../family/credentials.mjs';
import assert from 'node:assert/strict';

const {Miniflare, convertV4MiniflareOptions} = createRequire(import.meta.url)('miniflare');
const bootstrap = secret();
const engine = 'a'.repeat(64);
let issued = 0;
const worker = new Miniflare(convertV4MiniflareOptions({
  cf:false, ...familyModules(),
  compatibilityDate:'2026-10-01',
  durableObjects:{FAMILY:{className:'Family',useSQLite:true}},
  bindings:{FAMILY_ADMIN_HASH:await digest(bootstrap), FAMILY_TURN_KEY_ID:'test-key', FAMILY_TURN_API_TOKEN:'test-token',
    FAMILY_AUTO_GAME:'library', FAMILY_ENGINE_SHA256:engine},
  // Exercise the Worker runtime's fetch options without contacting Cloudflare.
  outboundService:async request => {
    assert.equal(request.url,'https://rtc.live.cloudflare.com/v1/turn/keys/test-key/credentials/generate-ice-servers');
    assert.equal(request.method,'POST');
    assert.equal(request.headers.get('Authorization'),'Bearer test-token');
    assert.deepEqual(await request.json(),{ttl:3600});
    issued++;
    return Response.json({iceServers:[{urls:['turn:relay.invalid:3478'],username:'test',credential:'temporary'}]});
  },
  serviceBindings:{ASSETS:request => new Response(new URL(request.url).pathname)},
  r2Buckets:['FAMILY_BUILD']
}));
const url = 'https://family.example';
const sockets = [];
const request = (path, options) => worker.dispatchFetch(url + path, options);
try {
  const bucket = await worker.getR2Bucket('FAMILY_BUILD');
  // A legacy object must never be served, even when the library is missing.
  await bucket.put('game/usa-v1.sfc',new Uint8Array(1048576));
  await bucket.put('rnr.wasm','old');
  await bucket.put('engines/'+engine+'/rnr.wasm','toy');
  assert.equal((await request('/engines/'+engine+'/rnr.wasm')).status,404);
  const connect = async cookie => {
    const response = await request('/family/rooms', {headers:{Cookie:cookie, Origin:url,
      Upgrade:'websocket', 'Sec-WebSocket-Protocol':'rnr-family-v1'}});
    assert.equal(response.status,101);
    response.webSocket.accept();
    return response.webSocket;
  };
  assert.equal(await (await request('/')).text(),'/family/index.html');
  await securitySuite({url, request, connect, bootstrap, sockets, inviteOnly:true, expectTurn:true,
    putGame:bytes => bucket.put(libraryKey,bytes),putTeam:bytes => bucket.put(teamKey,bytes),
    putPortrait:(key,bytes) => bucket.put(key,bytes)});
  assert.equal(issued,1);
  console.log('PASS isolated Worker, Durable Object, private R2 engine and game access, family security checks');
} finally {
  for (const ws of sockets) if (ws.readyState === 1) ws.close(1000);
  await worker.dispose();
}
