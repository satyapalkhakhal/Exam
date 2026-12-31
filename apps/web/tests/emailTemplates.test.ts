import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  insertAtCursor, unknownPlaceholders, nextRoundPayload, nextRoundLinkError, skipReasonLabel, placeholderText, EMPTY_NEXT_ROUND, decisionSkipLabel, templateForResult, decisionTitle, attachmentFileError, formatFileSize,
} from '../src/lib/emailTemplates.js';

test('insertAtCursor inserts and replaces a selection', () => {
  assert.deepEqual(insertAtCursor('Hi ,', 3, 3, '{firstName}'), { text: 'Hi {firstName},', cursor: 14 });
  assert.deepEqual(insertAtCursor('Hi XX!', 3, 5, '{role}'), { text: 'Hi {role}!', cursor: 9 });
  assert.equal(insertAtCursor('ab', 99, 99, 'X').text, 'abX');
});

test('placeholderText wraps once', () => {
  assert.equal(placeholderText('role'), '{role}');
  assert.equal(placeholderText('{role}'), '{role}');
});

test('unknownPlaceholders lists distinct unknown tokens', () => {
  const allowed = ['firstName', '{role}'];
  assert.deepEqual(unknownPlaceholders('Hi {firstName}, {role} {foo} {foo} {}', allowed), ['{foo}', '{}']);
  assert.deepEqual(unknownPlaceholders('plain', allowed), []);
});

test('nextRoundPayload drops blanks and converts IST to ISO', () => {
  assert.equal(nextRoundPayload(EMPTY_NEXT_ROUND), undefined);
  const p = nextRoundPayload({ ...EMPTY_NEXT_ROUND, name: ' Interview ', scheduledAt: '2026-11-10T10:00', confirmBy: '2026-11-08T18:30' });
  assert.deepEqual(p, { name: 'Interview', scheduledAt: '2026-11-10T04:30:00.000Z', confirmBy: '2026-11-08T13:00:00.000Z' });
});

test('nextRoundLinkError requires https', () => {
  assert.equal(nextRoundLinkError(''), null);
  assert.equal(nextRoundLinkError('https://meet.example.com/x'), null);
  assert.equal(nextRoundLinkError('http://x.com'), 'The link must start with https://');
  assert.equal(nextRoundLinkError('nope'), 'Enter a valid link');
});

test('skipReasonLabel is plain words', () => {
  assert.equal(skipReasonLabel('ALREADY_SENT'), 'Already received this email');
});

test('skipReasonLabel covers NOT_REJECTED', () => {
  assert.equal(skipReasonLabel('NOT_REJECTED'), 'Is not rejected');
});

test('decisionSkipLabel is plain words for the three reasons', () => {
  assert.equal(decisionSkipLabel('NOT_FOUND'), 'Not found');
  assert.equal(decisionSkipLabel('NOT_EVALUATED'), 'Not evaluated yet');
  assert.equal(decisionSkipLabel('ALREADY_DECIDED'), 'Already has this result');
});

test('templateForResult picks the email matching the result', () => {
  assert.equal(templateForResult('SHORTLISTED'), 'SHORTLISTED');
  assert.equal(templateForResult('REJECTED'), 'REJECTED');
  assert.equal(templateForResult(null), 'SUBMISSION_RECEIVED');
});

test('decisionTitle uses the count it is given (frozen at submit), singular and plural', () => {
  assert.equal(decisionTitle('SHORTLISTED', 1), 'Shortlist 1 candidate');
  assert.equal(decisionTitle('REJECTED', 12), 'Reject 12 candidates');
});

test('attachmentFileError mirrors the upload rules', () => {
  assert.equal(attachmentFileError({ name: 'Task.PDF', size: 10 }), null);
  assert.equal(attachmentFileError({ name: 'brief.docx', size: 5 * 1024 * 1024 }), null);
  assert.match(attachmentFileError({ name: 'run.exe', size: 10 }) ?? '', /PDF, Word/);
  assert.match(attachmentFileError({ name: 'noext', size: 10 }) ?? '', /PDF, Word/);
  assert.match(attachmentFileError({ name: 'big.zip', size: 5 * 1024 * 1024 + 1 }) ?? '', /5 MB/);
  assert.match(attachmentFileError({ name: 'a.pdf', size: 0 }) ?? '', /empty/);
});

test('formatFileSize', () => {
  assert.equal(formatFileSize(300), '1 KB');
  assert.equal(formatFileSize(340 * 1024), '340 KB');
  assert.equal(formatFileSize(1.25 * 1024 * 1024), '1.3 MB');
});

test('round details templates: variant, payload and missing fields', async () => {
  const { nextRoundVariant, nextRoundFor, nextRoundMissing } = await import('../src/lib/emailTemplates.js');
  assert.equal(nextRoundVariant('EXAM_DETAILS'), 'instructions');
  assert.equal(nextRoundVariant('TIMING_UPDATED'), 'instructions');
  assert.equal(nextRoundVariant('INTERVIEW_INVITE'), 'interview');
  assert.equal(nextRoundVariant('REJECTED'), null);
  const f = { ...EMPTY_NEXT_ROUND, instructions: ' Bring ID ', venue: ' Hall A ', scheduledAt: '2026-12-20T10:00' };
  assert.deepEqual(nextRoundFor('EXAM_DETAILS', f), { instructions: 'Bring ID' });
  assert.equal(nextRoundFor('EXAM_DETAILS', EMPTY_NEXT_ROUND), undefined);
  assert.equal(nextRoundFor('REJECTED', f), undefined);
  assert.equal(nextRoundFor('INTERVIEW_INVITE', f)?.venue, 'Hall A');
  assert.match(nextRoundMissing('INTERVIEW_INVITE', EMPTY_NEXT_ROUND) ?? '', /date and time/);
  assert.match(nextRoundMissing('INTERVIEW_INVITE', { ...EMPTY_NEXT_ROUND, scheduledAt: '2026-12-20T10:00' }) ?? '', /venue/);
  assert.equal(nextRoundMissing('INTERVIEW_INVITE', f), null);
  assert.equal(nextRoundMissing('EXAM_DETAILS', EMPTY_NEXT_ROUND), null);
});

test('new skip reasons have plain labels', () => {
  assert.equal(skipReasonLabel('WRONG_ROUND'), 'Not in a round this email fits');
  assert.equal(decisionSkipLabel('HOD_DECIDES'), 'The department HOD decides');
  assert.equal(decisionSkipLabel('OTHER_DEPARTMENT'), 'Belongs to another department');
});

test('decisionTitle says Select for an interview round', () => {
  assert.equal(decisionTitle('SHORTLISTED', 2, true), 'Select 2 candidates');
  assert.equal(decisionTitle('REJECTED', 1, true), 'Reject 1 candidate');
});
