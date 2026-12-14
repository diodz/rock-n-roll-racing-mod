const utf8 = new TextEncoder();
const encode = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const decode = s => Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0));
export const secret = () => encode(crypto.getRandomValues(new Uint8Array(32)));
export const digest = async str => encode(await crypto.subtle.digest('SHA-256', utf8.encode(str)));

export async function verifyDevice({publicKey, signature}, challenge) {
  if (!/^[\w-]{87}$/.test(publicKey) || !/^[\w-]{86}$/.test(signature)) return;
  const raw = decode(publicKey);
  if (encode(raw) !== publicKey) return;
  const key = await crypto.subtle.importKey('raw', raw, {name:'ECDSA', namedCurve:'P-256'}, false, ['verify']);
  if (await crypto.subtle.verify({name:'ECDSA', hash:'SHA-256'}, key, decode(signature), utf8.encode(challenge))) {
    return (await digest(publicKey)).slice(0, 22);
  }
}

const list = value => (value || '').split(',').map(url => url.trim()).filter(Boolean);
export async function iceConfig(env, id, request = fetch) {
  const ttl = 3600;
  const stun = list(env.FAMILY_STUN_URLS);
  const iceServers = stun.length ? [{urls: stun}] : [];
  if (env.FAMILY_TURN_API_TOKEN && /^[\w-]+$/.test(env.FAMILY_TURN_KEY_ID || '')) {
    // https://developers.cloudflare.com/realtime/turn/generate-credentials/
    const url = 'https://rtc.live.cloudflare.com/v1/turn/keys/' +
      env.FAMILY_TURN_KEY_ID + '/credentials/generate-ice-servers';
    const response = await request(url, {
      // This Worker compatibility date supports manual redirects. Reject
      // every non-2xx response below without forwarding the bearer token.
      method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(6000),
      headers: {Authorization: 'Bearer ' + env.FAMILY_TURN_API_TOKEN, 'Content-Type': 'application/json'},
      body: JSON.stringify({ttl})
    });
    if (!response.ok) throw Error('TURN unavailable');
    const result = await response.json();
    for (const {urls, username, credential} of result.iceServers) {
      // Chromium blocks port 53. Only return the documented RTC fields.
      const allowed = [urls].flat().filter(url => /^(stun|turn|turns):/.test(url) && !/:53(?:\?|$)/.test(url));
      if (allowed.some(url => /^turns?:/.test(url)) && (!username || !credential)) throw Error('TURN unavailable');
      if (allowed.length) iceServers.push({urls: allowed, username, credential});
    }
    if (!iceServers.some(s => s.urls.some(url => /^turns?:/.test(url)))) throw Error('TURN unavailable');
  } else if (env.FAMILY_TURN_SECRET && env.FAMILY_TURN_URLS) {
    // coturn's time-limited REST credentials.
    const username = (Math.floor(Date.now()/1000) + ttl) + ':' + id;
    const key = await crypto.subtle.importKey('raw', utf8.encode(env.FAMILY_TURN_SECRET),
      {name:'HMAC', hash:'SHA-1'}, false, ['sign']);
    const signature = await crypto.subtle.sign('HMAC', key, utf8.encode(username));
    iceServers.push({urls: list(env.FAMILY_TURN_URLS), username,
      credential:btoa(String.fromCharCode(...new Uint8Array(signature)))});
  }
  return {iceServers, ttl};
}
