import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { recognizeRecordingScreens } from '../dist/screen-telemetry.js';

test('empty OCR sample sets do not start a helper or require a recording directory', async () => {
  assert.deepEqual(await recognizeRecordingScreens('directory-not-required', []), { rows: [], warnings: [] });
});

test('OCR sample cardinality and source timestamps are validated before filesystem access', async () => {
  for (const samples of [
    [{ frameIndex: -1, videoTimeMs: 0, path: 'frame.png' }],
    [{ frameIndex: 1.1, videoTimeMs: 0, path: 'frame.png' }],
    [{ frameIndex: 1, videoTimeMs: Number.NaN, path: 'frame.png' }],
    Array.from({ length: 1025 }, (_, index) => ({ frameIndex: index, videoTimeMs: index, path: 'frame.png' })),
  ]) {
    await assert.rejects(recognizeRecordingScreens('directory-not-required', samples), (error) => error.code === 'INVALID_OCR_SAMPLES');
  }
});

test('OCR only reads PNG paths inside the selected recording session', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'phone-ocr-path-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const outside = path.join(path.dirname(root), 'outside.png');
  for (const filename of ['../outside.png', outside, 'frame.jpg', 'session.txt', '.']) {
    await assert.rejects(recognizeRecordingScreens(root, [{ frameIndex: 0, videoTimeMs: 0, path: filename }]),
      (error) => error.code === 'INVALID_OCR_PATH');
  }
});

test('OCR rejects oversize original frames before launching the native helper', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'phone-ocr-size-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'large.png'), Buffer.alloc(32 * 1024 * 1024 + 1));
  await assert.rejects(recognizeRecordingScreens(root, [{ frameIndex: 0, videoTimeMs: 0, path: 'large.png' }]),
    (error) => error.code === 'INVALID_OCR_PNG');
});
