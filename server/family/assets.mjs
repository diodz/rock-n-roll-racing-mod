import {maxDrivers} from '../../web/characters.js';

// Keep both servers on exactly the same allowlist. Never walk the web tree.
export const shell = [
  'creator.js', 'creator.css', 'characters.js', 'courses.js', 'course-catalog.js', 'courses.css',
  'track-data.js', 'track-editor.js', 'track-editor.css', 'track-board.js', 'track-board.css',
  'bodywork.js', 'fan-models.js', 'road-models.js', 'fleet-models.js',
  'world-fx.js', 'world-fx.css', 'motorsport.js', 'minigun.js', 'dynamite.js', 'hook.js', 'coachwork.js', 'standings.js', 'family/fleet-editor.js',
  'family/index.html', 'family/style.css', 'family/app.js', 'family/storage.js', 'family/engine-pins.js',
  'family/editor.js', 'family/editor.css', 'family/editor-model.js', 'family/editor-art.js', 'family/editor-presets.js',
  'family/soundtrack.js', 'family/music-player.js', 'family/song-worker.js', 'family/rules.js', 'family/worker.js', 'family/session.js', 'family/timeline.js',
  'family/benchmark.js', 'family/game.js', 'family/net.js', 'family/routes.js', 'family/diagnostics.js',
  'family/race-report.js', 'family/compare-network.js', 'family/checkpoint.js',
  'audio.js', 'engine.js', 'library.js', 'input.js', 'lifecycle.js', 'display.js', 'career.js',
  'new-game.js', 'pit.js', 'race-views.js', 'showroom.js',
  'graphics-pack.js', 'hd-hud.js', 'hd-labels.js', 'remaster.js', 'portraits.js', 'decal-art.js',
  'garage-art.js', 'menu-art.js', 'race-effects.js', 'prize-wheel.js',
  'race-light.js', 'crash-art.js', 'surface-art.js', 'landmark-art.js', 'track-materials.js', 'vehicle-detail.js',
  'assets/regular.woff2', 'assets/bold.woff2', 'assets/title.woff2', 'assets/canyon.png',
  'assets/BARLOW-CONDENSED-LICENSE.txt', 'assets/BARLOW-LICENSE.txt',
  'build/THIRD-PARTY-NOTICES.txt', 'build/SDL-LICENSE.txt', 'build/SNES9X-LICENSE.txt'
];
export const builds = ['rnr.js', 'rnr.wasm'];
// Admit only the historical pairs served by both local and hosted releases.
export const recoveryRoute = path => /^\/family\/build\/(compat|first|previous|awards|skid)\/(rnr\.(?:js|wasm))$/.exec(path);
export const libraryKey = 'game/usa-v1.rnrlib';
export const librarySize = 980722;
export const teamKey = 'presets/family-team-v1.json';
export const maxTeamBytes = 192 * 1024;
export const maxPortraitBytes = 512 * 1024;
// The digest identifies the small in-game portrait. Never take a filename,
// extension or R2 key from the device.
export function portraitKey(id) {
  if (typeof id === 'string' && /^[0-9a-f]{64}$/.test(id)) return 'portraits/'+id+'.png';
}
export function validPortrait(bytes) {
  if (bytes.byteLength < 58 || bytes.byteLength > maxPortraitBytes) return false;
  const png = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // Verify the container and dimensions before the browser decodes the
  // pixels. Do not accept additional frames or data past the final chunk.
  if (png.getUint32(0)!==0x89504e47 || png.getUint32(4)!==0x0d0a1a0a ||
      png.getUint32(8)!==13 || png.getUint32(12)!==0x49484452 ||
      png.getUint32(16)!==384 || png.getUint32(20)!==384) return false;
  let image = false;
  for (let i=33; i+12<=bytes.byteLength;) {
    const length=png.getUint32(i), type=png.getUint32(i+4);
    i += 12+length;
    if (type===0x49484452 || type===0x6163544c) return false; // second IHDR or APNG acTL
    if (type===0x49444154 && length) image=true; // IDAT
    if (type===0x49454e44) return image && !length && i===bytes.byteLength; // IEND
  }
  return false;
}
export function sourceFile(file) {
  return file.startsWith('build/') ? 'game/' + file.slice(6) : 'web/' + file;
}
const types = {js: 'text/javascript', wasm: 'application/wasm', html: 'text/html', css: 'text/css',
  png: 'image/png', woff2: 'font/woff2', txt: 'text/plain',
  rnrlib: 'application/octet-stream'};
export const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; " +
    "base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};
export function asset(path,env={}) {
  if (path === '/') path = '/family/index.html';
  if (path === '/family/game' && autoGame(env)) return {private:true, game:true,file:libraryKey};
  if (path.startsWith('/family/portraits/')) {
    const file=portraitKey(path.slice('/family/portraits/'.length));
    if (file) return {private:true, portrait:true, file};
  }
  if (path.startsWith('/family/build/')) {
    const file = path.slice('/family/build/'.length);
    if (builds.includes(file)) return {private: true, file};
  }
  if (shell.includes(path.slice(1))) return {private: false, file: path.slice(1)};
}
// The game and optional portrait downloads share the live session check
// used for the engine. The game also requires explicit server configuration.
export const autoGame=env=>env.FAMILY_AUTO_GAME==='library';
export const validGameSize=(file,size)=>file===libraryKey && size===librarySize;
export function downloadError(request,entry,env) {
  if (entry.game && !autoGame(env)) return 404;
  if (request.method !== 'GET') return 405;
  const url = new URL(request.url);
  if (url.search || url.href.endsWith('?')) return 400;
  const site = request.headers.get('Sec-Fetch-Site'), origin = request.headers.get('Origin');
  if ((site && site !== 'same-origin') || (origin && origin !== url.origin)) return 403;
}
export function validTeam(bytes) {
  if (!bytes.byteLength || bytes.byteLength > maxTeamBytes) return false;
  try {
    // Check the export envelope here. The editor validates all gameplay and media fields.
    const file = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
    return file?.version === 1 && file.values !== null && typeof file.values === 'object' &&
      !Array.isArray(file.values) && Array.isArray(file.drivers) &&
      file.drivers.length >= 1 && file.drivers.length <= maxDrivers &&
      file.drivers.every(driver => typeof driver?.name === 'string' && driver.name.length > 0) &&
      Object.keys(file).every(key => ['version','values','drivers','hiddenDrivers','race'].includes(key));
  } catch {
    return false;
  }
}
export function fileHeaders(file, origin) {
  // Older WebKit versions need the websocket origin named explicitly.
  const connect = origin.replace(/^http/, 'ws');
  return {...headers, 'Content-Type': types[file.split('.').at(-1)],
    'Content-Security-Policy': headers['Content-Security-Policy'] + "; connect-src 'self' " + connect};
}
