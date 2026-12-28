// src/components/admin/CameraSnapshots.tsx
// Why: the pictures camera proctoring took of a candidate (docs/camera-proctoring.md), for
// review on the candidate page: a grid per attempt with the reason and time, violations
// marked, and a larger view with Previous / Next. SnapshotThumb is also used on Paused exams.

import { useState } from 'react';
import { ChevronLeft, ChevronRight, ImageOff } from 'lucide-react';
import { PROCTOR_PAUSE_LABELS, type AttemptSnapshotsDto, type ProctorSnapshotDto } from '@exam/shared';
import { useCandidateSnapshots, useSnapshotImage } from '@/api/admin/proctoring';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Pagination } from '@/components/ui/pagination';
import { formatIst } from '@/lib/istTime';
import { statusText } from '@/pages/admin/Candidates';
import { cn } from '@/lib/utils';

const PAGE = 24;

export const snapshotLabel = (s: Pick<ProctorSnapshotDto, 'kind' | 'reason'>): string =>
  s.kind === 'START' ? 'Start of exam' : s.kind === 'VIOLATION' && s.reason ? PROCTOR_PAUSE_LABELS[s.reason] : s.kind === 'VIOLATION' ? 'Violation' : 'Routine';

function SnapshotPicture({ attemptId, id, alt, className }: { attemptId: string; id: string; alt: string; className?: string }) {
  const { data, error } = useSnapshotImage(attemptId, id);
  if (data) return <img src={data} alt={alt} className={cn('h-full w-full object-contain', className)} />;
  return (
    <span className="flex h-full w-full flex-col items-center justify-center gap-1 text-xs text-muted-foreground">
      {error ? <><ImageOff className="h-5 w-5" aria-hidden="true" /> Picture not available</> : 'Loading…'}
    </span>
  );
}

/** One small picture that opens larger. */
export function SnapshotThumb({ attemptId, id, label }: { attemptId: string; id: string; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={`Open picture: ${label}`} className="block aspect-[4/3] w-24 overflow-hidden rounded-md border border-border bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <SnapshotPicture attemptId={attemptId} id={id} alt="" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{label}</DialogTitle>
            <DialogDescription>Latest camera picture of a problem</DialogDescription>
          </DialogHeader>
          <div className="mx-6 mb-6 aspect-[4/3] overflow-hidden rounded-lg bg-muted"><SnapshotPicture attemptId={attemptId} id={id} alt={label} /></div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function AttemptSnapshots({ attempt, onlyViolations }: { attempt: AttemptSnapshotsDto; onlyViolations: boolean }) {
  const [page, setPage] = useState(1);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const shots = onlyViolations ? attempt.snapshots.filter((s) => s.kind === 'VIOLATION') : attempt.snapshots;
  const totalPages = Math.max(1, Math.ceil(shots.length / PAGE));
  const from = (page - 1) * PAGE;
  const current = openIndex === null ? undefined : shots[openIndex];
  return (
    <section aria-label={`Attempt started ${formatIst(attempt.startedAt)}`} className="space-y-2 rounded-lg border border-border bg-card p-3">
      <h3 className="text-sm font-medium">
        Attempt started {formatIst(attempt.startedAt)} <Badge variant="outline">{statusText(attempt.status)}</Badge>
      </h3>
      {shots.length === 0 && <p className="text-sm text-muted-foreground">No violation pictures in this attempt.</p>}
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {shots.slice(from, from + PAGE).map((s, i) => (
          <li key={s.id}>
            <button
              type="button"
              onClick={() => setOpenIndex(from + i)}
              className={cn(
                'block w-full overflow-hidden rounded-md border-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                s.kind === 'VIOLATION' ? 'border-red-400' : 'border-border',
              )}
            >
              <span className="block aspect-[4/3] bg-muted"><SnapshotPicture attemptId={s.attemptId} id={s.id} alt="" /></span>
              <span className="block px-2 py-1 text-xs">
                <span className={cn('block font-medium', s.kind === 'VIOLATION' && 'text-red-700')}>{snapshotLabel(s)}</span>
                <span className="block text-muted-foreground">{formatIst(s.takenAt)}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Pagination page={page} pageSize={PAGE} total={shots.length} totalPages={totalPages} onPageChange={setPage} />
      <Dialog open={current !== undefined} onOpenChange={(o) => !o && setOpenIndex(null)}>
        <DialogContent className="max-w-2xl">
          {current && openIndex !== null && (
            <>
              <DialogHeader>
                <DialogTitle>{snapshotLabel(current)}</DialogTitle>
                <DialogDescription>{formatIst(current.takenAt)} · {openIndex + 1} of {shots.length}</DialogDescription>
              </DialogHeader>
              <div className="mx-6 aspect-[4/3] overflow-hidden rounded-lg bg-muted">
                <SnapshotPicture key={current.id} attemptId={current.attemptId} id={current.id} alt={`${snapshotLabel(current)}, ${formatIst(current.takenAt)}`} />
              </div>
              <div className="flex justify-between px-6 py-4">
                <Button variant="outline" size="sm" disabled={openIndex === 0} onClick={() => setOpenIndex(openIndex - 1)}><ChevronLeft className="h-4 w-4" /> Previous</Button>
                <Button variant="outline" size="sm" disabled={openIndex >= shots.length - 1} onClick={() => setOpenIndex(openIndex + 1)}>Next <ChevronRight className="h-4 w-4" /></Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

export function CameraSnapshots({ candidateId }: { candidateId: string }) {
  const { data, isPending, error, refetch, isFetching } = useCandidateSnapshots(candidateId);
  const [onlyViolations, setOnlyViolations] = useState(false);
  if (isPending) return <p className="text-sm text-muted-foreground" role="status">Loading…</p>;
  if (error) return <p className="text-sm text-destructive" role="alert">{error.message}</p>;
  if (data.length === 0) return <p className="text-sm text-muted-foreground">No camera pictures for this candidate.</p>;
  const all = data.flatMap((a) => a.snapshots);
  const violations = all.filter((s) => s.kind === 'VIOLATION').length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={onlyViolations ? 'outline' : 'default'} aria-pressed={!onlyViolations} onClick={() => setOnlyViolations(false)}>All ({all.length})</Button>
        <Button size="sm" variant={onlyViolations ? 'default' : 'outline'} aria-pressed={onlyViolations} onClick={() => setOnlyViolations(true)}>Violations ({violations})</Button>
        <Button size="sm" variant="ghost" disabled={isFetching} onClick={() => void refetch()}>Refresh</Button>
        <p className="text-sm text-muted-foreground">Pictures are for review. The checks can be wrong, so look before you decide.</p>
      </div>
      {data.map((a) => <AttemptSnapshots key={`${a.attemptId}-${onlyViolations}`} attempt={a} onlyViolations={onlyViolations} />)}
    </div>
  );
}
