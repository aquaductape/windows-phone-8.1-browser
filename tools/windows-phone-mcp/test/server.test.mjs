import assert from 'node:assert/strict';
import test from 'node:test';
import { connectMockServer, errorText, expectToolError, payload } from './helpers.mjs';

const requiredTools = [
  'emulator_discover',
  'emulator_status',
  'emulator_launch',
  'emulator_close',
  'emulator_tools_open',
  'emulator_tools_select_tab',
  'emulator_screenshot',
  'emulator_tap',
  'emulator_swipe',
  'emulator_button',
  'emulator_text',
  'emulator_key',
  'emulator_accelerometer',
  'emulator_location',
  'emulator_orientation',
  'emulator_recording_start',
  'emulator_recording_status',
  'emulator_recording_action',
  'emulator_recording_stop',
  'emulator_record_sequence',
  'emulator_recording_list',
  'emulator_recording_frame',
  'emulator_recording_extract',
];

test('advertises the emulator operations and their effects through MCP', async (t) => {
  const { client, calls } = await connectMockServer(t);
  const { tools } = await client.listTools();
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  assert.equal(byName.size, tools.length, 'tool names must be unique');
  assert.equal(tools.length, 23);
  for (const name of requiredTools) {
    assert.ok(byName.has(name), `missing ${name}`);
    assert.equal(byName.get(name).inputSchema.type, 'object');
  }
  for (const name of ['emulator_discover', 'emulator_status', 'emulator_screenshot']) {
    assert.equal(byName.get(name).annotations?.readOnlyHint, true, `${name} must be read-only`);
  }
  assert.equal(byName.get('emulator_tools_open').annotations?.readOnlyHint, false);
  assert.equal(byName.get('emulator_close').annotations?.destructiveHint, true);
  assert.equal(byName.get('emulator_screenshot').inputSchema.properties?.include_frame, undefined);
  assert.ok(!tools.some((tool) => /exec|shell|script|powershell/i.test(tool.name)), 'no arbitrary command tool');
  assert.equal(calls.length, 0, 'listing capabilities must not contact the emulator');
});

test('read-only calls return backend data through the protocol', async (t) => {
  const expected = { installed: true, sdkVersion: '8.1', marker: 'read-only-test' };
  const { client, calls } = await connectMockServer(t, async () => expected);
  const result = await client.callTool({ name: 'emulator_discover', arguments: {} });
  assert.notEqual(result.isError, true);
  assert.deepEqual(payload(result), expected);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, 'discover');
});

test('opening tools leaves network management off unless explicitly requested', async (t) => {
  const { client, calls } = await connectMockServer(t);
  const result = await client.callTool({ name: 'emulator_tools_open', arguments: {} });
  assert.notEqual(result.isError, true);
  assert.equal(calls[0].action, 'toolsOpen');
  assert.equal(calls[0].args.manageTailscale, false);
  assert.equal(calls[0].args.tab, 'Accelerometer');
  assert.equal(calls[0].args.vmName, 'Windows Phone 8.1');
});

test('forwards an explicit Tailscale workaround and selected tab', async (t) => {
  const { client, calls } = await connectMockServer(t);
  await client.callTool({
    name: 'emulator_tools_open',
    arguments: { vm_name: 'Test Phone', tab: 'Location', manage_tailscale: true, timeout_ms: 15000 },
  });
  assert.equal(calls[0].action, 'toolsOpen');
  assert.equal(calls[0].args.vmName, 'Test Phone');
  assert.equal(calls[0].args.manageTailscale, true);
  assert.equal(calls[0].args.tab, 'Location');
  assert.equal(calls[0].args.timeoutMs, 15000);
});

test('close requires explicit confirmation before touching the backend', async (t) => {
  const { client, calls } = await connectMockServer(t);
  await expectToolError(client, { name: 'emulator_close', arguments: {} });
  await expectToolError(client, { name: 'emulator_close', arguments: { confirmed: false } });
  assert.equal(calls.length, 0);
  const result = await client.callTool({ name: 'emulator_close', arguments: { confirmed: true } });
  assert.notEqual(result.isError, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, 'close');
});

test('rejects invalid control arguments before calling the emulator', async (t) => {
  const { client, calls } = await connectMockServer(t);
  const invalid = [
    { name: 'emulator_status', arguments: { vm_name: '' } },
    { name: 'emulator_status', arguments: { vm_name: 'Phone\nOther' } },
    { name: 'emulator_tools_open', arguments: { manage_tailscale: 'true' } },
    { name: 'emulator_tools_select_tab', arguments: { tab: 'Unknown' } },
    { name: 'emulator_orientation', arguments: { orientation: 'UpsideDown' } },
    { name: 'emulator_location', arguments: { latitude: 91, longitude: 0 } },
    { name: 'emulator_location', arguments: { latitude: 0, longitude: -181 } },
    { name: 'emulator_launch', arguments: { memory_mb: 1536 } },
    { name: 'emulator_launch', arguments: { vhd_path: 'relative.vhd' } },
    { name: 'emulator_launch', arguments: { language: '409;command' } },
    { name: 'emulator_screenshot', arguments: { max_width: -1 } },
    { name: 'emulator_screenshot', arguments: { include_frame: false } },
    { name: 'emulator_tap', arguments: { x: -1, y: 0 } },
    { name: 'emulator_tap', arguments: { x: 1.5, y: 2 } },
    { name: 'emulator_swipe', arguments: { from_x: 0, from_y: 0, to_x: 1, to_y: 1, steps: 1 } },
    { name: 'emulator_swipe', arguments: { from_x: 0, from_y: 0, to_x: 1, to_y: 1, duration_ms: 0 } },
    { name: 'emulator_accelerometer', arguments: { x: 17, y: 0, z: 0 } },
    { name: 'emulator_button', arguments: { button: 'RunCommand' } },
    { name: 'emulator_key', arguments: { keys: ['Run-Command'] } },
  ];
  for (const request of invalid) await expectToolError(client, request);
  assert.equal(calls.length, 0, 'invalid inputs must never reach the vendor bridge');
});

