// src/pages/admin/Feedback.tsx
// Why: the candidate-feedback report (BRD 2.0) for the Super Admin and the HOD (the API scopes
// an HOD to their department's job profiles). Summary tiles and bars cover every response that
// matches the filters, the table below is paged. Filters sit in the column headers like the
// other admin tables; the CSV export carries the same filters.

import { useState } from 'react';
import { FEEDBACK_DIFFICULTIES, FEEDBACK_DIFFICULTY_LABELS, type FeedbackRowDto, type FeedbackSummaryDto } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { Pagination } from '@/components/ui/pagination';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { TableHeaderFilter, TableHeaderFilterOptions } from '@/components/ui/table-header-filter';
import { useRoles } from '@/api/admin/roles';
import { feedbackCsvUrl, useFeedbackReport } from '@/api/admin/feedback';
import { distributionBars, formatAverage, formatPercent, ratingBars, truncateText, type DistributionBar } from '@/lib/feedback';
import { driveOptionLabel, jobProfileLabel } from '@/lib/drivePicker';
import { formatIst } from '@/lib/istTime';

const PAGE_SIZES = [25, 50, 100];
const COMMENT_PREVIEW = 80;

export default function Feedback() {
  const roles = useRoles();
  const [jobRoleId, setJobRoleId] = useState('');
  const [driveId, setDriveId] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const filters = { jobRoleId: jobRoleId || undefined, driveId: driveId || undefined };
  const report = useFeedbackReport(filters, page, pageSize);

  const list = roles.data ?? [];
  const roleOptions = list.map((r) => ({ value: r.id, label: jobProfileLabel(r) }));
  const driveSource = jobRoleId ? list.filter((r) => r.id === jobRoleId) : list;
  const driveOptions = driveSource.flatMap((r) =>
    r.rounds.flatMap((round) => (round.drives ?? []).map((d) => ({ value: d.id, label: `R${round.roundNumber} · ${driveOptionLabel(d)}` }))),
  );
  const labelOf = (opts: { value: string; label: string }[], v: string) => opts.find((o) => o.value === v)?.label;

  const pickRole = (v: string) => {
    setJobRoleId(v);
    setDriveId('');
    setPage(1);
  };
  const data = report.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-foreground">Candidate feedback</h1>
        <Button asChild variant="outline"><a href={feedbackCsvUrl(filters)}>Export CSV</a></Button>
      </div>
      {(jobRoleId || driveId) && (
        <p className="text-xs text-muted-foreground">
          Showing {[labelOf(roleOptions, jobRoleId), labelOf(driveOptions, driveId)].filter(Boolean).join(' · ')}. Use the column filters to change this.
        </p>
      )}
      {report.error && <p className="text-sm text-destructive" role="alert">{report.error.message}</p>}
      {data && <SummaryTiles summary={data.summary} />}

      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Date (IST)</TableHead>
              <TableHead>Candidate</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Job profile / Round / Drive
                  <TableHeaderFilter active={Boolean(jobRoleId)} ariaLabel="Filter by job profile" className="w-64">
                    <TableHeaderFilterOptions value={jobRoleId} options={roleOptions} onChange={pickRole} allLabel="All job profiles" />
                  </TableHeaderFilter>
                  <TableHeaderFilter active={Boolean(driveId)} ariaLabel="Filter by drive" className="w-64">
                    <TableHeaderFilterOptions value={driveId} options={driveOptions} onChange={(v) => { setDriveId(v); setPage(1); }} allLabel="All drives" />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>Rating</TableHead>
              <TableHead>Difficulty</TableHead>
              <TableHead>Time enough</TableHead>
              <TableHead>Tech issues</TableHead>
              <TableHead>Comments</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {report.isPending && <TableRow><TableCell colSpan={8} className="text-muted-foreground">Loading…</TableCell></TableRow>}
            {data?.items.length === 0 && <TableRow><TableCell colSpan={8} className="text-muted-foreground">No feedback received yet{jobRoleId || driveId ? ' for these filters' : ''}.</TableCell></TableRow>}
            {data?.items.map((r) => <FeedbackRow key={r.id} row={r} />)}
          </TableBody>
        </Table>
      </div>
      {data && (
        <Pagination
          page={data.page}
          pageSize={data.pageSize}
          total={data.total}
          totalPages={Math.max(1, Math.ceil(data.total / data.pageSize))}
          onPageChange={setPage}
          pageSizeOptions={PAGE_SIZES}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
    </div>
  );
}

function SummaryTiles({ summary: s }: { summary: FeedbackSummaryDto }) {
  const difficulty = distributionBars(FEEDBACK_DIFFICULTIES.map((d) => ({ label: FEEDBACK_DIFFICULTY_LABELS[d], count: s.difficulty[d] })), s.count);
  const time = distributionBars([{ label: 'Yes', count: s.timeEnough.yes }, { label: 'No', count: s.timeEnough.no }], s.count);
  const tech = distributionBars([{ label: 'Yes', count: s.technicalIssues.yes }, { label: 'No', count: s.technicalIssues.no }], s.count);
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Tile title="Responses"><p className="text-2xl font-semibold">{s.count}</p></Tile>
      <Tile title="Average rating"><p className="text-2xl font-semibold">{formatAverage(s.averageRating)}</p></Tile>
      <Tile title="Time was enough">
        <p className="text-2xl font-semibold">{formatPercent(s.timeEnough.yes, s.count)}</p>
        <Bars bars={time} />
      </Tile>
      <Tile title="Faced technical issues">
        <p className="text-2xl font-semibold">{formatPercent(s.technicalIssues.yes, s.count)}</p>
        <Bars bars={tech} />
      </Tile>
      <Tile title="Rating distribution" className="sm:col-span-2"><Bars bars={ratingBars(s)} /></Tile>
      <Tile title="Difficulty" className="sm:col-span-2"><Bars bars={difficulty} /></Tile>
    </div>
  );
}

