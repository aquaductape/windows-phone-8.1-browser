import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { ensureBridgeBuilt } from '../dist/bridge.js';
import { resolveVmName } from '../dist/emulator-target.js';
import { runJsonProcess } from '../dist/process.js';
import { ensureClockObserverBuilt, NativeClockObserver } from '../dist/wgc-clock.js';
import { NativeRecordingWorker } from '../dist/recording-worker.js';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));
const liveRequested = process.env.WINDOWS_PHONE_MCP_LIVE === '1'
  || process.env.npm_lifecycle_event === 'test:live';
const skipReason = process.platform !== 'win32'
  ? 'requires Windows and the installed Windows Phone emulator SDK'
  : !liveRequested
    ? 'opt in with npm run test:live or WINDOWS_PHONE_MCP_LIVE=1'
    : false;

function structured(result) {
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  if (result.structuredContent !== undefined) return result.structuredContent;
  const text = result.content.find((item) => item.type === 'text')?.text;
  assert.equal(typeof text, 'string');
  return JSON.parse(text);
}

test('live stdio: handshake, discovery, status, and screenshot are read-only', {
  skip: skipReason,
  timeout: 120_000,
}, async (t) => {
  const errors = [];
  const stderr = [];
  const client = new Client({ name: 'windows-phone-mcp-live-test', version: '1.0.0' });
  client.onerror = (error) => errors.push(error);
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [resolve(packageRoot, 'dist/index.js')],
    cwd: packageRoot,
    stderr: 'pipe',
    env: Object.fromEntries(Object.entries(process.env).filter(([, value]) => typeof value === 'string')),
  });
  transport.stderr?.on('data', (data) => stderr.push(data.toString()));
  t.after(async () => { await client.close(); });
  await client.connect(transport);
  assert.ok(client.getServerVersion()?.name, 'initialize handshake must identify the server');

  const tools = (await client.listTools()).tools;
  const byName = new Map(tools.map((tool) => [tool.name, tool]));
  for (const name of ['emulator_discover', 'emulator_status', 'emulator_screenshot']) {
    assert.ok(byName.has(name), `${name} is required`);
    assert.equal(byName.get(name).annotations?.readOnlyHint, true);
  }

  const discovery = structured(await client.callTool({ name: 'emulator_discover', arguments: {} }));
  assert.ok(discovery && typeof discovery === 'object');
  assert.match(JSON.stringify(discovery), /8\.1|XDE/i, 'installed SDK must be discoverable');

  const before = structured(await client.callTool({ name: 'emulator_status', arguments: {} }));
  assert.ok(before && typeof before === 'object');
  assert.equal(before.vmName, await resolveVmName(), 'status must identify the configured emulator');

  const screenshot = await client.callTool({
    name: 'emulator_screenshot',
    arguments: { max_width: 240 },
  });
  const image = screenshot.content.find((item) => item.type === 'image');
  assert.notEqual(screenshot.isError, true, JSON.stringify(screenshot.content));
  assert.ok(image, 'actual emulator screenshot must be returned as image content');
  assert.equal(image.mimeType, 'image/png');
  const bytes = Buffer.from(image.data, 'base64');
  assert.deepEqual(bytes.subarray(0, 8), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const dimensions = structured(screenshot);
  assert.ok(dimensions.width > 0 && dimensions.width <= 240);
  assert.ok(dimensions.height > 0);
  assert.ok(dimensions.nativeWidth >= dimensions.width);
  assert.ok(dimensions.nativeHeight >= dimensions.height);
  assert.ok(Math.abs(dimensions.width / dimensions.nativeWidth - dimensions.height / dimensions.nativeHeight) < 0.01,
    'resizing must preserve the native display aspect ratio');

  const after = structured(await client.callTool({ name: 'emulator_status', arguments: {} }));
  // These calls intentionally never invoke launch, close, tools_open, tab,
  // input, or any network-management operation. Comparing their actual status
  // outputs catches an accidental read-side state transition.
  for (const key of ['vmName', 'running', 'vmState', 'toolsTab', 'shellReady', 'readiness', 'displayOrientation']) {
    if (key in before || key in after) assert.deepEqual(after[key], before[key], `${key} changed during read-only calls`);
  }
  if (before.network?.tailscale || after.network?.tailscale) {
    assert.deepEqual(after.network?.tailscale, before.network?.tailscale, 'Tailscale changed during read-only calls');
  }
  assert.equal(errors.length, 0, `protocol errors: ${errors.map(String).join('; ')}\nstderr: ${stderr.join('')}`);
  t.diagnostic(`Read-only stdio smoke passed for ${before.vmName}; screenshot ${dimensions.width}×${dimensions.height}, native ${dimensions.nativeWidth}×${dimensions.nativeHeight}, ${bytes.length} PNG bytes.`);
});

