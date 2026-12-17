import {fileURLToPath} from 'node:url';

// All local Worker checks load the same module graph as the Family service.
// No files under the repository root are exposed as public assets here.
export function familyModules() {
  const root=new URL('../../',import.meta.url);
  const paths=[
    'server/cloudflare/family.mjs','server/family/assets.mjs','server/family/coordinator.mjs',
    'server/family/music.mjs','server/family/credentials.mjs','server/family/shared-settings.mjs',
    'web/family/engine-pins.js','web/family/rules.js','web/characters.js','web/motorsport.js','web/course-catalog.js','web/track-data.js'
  ];
  return {modulesRoot:fileURLToPath(root),
    modules:paths.map(path=>({type:'ESModule',path:fileURLToPath(new URL(path,root))}))};
}
