// src/pages/admin/PausedExams.tsx
// Why: the exams camera proctoring has paused (docs/camera-proctoring.md), longest waiting
// first, with Resume and End. An HOD sees their own department's (the API decides). The list
// refreshes itself: a new pause appears without a reload.

import { useState } from 'react';
import { Link } from 'react-router';
import { PROCTOR_PAUSE_LABELS } from '@exam/shared';
import { usePausedExams } from '@/api/admin/proctoring';
import { PausedExamButtons, PausedExamDialog, type PendingDecision } from '@/components/admin/PausedExamDecision';
import { SnapshotThumb } from '@/components/admin/CameraSnapshots';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatCountdown } from '@/lib/countdown';
import { formatIst } from '@/lib/istTime';
import { useHasFeature } from '@/lib/useHasFeature';

export default function PausedExams() {
  const { data, isPending, error } = usePausedExams();
  const canOpenCandidate = useHasFeature('CANDIDATES');
  const [pending, setPending] = useState<PendingDecision | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const choose = (d: PendingDecision) => {
    setDone(null);
    setPending(d);
  };
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-foreground">Paused exams</h1>
        <p className="text-sm text-muted-foreground">
          Exams stopped by the camera check: face or camera missing, looking away, a phone, or another person. The timer is stopped until you resume or end the exam. Updates on its own.
        </p>
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
      <p role="status" className={done ? 'text-sm text-emerald-700' : 'sr-only'}>{done}</p>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Candidate</TableHead>
              <TableHead>Reason</TableHead>
              <TableHead>Time left</TableHead>
              <TableHead className="w-48"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && <TableRow><TableCell colSpan={4} className="text-muted-foreground">Loading…</TableCell></TableRow>}
            {data?.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No exams are paused right now.</TableCell></TableRow>}
            {data?.map((p) => (
              <TableRow key={p.attemptId}>
                <TableCell>
                  {canOpenCandidate ? <Link to={`/admin/candidates/${p.candidateId}`} className="font-medium text-primary hover:underline">{p.fullName}</Link> : <span className="font-medium">{p.fullName}</span>}
                  <div className="text-xs text-muted-foreground"><span className="font-mono">{p.candidateCode}</span> · {p.driveName}</div>
                </TableCell>
                <TableCell>
                  {PROCTOR_PAUSE_LABELS[p.reason]}
                  {p.pauseCount > 1 && <div className="text-xs text-muted-foreground">Paused {p.pauseCount} times</div>}
                  {p.snapshotId && <div className="mt-1"><SnapshotThumb key={p.snapshotId} attemptId={p.attemptId} id={p.snapshotId} label={`${p.fullName}: latest problem`} /></div>}
                </TableCell>
                <TableCell>
                  <span className="font-mono">{formatCountdown(p.remainingMs)}</span>
                  <div className="text-xs text-muted-foreground">Paused {formatIst(p.pausedAt)}</div>
                </TableCell>
                <TableCell><PausedExamButtons exam={p} onChoose={choose} /></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <PausedExamDialog
        pending={pending}
        onClose={() => setPending(null)}
        onDone={(d) => setDone(d.decision === 'resume' ? `${d.exam.fullName}'s exam has been resumed.` : `${d.exam.fullName}'s exam has been ended and submitted.`)}
      />
    </div>
  );
}
