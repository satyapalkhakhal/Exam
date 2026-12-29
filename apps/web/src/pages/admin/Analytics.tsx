// src/pages/admin/Analytics.tsx
// Why: HR analytics (BRD 2.0) for the Super Admin and the HOD (the API scopes an HOD to their
// department). One test round of a job profile, across every college or for one drive:
// attendance, completion times, scores and question accuracy, the top N by exam marks, and the
// consolidated candidate report. The filters live in the URL, so Back from a report keeps them.

import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { AnalyticsDto, SpreadDto } from '@exam/shared';
import { REPORT_EXAM_STATUS_LABELS, TOP_LIMIT_DEFAULT, TOP_LIMIT_MAX } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { DEFAULT_LIST_PAGE_SIZE, LIST_PAGE_SIZE_OPTIONS, Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ResultBadge } from '@/components/admin/ResultBadge';
import { reportDownloadUrl, topCsvUrl, useAnalytics, useCandidateReports, useTopCandidates } from '@/api/admin/analytics';
import { useRoles } from '@/api/admin/roles';
import { analyticsQuery, duration, marksOf, topLimit, withUnit, type AnalyticsFilter } from '@/lib/analytics';
import { driveOptionLabel, drivesForRound, roundOptions } from '@/lib/drivePicker';
import { distributionBars, truncateText } from '@/lib/feedback';
import { useDebounced } from '@/lib/useDebounced';
import { useHasFeature } from '@/lib/useHasFeature';

export default function Analytics() {
  const roles = useRoles();
  const [params, setParams] = useSearchParams();
  const roundId = params.get('roundId') ?? '';
  const driveId = params.get('driveId') ?? '';
  const tab = params.get('tab') ?? 'overview';
  const show = (next: { roundId: string; driveId?: string; tab?: string }) =>
    setParams(next.roundId ? analyticsQuery(next, { tab: next.tab ?? tab }) : {}, { replace: true });
  const list = roles.data ?? [];
  const rounds = roundOptions(list).filter((r) => r.type === 'TEST');
  const drives = drivesForRound(list.flatMap((r) => r.rounds.flatMap((x) => x.drives ?? [])), roundId, true);
  const filter: AnalyticsFilter = { roundId, driveId: driveId || undefined };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold text-foreground">Analytics</h1>
      <div className="grid gap-3 sm:max-w-3xl sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="an-round">Job profile and round</Label>
          <Select id="an-round" value={roundId} disabled={roles.isPending} onChange={(e) => show({ roundId: e.target.value })}>
            <option value="">{roles.isPending ? 'Loading…' : 'Select a test round…'}</option>
            {rounds.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="an-drive">College · batch</Label>
          <Select id="an-drive" value={driveId} disabled={!roundId} onChange={(e) => show({ roundId, driveId: e.target.value })}>
            <option value="">All colleges</option>
            {drives.map((d) => <option key={d.id} value={d.id}>{driveOptionLabel(d)}</option>)}
          </Select>
        </div>
      </div>
      {roles.error && <p className="text-sm text-destructive" role="alert">{roles.error.message}</p>}
      {!roundId ? (
        <p className="text-sm text-muted-foreground">Pick a test round to see its numbers.</p>
      ) : (
        <Tabs value={tab} onValueChange={(t) => show({ roundId, driveId, tab: t })}>
          <TabsList>
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="top">Top candidates</TabsTrigger>
            <TabsTrigger value="report">Candidate report</TabsTrigger>
          </TabsList>
          <TabsContent value="overview"><Overview filter={filter} /></TabsContent>
          <TabsContent value="top"><TopCandidates filter={filter} /></TabsContent>
          <TabsContent value="report"><CandidateReports key={`${roundId}-${driveId}`} filter={filter} /></TabsContent>
        </Tabs>
      )}
    </div>
  );
}

function Overview({ filter }: { filter: AnalyticsFilter }) {
  const { data: d, error, isPending } = useAnalytics(filter);
  if (error) return <p className="text-sm text-destructive" role="alert">{error.message}</p>;
  if (isPending) return <p className="text-sm text-muted-foreground" role="status">Loading…</p>;
  const mcqTotal = d.mcq.correct + d.mcq.incorrect + d.mcq.unattempted;
  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Panel title="Attendance" note={`${d.candidates} candidates could take this exam`}>
          <Bars total={d.candidates} entries={[{ label: 'Appeared', count: d.appeared }, { label: 'Absent', count: d.absent }, { label: 'Not yet appeared', count: d.notYetAppeared }]} />
        </Panel>
        <Panel title="MCQ answers" note={mcqTotal === 0 ? 'No MCQ answers yet' : `${mcqTotal} questions across ${d.submitted} submissions`}>
          <Bars total={mcqTotal} entries={[{ label: 'Correct', count: d.mcq.correct }, { label: 'Incorrect', count: d.mcq.incorrect }, { label: 'Unattempted', count: d.mcq.unattempted }]} />
        </Panel>
        <Panel title="Score" note={`${d.evaluated} of ${d.submitted} submissions evaluated`}>
          <Spread spread={d.scorePct} unit="%" labels={['Lowest', 'Average', 'Highest']} />
        </Panel>
        <Panel title="Completion time" note="Start to submission, camera pauses left out">
          <Spread spread={d.completionMinutes} unit=" min" labels={['Fastest', 'Average', 'Slowest']} />
        </Panel>
      </div>
      <Questions questions={d.questions} />
    </div>
  );
}

