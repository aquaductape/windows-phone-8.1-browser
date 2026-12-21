import assert from 'node:assert/strict';
import test from 'node:test';
import { NativeEmulatorBridge } from '../dist/bridge.js';

test('serializes concurrent emulator operations and builds the helper once', async () => {
  const events = [];
  let builds = 0;
  let active = 0;
  let maximumActive = 0;
  const bridge = new NativeEmulatorBridge({
    ensureBuilt: async () => { builds += 1; return 'test-helper'; },
    run: async (executable, request) => {
      assert.equal(executable, 'test-helper');
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      events.push(`start:${request.action}`);
      await new Promise((resolve) => setTimeout(resolve, 10));
      events.push(`end:${request.action}`);
      active -= 1;
      return { action: request.action };
    },
  });
  const results = await Promise.all([bridge.request('status'), bridge.request('discover')]);
  await bridge.waitForIdle();
  assert.equal(builds, 1);
  assert.equal(maximumActive, 1);
  assert.deepEqual(events, ['start:status', 'end:status', 'start:discover', 'end:discover']);
  assert.deepEqual(results, [{ action: 'status' }, { action: 'discover' }]);
});

test('a rejected operation does not block the next queued request', async () => {
  let requests = 0;
  const bridge = new NativeEmulatorBridge({
    ensureBuilt: async () => 'test-helper',
    run: async () => {
      requests += 1;
      if (requests === 1) throw new Error('expected test failure');
      return { recovered: true };
    },
  });
  const results = await Promise.allSettled([bridge.request('status'), bridge.request('status')]);
  assert.equal(results[0].status, 'rejected');
  assert.equal(results[1].status, 'fulfilled');
  assert.deepEqual(results[1].value, { recovered: true });
  await bridge.waitForIdle();
});

test('retries a failed helper build after the underlying problem is repaired', async () => {
  let builds = 0;
  const bridge = new NativeEmulatorBridge({
    ensureBuilt: async () => {
      builds += 1;
      if (builds === 1) throw new Error('compiler temporarily unavailable');
      return 'test-helper';
    },
    run: async () => ({ ok: true }),
  });
  await assert.rejects(bridge.request('discover'), /compiler temporarily unavailable/);
  assert.deepEqual(await bridge.request('discover'), { ok: true });
  assert.equal(builds, 2);
});

test('only explicit network management receives the restoration timeout budget', async () => {
  const calls = [];
  const bridge = new NativeEmulatorBridge({
    ensureBuilt: async () => 'test-helper',
    run: async (_executable, request, timeoutMs) => {
      calls.push({ request, timeoutMs });
      return {};
    },
  });
  await bridge.request('toolsOpen', { manageTailscale: false, timeoutMs: 30000 });
  await bridge.request('toolsOpen', { manageTailscale: true, timeoutMs: 30000 });
  await bridge.request('status', { manageTailscale: true });
  assert.equal(calls[0].timeoutMs, 60000);
  assert.equal(calls[1].timeoutMs, 120000);
  assert.equal(calls[2].timeoutMs, 60000);
});

test('keeps the selected action and trusted SDK configuration out of caller overrides', async () => {
  let received;
  const args = { action: 'close', sdkDirectory: 'untrusted', text: "'; Stop-Service Tailscale" };
  const bridge = new NativeEmulatorBridge({
    sdkDirectory: 'trusted-sdk-directory',
    vmName: 'Configured Phone',
    ensureBuilt: async () => 'test-helper',
    run: async (_executable, request) => { received = request; return {}; },
  });
  await bridge.request('text', args);
  assert.equal(received.action, 'text');
  assert.equal(received.sdkDirectory, 'trusted-sdk-directory');
  assert.equal(received.vmName, 'Configured Phone');
  assert.equal(received.text, args.text);
  assert.deepEqual(args, { action: 'close', sdkDirectory: 'untrusted', text: "'; Stop-Service Tailscale" });
});
