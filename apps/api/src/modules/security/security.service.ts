// modules/security/security.service.ts
// The security report of one TEST round, or one of its drives, and its Excel file. The route
// scopes an HOD by the round, so a drive must belong to that round.

import { DEVICE_STEP_LABELS, type AnalyticsQuery, type SecurityPersonDto, type SecurityReportDto } from '@exam/shared';
import { testDrivesOf } from '../analytics/index.js';
import type { CandidateFlags } from '../exam/index.js';
import { formatIst } from '../messaging/candidateEmails.js';
import type { SheetSpec } from '../results/index.js';
import type { ResultsRepository } from '../results/results.repository.js';
import { securityReport } from './security.compute.js';
import type { SecurityRepository } from './security.repository.js';

export interface SecurityDeps {
  repo: SecurityRepository;
  results: Pick<ResultsRepository, 'drives'>;
  getFlagsBatch: (candidateIds: string[]) => Promise<Map<string, CandidateFlags>>;
}

const PERSON = [{ header: 'Candidate code', width: 18 }, { header: 'Name', width: 28 }, { header: 'College' }, { header: 'Batch' }];
const cells = (p: SecurityPersonDto) => [p.candidateCode, p.fullName, p.collegeShortCode, p.batch];
/** India time as text: a bare Excel date would lose the time of day. */
const ist = (iso: string) => formatIst(new Date(iso));

export function createSecurityService({ repo, results, getFlagsBatch }: SecurityDeps) {
  async function load(q: AnalyticsQuery) {
    const drives = await testDrivesOf(results, q);
    const attempts = await repo.attempts(drives.map((d) => d.id));
    return { drive: drives[0]!, report: securityReport(attempts, await getFlagsBatch(attempts.map((a) => a.candidateId))) };
  }

  const report = async (q: AnalyticsQuery): Promise<SecurityReportDto> => (await load(q)).report;

  async function sheets(q: AnalyticsQuery): Promise<{ label: string; sheets: SheetSpec[] }> {
    const { drive, report: r } = await load(q);
    const headers = (...names: string[]) => names.map((header) => ({ header }));
    return {
      label: `${drive.jobRoleName} round ${drive.roundNumber}`,
      sheets: [
        {
          name: 'Suspicious activity',
          columns: [...PERSON, ...headers('Flags', 'Blocked copy / paste', 'Bulk inserts', 'Tab switches', 'Focus losses', 'Camera problems', 'Camera pauses', 'Exam reopened', 'IP changes', 'Signed in again', 'Km from login')],
          rows: r.suspicious.map((s) => [...cells(s), s.flagScore, s.blockedActions, s.bulkInserts, s.tabSwitches, s.focusLosses, s.cameraProblems, s.cameraPauses, s.reopened, s.ipChanges, s.signIns, s.farFromLoginKm]),
        },
        {
          name: 'Shared networks',
          columns: [{ header: 'IP address', width: 22 }, ...headers('Candidates on it'), ...PERSON, { header: 'Started at', width: 26 }],
          rows: r.networks.flatMap((n) => n.candidates.map((c) => [n.ip, n.total, ...cells(c), ist(c.startedAt)])),
        },
        {
          name: 'Nearby starts',
          columns: [...PERSON, { header: 'Started at', width: 26 }, ...headers('Closest (m)', 'Candidates nearby'), { header: 'Nearby in this selection', width: 50 }],
          rows: r.nearby.map((n) => [...cells(n), ist(n.startedAt), n.closestMeters, n.total, n.with.map((w) => w.candidateCode).join(', ')]),
        },
        {
          name: 'Device changes',
          columns: [...PERSON, { header: 'Time', width: 26 }, { header: 'Event', width: 20 }, { header: 'Device', width: 28 }, { header: 'IP address', width: 22 }, ...headers('New device', 'New network')],
          rows: r.devices.flatMap((d) => d.steps.map((s) => [...cells(d), ist(s.at), DEVICE_STEP_LABELS[s.kind], s.device, s.ip, s.newDevice ? 'Yes' : '', s.newIp ? 'Yes' : ''])),
        },
      ],
    };
  }

  return { report, sheets };
}

export type SecurityService = ReturnType<typeof createSecurityService>;
