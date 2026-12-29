// Camera proctoring: the HOD alert email and who gets it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPauseAlertEmail, createPauseAlert } from '../src/modules/proctoring/pauseAlert.js';

const paused = {
  attemptId: 'a1',
  candidateId: 'c1',
  candidateCode: 'DEMO001',
  fullName: 'Demo <One>',
  jobRole: 'Backend Engineer',
  roundNumber: 1,
  driveName: 'Backend Engineer · Round 1 · DEMO · Demo',
  reason: 'FACE_MISSING' as const,
  pausedAt: '2026-12-20T08:00:05.000Z',
  remainingMs: 754_000,
  pauseCount: 2,
  snapshotId: null,
};

test('the alert names the candidate, the reason, the IST time, the time left and links to the candidate', () => {
  const e = buildPauseAlertEmail({ ...paused, recipientName: 'Meera', link: 'https://exam.test/admin/candidates/c1' });
  assert.equal(e.subject, 'Exam paused: Demo <One> (DEMO001)');
  assert.match(e.text, /Face not visible to the camera for 2 seconds/);
  assert.match(e.text, /1:30:05 pm IST/i);
  assert.match(e.text, /12 min 34 s/);
  assert.match(e.text, /Pauses so far: 2/);
  assert.match(e.text, /https:\/\/exam\.test\/admin\/candidates\/c1/);
  assert.ok(e.html.includes('Demo &#60;One&#62;') && !e.html.includes('<One>'), 'names are escaped');
});

test('sendPauseAlert mails every recipient, survives a failed send, and does nothing once the exam is no longer paused', async () => {
  const sent: string[] = [];
  const alert = createPauseAlert({
    pausedAttempt: async (id) => (id === 'a1' ? { ...paused, departmentId: 'd1' } : null),
    recipients: async (dept) => (dept === 'd1' ? [{ email: 'hod@x.test', name: 'HOD' }, { email: 'bad@x.test', name: 'Bad' }] : []),
    send: async (m) => {
      if (m.to === 'bad@x.test') throw new Error('mailbox full');
      sent.push(m.to);
    },
    webUrl: 'https://exam.test/',
  });
  assert.equal(await alert('a1'), 1);
  assert.deepEqual(sent, ['hod@x.test']);
  assert.equal(await alert('gone'), 0);
});
