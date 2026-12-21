import assert from 'node:assert/strict';
import test from 'node:test';
import { selectNavigationFrameIndices } from '../dist/recording-analysis.js';

const origin = 1234567890000000n;
const qpc = ms => String(origin + BigInt(Math.round(ms * 10000)));
const manifest = {
  recordingId: 'a'.repeat(32), label: 'native swipe', mode: 'scripted', artifacts: {},
  inputClock: { qpcFrequency: '10000000' },
  sourceClockAlignment: { method: 'exact_unique_wgc_timestamp_match', absoluteFirstFrameWgc100ns: String(origin) },
  capture: { width: 480, height: 800 },
};
const frames = Array.from({ length: 1001 }, (_, index) => ({ frameIndex: index, videoTimeMs: index * 10, pixelSha256: 'a'.repeat(64) }));
const swipe = [
  { event: 'action_begin', actionId: 'swipe', action: 'touchPath', actualQpcTicks: qpc(500) },
  { event: 'gesture_dispatch', actionId: 'swipe', inputKind: 'touch', phase: 'down', x: 420, y: 450, ok: true, dispatchBeforeQpcTicks: qpc(500), dispatchAfterQpcTicks: qpc(500.1) },
  { event: 'gesture_dispatch', actionId: 'swipe', inputKind: 'touch', phase: 'move', x: 60, y: 450, ok: true, dispatchBeforeQpcTicks: qpc(900), dispatchAfterQpcTicks: qpc(900.1) },
  { event: 'gesture_dispatch', actionId: 'swipe', inputKind: 'touch', phase: 'up', x: 60, y: 450, ok: true, dispatchBeforeQpcTicks: qpc(900), dispatchAfterQpcTicks: qpc(900.1) },
  { event: 'action_end', actionId: 'swipe', ok: true, actualQpcTicks: qpc(900.1) },
];

test('navigation OCR selection preserves original input checkpoints before, at, and after a swipe', () => {
  const selected = selectNavigationFrameIndices(frames, manifest, swipe);
  for (const expected of [0, 45, 50, 91, 165, 191, 1000]) assert.ok(selected.includes(expected), `missing original reference frame ${expected}`);
  assert.deepEqual(selected, [...new Set(selected)].sort((a, b) => a - b));
  assert.ok(selected.every(index => frames.some(frame => frame.frameIndex === index)));
});

test('navigation checkpoint selection stays bounded and retains the first and last source frames', () => {
  for (const limit of [2, 12, 24]) {
    const selected = selectNavigationFrameIndices(frames, manifest, swipe, limit);
    assert.ok(selected.length <= limit);
    assert.equal(selected[0], 0);
    assert.equal(selected.at(-1), 1000);
    assert.equal(new Set(selected).size, selected.length);
  }
});

test('quiet intervals still get periodic native checkpoints and preserve non-contiguous source frame indices', () => {
  const indexed = Array.from({ length: 31 }, (_, index) => ({ frameIndex: index * 3 + 7, videoTimeMs: index * 100 }));
  const selected = selectNavigationFrameIndices(indexed, manifest, []);
  assert.deepEqual(selected, [7, 37, 67, 97]);
  assert.deepEqual(selectNavigationFrameIndices([], manifest, []), []);
});

test('checkpoint limit validation prevents zero, fractional, and unbounded export requests', () => {
  for (const limit of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 961]) {
    assert.throws(() => selectNavigationFrameIndices(frames, manifest, swipe, limit), /between 1 and 960/);
  }
  assert.deepEqual(selectNavigationFrameIndices(frames, manifest, swipe, 1), [1000]);
});

test('invalid frame timestamps cannot escape filtering through automatically derived gesture checkpoints', () => {
  const initialSwipe = swipe.map(row => ({ ...row, ...(row.actualQpcTicks ? { actualQpcTicks: String(BigInt(row.actualQpcTicks) - 5000000n) } : {}),
    ...(row.dispatchBeforeQpcTicks ? { dispatchBeforeQpcTicks: String(BigInt(row.dispatchBeforeQpcTicks) - 5000000n), dispatchAfterQpcTicks: String(BigInt(row.dispatchAfterQpcTicks) - 5000000n) } : {}) }));
  const result = selectNavigationFrameIndices([
    { frameIndex: 9000, videoTimeMs: Infinity }, { frameIndex: 9001, videoTimeMs: NaN },
    { frameIndex: 9002, videoTimeMs: -1 }, { frameIndex: -2, videoTimeMs: 0 },
    ...[...frames].reverse(),
  ], manifest, initialSwipe);
  assert.ok(result.every(index => index >= 0 && index <= 1000));
  assert.equal(result[0], 0);
  assert.equal(result.at(-1), 1000);
  assert.deepEqual(selectNavigationFrameIndices([{ frameIndex: 0, videoTimeMs: Infinity }], manifest, []), []);
  assert.throws(() => selectNavigationFrameIndices([{ frameIndex: 0, videoTimeMs: 190001 }], manifest, []), /three-minute recording bound/);
});