function Tile({ title, className = '', children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={`space-y-2 rounded-lg border border-border bg-card p-4 ${className}`}>
      <h2 className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{title}</h2>
      {children}
    </section>
  );
}

function Bars({ bars }: { bars: DistributionBar[] }) {
  return (
    <ul className="space-y-1.5">
      {bars.map((b) => (
        <li key={b.label} className="grid grid-cols-[4.5rem_1fr_6rem] items-center gap-2 text-xs">
          <span className="text-muted-foreground">{b.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${b.widthPct}%` }} />
          </span>
          <span className="text-right tabular-nums">{b.count} ({b.percentLabel})</span>
        </li>
      ))}
    </ul>
  );
}

function Expandable({ text }: { text: string | null }) {
  const [open, setOpen] = useState(false);
  if (!text) return <>-</>;
  const t = truncateText(text, COMMENT_PREVIEW);
  return (
    <div className="max-w-xs whitespace-pre-wrap break-words text-sm">
      {open ? text : t.text}
      {t.truncated && (
        <button type="button" className="ml-1 text-xs text-primary hover:underline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'less' : 'more'}
        </button>
      )}
    </div>
  );
}

function FeedbackRow({ row: r }: { row: FeedbackRowDto }) {
  return (
    <TableRow>
      <TableCell className="whitespace-nowrap">{formatIst(r.submittedAt)}</TableCell>
      <TableCell>
        <span className="font-medium">{r.fullName}</span>
        <div className="font-mono text-xs text-muted-foreground">{r.candidateCode}</div>
      </TableCell>
      <TableCell>
        {r.jobRoleName}
        <div className="text-xs text-muted-foreground">Round {r.roundNumber} · {r.driveName}</div>
      </TableCell>
      <TableCell className="whitespace-nowrap font-medium">{r.overallRating} / 5</TableCell>
      <TableCell className="whitespace-nowrap">{FEEDBACK_DIFFICULTY_LABELS[r.difficulty]}</TableCell>
      <TableCell>{r.timeEnough ? 'Yes' : 'No'}</TableCell>
      <TableCell>
        {r.technicalIssues ? (
          <div>
            <span className="font-medium">Yes</span>
            {r.technicalIssueDetails && <Expandable text={r.technicalIssueDetails} />}
          </div>
        ) : 'No'}
      </TableCell>
      <TableCell><Expandable text={r.comments} /></TableCell>
    </TableRow>
  );
}
