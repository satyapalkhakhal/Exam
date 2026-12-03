// fileSniff: the leading bytes decide what an upload really is; the extension
// alone is never trusted (design §7.1, §7.4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeDispositionName, sniff } from '../src/shared/utils/fileSniff.js';

test('sniff recognises pdf, OLE (old .doc), zip (docx/zip) and the empty zip', () => {
  assert.equal(sniff(Buffer.from('%PDF-1.7\n')), 'pdf');
  assert.equal(sniff(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])), 'ole');
  assert.equal(sniff(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0])), 'zip');
  assert.equal(sniff(Buffer.from([0x50, 0x4b, 0x05, 0x06, 0, 0, 0, 0])), 'zip-empty');
});

test('sniff rejects anything else, and too-short heads', () => {
  assert.equal(sniff(Buffer.from('MZ\x90\x00\x03\x00\x00\x00')), null);
  assert.equal(sniff(Buffer.from('<html>')), null);
  assert.equal(sniff(Buffer.from('%PD')), null);
  assert.equal(sniff(Buffer.alloc(0)), null);
});

test('safeDispositionName strips the path, control characters and quotes', () => {
  assert.equal(safeDispositionName('../a"b\n.pdf'), 'ab.pdf');
  assert.equal(safeDispositionName('C:\\Users\\me\\resume.docx'), 'resume.docx');
  assert.equal(safeDispositionName('  '), 'download');
  assert.equal(safeDispositionName('"\r\n'), 'download');
  assert.equal(safeDispositionName('x'.repeat(300) + '.zip').length, 120);
  assert.equal(safeDispositionName('Résumé – final.pdf'), 'Résumé – final.pdf');
});
