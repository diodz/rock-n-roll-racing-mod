import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { startTunnel } from './tunnel.mjs';

function fakeHelper(t, onStart) {
  const original = process.env.RNR_CLOUDFLARED;
  process.env.RNR_CLOUDFLARED = process.execPath;
  t.after(() => {
    if (original === undefined) delete process.env.RNR_CLOUDFLARED;
    else process.env.RNR_CLOUDFLARED = original;
  });
  const child = Object.assign(new EventEmitter(), {
    stderr: new PassThrough(), pid: 1234, signals: [],
    kill(signal) {
      this.signals.push(signal);
      queueMicrotask(() => this.emit('close'));
      return true;
    },
  });
  t.mock.method(childProcess, 'spawn', (exe, args, opts) => {
    Object.assign(child, { exe, args, opts });
    queueMicrotask(() => onStart(child));
    return child;
  });
  return child;
}

test('isolates settings, waits for the guest URL and registration, and stops once', async t => {
  const child = fakeHelper(t, ({ stderr }) => {
    stderr.write('https://bad.trycloudflare.com.example.org\nhttps://blue-');
    stderr.write('cars.trycloudflare.com |\nRegistered tunnel ');
    stderr.write('connection\n');
  });
  const tunnel = await startTunnel(8123);
  assert.equal(tunnel.origin, 'https://blue-cars.trycloudflare.com');
  assert.equal(child.exe, process.execPath);
  assert.equal(child.opts.windowsHide, true);
  assert.equal(child.opts.env.USERPROFILE, child.opts.cwd);
  assert.equal(child.opts.env.RNR_CLOUDFLARED, undefined);
  assert.equal(child.args.at(-1), 'http://127.0.0.1:8123');
  assert.ok(child.args.includes('--no-autoupdate'));
  assert.equal(readFileSync(child.args[child.args.indexOf('--config') + 1], 'utf8').trim(), '{}');
  await Promise.all([tunnel.stop(), tunnel.stop(), tunnel.closed]);
  assert.deepEqual(child.signals, ['SIGTERM']);
  assert.equal(existsSync(child.opts.cwd), false);
});

test('startup failure stops the helper and hides diagnostics', async t => {
  const child = fakeHelper(t, proc => {
    proc.stderr.write('https://blue-cars.trycloudflare.com |\n');
    proc.emit('error', new Error('sensitive details'));
  });
  await assert.rejects(startTunnel(8123), /^Error: Could not start cloudflared\. Check the executable path and permissions\.$/);
  assert.deepEqual(child.signals, ['SIGTERM']);
  assert.equal(existsSync(child.opts.cwd), false);
});

test('premature exit fails safely without an assigned URL', async t => {
  const child = fakeHelper(t, proc => {
    proc.stderr.write('Registered tunnel connection\n');
    proc.emit('close');
  });
  await assert.rejects(startTunnel(8123), /exited before/);
  assert.deepEqual(child.signals, []);
  assert.equal(existsSync(child.opts.cwd), false);
});
