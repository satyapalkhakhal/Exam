// The admin project viewer's zip reading: listing, text vs binary, size cap, bad zips.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strToU8, zipSync } from 'fflate';
import { decodeText, listZipFiles, readZipFile, ZipUnreadableError } from '../src/modules/projects/zipViewer.js';
import { createZipCache } from '../src/modules/projects/projects.service.js';

const zip = zipSync({
  'app/README.md': strToU8('# Hello\n'),
  'app/src/index.js': strToU8('export const a = 1;\n'),
  'app/src/': new Uint8Array(),
  'app/logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2]),
  'app/big.txt': strToU8('x'.repeat(200)),
  '__MACOSX/app/._README.md': strToU8('junk'),
  'app/.DS_Store': strToU8('junk'),
});

test('listZipFiles: files only, sorted, OS clutter left out, sizes uncompressed', () => {
  const { files, truncated } = listZipFiles(zip, 100);
  assert.equal(truncated, false);
  assert.deepEqual(files, [
    { path: 'app/big.txt', size: 200 },
    { path: 'app/logo.png', size: 8 },
    { path: 'app/README.md', size: 8 },
    { path: 'app/src/index.js', size: 20 },
  ]);
});

test('listZipFiles: caps the list and says so', () => {
  const { files, truncated } = listZipFiles(zip, 2);
  assert.equal(files.length, 2);
  assert.equal(truncated, true);
});

test('readZipFile: text, binary, too large, missing, clutter', () => {
  assert.deepEqual(readZipFile(zip, 'app/src/index.js', 1000), { path: 'app/src/index.js', size: 20, content: 'export const a = 1;\n', skipped: null });
  assert.deepEqual(readZipFile(zip, 'app/logo.png', 1000), { path: 'app/logo.png', size: 8, content: null, skipped: 'BINARY' });
  assert.deepEqual(readZipFile(zip, 'app/big.txt', 100), { path: 'app/big.txt', size: 200, content: null, skipped: 'TOO_LARGE' });
  assert.equal(readZipFile(zip, 'app/nope.txt', 1000), null);
  assert.equal(readZipFile(zip, '__MACOSX/app/._README.md', 1000), null);
});

test('a file that is not a zip throws ZipUnreadableError', () => {
  const junk = new Uint8Array([0x50, 0x4b, 0x03, 0x04, ...new Array<number>(100).fill(7)]);
  assert.throws(() => listZipFiles(junk, 10), ZipUnreadableError);
});

test('decodeText: UTF-8 with BOM dropped; invalid UTF-8 or NUL is binary', () => {
  assert.equal(decodeText(new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69])), 'hi');
  assert.equal(decodeText(strToU8('नमस्ते')), 'नमस्ते');
  assert.equal(decodeText(new Uint8Array([0xff, 0xfe, 0x41])), null);
  assert.equal(decodeText(new Uint8Array([0x41, 0x00, 0x42])), null);
});

test('createZipCache: least recently used goes first; oversized never cached', () => {
  const cache = createZipCache(10);
  cache.set('a', new Uint8Array(4));
  cache.set('b', new Uint8Array(4));
  assert.ok(cache.get('a')); // a is now most recent
  cache.set('c', new Uint8Array(4)); // 12 > 10: evicts b
  assert.equal(cache.get('b'), undefined);
  assert.ok(cache.get('a'));
  assert.ok(cache.get('c'));
  cache.set('huge', new Uint8Array(11));
  assert.equal(cache.get('huge'), undefined);
});
