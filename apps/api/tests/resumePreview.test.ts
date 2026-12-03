// Admin resume preview: ?inline=1 opens a stored PDF in the browser tab; every
// other type (and a PDF without the flag) still downloads as an attachment.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough, Readable } from 'node:stream';
import type { Request, Response } from 'express';
import { previewInline, sendAttachment } from '../src/modules/resumes/resumes.controller.js';

const req = (query: Record<string, string>) => ({ query }) as unknown as Request;

test('previewInline: only a PDF with ?inline=1', () => {
  assert.equal(previewInline(req({ inline: '1' }), 'application/pdf'), true);
  assert.equal(previewInline(req({}), 'application/pdf'), false);
  assert.equal(previewInline(req({ inline: 'true' }), 'application/pdf'), false);
  assert.equal(previewInline(req({ inline: '1' }), 'application/msword'), false);
  assert.equal(
    previewInline(req({ inline: '1' }), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'),
    false,
  );
});

function fakeRes() {
  const headers = new Map<string, string>();
  const sink = new PassThrough();
  sink.resume();
  return Object.assign(sink, {
    status() { return this; },
    attachment(name: string) { headers.set('content-disposition', `attachment; filename="${name}"`); return this; },
    setHeader(k: string, v: string) { headers.set(k.toLowerCase(), v); return this; },
    getHeader(k: string) { return headers.get(k.toLowerCase()); },
    headers,
  });
}

test('sendAttachment: inline swaps only the disposition type and keeps nosniff', async () => {
  const res = fakeRes();
  await sendAttachment(res as unknown as Response, { stream: Readable.from(['%PDF-1.7']), fileName: 'cv.pdf', mimeType: 'application/pdf' }, { inline: true });
  assert.equal(res.headers.get('content-disposition'), 'inline; filename="cv.pdf"');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
});

test('sendAttachment: default is still an attachment', async () => {
  const res = fakeRes();
  await sendAttachment(res as unknown as Response, { stream: Readable.from(['x']), fileName: 'cv.docx', mimeType: 'application/msword' });
  assert.match(res.headers.get('content-disposition') ?? '', /^attachment;/);
});
