// src/components/admin/PausedExamDecision.tsx
// Why: resume or end an exam camera proctoring has paused (docs/camera-proctoring.md). Used by
// the Paused exams page and by the candidate page, where the alert email lands. The buttons
// only choose; the one dialog belongs to the parent, so a list refresh cannot close it.

import { useState } from 'react';
import { Link } from 'react-router';
import { PauseCircle } from 'lucide-react';
import { PROCTOR_PAUSE_LABELS, type PausedExamDto } from '@exam/shared';
import { useDecidePausedExam, usePausedExams, type ProctorDecision } from '@/api/admin/proctoring';
import { ReasonDialog } from '@/components/admin/ReasonDialog';
import { Button } from '@/components/ui/button';
import { formatCountdown } from '@/lib/countdown';
import { formatIst } from '@/lib/istTime';
import { useHasFeature } from '@/lib/useHasFeature';

export interface PendingDecision {
  exam: PausedExamDto;
  decision: ProctorDecision;
}

export function PausedExamButtons({ exam, onChoose }: { exam: PausedExamDto; onChoose: (d: PendingDecision) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" onClick={() => onChoose({ exam, decision: 'resume' })} aria-label={`Resume exam of ${exam.fullName}`}>Resume</Button>
      <Button size="sm" variant="destructive" onClick={() => onChoose({ exam, decision: 'end' })} aria-label={`End exam of ${exam.fullName}`}>End exam</Button>
    </div>
  );
}

export function PausedExamDialog({ pending, onClose, onDone }: { pending: PendingDecision | null; onClose: () => void; onDone?: (d: PendingDecision) => void }) {
  const decide = useDecidePausedExam();
  const close = () => {
    decide.reset();
    onClose();
  };
  const resume = pending?.decision !== 'end';
  const left = pending ? formatCountdown(pending.exam.remainingMs) : '';
  return (
    <ReasonDialog
      open={pending !== null}
      onOpenChange={(o) => !o && !decide.isPending && close()}
      title={pending ? `${resume ? 'Resume' : 'End'} the exam of ${pending.exam.fullName}?` : ''}
      description={
        resume
          ? `The exam continues on the candidate's screen within a few seconds, with ${left} left.`
          : `The exam is submitted now with the answers saved so far. The ${left} left is lost and the candidate cannot continue.`
      }
      label="Note (optional)"
      required={false}
      confirmLabel={resume ? 'Resume exam' : 'End exam'}
      isPending={decide.isPending}
      error={decide.error?.message}
      onSubmit={(note) => {
        if (!pending) return;
        decide.mutate(
          { attemptId: pending.exam.attemptId, decision: pending.decision, note },
          {
            onSuccess: () => {
              onDone?.(pending);
              close();
            },
          },
        );
      }}
    />
  );
}

/** On the candidate page: shown only while this candidate's exam is paused. */
export function PausedExamBanner({ candidateId }: { candidateId: string }) {
  const allowed = useHasFeature('PROCTORING');
  const paused = usePausedExams(allowed);
  const [pending, setPending] = useState<PendingDecision | null>(null);
  const exam = allowed ? paused.data?.find((p) => p.candidateId === candidateId) : undefined;
  return (
    <>
      {exam && (
        <section aria-label="Exam paused" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <div>
            <h2 className="flex items-center gap-2 font-semibold">
              <PauseCircle className="h-4 w-4" aria-hidden="true" /> Exam paused by the camera check
            </h2>
            <p className="mt-1">
              {PROCTOR_PAUSE_LABELS[exam.reason]} · paused {formatIst(exam.pausedAt)} · {formatCountdown(exam.remainingMs)} left
              {exam.pauseCount > 1 && ` · pause ${exam.pauseCount}`}
              {' · '}
              <Link to="/admin/paused-exams" className="underline">All paused exams</Link>
            </p>
          </div>
          <PausedExamButtons exam={exam} onChoose={setPending} />
        </section>
      )}
      <PausedExamDialog pending={pending} onClose={() => setPending(null)} />
    </>
  );
}
