import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { scanRecordingDependencies } from '../dist/recording-dependencies.js';

const recordingId = 'c02131b' + '4'.repeat(25);

async function repositoryFixture(t) {
  const temporary = await mkdtemp(path.join(os.tmpdir(), 'windows-phone-dependency-test-'));
  const root = path.join(temporary, 'repository');
  const sessionDirectory = path.join(root, 'reference-assets', 'emulator-recordings', `native-${recordingId}`);
  await mkdir(sessionDirectory, { recursive: true });
  t.after(async () => {
    const resolved = path.resolve(temporary);
    assert.equal(path.dirname(resolved), path.resolve(os.tmpdir()));
    assert.match(path.basename(resolved), /^windows-phone-dependency-test-/);
    await rm(resolved, { recursive: true, force: true });
  });
  const file = async (relative, body) => {
    const filename = path.resolve(root, relative);
    const within = path.relative(root, filename);
    assert.ok(within && within !== '..' && !within.startsWith('..' + path.sep) && !path.isAbsolute(within));
    await mkdir(path.dirname(filename), { recursive: true });
    await writeFile(filename, body);
    return filename;
  };
  const scan = (options = {}) => scanRecordingDependencies({ recordingId, sessionDirectory }, { ...options, repositoryRoot: root });
  return { temporary, root, sessionDirectory, file, scan };
}

test('the repository scanner finds complete IDs and seven-character prefixes with usable locations', async (t) => {
  const f = await repositoryFixture(t);
  await f.file('src/native-case.ts', `// Native reference\nexport const source = '${recordingId.toUpperCase()}';\n`);
  await f.file('src/short-case.ts', '// Nativec02131b supplies the animation timing.\n');
  await f.file('src/unrelated.ts', '// Another recording: deadbee01234567890123456789012345\n');
  const result = await f.scan();
  assert.equal(result.complete, true);
  assert.deepEqual(result.references, [
    { path: 'src/native-case.ts', line: 2, kind: 'code', match: 'recording-id' },
    { path: 'src/short-case.ts', line: 1, kind: 'code', match: 'prefix' },
  ]);
  assert.ok(result.notes.some((note) => /prefix.*ambiguous/i.test(note)));
  assert.equal(result.scannedFiles, 3);
});

test('fixture JSON, tests, analysis and documentation are reported distinctly', async (t) => {
  const f = await repositoryFixture(t);
  await f.file('test/fixtures/native-case.json', JSON.stringify({ expected: { recordingId }, steps: [1, 2] }));
  await f.file('src/native.test.ts', `assert.equal(recordingId, '${recordingId}');\n`);
  await f.file('reference-assets/native-analysis.json', JSON.stringify({ reference: recordingId }));
  await f.file('docs/recording.md', `# Animation reference\n\nUse ${recordingId}.\n`);
  await f.file('config/cases.json', JSON.stringify({ recording: recordingId }));
  const result = await f.scan();
  assert.equal(result.complete, true);
  assert.deepEqual(new Map(result.references.map(({ path: filename, kind }) => [filename, kind])), new Map([
    ['config/cases.json', 'config'], ['docs/recording.md', 'documentation'],
    ['reference-assets/native-analysis.json', 'analysis'], ['src/native.test.ts', 'test'],
    ['test/fixtures/native-case.json', 'fixture'],
  ]));
  assert.equal(result.references.find((entry) => entry.path === 'test/fixtures/native-case.json').line, 1);
  assert.equal(result.references.find((entry) => entry.path === 'docs/recording.md').line, 3);
});

test('native evidence and generated outputs do not count as repository dependencies', async (t) => {
  const f = await repositoryFixture(t);
  for (const filename of [
    `reference-assets/emulator-recordings/native-${recordingId}/manifest.json`,
    'reference-assets/emulator-recordings/another-native-case/scenario.json',
    'dist/index.js', 'nested/build/generated.ts', 'dist-preview/bundle.js',
    'test-results-latest/report.json', 'playwright-report/index.html',
    'node_modules/example/index.js', '.git/config', 'package-lock.json',
  ]) await f.file(filename, JSON.stringify({ recordingId }));
  await f.file('src/real-consumer.ts', `export const reference = '${recordingId}';\n`);
  const result = await f.scan();
  assert.equal(result.complete, true);
  assert.deepEqual(result.references.map((entry) => entry.path), ['src/real-consumer.ts']);
  assert.equal(result.scannedFiles, 1);
});

test('directory junctions cannot introduce references from outside the repository', async (t) => {
  const f = await repositoryFixture(t);
  const outside = path.join(f.temporary, 'outside');
  await mkdir(outside);
  await writeFile(path.join(outside, 'private.ts'), `export const reference = '${recordingId}';\n`);
  try { await symlink(outside, path.join(f.root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('This host does not permit test directory links.'); return; }
    throw error;
  }
  await f.file('src/ordinary.ts', '// No recording reference.\n');
  const result = await f.scan();
  assert.deepEqual(result.references, []);
  assert.equal(result.scannedFiles, 1);
});

test('file symlinks are never read as dependency evidence', async (t) => {
  const f = await repositoryFixture(t);
  const outside = path.join(f.temporary, 'private.ts');
  await writeFile(outside, `export const reference = '${recordingId}';\n`);
  try { await symlink(outside, path.join(f.root, 'linked.ts'), 'file'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('This host does not permit test file links.'); return; }
    throw error;
  }
  const result = await f.scan();
  assert.deepEqual(result.references, []);
  assert.equal(result.scannedFiles, 0);
});

test('file, byte and reference scan limits report incomplete results', async (t) => {
  await t.test('file count', async (t) => {
    const f = await repositoryFixture(t);
    await f.file('a.ts', `// ${recordingId}\n`);
    await f.file('b.ts', `// ${recordingId}\n`);
    const result = await f.scan({ maxFiles: 1 });
    assert.equal(result.complete, false);
    assert.equal(result.scannedFiles, 1);
    assert.equal(result.references.length, 1);
  });
  await t.test('single file size', async (t) => {
    const f = await repositoryFixture(t);
    await f.file('large.ts', `// ${recordingId}\n`);
    const result = await f.scan({ maxFileBytes: 8 });
    assert.equal(result.complete, false);
    assert.equal(result.scannedFiles, 0);
    assert.deepEqual(result.references, []);
  });
  await t.test('total bytes', async (t) => {
    const f = await repositoryFixture(t);
    await f.file('a.ts', '1234');
    await f.file('b.ts', '5678');
    const result = await f.scan({ maxTotalBytes: 6 });
    assert.equal(result.complete, false);
    assert.equal(result.scannedFiles, 1);
    assert.equal(result.scannedBytes, 4);
  });
  await t.test('reference count', async (t) => {
    const f = await repositoryFixture(t);
    await f.file('a.ts', `// ${recordingId}\n// ${recordingId}\n`);
    const result = await f.scan({ maxReferences: 1 });
    assert.equal(result.complete, false);
    assert.equal(result.references.length, 1);
  });
});
