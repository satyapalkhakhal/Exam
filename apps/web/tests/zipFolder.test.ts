// zipFolder: "Choose folder" zips the picked folder in the browser, skipping
// dependency and build folders, with a hard 100 MB stop (design §4, §7.4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { SKIP_DIRS, TooLargeError, zipFolder } from '../src/lib/zipFolder.js';

function file(path: string, content: string | Uint8Array): File {
  const f = new File([content], path.split('/').pop()!);
  Object.defineProperty(f, 'webkitRelativePath', { value: path });
  return f;
}

test('SKIP_DIRS is the agreed list', () => {
  assert.deepEqual(SKIP_DIRS, ['node_modules', '.git', 'venv', '.venv', '__pycache__', 'dist', 'build', '.next', 'target']);
});

test('keeps source files, skips node_modules and .git, reports each skipped folder once', async () => {
  const progress: [number, number][] = [];
  const { blob, skipped } = await zipFolder(
    [
      file('proj/src/a.ts', 'export const a = 1;'),
      file('proj/README.md', '# hi'),
      file('proj/node_modules/x.js', 'junk'),
      file('proj/node_modules/y/z.js', 'junk'),
      file('proj/.git/HEAD', 'ref'),
    ],
    (done, total) => progress.push([done, total]),
  );
  assert.deepEqual(skipped.sort(), ['.git', 'node_modules']);
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(Object.keys(entries).sort(), ['proj/README.md', 'proj/src/a.ts']);
  assert.equal(strFromU8(entries['proj/src/a.ts']!), 'export const a = 1;');
  assert.equal(blob.type, 'application/zip');
  assert.deepEqual(progress.at(-1), [2, 2]);
});

test('over 100 MB after skipping throws TooLargeError before reading anything', async () => {
  const big = file('proj/data.bin', 'x');
  Object.defineProperty(big, 'size', { value: 100 * 1024 * 1024 + 1 });
  await assert.rejects(() => zipFolder([big]), TooLargeError);
  // The same size inside a skipped folder does not count.
  const skippedBig = file('proj/node_modules/huge.bin', 'x');
  Object.defineProperty(skippedBig, 'size', { value: 200 * 1024 * 1024 });
  const { skipped } = await zipFolder([skippedBig, file('proj/a.txt', 'a')]);
  assert.deepEqual(skipped, ['node_modules']);
});

test('nothing left after skipping is an error', async () => {
  await assert.rejects(() => zipFolder([file('proj/node_modules/x.js', 'x')]), /no files/i);
});

test('zips on the main thread: never the worker-based fflate zip (the production CSP blocks blob: workers)', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../src/lib/zipFolder.ts', import.meta.url), 'utf8');
  const imported = /import\s*\{([^}]*)\}\s*from\s*'fflate'/.exec(src)?.[1] ?? '';
  const names = imported.split(',').map((s) => s.trim().replace(/^type\s+/, '')).filter(Boolean);
  for (const workerApi of ['zip', 'AsyncZipDeflate', 'deflate', 'gzip']) assert.ok(!names.includes(workerApi), `imports ${workerApi}`);
});

test('a file above fflate\'s 160 KB worker threshold round-trips intact', async () => {
  const big = new Uint8Array(400_000).map((_, i) => (i * 31) % 251);
  const { blob } = await zipFolder([file('proj/big.bin', big), file('proj/a.txt', 'x')]);
  const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(entries['proj/big.bin'], big);
  assert.equal(strFromU8(entries['proj/a.txt']!), 'x');
});

test('takePickedFiles copies the files before clearing the input (Chrome empties the held FileList on clear)', async () => {
  const { takePickedFiles } = await import('../src/lib/zipFolder.js');
  const a = new File(['1'], 'a.txt');
  const b = new File(['2'], 'b.txt');
  // Mimics Chrome: the FileList object the handler holds is emptied when value is cleared.
  const list: File[] = [a, b];
  const input = {
    get files() {
      return Object.assign([...list].length ? list : [], { item: (i: number) => list[i] ?? null }) as unknown as FileList;
    },
    set value(v: string) {
      if (v === '') list.length = 0;
    },
  };
  const picked = takePickedFiles(input as unknown as HTMLInputElement);
  assert.deepEqual(picked, [a, b]);
  assert.equal(list.length, 0, 'the input was cleared so the same folder can be picked again');
  assert.deepEqual(takePickedFiles(null), []);
});
