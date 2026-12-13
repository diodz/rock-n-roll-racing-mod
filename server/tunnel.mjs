import childProcess from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';

const quickOrigin = /https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com(?=[\s"|])/i;

// Keep the helper independent of any named tunnels, API tokens, proxies or
// account settings present in the user's working directory or environment.
function isolatedEnvironment(dir) {
  const env = {
    HOME: dir, USERPROFILE: dir, APPDATA: dir, LOCALAPPDATA: dir,
    XDG_CONFIG_HOME: dir, TMPDIR: dir, TMP: dir, TEMP: dir,
  };
  for (const name of ['SystemRoot', 'WINDIR', 'SystemDrive']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  return env;
}

export async function startTunnel(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('Expected a loopback guest port between 1 and 65535.');
  const executable = process.env.RNR_CLOUDFLARED || (process.env.LOCALAPPDATA &&
    join(process.env.LOCALAPPDATA, 'RockNRollRacingMod', 'tools', 'cloudflared.exe'));
  if (!executable || !isAbsolute(executable))
    throw new Error('Set RNR_CLOUDFLARED to the absolute path of the cloudflared executable.');

  let dir, child;
  const cleanup = async () => {
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  };
  try {
    dir = await mkdtemp(join(tmpdir(), 'rnr-tunnel-'));
    const config = join(dir, 'config.yml');
    await writeFile(config, '{}\n', { flag: 'wx', mode: 0o600 });
    child = childProcess.spawn(executable, [
      'tunnel', '--config', config, '--no-autoupdate',
      '--metrics', '127.0.0.1:0', '--url', 'http://127.0.0.1:' + port,
    ], {
      cwd: dir, env: isolatedEnvironment(dir), windowsHide: true,
      shell: false, stdio: ['ignore', 'ignore', 'pipe'],
    });
  } catch {
    await cleanup();
    throw new Error('Unable to prepare the temporary Cloudflare tunnel.');
  }

  let stopping = false, exited = false, killTimer, startupTimer;
  const terminate = () => {
    if (!exited && child.pid) child.kill('SIGTERM');
  };
  process.once('exit', terminate);
  const closed = new Promise(resolve => {
    child.once('close', async () => {
      exited = true;
      process.off('exit', terminate);
      clearTimeout(killTimer);
      clearTimeout(startupTimer);
      await cleanup();
      resolve();
    });
  });
  const stop = () => {
    if (!stopping && !exited) {
      stopping = true;
      terminate();
      killTimer = setTimeout(() => {
        if (!exited && child.pid) child.kill('SIGKILL');
      }, 5000);
      killTimer.unref();
    }
    return closed;
  };

  return new Promise((resolve, reject) => {
    let origin, registered = false, settled = false, tail = '';
    function fail(message) {
      if (settled) return;
      settled = true;
      clearTimeout(startupTimer);
      stop().then(() => reject(new Error(message)));
    }
    child.on('error', () => fail('Could not start cloudflared. Check the executable path and permissions.'));
    child.stderr.on('error', () => fail('Could not read cloudflared startup progress.'));
    closed.then(() => fail('Cloudflare exited before the guest connection was ready. Check your network and try again.'));
    startupTimer = setTimeout(() => fail('Cloudflare did not connect within 55 seconds.'), 55_000);
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => {
      // Keep draining stderr after startup, without disclosing its contents.
      if (settled || exited) return;
      const buffer = tail + chunk;
      origin ??= quickOrigin.exec(buffer)?.[0].toLowerCase();
      registered ||= buffer.includes('Registered tunnel connection');
      tail = buffer.slice(-256);
      if (!origin || !registered) return;
      settled = true;
      clearTimeout(startupTimer);
      resolve({ origin, stop, closed });
    });
  });
}
