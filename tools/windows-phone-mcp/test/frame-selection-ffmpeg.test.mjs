import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import test from 'node:test';
import { buildFrameSelectExpression } from '../dist/recording-analysis.js';

const ffmpeg = process.env.WINDOWS_PHONE_FFMPEG_PATH ?? 'D:\\Program Files\\ShareX\\ffmpeg.exe';
test('the full 120-frame export selection parses in FFmpeg and retains the requested source samples', {
  skip: !existsSync(ffmpeg) && 'No configured local FFmpeg fixture executable', timeout: 15_000,
}, async () => {
  const indices = Array.from({ length: 120 }, (_, index) => index + (index >= 60 ? 5 : 0));
  const expression = buildFrameSelectExpression(indices);
  const child = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-f', 'lavfi', '-i', 'color=c=red:s=8x8:r=1:d=130',
    '-vf', `select='${expression}'`, '-fps_mode', 'passthrough', '-f', 'framehash', '-'], { windowsHide: true, shell: false });
  let stdout = '', stderr = '';
  child.stdout.on('data', (chunk) => { stdout += chunk; });
  child.stderr.on('data', (chunk) => { stderr += chunk; });
  const code = await new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  assert.equal(code, 0, stderr);
  const pts = stdout.split(/\r?\n/).filter((line) => /^0,/.test(line)).map((line) => Number(line.split(',')[2].trim()));
  assert.deepEqual(pts, indices);
  assert.throws(() => buildFrameSelectExpression([]), /1 to 120/);
  assert.throws(() => buildFrameSelectExpression([...indices, 126]), /1 to 120/);
});
