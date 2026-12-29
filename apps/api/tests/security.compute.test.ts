// The security report rules (BRD 2.0): who is listed, the device trail, and that people
// outside the selection are counted but never named.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviceTrail, securityReport, type SecurityAttempt } from '../src/modules/security/security.compute.js';
import type { CandidateFlags } from '../src/modules/exam/flagScore.js';

const T0 = Date.parse('2026-12-01T09:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000);
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const PHONE = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const attempt = (id: string, p: Partial<SecurityAttempt> = {}): SecurityAttempt => ({
  candidateId: id, candidateCode: id, fullName: `Name ${id}`, collegeShortCode: 'X', batch: 'B', startedAt: at(0), submittedAt: at(60), startIp: '10.0.0.1', userAgent: WIN, pauseCount: 0, cameraProblems: 0, events: [], ...p,
});
const flags = (integrity: Partial<CandidateFlags['integrity']> = {}, location: CandidateFlags['location'] = []): CandidateFlags => ({
  integrity: { pasteAttempts: 0, bulkInsert: 0, tabHidden: 0, blur: 0, ipChanges: 0, ...integrity }, location, nearbyCount: 0,
});
const event = (eventType: string, min: number, ip = '10.0.0.1', userAgent: string | null = WIN) => ({ eventType, ip, userAgent, createdAt: at(min) });

test('device trail: new devices and networks are marked once, sign-ins outside the exam are left out', () => {
  const t = deviceTrail(attempt('A', {
    events: [event('OTP_VERIFIED', -5), event('OTP_VERIFIED', 10, '10.0.0.2', PHONE), event('SESSION_TAKEOVER', 11, '10.0.0.2', PHONE), event('SESSION_TAKEOVER', 20), event('OTP_VERIFIED', 61)],
  }));
  assert.deepEqual([t.devices, t.ips], [2, 2]);
  assert.deepEqual(t.steps.map((s) => [s.kind, s.newDevice, s.newIp]), [['STARTED', false, false], ['SIGNED_IN', true, true], ['REOPENED', false, false], ['REOPENED', false, false]]);
  assert.equal(t.steps[0]!.device, 'Chrome on Windows');
  assert.match(t.steps[1]!.device, /on Android$/);
});

test('an open exam counts sign-ins up to now', () => {
  assert.equal(deviceTrail(attempt('A', { submittedAt: null, events: [event('OTP_VERIFIED', 500)] })).steps.length, 2);
});

test('who is listed: flags, pauses, reopened or signed in again; not an odd tab switch or lost focus', () => {
  const r = securityReport(
    [attempt('C1'), attempt('C2'), attempt('C3', { pauseCount: 1, cameraProblems: 4 }), attempt('C4', { events: [event('SESSION_TAKEOVER', 5)] }), attempt('C5')],
    new Map([['C1', flags({ tabHidden: 2, blur: 9 })], ['C2', flags({ tabHidden: 3 })], ['C3', flags()], ['C4', flags()], ['C5', flags({ pasteAttempts: 4 })]]),
  );
  assert.equal(r.started, 5);
  assert.deepEqual(r.suspicious.map((s) => [s.candidateCode, s.flagScore]), [['C5', 4], ['C2', 1], ['C3', 0], ['C4', 0]]);
  assert.deepEqual(r.devices.map((d) => d.candidateCode), ['C4']);
});

test('shared networks and nearby starts: outsiders are counted, never listed', () => {
  const shared = { code: 'SHARED_IP', ip: '10.0.0.1', count: 5 } as const;
  const r = securityReport(
    [attempt('C10'), attempt('C2')],
    new Map([
      ['C10', flags({}, [shared, { code: 'NEARBY_CANDIDATES', withCandidateIds: ['C2', 'other-department'], meters: 12 }, { code: 'LOGIN_START_DISTANCE', km: 80 }])],
      ['C2', flags({}, [shared])],
    ]),
  );
  assert.deepEqual(r.networks.map((n) => [n.ip, n.total, n.candidates.map((c) => c.candidateCode)]), [['10.0.0.1', 5, ['C2', 'C10']]]);
  assert.deepEqual(r.nearby.map((n) => [n.candidateCode, n.total, n.closestMeters, n.with.map((w) => w.candidateCode)]), [['C10', 2, 12, ['C2']]]);
  assert.equal(r.suspicious.find((s) => s.candidateCode === 'C10')!.farFromLoginKm, 80);
  assert.ok(!JSON.stringify(r).includes('other-department'));
});
