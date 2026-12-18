import {DurableObject} from 'cloudflare:workers';
import {asset, builds, fileHeaders, headers, downloadError, validGameSize, teamKey, maxTeamBytes, recoveryRoute,
  maxPortraitBytes, validPortrait} from '../family/assets.mjs';
import {musicAPI,musicPath} from '../family/music.mjs';
import {FamilyCoordinator} from '../family/coordinator.mjs';
import {readShared, saveShared, sharedKey, SharedError} from '../family/shared-settings.mjs';
import {flowBuild,flowLoader,nativeBuild,nativeLoader,firstBuild,firstLoader,
  previousBuild,previousLoader,awardsBuild,awardsLoader,skidBuild,skidLoader} from '../../web/family/engine-pins.js';
import {digest} from '../../web/family/rules.js';

const refuse = status => new Response(null, {status, headers});
const releases = {
  primary:[nativeBuild,nativeLoader], compat:[flowBuild,flowLoader],
  first:[firstBuild,firstLoader], previous:[previousBuild,previousLoader],
  awards:[awardsBuild,awardsLoader], skid:[skidBuild,skidLoader]
};
// Route all engines through the same live-session check. No client can
// supply a bucket key or choose a release by changing the request URL.
function resolveAsset(path,env) {
  if (env.FAMILY_ENGINE_SHA256 === nativeBuild) {
    const route = recoveryRoute(path);
    const entry = asset(route ? '/family/build/'+route[2] : path,env);
    if (entry?.private && builds.includes(entry.file)) {
      const [engine,loader] = releases[route?.[1] ?? 'primary'];
      return {...entry,engine,sha:entry.file === 'rnr.js' ? loader : engine};
    }
    return entry;
  }
  return asset(path,env);
}

export default {
  async fetch(request, env) {
    const {pathname, origin, protocol, hostname} = new URL(request.url);
    if (protocol !== 'https:' && hostname !== '127.0.0.1') return refuse(403);
    if (musicPath(pathname)) return env.FAMILY.get(env.FAMILY.idFromName('family-v1')).fetch(request);
    const api = ['/family/challenge', '/family/login', '/family/rooms', '/family/ice'].includes(pathname);
    const entry = resolveAsset(pathname,env);
    if (entry?.game || entry?.portrait) {
      const failure = downloadError(request,entry,env);
      if (failure) return refuse(failure);
    }
    if (!api && !entry) return refuse(404);
    if (api && request.headers.get('Origin') !== origin) return refuse(403);
    if (!api && !['GET','HEAD'].includes(request.method)) return refuse(405);
    if (api || entry.private) {
      const lobby = env.FAMILY.get(env.FAMILY.idFromName('family-v1'));
      const response = await lobby.fetch(request);
      if (api || response.status !== 204) return response;
    }
    // Pin both private artifacts to one Worker version so a deploy or rollback
    // switches the pair together. Existing unversioned installations still work.
    let key = entry.file;
    if (entry.private && builds.includes(key) && env.FAMILY_ENGINE_SHA256) {
      if (!/^[a-f0-9]{64}$/.test(env.FAMILY_ENGINE_SHA256)) return refuse(503);
      key = 'engines/' + (entry.engine ?? env.FAMILY_ENGINE_SHA256) + '/' + key;
    }
    const source = entry.private
      ? await env.FAMILY_BUILD.get(key)
      : await env.ASSETS.fetch(new URL('/' + entry.file, origin));
    if (entry.portrait) {
      if (!source) return refuse(204);
      if (source.size > maxPortraitBytes) {
        await source.body.cancel();
        return refuse(422);
      }
      const bytes = new Uint8Array(await source.arrayBuffer());
      if (!validPortrait(bytes)) return refuse(422);
      return new Response(bytes,{headers:fileHeaders(entry.file,origin)});
    }
    if (!source || source.status && source.status !== 200) return refuse(404);
    if (entry.sha) {
      // Verify the exact bytes returned, including for HEAD. Bound memory
      // before reading an unexpected object in the private bucket.
      if (source.size > 4 * 1024 * 1024) {
        await source.body.cancel();
        return refuse(502);
      }
      const bytes = await source.arrayBuffer();
      if (await digest(bytes) !== entry.sha) return refuse(502);
      return new Response(request.method === 'GET' ? bytes : null, {headers:fileHeaders(entry.file,origin)});
    }
    if (entry.game && !validGameSize(entry.file,source.size)) {
      await source.body.cancel();
      return refuse(502);
    }
    return new Response(request.method === 'GET' ? source.body : null, {headers:fileHeaders(entry.file, origin)});
  }
};

// Use ordinary WebSockets so in-memory challenge and room leases live together.
// A restart discards active invitations. Returning approved devices sign in again.
export class Family extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const registry = await ctx.storage.get('devices') || [];
      const readTeam = async () => {
        const source = await env.FAMILY_BUILD.get(teamKey);
        if (!source) return null;
        if (source.size > maxTeamBytes) {
          await source.body.cancel();
          throw new SharedError(422,'Invalid saved Family settings.');
        }
        return source.arrayBuffer();
      };
      // One Family object owns all approved writers. Existing R2 seed files
      // remain read-only, and publishing code never resets the saved preset.
      const store = {readTeam,
        readDocument:() => ctx.storage.get(sharedKey),
        writeDocument:text => ctx.storage.put(sharedKey,text)};
      this.lobby = new FamilyCoordinator({env, registry, inviteOnly:true, readTeam,
        sharedSettings:{read:() => readShared(store), save:(request,check) => saveShared(store,request,check)},
        save:records => ctx.storage.put('devices', records)});
      const key=id=>'music/'+id+'.mp3';
      this.music=musicAPI(this.lobby,{
        list:async()=>await ctx.storage.get('music')||[],
        save:list=>ctx.storage.put('music',list),
        put:(id,bytes)=>env.FAMILY_BUILD.put(key(id),bytes),
        remove:id=>env.FAMILY_BUILD.delete(key(id)),
        audio:async(id,range)=>(await env.FAMILY_BUILD.get(key(id),{range}))?.body
      });
    });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const lobby = this.lobby;
    lobby.tick();
    if (musicPath(path)) return this.music(request);
    const session = lobby.session(request);
    if (resolveAsset(path,this.env)?.private) return refuse(lobby.authorized(session) ? 204 : 403);
    if (path !== '/family/rooms') {
      return lobby.endpoint(request, request.headers.get('CF-Connecting-IP') || 'local');
    }
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket' ||
        request.headers.get('Sec-WebSocket-Protocol') !== 'rnr-family-v1' ||
        !session || session.socket) return refuse(403);
    const [client, socket] = Object.values(new WebSocketPair());
    socket.accept();
    lobby.attach(session, socket);
    if (!this.timer) this.timer = setInterval(() => {
      lobby.tick();
      if (!lobby.live.size && !lobby.rooms.size) {
        clearInterval(this.timer);
        this.timer = null;
      }
    }, 1000);
    socket.addEventListener('message', e => lobby.receive(session, e.data));
    socket.addEventListener('error', () => lobby.detach(session));
    socket.addEventListener('close', () => lobby.detach(session));
    return new Response(null, {status:101, webSocket:client, headers:{'Sec-WebSocket-Protocol':'rnr-family-v1'}});
  }
}
