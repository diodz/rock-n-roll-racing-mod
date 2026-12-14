// Keep both servers on exactly the same allowlist. Never walk the web tree.
export const shell = [
  'family/index.html', 'family/style.css', 'family/app.js', 'family/storage.js',
  'family/editor.js', 'family/editor.css', 'family/editor-model.js', 'family/editor-art.js', 'family/editor-presets.js',
  'family/rules.js', 'family/worker.js', 'family/session.js', 'family/timeline.js',
  'family/benchmark.js', 'family/game.js', 'family/net.js', 'family/diagnostics.js', 'family/checkpoint.js',
  'audio.js', 'engine.js', 'input.js', 'display.js', 'career.js', 'count-menu.js',
  'new-game.js', 'pit.js', 'race-views.js', 'race-hud.js', 'showroom.js',
  'graphics-pack.js', 'hd-hud.js', 'hd-labels.js', 'remaster.js', 'decal-art.js',
  'race-light.js', 'crash-art.js', 'surface-art.js', 'vehicle-detail.js',
  'assets/regular.woff2', 'assets/bold.woff2', 'assets/title.woff2', 'assets/canyon.png',
  'assets/BARLOW-CONDENSED-LICENSE.txt', 'assets/BARLOW-LICENSE.txt',
  'build/THIRD-PARTY-NOTICES.txt', 'build/SDL-LICENSE.txt', 'build/SNES9X-LICENSE.txt'
];
export const builds = ['rnr.js', 'rnr.wasm'];
export function sourceFile(file) {
  return file.startsWith('build/') ? 'game/' + file.slice(6) : 'web/' + file;
}
const types = {js: 'text/javascript', wasm: 'application/wasm', html: 'text/html', css: 'text/css',
  png: 'image/png', woff2: 'font/woff2', txt: 'text/plain'};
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
export function asset(path) {
  if (path === '/') path = '/family/index.html';
  if (path.startsWith('/family/build/')) {
    const file = path.slice('/family/build/'.length);
    if (builds.includes(file)) return {private: true, file};
  }
  if (shell.includes(path.slice(1))) return {private: false, file: path.slice(1)};
}
export function fileHeaders(file, origin) {
  // Older WebKit versions need the websocket origin named explicitly.
  const connect = origin.replace(/^http/, 'ws');
  return {...headers, 'Content-Type': types[file.split('.').at(-1)],
    'Content-Security-Policy': headers['Content-Security-Policy'] + "; connect-src 'self' " + connect};
}
