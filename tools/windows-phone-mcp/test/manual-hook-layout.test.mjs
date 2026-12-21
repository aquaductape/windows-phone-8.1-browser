import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { ensureBridgeBuilt } from '../dist/bridge.js';

test('x86 mouse observer uses complete native MSG and low-level pointer layouts', { skip: process.platform !== 'win32' }, async () => {
  const executable = await ensureBridgeBuilt();
  const shell = path.join(process.env.WINDIR, 'SysWOW64/WindowsPowerShell/v1.0/powershell.exe');
  const literal = executable.replaceAll("'", "''");
  // Inspect only metadata and Marshal layouts. No hook, native input, vendor
  // connection, recording worker, or window operation is started by this test.
  const script = `$assembly=[Reflection.Assembly]::LoadFile('${literal}'); $message=$assembly.GetType('WindowsPhoneMcp.RecordingWorker+MSG'); $pointer=$assembly.GetType('WindowsPhoneMcp.RecordingWorker+MSLLHOOKSTRUCT'); $point=$assembly.GetType('WindowsPhoneMcp.RecordingWorker+POINT'); @{pointerBytes=[IntPtr]::Size;messageBytes=[Runtime.InteropServices.Marshal]::SizeOf([type]$message);privateOffset=[Runtime.InteropServices.Marshal]::OffsetOf([type]$message,'Private').ToInt32();lowLevelPointerBytes=[Runtime.InteropServices.Marshal]::SizeOf([type]$pointer);pointBytes=[Runtime.InteropServices.Marshal]::SizeOf([type]$point)} | ConvertTo-Json -Compress`;
  const { stdout } = await promisify(execFile)(shell, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
  const layout = JSON.parse(stdout);
  assert.equal(layout.pointerBytes, 4, 'the production bridge is compiled for the x86 phone SDK');
  assert.equal(layout.messageBytes, 32, 'MSG includes its reserved DWORD lPrivate after POINT');
  assert.equal(layout.privateOffset, 28);
  assert.equal(layout.lowLevelPointerBytes, 24);
  assert.equal(layout.pointBytes, 8);
});