test('live native JSON boundary rejects malformed and unknown requests without controlling the VM', {
  skip: skipReason,
  timeout: 45_000,
}, async () => {
  const executable = await ensureBridgeBuilt(packageRoot);
  for (const [input, expectedCode, expectedMessage] of [
    ['{not valid JSON', 'INVALID_REQUEST'],
    [JSON.stringify({ action: 'notAnEmulatorOperation' }), 'INVALID_ACTION'],
    [JSON.stringify({ action: '不存在📱' }), 'INVALID_ACTION', /不存在📱/],
  ]) {
    const result = await runJsonProcess(executable, [], { input, timeoutMs: 15_000 });
    const response = JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
    assert.equal(response.ok, false);
    assert.equal(response.error?.code, expectedCode);
    assert.ok(response.error?.message, 'native errors must be actionable');
    if (expectedMessage) assert.match(response.error.message, expectedMessage, 'native JSON stdin/stdout must preserve Unicode');
  }
});

test('live native key arrays reach element validation before any guest input', {
  skip: skipReason,
  timeout: 45_000,
}, async () => {
  const executable = await ensureBridgeBuilt(packageRoot);
  const vmName = await resolveVmName();
  for (const [keys, expectedMessage] of [
    [['__INVALID_FORMS_KEY__'], /Unknown Windows Forms key name: __INVALID_FORMS_KEY__/],
    [[true], /Every key must be a Windows Forms key name string/],
  ]) {
    // The first element is invalid in both cases. The bridge validates the
    // whole collection before SendKeyboardKeys, so neither request sends input.
    const result = await runJsonProcess(executable, [], {
      input: JSON.stringify({ action: 'key', vmName, keys }),
      timeoutMs: 15_000,
    });
    const response = JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
    assert.equal(response.ok, false);
    assert.equal(response.error?.code, 'INVALID_ARGUMENT');
    assert.match(response.error?.message ?? '', expectedMessage);
    assert.doesNotMatch(response.error?.message ?? '', /one to eight/, 'a JSON array must not be mistaken for a missing collection');
  }
});

