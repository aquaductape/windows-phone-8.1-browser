import assert from 'node:assert/strict';
import test from 'node:test';
import { BridgeError } from '../dist/bridge.js';
import { connectMockServer, expectToolError, payload } from './helpers.mjs';

const recordingId = '0123456789abcdef0123456789abcdef';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+4wwAAAAASUVORK5CYII=';

async function setup(t, respond = async () => ({ recordingId, state: 'recording' })) {
  const recordingCalls = [];
  const recordings = Object.fromEntries(['start', 'sequence', 'status', 'action', 'stop', 'list', 'frame', 'extract'].map((operation) => [operation, async (...args) => {
    recordingCalls.push({ operation, args: structuredClone(args) });
    return respond(operation, args);
  }]));
  return { ...await connectMockServer(t, undefined, { recordings }), recordingCalls };
}

test('recording tools advertise intended effects without contacting any backend', async (t) => {
  const { client, calls, recordingCalls } = await setup(t);
  const tools = new Map((await client.listTools()).tools.map((tool) => [tool.name, tool]));
  for (const name of ['emulator_recording_status', 'emulator_recording_list', 'emulator_recording_frame', 'emulator_recording_extract']) {
    assert.equal(tools.get(name)?.annotations?.readOnlyHint, true, name);
  }
  for (const name of ['emulator_recording_action', 'emulator_record_sequence']) {
    assert.equal(tools.get(name)?.annotations?.destructiveHint, true, name);
    assert.equal(tools.get(name)?.annotations?.readOnlyHint, false, name);
  }
  assert.equal(tools.get('emulator_recording_start')?.annotations?.readOnlyHint, false);
  assert.equal(tools.get('emulator_recording_start')?.inputSchema.properties?.manage_tailscale, undefined);
  assert.deepEqual(calls, []);
  assert.deepEqual(recordingCalls, []);
});

test('recording start, status, stop, list, and extraction map typed arguments and defaults', async (t) => {
  const { client, calls, recordingCalls } = await setup(t);
  assert.notEqual((await client.callTool({ name: 'emulator_recording_start', arguments: {} })).isError, true);
  await client.callTool({ name: 'emulator_recording_status', arguments: { recording_id: recordingId } });
  await client.callTool({ name: 'emulator_recording_stop', arguments: { recording_id: recordingId } });
  await client.callTool({ name: 'emulator_recording_list', arguments: {} });
  await client.callTool({ name: 'emulator_recording_extract', arguments: { recording_id: recordingId, frame_indices: [0, 7, 12] } });
  assert.deepEqual(recordingCalls, [
    { operation: 'start', args: [{ vmName: 'Windows Phone 8.1', label: 'native-animation', maxDurationMs: 180000, maxFps: 60, manualGestures: true }] },
    { operation: 'status', args: [recordingId] },
    { operation: 'stop', args: [recordingId] },
    { operation: 'list', args: [50] },
    { operation: 'extract', args: [recordingId, [0, 7, 12]] },
  ]);
  assert.deepEqual(calls, [], 'recording methods must use the supervisor, never one-shot guest mutations');
});

test('recorded input and sequence schemas retain timing, default gestures, and literal text', async (t) => {
  const { client, recordingCalls } = await setup(t);
  await client.callTool({ name: 'emulator_recording_action', arguments: { recording_id: recordingId, at_ms: 500.5, action: { type: 'tap', x: 123, y: 456 } } });
  const text = '📱 "quoted" $(Get-Process) `literal`\nnext';
  await client.callTool({ name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: { type: 'text', text } } });
  await client.callTool({ name: 'emulator_record_sequence', arguments: {
    label: 'native swipe', max_duration_ms: 5000, manual_gestures: false,
    actions: [{ at_ms: 100, action: { type: 'swipe', from_x: 400, from_y: 600, to_x: 80, to_y: 200 } }],
  } });
  assert.deepEqual(recordingCalls[0], { operation: 'action', args: [recordingId, { type: 'tap', x: 123, y: 456, hold_ms: 80 }, 500.5] });
  assert.deepEqual(recordingCalls[1], { operation: 'action', args: [recordingId, { type: 'text', text }, undefined] });
  assert.deepEqual(recordingCalls[2], { operation: 'sequence', args: [{
    vmName: 'Windows Phone 8.1', label: 'native swipe', maxDurationMs: 5000, maxFps: 60, manualGestures: false,
    preRollMs: 1000, postRollMs: 800,
    actions: [{ at_ms: 100, action: { type: 'swipe', from_x: 400, from_y: 600, to_x: 80, to_y: 200, duration_ms: 400, steps: 20 } }],
  }] });
});

