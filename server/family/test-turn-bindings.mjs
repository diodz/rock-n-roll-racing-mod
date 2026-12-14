// Test-only. Read just the two TURN bindings. Never echo the input or pass
// account credentials into a browser, an argument or a test fixture file.
import {readFileSync} from 'node:fs';

export function liveTurnBindings() {
  if (!process.argv.includes('--cloudflare-turn')) return {};
  if (process.argv.includes('--relay') || process.stdin.isTTY)
    throw Error('Pipe TURN bindings to --cloudflare-turn and omit --relay.');
  try {
    const {FAMILY_TURN_KEY_ID:id, FAMILY_TURN_API_TOKEN:token} = JSON.parse(readFileSync(0,'utf8'));
    if (typeof id !== 'string' || !/^[\w-]+$/.test(id) || typeof token !== 'string' || !token) throw Error();
    return {FAMILY_TURN_KEY_ID:id, FAMILY_TURN_API_TOKEN:token};
  } catch { throw Error('Expected TURN bindings on stdin.'); }
}
