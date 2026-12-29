// src/pages/admin/SecurityReports.tsx
// Why: one page (BRD 2.0) for everything that may need a second look in a test round:
// suspicious activity per candidate, shared networks, exams started close together, and
// device or network changes. Super Admin and HOD (the API scopes an HOD to their department).
// The filters live in the URL, so Back from a candidate keeps them.

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { DEVICE_STEP_LABELS, type SecurityPersonDto, type SecurityReportDto } from '@exam/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DEFAULT_LIST_PAGE_SIZE, LIST_PAGE_SIZE_OPTIONS, Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useRoles } from '@/api/admin/roles';
import { securityXlsxUrl, useSecurityReport } from '@/api/admin/security';
import { analyticsQuery, type AnalyticsFilter } from '@/lib/analytics';
import { driveOptionLabel, drivesForRound, roundOptions } from '@/lib/drivePicker';
import { formatIst } from '@/lib/istTime';
import { outsideNote, searchReport } from '@/lib/securityReport';
import { useHasFeature } from '@/lib/useHasFeature';

export default function SecurityReports() {
  const roles = useRoles();
  const [params, setParams] = useSearchParams();
  const roundId = params.get('roundId') ?? '';
  const driveId = params.get('driveId') ?? '';
  const tab = params.get('tab') ?? 'suspicious';
  const show = (next: { roundId: string; driveId?: string; tab?: string }) =>
    setParams(next.roundId ? analyticsQuery(next, { tab: next.tab ?? tab }) : {}, { replace: true });
  const list = roles.data ?? [];
  const rounds = roundOptions(list).filter((r) => r.type === 'TEST');
  const drives = drivesForRound(list.flatMap((r) => r.rounds.flatMap((x) => x.drives ?? [])), roundId, true);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Security reports</h1>
        <p className="text-sm text-muted-foreground">Signs worth a second look, not proof of cheating. In a campus lab, a shared network and nearby starts are normal.</p>
      </div>
      <div className="grid gap-3 sm:max-w-3xl sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="sec-round">Job profile and round</Label>
          <Select id="sec-round" value={roundId} disabled={roles.isPending} onChange={(e) => show({ roundId: e.target.value })}>
            <option value="">{roles.isPending ? 'Loading…' : 'Select a test round…'}</option>
            {rounds.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="sec-drive">College · batch</Label>
          <Select id="sec-drive" value={driveId} disabled={!roundId} onChange={(e) => show({ roundId, driveId: e.target.value })}>
            <option value="">All colleges</option>
            {drives.map((d) => <option key={d.id} value={d.id}>{driveOptionLabel(d)}</option>)}
          </Select>
        </div>
      </div>
      {roles.error && <p className="text-sm text-destructive" role="alert">{roles.error.message}</p>}
      {roundId ? (
        <Report key={`${roundId}-${driveId}`} filter={{ roundId, driveId: driveId || undefined }} tab={tab} onTab={(t) => show({ roundId, driveId, tab: t })} />
      ) : (
        <p className="text-sm text-muted-foreground">Pick a test round to see its report.</p>
      )}
    </div>
  );
}

