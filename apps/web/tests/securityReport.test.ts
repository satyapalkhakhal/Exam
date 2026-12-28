import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SecurityPersonDto, SecurityReportDto } from '@exam/shared';
import { outsideNote, searchReport } from '../src/lib/securityReport';

const p = (code: string, fullName: string): SecurityPersonDto => ({ candidateId: code, candidateCode: code, fullName, collegeShortCode: 'X', batch: 'B' });
const [asha, ravi] = [p('C-1', 'Asha'), p('C-2', 'Ravi')];
const at = '2026-12-01T09:00:00Z';
const zero = { flagScore: 1, blockedActions: 1, bulkInserts: 0, tabSwitches: 0, focusLosses: 0, cameraProblems: 0, cameraPauses: 0, reopened: 0, ipChanges: 0, signIns: 0, farFromLoginKm: null };
const report: SecurityReportDto = {
  started: 2,
  suspicious: [{ ...asha, ...zero }, { ...ravi, ...zero }],
  networks: [{ ip: '10.0.0.1', total: 3, candidates: [{ ...asha, startedAt: at }, { ...ravi, startedAt: at }] }],
  nearby: [{ ...asha, startedAt: at, closestMeters: 5, total: 1, with: [ravi] }],
  devices: [{ ...ravi, devices: 1, ips: 1, steps: [{ at, kind: 'STARTED', ip: '10.0.0.9', device: 'Chrome on Windows', newDevice: false, newIp: false }] }],
};
const sizes = (r: SecurityReportDto) => [r.suspicious.length, r.networks.length, r.nearby.length, r.devices.length];

test('search by name or code; a network or nearby row stays whole when one person matches', () => {
  assert.equal(searchReport(report, '  '), report);
  assert.deepEqual(sizes(searchReport(report, 'ravi')), [1, 1, 1, 1]);
  assert.equal(searchReport(report, 'ravi').networks[0]!.candidates.length, 2);
  assert.deepEqual(sizes(searchReport(report, 'c-1')), [1, 1, 1, 0]);
  assert.deepEqual(sizes(searchReport(report, 'nobody')), [0, 0, 0, 0]);
});

test('search by IP covers networks and device changes', () => {
  assert.deepEqual(sizes(searchReport(report, '10.0.0.1')), [0, 1, 0, 0]);
  assert.deepEqual(sizes(searchReport(report, '10.0.0.9')), [0, 0, 0, 1]);
});

test('people outside the selection are only counted', () => {
  assert.equal(outsideNote(5, 3), '2 more outside this selection');
  assert.equal(outsideNote(3, 3), null);
});
