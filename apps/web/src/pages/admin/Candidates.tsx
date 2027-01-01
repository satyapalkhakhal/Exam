// src/pages/admin/Candidates.tsx
// Why: Super Admin's candidate list (design §6.2): one row per person and job profile, at the
// round they are in now (earlier rounds are in their profile); filtering by round or drive
// lists everyone who was in it. Filters (search, role, status, result,
// flagged, and Min boxes on X % / XII % / CPI / Marks) sit in the column headers; the
// academic, time-taken and marks columns sort. Selected candidates can be shortlisted or
// rejected (which also sends the email), emailed, or moved to another job profile; "select
// all matching" selects every page. Export downloads name, email and roll number of
// every candidate the filters match. A row opens the detail page. The import wizard lives
// in a dialog so the list stays the page's focus.

import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { LinkedFiltersChip } from '@/components/admin/LinkedFiltersChip';
import { LINK_FILTER_VALIDATORS, filtersFromSearch, linkedFilterLabel } from '@/lib/urlFilters';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Info } from 'lucide-react';
import { ImportWizard } from '@/components/import/ImportWizard';
import { AddCandidateDialog } from '@/components/admin/AddCandidateDialog';
import { SendEmailDialog } from '@/components/admin/SendEmailDialog';
import { MoveToDriveDialog } from '@/components/admin/MoveToDriveDialog';
import { DecisionDialog } from '@/components/admin/DecisionDialog';
import { RESULT_TEXT, ResultBadge } from '@/components/admin/ResultBadge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ClearFiltersButton } from '@/components/ui/clear-filters-button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Pagination } from '@/components/ui/pagination';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TableHeaderFilter, TableHeaderFilterOptions, TableHeaderFilterText } from '@/components/ui/table-header-filter';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useRoles } from '@/api/admin/roles';
import { useColleges } from '@/api/admin/drives';
import { allDrives, batchOf, jobProfileLabel, roundOptions } from '@/lib/drivePicker';
import { AdminRole, CANDIDATE_SOURCES, CANDIDATE_SOURCE_LABELS, JOB_PROFILE_TYPE_LABELS, roundProgressText } from '@exam/shared';
import { useHasFeature } from '@/lib/useHasFeature';
import { useAdminAuth } from '@/stores/adminAuth';
import {
  CANDIDATE_STATUSES,
  CANDIDATE_TEMPLATE_URL,
  candidateExportUrl,
  confirmCandidateImport,
  fetchMatchingCandidateIds,
  previewCandidateImport,
  useCandidates,
  type CandidateFilters,
  type CandidateListItem,
  type CandidateResult,
  type CandidateSort,
} from '@/api/admin/candidates';
import { EMPTY_CANDIDATE_FILTERS, FILTER_KEYS, marksText } from '@/lib/candidateQuery';
import { timeTaken } from '@/lib/submissionReceipt';

export const statusText = (s: string) => s.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

// The API caps pageSize at 100 (plan Task 9), so the shared 200 option is not offered.
const PAGE_SIZES = [25, 50, 100];
const CLEARED = Object.fromEntries(FILTER_KEYS.map((k) => [k, ''])) as Pick<CandidateFilters, (typeof FILTER_KEYS)[number]>;
type MinKey = 'xMin' | 'xiiMin' | 'cpiMin' | 'marksPctMin';

