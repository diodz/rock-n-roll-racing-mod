import {DurableObject} from 'cloudflare:workers';
import {asset, fileHeaders, headers, gameRequestError, validGameSize, teamKey, maxTeamBytes} from '../family/assets.mjs';
import {FamilyCoordinator} from '../family/coordinator.mjs';

const refuse = status => new Response(null, {status, headers});
export default {
  async fetch(request, env) {
    const {pathname, origin, protocol, hostname} = new URL(request.url);
    if (protocol !== 'https:' && hostname !== '127.0.0.1') return refuse(403);
    const api = ['/family/challenge', '/family/login', '/family/rooms', '/family/ice'].includes(pathname);
    const entry = asset(pathname,env);
    if (entry?.game) {
      const failure = gameRequestError(request,env);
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
    const source = entry.private
      ? await env.FAMILY_BUILD.get(entry.file)
      : await env.ASSETS.fetch(new URL('/' + entry.file, origin));
    if (!source || source.status && source.status !== 200) return refuse(404);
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
      this.lobby = new FamilyCoordinator({env, registry, inviteOnly:true,
        readTeam:async () => {
          const source = await env.FAMILY_BUILD.get(teamKey);
          if (!source) return null;
          if (source.size > maxTeamBytes) {
            await source.body.cancel();
            throw Error('Invalid preset size.');
          }
          return source.arrayBuffer();
        },
        save:records => ctx.storage.put('devices', records)});
    });
  }

  async fetch(request) {
    const path = new URL(request.url).pathname;
    const lobby = this.lobby;
    lobby.tick();
    const session = lobby.session(request);
    if (asset(path)?.private) return refuse(lobby.authorized(session) ? 204 : 403);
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
