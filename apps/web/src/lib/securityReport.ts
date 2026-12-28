// src/lib/securityReport.ts
// Why: pure helpers behind the Security reports page: its search and its wording.

import type { SecurityPersonDto, SecurityReportDto } from '@exam/shared';

const has = (q: string) => (p: SecurityPersonDto) => p.fullName.toLowerCase().includes(q) || p.candidateCode.toLowerCase().includes(q);

/** The report narrowed to a name, candidate code or (networks and devices) IP. A matching network keeps everyone on it. */
export function searchReport(r: SecurityReportDto, search: string): SecurityReportDto {
  const q = search.trim().toLowerCase();
  if (!q) return r;
  const match = has(q);
  return {
    ...r,
    suspicious: r.suspicious.filter(match),
    networks: r.networks.filter((n) => n.ip.toLowerCase().includes(q) || n.candidates.some(match)),
    nearby: r.nearby.filter((n) => match(n) || n.with.some(match)),
    devices: r.devices.filter((d) => match(d) || d.steps.some((s) => s.ip.toLowerCase().includes(q))),
  };
}

/** "2 more outside this selection", or null when everyone is listed. */
export function outsideNote(total: number, listed: number): string | null {
  return total > listed ? `${total - listed} more outside this selection` : null;
}
