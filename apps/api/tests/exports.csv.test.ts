import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { csvField, exportFileName, toCsvTable, writeCsv, type SheetSpec } from '../src/modules/results/exports.js';

const sheet = (name: string, headers: string[], rows: SheetSpec['rows']): SheetSpec => ({ name, columns: headers.map((header) => ({ header })), rows });

test('csvField: quotes, formula guard, dates, nulls', () => {
  assert.equal(csvField(null), '');
  assert.equal(csvField(12.5), '12.5');
  assert.equal(csvField('a,b'), '"a,b"');
  assert.equal(csvField('say "hi"'), '"say ""hi"""');
  assert.equal(csvField('line\nbreak'), '"line\nbreak"');
  assert.equal(csvField('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(csvField(new Date('2026-12-01T10:00:00Z')), '2026-12-01T10:00:00.000Z');
});

test('toCsvTable: one sheet has no Sheet column', () => {
  const t = toCsvTable([sheet('Only', ['A', 'B'], [[1, 2]])]);
  assert.deepEqual(t.header, ['A', 'B']);
  assert.deepEqual(t.rows, [[1, 2]]);
});

test('toCsvTable: sheets with different columns merge in order, values land under their header', () => {
  const t = toCsvTable([
    sheet('Drive 1', ['Code', 'Q1 marks', 'Total'], [['C1', 5, 5]]),
    sheet('Drive 2', ['Code', 'Q1 marks', 'Q2 marks', 'Total'], [['C2', 3, 4, 7]]),
  ]);
  assert.deepEqual(t.header, ['Sheet', 'Code', 'Q1 marks', 'Q2 marks', 'Total']);
  assert.deepEqual(t.rows, [
    ['Drive 1', 'C1', 5, null, 5],
    ['Drive 2', 'C2', 3, 4, 7],
  ]);
});

test('writeCsv: BOM, CRLF rows; file name gets the format', async () => {
  const out = new PassThrough();
  const chunks: Buffer[] = [];
  out.on('data', (c: Buffer) => chunks.push(c));
  await writeCsv(out, [sheet('S', ['Name', 'Note'], [['Asha', 'a, b']])]);
  assert.equal(Buffer.concat(chunks).toString('utf8'), '﻿Name,Note\r\nAsha,"a, b"\r\n');
  assert.match(exportFileName('results', 'Data Analyst', new Date('2026-12-01T00:00:00Z'), 'csv'), /^results-data-analyst-2026-12-01\.csv$/);
});