function Questions({ questions }: { questions: AnalyticsDto['questions'] }) {
  return (
    <section aria-label="Question figures" className="space-y-2">
      <h2 className="text-sm font-semibold text-foreground">Questions</h2>
      <p className="text-xs text-muted-foreground">MCQ accuracy is correct answers out of those who answered. Written questions show average marks from submitted evaluations.</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Question</TableHead>
              <TableHead>Type</TableHead>
              <TableHead className="text-right">Answered</TableHead>
              <TableHead className="text-right">Correct</TableHead>
              <TableHead className="text-right">Incorrect</TableHead>
              <TableHead className="text-right">Accuracy</TableHead>
              <TableHead className="text-right">Average marks</TableHead>
              <TableHead className="text-right">Average time</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {questions.length === 0 && <TableRow><TableCell colSpan={8} className="text-muted-foreground">No submissions yet.</TableCell></TableRow>}
            {questions.map((q) => (
              <TableRow key={q.questionId}>
                <TableCell className="min-w-64 max-w-lg" title={q.text}>{truncateText(q.text, 140).text}</TableCell>
                <TableCell>{q.type === 'MCQ' ? 'MCQ' : 'Written'}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{q.answered} of {q.shown}</TableCell>
                <TableCell className="text-right tabular-nums">{q.correct ?? '-'}</TableCell>
                <TableCell className="text-right tabular-nums">{q.incorrect ?? '-'}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{withUnit(q.accuracyPct, '%')}</TableCell>
                <TableCell className="text-right font-medium tabular-nums">{withUnit(q.averageMarksPct, '%')}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{duration(q.averageSeconds)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function TopCandidates({ filter }: { filter: AnalyticsFilter }) {
  const [raw, setRaw] = useState(String(TOP_LIMIT_DEFAULT));
  const limit = topLimit(raw);
  const { data, error, isPending } = useTopCandidates(filter, limit);
  const canExport = useHasFeature('EXPORTS');
  const canOpen = useHasFeature('CANDIDATES');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1.5">
          <Label htmlFor="an-top">Show top</Label>
          <Input id="an-top" type="number" min={1} max={TOP_LIMIT_MAX} value={raw} onChange={(e) => setRaw(e.target.value)} onBlur={() => setRaw(String(limit))} className="w-28" />
        </div>
        {canExport && <Button asChild variant="outline"><a href={topCsvUrl(filter, limit)}>Export CSV</a></Button>}
      </div>
      <p className="text-xs text-muted-foreground">
        Ranked by exam marks. Equal marks share a rank, so a tie at the cut can add a few names. Academics are for reference only.
        {data && ` Showing ${data.items.length} of ${data.evaluated} evaluated.`}
      </p>
      {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rank</TableHead>
              <TableHead>Candidate</TableHead>
              <TableHead>College · batch</TableHead>
              <TableHead className="text-right">Marks</TableHead>
              <TableHead className="text-right">Score</TableHead>
              <TableHead className="text-right">X %</TableHead>
              <TableHead className="text-right">XII %</TableHead>
              <TableHead className="text-right">CPI</TableHead>
              <TableHead>Result</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && <TableRow><TableCell colSpan={9} className="text-muted-foreground">Loading…</TableCell></TableRow>}
            {data?.items.length === 0 && <TableRow><TableCell colSpan={9} className="text-muted-foreground">No evaluated candidates yet.</TableCell></TableRow>}
            {data?.items.map((c) => (
              <TableRow key={c.candidateId}>
                <TableCell className="font-semibold tabular-nums">{c.rank}</TableCell>
                <TableCell>
                  {canOpen ? <Link to={`/admin/candidates/${c.candidateId}`} className="font-medium text-primary hover:underline">{c.fullName}</Link> : <span className="font-medium">{c.fullName}</span>}
                  <div className="font-mono text-xs text-muted-foreground">{c.candidateCode}</div>
                </TableCell>
                <TableCell>{c.collegeShortCode} · {c.batch}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{c.totalMarks} / {c.maxMarks}</TableCell>
                <TableCell className="text-right tabular-nums">{withUnit(c.percentage, '%')}</TableCell>
                <TableCell className="text-right tabular-nums">{c.xPercentage ?? '-'}</TableCell>
                <TableCell className="text-right tabular-nums">{c.xiiPercentage ?? '-'}</TableCell>
                <TableCell className="text-right tabular-nums">{c.majorCpi ?? '-'}</TableCell>
                <TableCell><ResultBadge result={c.result} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function CandidateReports({ filter }: { filter: AnalyticsFilter }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_LIST_PAGE_SIZE);
  const q = useDebounced(search.trim());
  const { data, error, isPending } = useCandidateReports(filter, { q, page, pageSize });
  const canExport = useHasFeature('EXPORTS');
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-full space-y-1.5 sm:w-72">
          <Label htmlFor="an-search">Name or candidate code</Label>
          <Input id="an-search" type="search" value={search} maxLength={100} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </div>
        {canExport && (
          <div className="flex gap-2">
            <Button asChild variant="outline"><a href={reportDownloadUrl(filter, 'xlsx')}>Export Excel</a></Button>
            <Button asChild variant="outline"><a href={reportDownloadUrl(filter, 'csv')}>Export CSV</a></Button>
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Rank is across all colleges in this round. AI and examiner marks are for written questions.
        {canExport && ' Exports cover everyone in the round or college picked above; Excel adds a sheet with every question.'}
      </p>
      {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Rank</TableHead>
              <TableHead>Candidate</TableHead>
              <TableHead>College · batch</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Total</TableHead>
              <TableHead className="text-right">MCQ</TableHead>
              <TableHead className="text-right">Accuracy</TableHead>
              <TableHead className="text-right">AI</TableHead>
              <TableHead className="text-right">Examiner</TableHead>
              <TableHead className="text-right">Time</TableHead>
              <TableHead className="text-right">X / XII %</TableHead>
              <TableHead className="text-right">CPI</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && <TableRow><TableCell colSpan={12} className="text-muted-foreground">Loading…</TableCell></TableRow>}
            {data?.items.length === 0 && <TableRow><TableCell colSpan={12} className="text-muted-foreground">{q ? 'No candidate matches this search.' : 'No candidates yet.'}</TableCell></TableRow>}
            {data?.items.map((r) => (
              <TableRow key={r.candidateId}>
                <TableCell className="font-semibold tabular-nums">{r.rank ?? '-'}</TableCell>
                <TableCell>
                  <Link to={`/admin/analytics/candidates/${r.candidateId}`} className="font-medium text-primary hover:underline">{r.fullName}</Link>
                  <div className="font-mono text-xs text-muted-foreground">{r.candidateCode}</div>
                </TableCell>
                <TableCell>{r.collegeShortCode} · {r.batch}</TableCell>
                <TableCell className="whitespace-nowrap">{REPORT_EXAM_STATUS_LABELS[r.examStatus]} <ResultBadge result={r.result} evaluated={r.evaluated} /></TableCell>
                <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{marksOf(r.totalMarks, r.maxMarks)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{marksOf(r.mcqMarks, r.mcqMaxMarks)}</TableCell>
                <TableCell className="text-right tabular-nums">{withUnit(r.mcqAccuracyPct, '%')}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{marksOf(r.aiMarks, r.writtenMaxMarks)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{marksOf(r.examinerMarks, r.writtenMaxMarks)}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{withUnit(r.minutesTaken, ' min')}</TableCell>
                <TableCell className="whitespace-nowrap text-right tabular-nums">{r.xPercentage ?? '-'} / {r.xiiPercentage ?? '-'}</TableCell>
                <TableCell className="text-right tabular-nums">{r.majorCpi ?? '-'}</TableCell>
              </TableRow>
            ))}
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
          pageSizeOptions={LIST_PAGE_SIZE_OPTIONS}
          onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
        />
      )}
    </div>
  );
}

function Panel({ title, note, children }: { title: string; note: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        <p className="text-xs text-muted-foreground">{note}</p>
      </div>
      {children}
    </section>
  );
}

function Spread({ spread, unit, labels }: { spread: SpreadDto; unit: string; labels: [string, string, string] }) {
  const values = [spread.lowest, spread.average, spread.highest];
  return (
    <dl className="grid grid-cols-3 gap-3">
      {labels.map((label, i) => (
        <div key={label}>
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{withUnit(values[i] ?? null, unit)}</dd>
        </div>
      ))}
    </dl>
  );
}

function Bars({ entries, total }: { entries: { label: string; count: number }[]; total: number }) {
  return (
    <ul className="space-y-1.5">
      {distributionBars(entries, total).map((b) => (
        <li key={b.label} className="grid grid-cols-[7rem_1fr_6rem] items-center gap-2 text-xs">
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
