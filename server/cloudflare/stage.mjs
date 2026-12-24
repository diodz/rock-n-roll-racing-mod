import { copyFile, mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

// Deliberately name each browser artifact so saves, ROMs and local files can
// never be picked up by recursive directory copies or new generated files.
const files = [
  'index.html', 'style.css', 'app.js', 'engine.js', 'library.js', 'audio.js', 'input.js', 'lifecycle.js', 'display.js','net/rooms.js',
  'net/relay.js', 'net/stream.js', 'players.js', 'race-views.js',
  'career.js', 'characters.js', 'pit.js', 'showroom.js', 'new-game.js',
  'course-catalog.js', 'courses.js', 'courses.css',
  'track-data.js', 'track-editor.js', 'track-editor.css', 'track-board.js', 'track-board.css',
  'bodywork.js', 'fan-models.js', 'road-models.js', 'fleet-models.js',
  'world-fx.js', 'world-fx.css', 'motorsport.js', 'minigun.js', 'dynamite.js', 'hook.js', 'coachwork.js', 'standings.js', 'family/fleet-editor.js',
  'family/editor.js', 'family/editor.css', 'family/editor-model.js', 'family/editor-art.js', 'family/editor-presets.js',
  'family/rules.js', 'creator.js', 'creator.css', 'local-editor.css',
  'graphics-pack.js','hd-hud.js','hd-labels.js','remaster.js','portraits.js','decal-art.js','race-light.js',
  'garage-art.js','menu-art.js','race-effects.js','prize-wheel.js',
  'crash-art.js','surface-art.js','landmark-art.js','track-materials.js',
  'build/THIRD-PARTY-NOTICES.txt',
  'build/SDL-LICENSE.txt', 'build/SNES9X-LICENSE.txt',
  'assets/BARLOW-CONDENSED-LICENSE.txt', 'assets/BARLOW-LICENSE.txt',
  'assets/bold.woff2', 'assets/regular.woff2', 'assets/title.woff2',
  'assets/canyon.png',
];
const web = new URL('../../web/', import.meta.url);
const dest = new URL('./.public/', import.meta.url);
const stage = await mkdtemp(fileURLToPath(new URL('./.public-', import.meta.url)));
try {
  for (const file of files) {
    const rel = file.split('/');
    if (rel.length > 1) await mkdir(stage + '/' + rel[0], { recursive: true });
    await copyFile(new URL(file, web), stage + '/' + file);
  }
  await writeFile(stage + '/_headers', [
    '/*',
    '  Cross-Origin-Opener-Policy: same-origin',
    '  Cross-Origin-Embedder-Policy: require-corp',
    '  Cross-Origin-Resource-Policy: same-origin',
    '  X-Content-Type-Options: nosniff',
    '  Referrer-Policy: no-referrer',
    '  X-Frame-Options: DENY',
    '',
  ].join('\n'));
  await rm(dest, { recursive: true, force: true });
  await rename(stage, fileURLToPath(dest).slice(0, -1));
  console.log('Staged ' + files.length + ' browser files in server/cloudflare/.public');
} catch (error) {
  await rm(stage, { recursive: true, force: true });
  throw error;
}
