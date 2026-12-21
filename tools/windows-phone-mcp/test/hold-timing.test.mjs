import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import path from 'node:path';
import {promisify} from 'node:util';
import test from 'node:test';
import {ensureBridgeBuilt} from '../dist/bridge.js';

test('native hold updates preserve the full hold, short taps, and release boundary', {skip:process.platform!=='win32'}, async()=>{
  const executable=await ensureBridgeBuilt();
  const shell=path.join(process.env.WINDIR,'SysWOW64/WindowsPowerShell/v1.0/powershell.exe');
  const quoted=executable.replaceAll("'","''");
  // Read only the pure timing helper; the emulator entry point is never run.
  const script=`$a=[Reflection.Assembly]::LoadFile('${quoted}'); $m=$a.GetType('WindowsPhoneMcp.TouchHoldTiming').GetMethod('Updates',[Reflection.BindingFlags]'NonPublic,Static'); $rows=@(); foreach($d in @(20,80,299,300,900,1500,3000)) {$v=@($m.Invoke($null,[object[]]@([int]$d))); $rows+=@{duration=$d;updates=$v}}; ConvertTo-Json -InputObject $rows -Compress`;
  const {stdout}=await promisify(execFile)(shell,['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true});
  for(const {duration,updates} of JSON.parse(stdout)){
    assert.equal(updates.length,duration<300?0:Math.ceil(duration/25)-1);
    assert.deepEqual(updates,Array.from({length:updates.length},(_,i)=>(i+1)*25));
    assert.ok(updates.every(at=>at>0&&at<duration),'never emit a move after release');
  }
});