function Report({ filter, tab, onTab }: { filter: AnalyticsFilter; tab: string; onTab: (t: string) => void }) {
  const { data, error, isPending } = useSecurityReport(filter);
  const [search, setSearch] = useState('');
  const canExport = useHasFeature('EXPORTS');
  if (error) return <p className="text-sm text-destructive" role="alert">{error.message}</p>;
  if (isPending) return <p className="text-sm text-muted-foreground" role="status">Loading…</p>;
  const r = searchReport(data, search);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full space-y-1.5 sm:w-72">
          <Label htmlFor="sec-search">Name, candidate code or IP</Label>
          <Input id="sec-search" type="search" value={search} maxLength={100} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {canExport && <Button asChild variant="outline"><a href={securityXlsxUrl(filter)}>Export Excel</a></Button>}
      </div>
      <Tabs value={tab} onValueChange={onTab}>
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="suspicious">Suspicious activity ({r.suspicious.length})</TabsTrigger>
          <TabsTrigger value="networks">Shared networks ({r.networks.length})</TabsTrigger>
          <TabsTrigger value="nearby">Nearby starts ({r.nearby.length})</TabsTrigger>
          <TabsTrigger value="devices">Device changes ({r.devices.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="suspicious">
          <Paged key={search} rows={r.suspicious} note={`${data.suspicious.length} of ${data.started} candidates who started have something to review. One or two tab switches, or lost focus alone, are not listed.`} head={SUSPICIOUS_HEAD}>
            {(s) => (
              <TableRow key={s.candidateId}>
                <TableCell><Person p={s} /></TableCell>
                <TableCell className="text-right"><Badge variant={s.flagScore > 0 ? 'destructive' : 'secondary'}>{s.flagScore}</Badge></TableCell>
                {[s.blockedActions, s.bulkInserts, s.tabSwitches, s.focusLosses, s.cameraProblems, s.cameraPauses, s.reopened, s.ipChanges, s.signIns].map((n, i) => <Count key={i} n={n} />)}
                <TableCell className="whitespace-nowrap text-right tabular-nums">{s.farFromLoginKm === null ? '-' : `${s.farFromLoginKm} km`}</TableCell>
              </TableRow>
            )}
          </Paged>
        </TabsContent>
        <TabsContent value="networks">
          <Paged key={search} rows={r.networks} note="Three or more candidates started the exam from the same IP address." head={[['IP address'], ['Candidates', true], ['Who']]}>
            {(n) => (
              <TableRow key={n.ip} className="align-top">
                <TableCell className="font-mono text-xs">{n.ip}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{n.total}</TableCell>
                <TableCell><People people={n.candidates} total={n.total} /></TableCell>
              </TableRow>
            )}
          </Paged>
        </TabsContent>
        <TabsContent value="nearby">
          <Paged key={search} rows={r.nearby} note="Started within 100 m and 2 hours of another candidate. Laptop locations are approximate." head={[['Candidate'], ['Started'], ['Closest', true], ['Nearby', true], ['Who']]}>
            {(n) => (
              <TableRow key={n.candidateId} className="align-top">
                <TableCell><Person p={n} /></TableCell>
                <TableCell className="whitespace-nowrap">{formatIst(n.startedAt)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{n.closestMeters} m</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{n.total}</TableCell>
                <TableCell><People people={n.with} total={n.total} /></TableCell>
              </TableRow>
            )}
          </Paged>
        </TabsContent>
        <TabsContent value="devices">
          <Paged key={search} rows={r.devices} note="The exam was opened again, the network changed, or the candidate signed in again while it was running." head={[['Candidate'], ['Devices', true], ['Networks', true], ['What happened']]}>
            {(d) => (
              <TableRow key={d.candidateId} className="align-top">
                <TableCell><Person p={d} /></TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{d.devices}</TableCell>
                <TableCell className="text-right font-semibold tabular-nums">{d.ips}</TableCell>
                <TableCell><Steps steps={d.steps} /></TableCell>
              </TableRow>
            )}
          </Paged>
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** Column title, and whether it is a number (right-aligned). */
type Head = [title: string, numeric?: boolean, hint?: string];
const SUSPICIOUS_HEAD: Head[] = [
  ['Candidate'], ['Flags', true, 'The review-flag score shown on the other lists'], ['Copy / paste', true, 'Blocked copy, cut, paste and drag attempts'], ['Bulk inserts', true, 'Large pieces of text that appeared at once'],
  ['Tab switches', true], ['Focus lost', true], ['Camera', true, 'Times the camera checks saw a problem'], ['Pauses', true, 'Times the camera paused the exam'],
  ['Reopened', true, 'Exam opened in another window, tab or device'], ['IP changes', true], ['Sign-ins', true, 'Signed in again during the exam'], ['From login', true, 'Exam started more than 50 km from the sign-in location'],
];

function Paged<T>({ rows, note, head, children }: { rows: T[]; note: string; head: Head[]; children: (row: T) => React.ReactNode }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_LIST_PAGE_SIZE);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{note}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>{head.map(([title, numeric, hint]) => <TableHead key={title} title={hint} className={numeric ? 'text-right' : undefined}>{title}</TableHead>)}</TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 && <TableRow><TableCell colSpan={head.length} className="text-muted-foreground">Nothing to show.</TableCell></TableRow>}
            {rows.slice((page - 1) * pageSize, page * pageSize).map(children)}
          </TableBody>
        </Table>
      </div>
      {rows.length > LIST_PAGE_SIZE_OPTIONS[0]! && (
        <Pagination page={page} pageSize={pageSize} total={rows.length} totalPages={Math.ceil(rows.length / pageSize)} onPageChange={setPage} pageSizeOptions={LIST_PAGE_SIZE_OPTIONS} onPageSizeChange={(n) => { setPageSize(n); setPage(1); }} />
      )}
    </div>
  );
}

function Count({ n }: { n: number }) {
  return <TableCell className={n > 0 ? 'text-right font-medium tabular-nums' : 'text-right tabular-nums text-muted-foreground'}>{n}</TableCell>;
}

function NameLink({ p }: { p: SecurityPersonDto }) {
  const canOpen = useHasFeature('CANDIDATES');
  return canOpen ? <Link to={`/admin/candidates/${p.candidateId}`} className="font-medium text-primary hover:underline">{p.fullName}</Link> : <span className="font-medium">{p.fullName}</span>;
}

function Person({ p }: { p: SecurityPersonDto }) {
  return (
    <>
      <NameLink p={p} />
      <div className="whitespace-nowrap text-xs text-muted-foreground"><span className="font-mono">{p.candidateCode}</span> · {p.collegeShortCode} · {p.batch}</div>
    </>
  );
}

const SHOWN = 10;
function People({ people, total }: { people: SecurityPersonDto[]; total: number }) {
  const [all, setAll] = useState(false);
  const outside = outsideNote(total, people.length);
  return (
    <div className="space-y-1">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {(all ? people : people.slice(0, SHOWN)).map((p) => (
          <li key={p.candidateId} className="whitespace-nowrap"><NameLink p={p} /> <span className="font-mono text-xs text-muted-foreground">{p.candidateCode}</span></li>
        ))}
      </ul>
      {people.length > SHOWN && <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${people.length}`}</Button>}
      {outside && <p className="text-xs text-muted-foreground">{outside}</p>}
    </div>
  );
}

function Steps({ steps }: { steps: SecurityReportDto['devices'][number]['steps'] }) {
  return (
    <ol className="space-y-1 text-sm">
      {steps.map((s, i) => (
        <li key={i} className="flex flex-wrap items-center gap-x-2">
          <span className="whitespace-nowrap text-xs text-muted-foreground">{formatIst(s.at)}</span>
          <span className="font-medium">{DEVICE_STEP_LABELS[s.kind]}</span>
          <span className="text-muted-foreground">{s.device} · <span className="font-mono text-xs">{s.ip}</span></span>
          {s.newDevice && <Badge variant="destructive">New device</Badge>}
          {s.newIp && <Badge variant="secondary">New network</Badge>}
        </li>
      ))}
    </ol>
  );
}
