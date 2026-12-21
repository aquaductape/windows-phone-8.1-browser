import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { ensureBridgeBuilt } from '../dist/bridge.js';

test('manual input preflight rejects only a known higher-integrity target without UIAccess', { skip: process.platform !== 'win32' }, async () => {
  const executable = await ensureBridgeBuilt();
  const shell = path.join(process.env.WINDIR, 'SysWOW64/WindowsPowerShell/v1.0/powershell.exe');
  const literal = executable.replaceAll("'", "''");
  // Pure decision helper only: no target process, token change, input hook,
  // emulator connection, or elevation prompt is created by this test.
  const script = `$assembly=[Reflection.Assembly]::LoadFile('${literal}'); $method=$assembly.GetType('WindowsPhoneMcp.RecordingWorker').GetMethod('ManualInputPrivilegeMismatch',[Reflection.BindingFlags]'NonPublic,Static'); $rows=@(); foreach($c in @(@(8192,12288,$false),@(12288,12288,$false),@(12288,8192,$false),@(8192,12288,$true),@(-1,12288,$false),@(8192,-1,$false),@(12288,16384,$false))) {$rows+=@{worker=$c[0];target=$c[1];uiAccess=$c[2];mismatch=$method.Invoke($null,[object[]]@([int]$c[0],[int]$c[1],[bool]$c[2]))}}; ConvertTo-Json -InputObject $rows -Compress`;
  const { stdout } = await promisify(execFile)(shell, ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true });
  const rows = JSON.parse(stdout);
  assert.deepEqual(rows.map(row => row.mismatch), [true, false, false, false, false, false, true]);
});