/** A sortable column header, optionally with a "Min" filter box. */
function SortHead({
  label,
  field,
  f,
  onSort,
  min,
}: {
  label: string;
  field: CandidateSort;
  f: CandidateFilters;
  onSort: (s: CandidateSort) => void;
  min?: { key: MinKey; label: string; hint: string; onChange: (key: MinKey, v: string) => void };
}) {
  const active = f.sort === field;
  const Icon = !active ? ArrowUpDown : f.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <TableHead aria-sort={active ? (f.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <span className="inline-flex items-center gap-1.5">
        <button type="button" onClick={() => onSort(field)} className="inline-flex items-center gap-1 hover:text-foreground">
          {label}
          <Icon className={`h-3 w-3 ${active ? 'text-primary' : 'text-muted-foreground/50'}`} />
        </button>
        {min && (
          <TableHeaderFilter active={f[min.key] !== ''} ariaLabel={`Minimum ${label}`} className="w-52">
            <TableHeaderFilterText label={min.label} inputType="number" value={f[min.key]} onChange={(v) => min.onChange(min.key, v)} hint={min.hint} />
          </TableHeaderFilter>
        )}
      </span>
    </TableHead>
  );
}

/**
 * The person's other applications, behind an info icon next to the name (shown on hover
 * or keyboard focus). Listing them inline stretched the Name column and pushed the rest
 * of the table off screen.
 */
function OtherApplications({ c }: { c: CandidateListItem }) {
  const n = c.otherApplications.length;
  if (n === 0) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="ml-1.5 inline-flex items-center gap-0.5 rounded-full border border-border px-1.5 py-px align-middle text-[11px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label={`Also applied to ${n} other ${n === 1 ? 'drive' : 'drives'}`}
        >
          <Info className="h-3 w-3" />
          {n}
        </button>
      </TooltipTrigger>
      <TooltipContent align="start" className="w-80 max-w-sm p-3">
        <p className="mb-2 font-medium text-foreground">Also applied to</p>
        <ul className="space-y-1.5">
          {c.otherApplications.map((o, i) => (
            <li key={i} className="flex items-start justify-between gap-3">
              <span className="text-foreground">{o.driveDisplayName}</span>
              <span className="shrink-0">{o.result ? RESULT_TEXT[o.result] : statusText(o.status)}</span>
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}

export default function Candidates() {
  const location = useLocation();
  // Starting filters may come from a campus-dashboard link (validated keys only).
  const [f, setF] = useState<CandidateFilters>(() => filtersFromSearch(location.search, EMPTY_CANDIDATE_FILTERS, LINK_FILTER_VALIDATORS));
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [importing, setImporting] = useState(false);
  const [adding, setAdding] = useState(false);
  // Ticked candidates, kept across pages and filter changes so several pages can be moved together.
  const [emailing, setEmailing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  // Drive of each ticked candidate, so the decision dialog can say when a selection spans several.
  const [driveOf, setDriveOf] = useState<Map<string, string>>(() => new Map());
  const [moving, setMoving] = useState(false);
  const [deciding, setDeciding] = useState<CandidateResult | null>(null);
  const [matching, setMatching] = useState<{ loading: boolean; error: string | null; total: number | null }>({ loading: false, error: null, total: null });
  // An HOD sees their own department's candidates (the API scopes the list) and emails
  // them while Feature Control gives the role "Send emails".
  const isHod = useAdminAuth((s) => s.admin?.role) === AdminRole.HOD;
  const canEmail = useHasFeature('CANDIDATE_EMAILS');
  const canDecide = useHasFeature('DECISIONS');
  const canAdd = useHasFeature('CANDIDATE_IMPORT');
  const roles = useRoles();
  const colleges = useColleges();
  const { data, isPending, error } = useCandidates(f, page, pageSize);
  const qc = useQueryClient();

  const set = (patch: Partial<CandidateFilters>) => {
    setF((c) => ({ ...c, ...patch }));
    setPage(1);
    // "All N matching are selected" described the old filters.
    setMatching({ loading: false, error: null, total: null });
  };
  const onSort = (s: CandidateSort) => set(f.sort === s ? { dir: f.dir === 'asc' ? 'desc' : 'asc' } : { sort: s, dir: 'asc' });
  const setMin = (key: MinKey, v: string) => set({ [key]: v } as Partial<CandidateFilters>);
  // The API lists one row per person unless a round or drive is asked for.
  const oneRound = Boolean(f.roundId || f.driveId || f.roundNumber);
  const activeCount = FILTER_KEYS.filter((k) => f[k] !== '').length;
  const pageIds = data?.items.map((c) => c.id) ?? [];
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const driveCount = new Set([...selected].map((id) => driveOf.get(id)).filter(Boolean)).size;
  const clearSelection = () => {
    setSelected(new Set());
    setMatching({ loading: false, error: null, total: null });
  };
  const toggle = (c: CandidateListItem) => {
    setMatching((m) => ({ ...m, total: null }));
    setDriveOf((cur) => new Map(cur).set(c.id, c.driveId));
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(c.id)) next.delete(c.id);
      else next.add(c.id);
      return next;
    });
  };
  const togglePage = () => {
    setMatching((m) => ({ ...m, total: null }));
    setDriveOf((cur) => {
      const next = new Map(cur);
      for (const c of data?.items ?? []) next.set(c.id, c.driveId);
      return next;
    });
    setSelected((cur) => {
      const next = new Set(cur);
      for (const id of pageIds) {
        if (allOnPage) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  };
  const selectAllMatching = async () => {
    setMatching({ loading: true, error: null, total: null });
    try {
      const r = await fetchMatchingCandidateIds(f);
      setDriveOf((cur) => {
        const next = new Map(cur);
        for (const [id, driveId] of Object.entries(r.driveIdById)) next.set(id, driveId);
        return next;
      });
      setSelected(new Set(r.ids));
      setMatching({ loading: false, error: null, total: r.total });
    } catch (err) {
      setMatching({ loading: false, error: err instanceof Error ? err.message : 'Could not select all matching candidates', total: null });
    }
  };
  const offerAll = allOnPage && data !== undefined && data.total > pageIds.length && matching.total === null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Candidates</h1>
          <p className="text-sm text-muted-foreground">
            {oneRound ? 'Everyone who was in this round, including those who moved on.' : 'One row per candidate, at their current round. Open a candidate to see every round.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {/* College, profile and programme have column filters; batch and round number do not. */}
          <LinkedFiltersChip label={linkedFilterLabel({ batch: f.batch, roundNumber: f.roundNumber })} onClear={() => set({ batch: '', roundNumber: '' })} />
          <ClearFiltersButton count={activeCount} onClear={() => set(CLEARED)} />
          {selected.size > 0 && (
            <>
              <span className="text-sm text-muted-foreground">{selected.size} selected</span>
              <Button variant="ghost" size="sm" onClick={clearSelection}>Clear</Button>
              {canDecide && <Button variant="outline" onClick={() => setDeciding('SHORTLISTED')}>Shortlist</Button>}
              {canDecide && <Button variant="outline" onClick={() => setDeciding('REJECTED')}>Reject</Button>}
              <Button variant="outline" onClick={() => setMoving(true)}>Move to drive</Button>
              {canEmail && <Button variant="outline" onClick={() => setEmailing(true)}>Send email</Button>}
            </>
          )}
          {/* Exports what the filters match (all pages), not just the ticked rows. */}
          {data && data.total > 0 ? (
            <Button asChild variant="outline" title="Every candidate matching the filters, with their current status">
              <a href={candidateExportUrl(f)}>Export ({data.total})</a>
            </Button>
          ) : (
            <Button variant="outline" disabled>Export</Button>
          )}
          {canAdd && <Button variant="outline" onClick={() => setAdding(true)}>Add candidate</Button>}
          {canAdd && <Button onClick={() => setImporting(true)}>Import candidates</Button>}
        </div>
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
      {(offerAll || matching.total !== null || matching.error) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border border-border bg-muted px-3 py-2 text-sm" role="status">
          {matching.total !== null ? (
            <>
              <span>All {matching.total} matching candidates are selected.</span>
              <Button variant="link" size="sm" className="h-auto p-0" onClick={clearSelection}>Clear selection</Button>
            </>
          ) : matching.error ? (
            <span className="text-destructive">{matching.error}</span>
          ) : (
            <>
              <span>All {pageIds.length} on this page are selected.</span>
              <Button variant="link" size="sm" className="h-auto p-0" disabled={matching.loading} onClick={() => void selectAllMatching()}>
                {matching.loading ? 'Selecting…' : `Select all ${data?.total ?? 0} matching candidates`}
              </Button>
            </>
          )}
        </div>
      )}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-10">
                <input type="checkbox" className="h-4 w-4 accent-primary" aria-label="Select all candidates on this page" checked={allOnPage} onChange={togglePage} />
              </TableHead>
              <TableHead>Code</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  <button type="button" onClick={() => onSort('fullName')} className="hover:text-foreground" aria-label="Sort by name">Name</button>
                  <TableHeaderFilter active={Boolean(f.search)} ariaLabel="Search by name, email, roll number, mobile or code" className="w-56">
                    <TableHeaderFilterText label="Search" value={f.search} onChange={(v) => set({ search: v })} hint="Name, email, roll number, mobile or code" />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Job profile
                  <TableHeaderFilter active={Boolean(f.jobRoleId || f.jobProfileType)} ariaLabel="Filter by job profile or type" className="w-72">
                    <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">Type</p>
                    <TableHeaderFilterOptions
                      value={f.jobProfileType}
                      allLabel="Placement and internship"
                      options={(['PLACEMENT', 'INTERNSHIP'] as const).map((t) => ({ value: t, label: JOB_PROFILE_TYPE_LABELS[t] }))}
                      onChange={(v) => set({ jobProfileType: v as CandidateFilters['jobProfileType'] })}
                    />
                    <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">Job profile</p>
                    <TableHeaderFilterOptions value={f.jobRoleId} options={(roles.data ?? []).map((r) => ({ value: r.id, label: jobProfileLabel(r) }))} onChange={(v) => set({ jobRoleId: v })} />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Round
                  <TableHeaderFilter active={Boolean(f.roundId)} ariaLabel="Filter by round" className="w-72">
                    <TableHeaderFilterOptions value={f.roundId} options={roundOptions(roles.data ?? []).map((o) => ({ value: o.id, label: o.label }))} onChange={(v) => set({ roundId: v })} />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  College
                  <TableHeaderFilter active={Boolean(f.collegeId || f.driveId)} ariaLabel="Filter by college or drive" className="w-80">
                    <p className="px-2 pt-1 text-xs font-medium text-muted-foreground">College</p>
                    <TableHeaderFilterOptions
                      value={f.collegeId}
                      options={(colleges.data ?? []).map((c) => ({ value: c.id, label: `${c.shortCode} · ${c.name}` }))}
                      onChange={(v) => set({ collegeId: v })}
                    />
                    <p className="px-2 pt-2 text-xs font-medium text-muted-foreground">Drive</p>
                    <TableHeaderFilterOptions
                      value={f.driveId}
                      options={allDrives(roles.data ?? []).map((d) => ({ value: d.id, label: d.displayName }))}
                      onChange={(v) => set({ driveId: v })}
                    />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Source
                  <TableHeaderFilter active={Boolean(f.source)} ariaLabel="Filter by source">
                    <TableHeaderFilterOptions
                      value={f.source}
                      options={CANDIDATE_SOURCES.map((v) => ({ value: v, label: CANDIDATE_SOURCE_LABELS[v] }))}
                      onChange={(v) => set({ source: v as CandidateFilters['source'] })}
                    />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Status
                  <TableHeaderFilter active={Boolean(f.status)} ariaLabel="Filter by status">
                    <TableHeaderFilterOptions value={f.status} options={CANDIDATE_STATUSES.map((s) => ({ value: s, label: statusText(s) }))} onChange={(v) => set({ status: v })} />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Result
                  <TableHeaderFilter active={Boolean(f.result)} ariaLabel="Filter by result">
                    <TableHeaderFilterOptions
                      value={f.result}
                      options={[
                        { value: 'SHORTLISTED', label: 'Shortlisted' },
                        { value: 'REJECTED', label: 'Rejected' },
                        { value: 'EVALUATED', label: 'Evaluated (awaiting decision)' },
                        { value: 'NOT_EVALUATED', label: 'Not evaluated' },
                      ]}
                      onChange={(v) => set({ result: v as CandidateFilters['result'] })}
                    />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <SortHead label="Time taken" field="timeTaken" f={f} onSort={onSort} />
              <TableHead>Attempted</TableHead>
              <SortHead label="Marks" field="marks" f={f} onSort={onSort} min={{ key: 'marksPctMin', label: 'Min %', hint: 'Marks as % of max, 0–100', onChange: setMin }} />
              <SortHead label="X %" field="xPercentage" f={f} onSort={onSort} min={{ key: 'xMin', label: 'Min X %', hint: '0–100', onChange: setMin }} />
              <SortHead label="XII %" field="xiiPercentage" f={f} onSort={onSort} min={{ key: 'xiiMin', label: 'Min XII %', hint: '0–100', onChange: setMin }} />
              <SortHead label="CPI" field="majorCpi" f={f} onSort={onSort} min={{ key: 'cpiMin', label: 'Min CPI', hint: '0–10', onChange: setMin }} />
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Flags
                  <TableHeaderFilter active={Boolean(f.flagged)} ariaLabel="Filter by flagged">
                    <TableHeaderFilterOptions
                      value={f.flagged}
                      options={[{ value: 'true', label: 'Flagged only' }, { value: 'false', label: 'Not flagged' }]}
                      onChange={(v) => set({ flagged: v as CandidateFilters['flagged'] })}
                    />
                  </TableHeaderFilter>
                </span>
              </TableHead>
              <TableHead title="Other candidates who started the exam within 100 m and 2 hours">Nearby</TableHead>
              <TableHead>
                <span className="inline-flex items-center gap-1.5">
                  Resume
                  <TableHeaderFilter active={Boolean(f.hasResume)} ariaLabel="Filter by resume">
                    <TableHeaderFilterOptions
                      value={f.hasResume}
                      options={[{ value: 'true', label: 'Uploaded' }, { value: 'false', label: 'Not uploaded' }]}
                      onChange={(v) => set({ hasResume: v as CandidateFilters['hasResume'] })}
                    />
                  </TableHeaderFilter>
                </span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && <TableRow><TableCell colSpan={18} className="text-muted-foreground">Loading…</TableCell></TableRow>}
            {data?.items.length === 0 && <TableRow><TableCell colSpan={18} className="text-muted-foreground">No candidates match.</TableCell></TableRow>}
            {data?.items.map((c) => (
              <TableRow key={c.id} data-state={selected.has(c.id) ? 'selected' : undefined}>
                <TableCell>
                  <input type="checkbox" className="h-4 w-4 accent-primary" aria-label={`Select ${c.fullName}`} checked={selected.has(c.id)} onChange={() => toggle(c)} />
                </TableCell>
                <TableCell className="font-mono text-xs">{c.candidateCode}</TableCell>
                <TableCell className="whitespace-nowrap">
                  <Link to={`/admin/candidates/${c.id}`} className="font-medium text-primary hover:underline">{c.fullName}</Link>
                  <OtherApplications c={c} />
                  <div className="text-xs text-muted-foreground">{c.email}</div>
                </TableCell>
                <TableCell>
                  {c.jobRoleName}
                  {c.jobProfileType === 'INTERNSHIP' && <Badge variant="secondary" className="ml-1">Internship</Badge>}
                </TableCell>
                <TableCell className="whitespace-nowrap">Round {c.roundNumber}</TableCell>
                <TableCell className="whitespace-nowrap" title={c.driveDisplayName}>
                  {c.collegeShortCode}
                  <div className="text-xs text-muted-foreground">{batchOf(c.driveDisplayName, c.collegeShortCode)}</div>
                </TableCell>
                <TableCell className="whitespace-nowrap" title={c.sourceDetail ?? undefined}>
                  {CANDIDATE_SOURCE_LABELS[c.source]}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{roundProgressText({ ...c, evaluated: false })}</Badge>
                  {!c.eligible && <Badge variant="outline" className="ml-1">Not eligible</Badge>}
                </TableCell>
                <TableCell><ResultBadge result={c.result} evaluated={c.exam?.evaluated} interview={c.roundType === 'INTERVIEW'} /></TableCell>
                <TableCell className="whitespace-nowrap">{c.exam ? timeTaken(c.exam.startedAt, c.exam.submittedAt) : '-'}</TableCell>
                <TableCell className="whitespace-nowrap">{c.exam ? `${c.exam.answeredCount} / ${c.exam.questionCount}` : '-'}</TableCell>
                <TableCell className="whitespace-nowrap">{marksText(c.exam)}</TableCell>
                <TableCell>{c.xPercentage ?? '-'}</TableCell>
                <TableCell>{c.xiiPercentage ?? '-'}</TableCell>
                <TableCell>{c.majorCpi ?? '-'}</TableCell>
                <TableCell>{c.flagCount > 0 ? <Badge variant="default">{c.flagCount}</Badge> : '-'}</TableCell>
                <TableCell>{c.nearbyCount ?? '-'}</TableCell>
                <TableCell>{c.hasResume ? 'Yes' : 'No'}</TableCell>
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
          pageSizeOptions={PAGE_SIZES}
          onPageSizeChange={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
      <MoveToDriveDialog open={moving} candidateIds={[...selected]} onClose={() => setMoving(false)} onDone={clearSelection} />
      {canEmail && <SendEmailDialog open={emailing} candidateIds={[...selected]} onClose={() => setEmailing(false)} onDone={clearSelection} />}
      <DecisionDialog
        open={deciding !== null}
        decision={deciding ?? 'SHORTLISTED'}
        candidateIds={[...selected]}
        driveCount={driveCount}
        canEmail={canEmail}
        onClose={() => setDeciding(null)}
        onDone={clearSelection}
      />
      <AddCandidateDialog
        open={adding}
        defaultDriveId={f.driveId || undefined}
        onClose={() => setAdding(false)}
      />
      <Dialog open={importing} onOpenChange={setImporting}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Import candidates</DialogTitle>
            <DialogDescription>Rows with an existing or repeated email or mobile are flagged and skipped.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
            <ImportWizard
              kind="CANDIDATES"
              targets={allDrives(roles.data ?? []).filter((d) => d.active).map((d) => ({ id: d.id, name: d.displayName }))}
              defaultTargetId={f.driveId || undefined}
              templateUrl={CANDIDATE_TEMPLATE_URL}
              previewFn={previewCandidateImport}
              confirmFn={confirmCandidateImport}
              onImported={() => void qc.invalidateQueries({ queryKey: ['admin'] })}
            />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