test('recording schemas reject unsafe paths, unordered gestures, excessive limits, and unknown commands', async (t) => {
  const { client, calls, recordingCalls } = await setup(t);
  const tap = { type: 'tap', x: 1, y: 2 };
  for (const request of [
    { name: 'emulator_recording_start', arguments: { label: '  ' } },
    { name: 'emulator_recording_start', arguments: { max_duration_ms: 180001 } },
    { name: 'emulator_recording_start', arguments: { max_fps: 0 } },
    { name: 'emulator_recording_start', arguments: { manage_tailscale: true } },
    { name: 'emulator_recording_start', arguments: { ffmpeg_path: 'arbitrary.exe' } },
    { name: 'emulator_recording_status', arguments: { recording_id: '../escape' } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: { type: 'exec', command: 'anything' } } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: { ...tap, x: -1 } } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: tap, at_ms: -1 } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: tap, at_ms: 180001 } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: { type: 'key', keys: ['Run-Command'] } } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: { type: 'touch_path', points: [{ x: 1, y: 1, at_ms: 1 }, { x: 2, y: 2, at_ms: 50 }] } } },
    { name: 'emulator_recording_action', arguments: { recording_id: recordingId, action: { type: 'touch_path', points: [{ x: 1, y: 1, at_ms: 0 }, { x: 2, y: 2, at_ms: 0 }] } } },
    { name: 'emulator_record_sequence', arguments: { actions: [] } },
    { name: 'emulator_record_sequence', arguments: { actions: [{ at_ms: 500, action: tap }, { at_ms: 400, action: tap }] } },
    { name: 'emulator_record_sequence', arguments: { max_duration_ms: 1000, actions: [{ at_ms: 100, action: tap }] } },
    { name: 'emulator_recording_frame', arguments: { recording_id: recordingId, frame_index: -1 } },
    { name: 'emulator_recording_extract', arguments: { recording_id: recordingId, frame_indices: [] } },
    { name: 'emulator_recording_extract', arguments: { recording_id: recordingId, frame_indices: Array.from({ length: 121 }, (_, index) => index) } },
    { name: 'emulator_recording_list', arguments: { limit: 101 } },
  ]) await expectToolError(client, request);
  assert.deepEqual(recordingCalls, [], 'invalid requests must not reach recording supervision');
  assert.deepEqual(calls, []);
});

test('navigation recordings accept the three-minute boundary and bounded offsets without weakening duration checks', async t => {
  const { client, recordingCalls } = await setup(t);
  assert.notEqual((await client.callTool({ name: 'emulator_recording_start', arguments: { max_duration_ms: 180000 } })).isError, true);
  assert.equal(recordingCalls[0].args[0].maxDurationMs, 180000);
  assert.notEqual((await client.callTool({ name: 'emulator_recording_action', arguments: {
    recording_id: recordingId, at_ms: 180000, action: { type: 'button', button: 'Start' },
  } })).isError, true);
  assert.equal(recordingCalls[1].args[2], 180000);
  assert.notEqual((await client.callTool({ name: 'emulator_record_sequence', arguments: {
    max_duration_ms: 180000, pre_roll_ms: 0, post_roll_ms: 0,
    actions: [{ at_ms: 179000, action: { type: 'swipe', from_x: 420, from_y: 450, to_x: 60, to_y: 450, duration_ms: 1000 } }],
  } })).isError, true);
  await expectToolError(client, { name: 'emulator_record_sequence', arguments: {
    max_duration_ms: 180000, pre_roll_ms: 0, post_roll_ms: 0,
    actions: [{ at_ms: 179001, action: { type: 'swipe', from_x: 420, from_y: 450, to_x: 60, to_y: 450, duration_ms: 1000 } }],
  } });
  assert.equal(recordingCalls.length, 3, 'an overrun must not reach the recording supervisor');
});

test('recorded frames return native PNG image blocks and preserve alignment metadata', async (t) => {
  const { client, recordingCalls } = await setup(t, async () => ({ imageBase64: png, mimeType: 'image/png', width: 1, height: 1,
    recordingId, frameIndex: 7, sourceClockAlignment: { method: 'exact_unique_wgc_timestamp_match' } }));
  const result = await client.callTool({ name: 'emulator_recording_frame', arguments: { recording_id: recordingId, frame_index: 7 } });
  assert.notEqual(result.isError, true);
  assert.equal(result.content.filter((block) => block.type === 'image').length, 1);
  assert.equal(result.content.find((block) => block.type === 'image').data, png);
  const data = payload(result);
  assert.equal(data.sourceClockAlignment.method, 'exact_unique_wgc_timestamp_match');
  assert.equal('imageBase64' in data, false);
  assert.deepEqual(recordingCalls, [{ operation: 'frame', args: [recordingId, 7] }]);
});

test('unconfigured recording supervision and clock failures remain actionable MCP errors', async (t) => {
  const unconfigured = await connectMockServer(t);
  const missing = await unconfigured.client.callTool({ name: 'emulator_recording_start', arguments: {} });
  assert.equal(missing.isError, true);
  assert.equal(payload(missing).error.code, 'RECORDING_NOT_CONFIGURED');
  assert.deepEqual(unconfigured.calls, []);
  const configured = await setup(t, async () => { throw new BridgeError('RECORDING_CLOCK_UNALIGNED', 'No exact compositor timestamp match.', { recordingId }); });
  const failure = await configured.client.callTool({ name: 'emulator_recording_start', arguments: {} });
  assert.equal(failure.isError, true);
  assert.equal(payload(failure).error.code, 'RECORDING_CLOCK_UNALIGNED');
  assert.equal(payload(failure).error.details.recordingId, recordingId);
});
