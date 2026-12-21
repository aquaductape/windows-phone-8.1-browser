import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { NativeClockObserver } from '../dist/wgc-clock.js';

test('an observer exiting before readiness remains safely rejectable after an asynchronous setup step', { timeout: 10_000 }, async () => {
  // The Node executable rejects the observer-only --hwnd option and exits.
  // No native observer, emulator, or display capture is started by this test.
  const observer = new NativeClockObserver(process.execPath, '1', 100, { packet() {}, stderr() {}, fault() {} });
  const watchdog = setTimeout(() => observer.kill(), 5000);
  try {
    const exit = await observer.exited;
    assert.notEqual(exit.code, 0);
    await new Promise((resolve) => setTimeout(resolve, 25));
    await assert.rejects(observer.ready, (error) => error.code === 'WGC_CLOCK_NOT_READY');
  } finally {
    clearTimeout(watchdog);
    observer.kill();
  }
});

test('MCP CLI stdin EOF shuts down without requiring a transport force-kill', { timeout: 10_000 }, async () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('../dist/index.js', import.meta.url))], {
    windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'],
  });
  const stderr = [];
  child.stderr.on('data', (data) => stderr.push(data.toString()));
  child.stdout.resume();
  const watchdog = setTimeout(() => child.kill(), 5000);
  try {
    const exited = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code, signal) => resolve({ code, signal }));
    });
    child.stdin.end();
    const result = await exited;
    assert.deepEqual(result, { code: 0, signal: null }, stderr.join(''));
  } finally {
    clearTimeout(watchdog);
    child.kill();
  }
});