test('maps portrait gestures and guest controls without host input', async (t) => {
  const { client, calls } = await connectMockServer(t);
  await client.callTool({ name: 'emulator_tap', arguments: { x: 479, y: 799 } });
  await client.callTool({
    name: 'emulator_swipe',
    arguments: { from_x: 400, from_y: 600, to_x: 80, to_y: 200, duration_ms: 500, steps: 30 },
  });
  await client.callTool({ name: 'emulator_key', arguments: { keys: ['ControlKey', 'A'] } });
  await client.callTool({ name: 'emulator_button', arguments: { button: 'Start' } });
  await client.callTool({ name: 'emulator_location', arguments: { latitude: 47.6, longitude: -122.33 } });
  await client.callTool({ name: 'emulator_accelerometer', arguments: { x: 0, y: 0, z: -1 } });
  assert.deepEqual(calls, [
    { action: 'tap', args: { vmName: 'Windows Phone 8.1', x: 479, y: 799, holdMs: 80 } },
    { action: 'swipe', args: { vmName: 'Windows Phone 8.1', fromX: 400, fromY: 600, toX: 80, toY: 200, durationMs: 500, steps: 30 } },
    { action: 'key', args: { vmName: 'Windows Phone 8.1', keys: ['ControlKey', 'A'] } },
    { action: 'button', args: { vmName: 'Windows Phone 8.1', button: 'Start' } },
    { action: 'location', args: { vmName: 'Windows Phone 8.1', latitude: 47.6, longitude: -122.33 } },
    { action: 'accelerometer', args: { vmName: 'Windows Phone 8.1', x: 0, y: 0, z: -1 } },
  ]);
});

test('accepts the advertised maximum swipe duration and rejects a value beyond it', async (t) => {
  const { client, calls } = await connectMockServer(t);
  const gesture = { from_x: 400, from_y: 600, to_x: 80, to_y: 200 };
  const result = await client.callTool({
    name: 'emulator_swipe',
    arguments: { ...gesture, duration_ms: 5000 },
  });
  assert.notEqual(result.isError, true);
  assert.equal(calls[0].action, 'swipe');
  assert.equal(calls[0].args.durationMs, 5000);
  await expectToolError(client, {
    name: 'emulator_swipe',
    arguments: { ...gesture, duration_ms: 5001 },
  });
  assert.equal(calls.length, 1, 'out-of-range duration must not reach the bridge');
});

test('rejects unknown fields instead of forwarding commands', async (t) => {
  const { client, calls } = await connectMockServer(t);
  await expectToolError(client, {
    name: 'emulator_status',
    arguments: { command: 'Stop-Service Tailscale', script: 'anything' },
  });
  assert.equal(calls.length, 0);
});

test('text is data, including quotes, control syntax, and newlines', async (t) => {
  const { client, calls } = await connectMockServer(t);
  const text = "'; Stop-Service Tailscale; #\n$env:PRIVATE $(whoami) `quoted` \"literal\" \\ path";
  const result = await client.callTool({ name: 'emulator_text', arguments: { text } });
  assert.notEqual(result.isError, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].action, 'text');
  assert.equal(calls[0].args.text, text);
});

test('returns screenshots as MCP image content without duplicating base64 in text', async (t) => {
  const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO7+4wwAAAAASUVORK5CYII=';
  const { client, calls } = await connectMockServer(t, async () => ({
    imageBase64,
    mimeType: 'image/png',
    width: 1,
    height: 1,
  }));
  const result = await client.callTool({
    name: 'emulator_screenshot',
    arguments: { max_width: 640 },
  });
  assert.notEqual(result.isError, true);
  assert.equal(calls[0].action, 'screenshot');
  assert.equal(calls[0].args.maxWidth, 640);
  assert.equal('includeFrame' in calls[0].args, false);
  const image = result.content.find((item) => item.type === 'image');
  assert.ok(image, 'screenshot must be directly usable as MCP image content');
  assert.equal(image.mimeType, 'image/png');
  assert.equal(image.data, imageBase64);
  assert.equal(payload(result).width, 1);
  assert.equal(payload(result).height, 1);
  assert.equal(payload(result).imageBase64, undefined);
  assert.ok(!errorText(result).includes(imageBase64), 'large image data must not also appear in text');
});

test('reports backend failures as actionable tool errors', async (t) => {
  const { client } = await connectMockServer(t, async () => {
    throw new Error('The emulator tools connections are not ready.');
  });
  const result = await client.callTool({ name: 'emulator_status', arguments: {} });
  assert.equal(result.isError, true);
  assert.match(errorText(result), /connections are not ready/i);
});

test('rejects an invalid screenshot returned by the native helper', async (t) => {
  const { client } = await connectMockServer(t, async () => ({
    mimeType: 'image/png', imageBase64: 'not!base64', width: 480, height: 800,
  }));
  const result = await client.callTool({ name: 'emulator_screenshot', arguments: {} });
  assert.equal(result.isError, true);
  assert.match(errorText(result), /INVALID_SCREENSHOT/);
  assert.ok(!result.content.some((item) => item.type === 'image'));
});

test('unknown tool names cannot reach the vendor backend', async (t) => {
  const { client, calls } = await connectMockServer(t);
  await expectToolError(client, { name: 'emulator_exec', arguments: { command: 'anything' } });
  assert.equal(calls.length, 0);
});
