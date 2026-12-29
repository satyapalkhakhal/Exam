// modules/security/security.compute.ts
// The security report (BRD 2.0) from data already loaded: pure, so the rules are unit tested.
// The location flags (shared IP, nearby start, far from login) are the exam module's own, so
// this page and the flags on the other admin lists always agree.

import type { DeviceStepKind, DeviceTrailDto, NearbyStartDto, SecurityPersonDto, SecurityReportDto, SharedNetworkDto, SuspiciousCandidateDto } from '@exam/shared';
import { describeUserAgent } from '../../shared/utils/clientInfo.js';
import { flagScore, type CandidateFlags } from '../exam/flagScore.js';

export interface SecurityAttempt extends SecurityPersonDto {
  startedAt: Date;
  /** When it was submitted; null while it is still open. */
  submittedAt: Date | null;
  startIp: string;
  userAgent: string;
  pauseCount: number;
  cameraProblems: number;
  /** SESSION_TAKEOVER, IP_CHANGED and OTP_VERIFIED rows, oldest first. */
  events: { eventType: string; ip: string; userAgent: string | null; createdAt: Date }[];
}

const STEP: Record<string, DeviceStepKind> = { SESSION_TAKEOVER: 'REOPENED', IP_CHANGED: 'IP_CHANGED', OTP_VERIFIED: 'SIGNED_IN' };

const personOf = ({ candidateId, candidateCode, fullName, collegeShortCode, batch }: SecurityPersonDto): SecurityPersonDto => ({ candidateId, candidateCode, fullName, collegeShortCode, batch });
const byCode = (a: SecurityPersonDto, b: SecurityPersonDto) => a.candidateCode.localeCompare(b.candidateCode, 'en', { numeric: true });

/** The start and everything after it that could mean another device or network. Sign-ins outside the exam are left out. */
export function deviceTrail(a: SecurityAttempt): DeviceTrailDto {
  const devices = new Set<string>();
  const ips = new Set<string>();
  const rows = [
    { kind: 'STARTED' as DeviceStepKind, ip: a.startIp, userAgent: a.userAgent as string | null, at: a.startedAt },
    ...a.events.flatMap((e) => {
      const kind = STEP[e.eventType];
      const during = e.createdAt > a.startedAt && (!a.submittedAt || e.createdAt <= a.submittedAt);
      return kind && during ? [{ kind, ip: e.ip, userAgent: e.userAgent, at: e.createdAt }] : [];
    }),
  ];
  const steps = rows.map((r, i) => {
    const ua = r.userAgent;
    const newDevice = i > 0 && ua !== null && !devices.has(ua);
    const newIp = i > 0 && !ips.has(r.ip);
    if (ua !== null) devices.add(ua);
    ips.add(r.ip);
    return { at: r.at.toISOString(), kind: r.kind, ip: r.ip, device: describeUserAgent(ua), newDevice, newIp };
  });
  return { ...personOf(a), devices: devices.size, ips: ips.size, steps };
}

const steps = (t: DeviceTrailDto, kind: DeviceStepKind) => t.steps.filter((s) => s.kind === kind).length;

/** Worth listing: a review flag, a camera pause, or the exam opened or signed in to again. A single tab switch or lost focus is not. */
const isSuspicious = (s: SuspiciousCandidateDto) => s.flagScore > 0 || s.cameraPauses > 0 || s.reopened > 0 || s.signIns > 0;

export function securityReport(attempts: SecurityAttempt[], flags: Map<string, CandidateFlags>): SecurityReportDto {
  const people = new Map(attempts.map((a) => [a.candidateId, a]));
  const suspicious: SuspiciousCandidateDto[] = [];
  const nearby: NearbyStartDto[] = [];
  const devices: DeviceTrailDto[] = [];
  const networks = new Map<string, SharedNetworkDto>();

  for (const a of [...attempts].sort(byCode)) {
    const trail = deviceTrail(a);
    if (trail.steps.length > 1) devices.push(trail);
    const f = flags.get(a.candidateId);
    if (!f) continue;
    let farFromLoginKm: number | null = null;
    for (const l of f.location) {
      if (l.code === 'LOGIN_START_DISTANCE') farFromLoginKm = l.km;
      else if (l.code === 'SHARED_IP') {
        const n = networks.get(l.ip) ?? { ip: l.ip, total: l.count, candidates: [] };
        n.candidates.push({ ...personOf(a), startedAt: a.startedAt.toISOString() });
        networks.set(l.ip, n);
      } else {
        nearby.push({
          ...personOf(a),
          startedAt: a.startedAt.toISOString(),
          closestMeters: l.meters,
          total: l.withCandidateIds.length,
          with: l.withCandidateIds.flatMap((id) => people.get(id) ?? []).map(personOf).sort(byCode),
        });
      }
    }
    const row: SuspiciousCandidateDto = {
      ...personOf(a),
      flagScore: flagScore(f),
      blockedActions: f.integrity.pasteAttempts,
      bulkInserts: f.integrity.bulkInsert,
      tabSwitches: f.integrity.tabHidden,
      focusLosses: f.integrity.blur,
      cameraProblems: a.cameraProblems,
      cameraPauses: a.pauseCount,
      reopened: steps(trail, 'REOPENED'),
      ipChanges: f.integrity.ipChanges,
      signIns: steps(trail, 'SIGNED_IN'),
      farFromLoginKm,
    };
    if (isSuspicious(row)) suspicious.push(row);
  }

  return {
    started: attempts.length,
    // Array.sort is stable, so equal rows stay in candidate-code order.
    suspicious: suspicious.sort((x, y) => y.flagScore - x.flagScore || y.cameraPauses - x.cameraPauses),
    networks: [...networks.values()].sort((x, y) => y.candidates.length - x.candidates.length || y.total - x.total || x.ip.localeCompare(y.ip)),
    nearby: nearby.sort((x, y) => y.total - x.total),
    devices: devices.sort((x, y) => y.devices - x.devices || y.ips - x.ips || y.steps.length - x.steps.length),
  };
}
