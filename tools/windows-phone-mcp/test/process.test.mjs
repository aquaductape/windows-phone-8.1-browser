import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import { runJsonProcess } from '../dist/process.js';

test('process stdin preserves literal JSON without passing data through a shell', async () => {
  const input = JSON.stringify({ text: "'; & echo injected #\n$env:SECRET $(whoami) `backtick` \"quoted\" \\ 😀" });
  const code = "let input='';process.stdin.setEncoding('utf8');process.stdin.on('data',x=>input+=x);process.stdin.on('end',()=>{process.stdout.write(input);process.stderr.write('separate diagnostic');});";
  const result = await runJsonProcess(process.execPath, ['-e', code], {
    input,
    timeoutMs: 5000,
  });
  assert.equal(result.exitCode, 0);
  assert.equal(result.stdout, input);
  assert.equal(result.stderr, 'separate diagnostic');
});

test('collects UTF-8 across output chunks and preserves nonzero exit status', async () => {
  const code = "const b=Buffer.from('🧪');process.stdout.write(b.subarray(0,2));setTimeout(()=>{process.stdout.write(b.subarray(2));process.exitCode=7;},5);";
  const result = await runJsonProcess(process.execPath, ['-e', code], { timeoutMs: 5000 });
  assert.equal(result.stdout, '🧪');
  assert.equal(result.exitCode, 7);
});

test('bounds a stalled bridge process', async () => {
  const started = performance.now();
  await assert.rejects(
    runJsonProcess(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 150 }),
    { code: 'BRIDGE_TIMEOUT' },
  );
  assert.ok(performance.now() - started < 5000, 'timeout must settle promptly');
});

test('bounds combined stdout and stderr before retaining unlimited output', async () => {
  const code = "process.stdout.write('a'.repeat(768));process.stderr.write('b'.repeat(768));setInterval(()=>{},1000);";
  await assert.rejects(
    runJsonProcess(process.execPath, ['-e', code], { timeoutMs: 5000, maxOutputBytes: 1024 }),
    { code: 'BRIDGE_OUTPUT_LIMIT' },
  );
});

test('reports an unavailable executable without waiting for timeout', async () => {
  await assert.rejects(
    runJsonProcess(resolve('test', '__nonexistent_emulator_bridge__'), [], { timeoutMs: 5000 }),
    { code: 'BRIDGE_START_FAILED' },
  );
});