test('live pure native key parser accepts collections and maps modifier scan codes', {
  skip: skipReason,
  timeout: 45_000,
}, async () => {
  const executable = await ensureBridgeBuilt(packageRoot);
  const literalPath = `'${executable.replaceAll("'", "''")}'`;
  const command = `
    $ErrorActionPreference='Stop';
    [void][Reflection.Assembly]::Load('System.Windows.Forms, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089');
    $assembly=[Reflection.Assembly]::LoadFrom(${literalPath});
    $method=$assembly.GetType('WindowsPhoneMcp.Program').GetMethod('ParseKeys',[Reflection.BindingFlags]'NonPublic,Static');
    if($null -eq $method){throw 'The pure key parser was not found.'};
    $mapMethod=$assembly.GetType('WindowsPhoneMcp.Program').GetMethod('MapScanCodes',[Reflection.BindingFlags]'NonPublic,Static');
    if($null -eq $mapMethod){throw 'The pure scan-code mapper was not found.'};
    function Read-ParsedKeys($raw){
      $invokeArgs=New-Object object[] 1;
      # Reflection must receive the collection itself, not PowerShell's
      # PSObject wrapper, which the production JSON deserializer never creates.
      $invokeArgs[0]=$raw.PSObject.BaseObject;
      $parsed=$method.Invoke($null,$invokeArgs);
      [pscustomobject]@{names=@($parsed | ForEach-Object {$_.ToString()});codes=@($parsed | ForEach-Object {[int]$_})}
    };
    $arrayList=New-Object Collections.ArrayList;
    [void]$arrayList.Add('ControlKey');[void]$arrayList.Add('A');
    $mapArgs=New-Object object[] 1;
    $controlKeys=[System.Windows.Forms.Keys[]]@('ShiftKey','ControlKey','Back');
    $mapArgs[0]=$controlKeys.PSObject.BaseObject;
    $scanCodes=$mapMethod.Invoke($null,$mapArgs);
    [pscustomobject]@{
      arrayList=(Read-ParsedKeys $arrayList);
      objectArray=(Read-ParsedKeys ([object[]]@('ControlKey','A')));
      digits=(Read-ParsedKeys ([object[]]@('0','9')));
      controlScanCodes=@($scanCodes | ForEach-Object {[int]$_})
    } | ConvertTo-Json -Depth 5;
  `;
  const result = await runJsonProcess(resolve(process.env.WINDIR ?? 'C:\\Windows', 'SysWOW64', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ['-NoProfile', '-Command', command], { timeoutMs: 15_000, maxOutputBytes: 1024 * 1024 });
  assert.equal(result.exitCode, 0, result.stderr);
  const parsed = JSON.parse(result.stdout.replace(/^\uFEFF/, '').trim());
  assert.deepEqual(parsed.arrayList.names, ['ControlKey', 'A']);
  assert.deepEqual(parsed.arrayList.codes, [17, 65]);
  assert.deepEqual(parsed.objectArray, parsed.arrayList);
  assert.deepEqual(parsed.digits.names, ['D0', 'D9']);
  assert.deepEqual(parsed.digits.codes, [48, 57]);
  assert.deepEqual(parsed.controlScanCodes, [0x2A, 0x1D, 0x0E]);
});

test('live WGC clock observer captures metadata and cleans up on duration, stop, and EOF', {
  skip: skipReason,
  timeout: 60_000,
}, async () => {
  const executable = await ensureClockObserverBuilt(packageRoot);
  const handleResult = await runJsonProcess('powershell.exe', ['-NoProfile', '-Command',
    "$ErrorActionPreference='Stop'; $windows=@(Get-Process -Name XDE | Where-Object {$_.MainWindowHandle -ne 0}); if($windows.Count -ne 1){throw 'Expected one running XDE window.'}; $windows[0].MainWindowHandle.ToInt64().ToString([Globalization.CultureInfo]::InvariantCulture)"],
  { timeoutMs: 10_000 });
  assert.equal(handleResult.exitCode, 0, handleResult.stderr);
  const hwnd = handleResult.stdout.trim();
  assert.match(hwnd, /^\d+$/);

  function assertFrames(packets, reason) {
    const frames = packets.filter((packet) => packet.event === 'frameClock');
    const ready = packets.find((packet) => packet.event === 'ready');
    assert.ok(ready, 'ready must wait for an actual compositor frame');
    assert.ok(frames.length > 0);
    assert.deepEqual({ ...ready, event: 'frameClock' }, frames[0], 'ready must identify the first observed frame');
    assert.ok(packets.indexOf(ready) < packets.indexOf(frames[0]));
    for (const [index, frame] of frames.entries()) {
      assert.equal(frame.sequence, index);
      assert.equal(frame.hwnd, hwnd);
      for (const field of ['systemRelativeTicks', 'observedQpcTicks', 'qpcFrequency', 'hwnd']) {
        assert.match(frame[field], /^\d+$/, `${field} must be a lossless decimal string`);
      }
      assert.ok(frame.width > 0 && frame.height > 0);
      if (index > 0) assert.ok(BigInt(frame.systemRelativeTicks) > BigInt(frames[index - 1].systemRelativeTicks));
      // WGC's presentation timestamp can follow callback arrival by a few ms.
      // Their raw clock domains are recorded without asserting arrival >= SRT.
    }
    const stopped = packets.at(-1);
    assert.equal(stopped?.event, 'stopped');
    assert.equal(stopped.reason, reason);
    assert.equal(stopped.frameCount, frames.length);
    assert.equal(stopped.firstSystemRelativeTicks, frames[0].systemRelativeTicks);
    assert.equal(stopped.lastSystemRelativeTicks, frames.at(-1).systemRelativeTicks);
    assert.equal(packets.some((packet) => packet.event === 'error'), false);
  }

  // Exercise the same transport used by recording supervision, including its
  // readiness barrier and graceful q command. Metadata is the only capture.
  const packets = [], faults = [], stderr = [];
  const observer = new NativeClockObserver(executable, hwnd, 5000, {
    packet: (packet) => packets.push(packet),
    fault: (error) => faults.push(error),
    stderr: (value) => stderr.push(value),
  });
  const watchdog = setTimeout(() => observer.kill(), 12_000);
  try {
    await observer.ready;
    observer.stop();
    assert.equal((await observer.exited).code, 0);
    assertFrames(packets, 'stdin-stop');
    assert.deepEqual(faults, []);
    assert.deepEqual(stderr, []);
  } finally {
    clearTimeout(watchdog);
    observer.kill();
  }

  async function rawObserver(args, closeOnReady = false) {
    const child = spawn(executable, args, { windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    const results = [], errors = [];
    const lines = createInterface({ input: child.stdout });
    lines.on('line', (line) => {
      const packet = JSON.parse(line);
      results.push(packet);
      if (closeOnReady && packet.event === 'ready') child.stdin.end();
    });
    child.stderr.on('data', (data) => errors.push(data.toString()));
    const timer = setTimeout(() => child.kill(), 12_000);
    try {
      const exit = await new Promise((resolve, reject) => {
        child.once('error', reject);
        child.once('close', (code, signal) => resolve({ code, signal }));
      });
      assert.deepEqual(errors, []);
      assert.equal(exit.signal, null);
      return { code: exit.code, packets: results };
    } finally {
      clearTimeout(timer);
      child.kill();
    }
  }
  const duration = await rawObserver(['--hwnd', hwnd, '--duration-ms', '750']);
  assert.equal(duration.code, 0);
  assertFrames(duration.packets, 'duration');
  const eof = await rawObserver(['--hwnd', hwnd, '--duration-ms', '5000'], true);
  assert.equal(eof.code, 0);
  assertFrames(eof.packets, 'stdin-eof');
  for (const args of [
    ['--hwnd', '0', '--duration-ms', '500'],
    ['--hwnd', hwnd, '--duration-ms', '240001'],
  ]) {
    const invalid = await rawObserver(args);
    assert.equal(invalid.code, 1);
    assert.equal(invalid.packets[0]?.event, 'error');
    assert.equal(invalid.packets[0]?.code, 'INVALID_ARGUMENT');
    assert.equal(invalid.packets.at(-1)?.event, 'stopped');
    assert.equal(invalid.packets.at(-1)?.frameCount, 0);
    assert.equal(invalid.packets.some((packet) => ['ready', 'frameClock'].includes(packet.event)), false);
  }
});

test('live recording worker correlates JSONL clocks and stops before any emulator attachment', {
  skip: skipReason,
  timeout: 45_000,
}, async () => {
  const executable = await ensureBridgeBuilt(packageRoot);
  const packets = [], faults = [], stderr = [];
  const worker = new NativeRecordingWorker(executable, {
    packet: (packet) => packets.push(packet),
    fault: (error) => faults.push(error),
    stderr: (value) => stderr.push(value),
  });
  const watchdog = setTimeout(() => worker.kill(), 12_000);
  try {
    // No init command is sent: no vendor object, mouse hook, lease, or guest
    // input pipe exists in this protocol-only native test.
    const clocks = await Promise.all([worker.request('clock'), worker.request('clock')]);
    for (const clock of clocks) {
      assert.match(clock.qpcFrequency, /^\d+$/);
      assert.match(clock.qpcNowTicks, /^\d+$/);
      assert.equal(clock.originQpcTicks, null);
    }
    assert.ok(BigInt(clocks[1].qpcNowTicks) >= BigInt(clocks[0].qpcNowTicks));
    await assert.rejects(worker.request('start_clock', { originQpcTicks: '1' }), (error) => error.code === 'NOT_INITIALIZED');
    assert.match((await worker.request('clock')).qpcNowTicks, /^\d+$/);
    const stopped = await worker.request('stop');
    assert.equal(stopped.unreleasedTouches, 0);
    assert.equal(stopped.unreleasedKeys, 0);
    assert.equal(stopped.cleanupTimedOut, false);
    worker.closeInput();
    assert.equal((await worker.exited).code, 0);
    assert.equal(worker.alive, false);
    assert.ok(packets.some((packet) => packet.event === 'stopped'));
    const replies = packets.filter((packet) => typeof packet.id === 'string');
    assert.equal(new Set(replies.map((packet) => packet.id)).size, 5);
    assert.deepEqual(faults, []);
    assert.deepEqual(stderr, []);
  } finally {
    clearTimeout(watchdog);
    worker.kill();
  }
});
