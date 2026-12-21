import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { ensureBridgeBuilt } from '../dist/bridge.js';

const vmName = 'Emulator 8.1 WVGA 4 inch.caleb taylor';
const friendlyTitle = 'Emulator 8.1 WVGA 4 inch';
const xde = String.raw`C:\Program Files (x86)\Microsoft XDE\8.1\XDE.exe`;
const command = args => `"${xde}" ${args}`;
const officialCommand = command(`/name "${vmName}" /displayName "${friendlyTitle}" /video 480x800 /memsize 1024`);

test('native emulator identity uses the exact Windows /name argument, with conservative title fallback only when unavailable', {
  skip: process.platform !== 'win32',
}, async t => {
  const cases = [
    { id: 'official-friendly-title', commandLine: officialCommand, title: friendlyTitle, vmName, expected: true, namedVm: vmName },
    { id: 'official-title-suffix', commandLine: officialCommand, title: `${friendlyTitle} - Windows Phone`, vmName, expected: true, namedVm: vmName },
    { id: 'command-line-is-authority', commandLine: officialCommand, title: 'A different display label', vmName, expected: true, namedVm: vmName },
    { id: 'case-insensitive-switch-and-vm', commandLine: command(`/NAME "${vmName.toUpperCase()}"`), title: friendlyTitle, vmName, expected: true, namedVm: vmName.toUpperCase() },
    { id: 'another-vm-same-friendly-title', commandLine: command(`/name "${vmName}.another" /displayName "${friendlyTitle}"`), title: friendlyTitle, vmName, expected: false },
    { id: 'another-vm-spoofed-full-title', commandLine: command('/name "Other VM"'), title: vmName, vmName, expected: false },
    { id: 'name-prefix-is-not-an-exact-name', commandLine: command(`/name "${vmName} 512MB"`), title: vmName, vmName, expected: false },
    { id: 'friendly-title-is-not-the-vm-name', commandLine: command(`/name "${friendlyTitle}"`), title: vmName, vmName, expected: false },
    { id: 'display-name-is-not-authority', commandLine: command(`/displayName "${vmName}" /memsize 1024`), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'missing-name-value', commandLine: command('/name'), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'empty-name-value', commandLine: command('/name ""'), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'blank-name-value', commandLine: command('/name "   "'), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'next-switch-is-not-a-name', commandLine: command(`/name /displayName "${vmName}"`), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'duplicate-name-same-value', commandLine: command(`/name "${vmName}" /name "${vmName}"`), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'duplicate-name-different-case', commandLine: command(`/name "Other VM" /NAME "${vmName}"`), title: vmName, vmName, expected: false, namedVm: null },
    { id: 'other-executable-is-not-xde', commandLine: `"C:\\Tools\\Other.exe" /name "${vmName}"`, title: vmName, vmName, expected: false, namedVm: null },
    { id: 'embedded-nul-is-not-a-command-line', commandLine: `${officialCommand}\0 /name "Other VM"`, title: vmName, vmName, expected: false, namedVm: null },
    { id: 'oversized-command-line-rejected', commandLine: `${officialCommand} ${'x'.repeat(32768)}`, title: vmName, vmName, expected: false, namedVm: null },
    { id: 'windows-escaped-quote-is-data', commandLine: command(String.raw`/name "Emulator \"quoted\" profile"`), title: 'Friendly', vmName: 'Emulator "quoted" profile', expected: true, namedVm: 'Emulator "quoted" profile' },
    { id: 'windows-trailing-backslash', commandLine: command(String.raw`/name "Emulator end\\"`), title: 'Friendly', vmName: 'Emulator end\\', expected: true, namedVm: 'Emulator end\\' },
    { id: 'fallback-full-name', commandLine: null, title: vmName, vmName, expected: true },
    { id: 'fallback-full-name-with-suffix', commandLine: null, title: `${vmName} - Portrait`, vmName, expected: true },
    { id: 'fallback-case-insensitive', commandLine: '', title: `${vmName.toUpperCase()} - PORTRAIT`, vmName, expected: true },
    { id: 'fallback-unavailable-whitespace', commandLine: '   ', title: vmName, vmName, expected: true },
    { id: 'fallback-friendly-title-not-enough', commandLine: null, title: friendlyTitle, vmName, expected: false },
    { id: 'fallback-prefix-not-enough', commandLine: null, title: `${vmName} Extra`, vmName, expected: false },
    { id: 'fallback-different-vm', commandLine: null, title: 'Other VM - Portrait', vmName, expected: false },
  ];
  const executable = await ensureBridgeBuilt();
  const shell = path.join(process.env.WINDIR, 'SysWOW64/WindowsPowerShell/v1.0/powershell.exe');
  const executableLiteral = executable.replaceAll("'", "''");
  const directory = await mkdtemp(path.join(os.tmpdir(), 'phone-emulator-identity-'));
  t.after(async () => {
    assert.equal(path.dirname(directory), path.resolve(os.tmpdir()));
    assert.match(path.basename(directory), /^phone-emulator-identity-/);
    await rm(directory, { recursive: true, force: true });
  });
  const filename = path.join(directory, 'cases.json');
  await writeFile(filename, JSON.stringify(cases));
  const casesLiteral = filename.replaceAll("'", "''");
  // Reflect pure parsing/matching only. No process discovery, vendor SDK
  // connection, recording, input, window action, or elevation is performed.
  const script = `
$assembly=[Reflection.Assembly]::LoadFile('${executableLiteral}')
$type=$assembly.GetType('WindowsPhoneMcp.EmulatorProcessIdentity',$true)
$matches=$type.GetMethod('Matches',[Reflection.BindingFlags]'NonPublic,Static')
$namedVm=$type.GetMethod('NamedVm',[Reflection.BindingFlags]'NonPublic,Static')
if($null -eq $matches -or $null -eq $namedVm){throw 'Missing emulator identity decision helpers'}
$cases=Get-Content -LiteralPath '${casesLiteral}' -Raw -Encoding UTF8 | ConvertFrom-Json
$rows=@(foreach($case in $cases){
  $parsed=$namedVm.Invoke($null,[object[]]@($case.commandLine))
  @{id=$case.id;matches=$matches.Invoke($null,[object[]]@($case.commandLine,$case.title,$case.vmName));namedVm=$parsed}
})
ConvertTo-Json -InputObject $rows -Compress
`;
  const { stdout } = await promisify(execFile)(shell, [
    '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64'),
  ], { windowsHide: true, timeout: 30_000, maxBuffer: 1024 * 1024 });
  const rows = JSON.parse(stdout);
  assert.equal(rows.length, cases.length);
  for (let index = 0; index < cases.length; index++) {
    const input = cases[index], actual = rows[index];
    assert.equal(actual.id, input.id);
    assert.equal(actual.matches, input.expected, input.id);
    if (Object.hasOwn(input, 'namedVm')) assert.equal(actual.namedVm, input.namedVm, `${input.id}: parsed VM`);
  }
});
