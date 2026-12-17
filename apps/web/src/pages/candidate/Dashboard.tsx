// src/pages/candidate/Dashboard.tsx
// Why: "My exams" (docs/multi-exam.md). A person may hold several applications, one per job
// role; HR enrols them and the candidate only opens, starts or resumes. Sections come from the
// pure groupExams() judged on the server clock, so a device with a wrong clock sees the right
// state. No location banner: CandidateRoute only shows this page once the mobile is verified
// and the location is captured (or HR exempted the candidate).

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import type { CandidateExamDto } from '@exam/shared';
import { ArihantPlusStrip } from '@/components/auth/ArihantPlusBanner';
import { CandidateNavBar } from '@/components/layout/CandidateNavBar';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useCandidateExams } from '@/api/candidate/exam';
import { examPaths, groupExams } from '@/lib/examSections';
import { examTitle } from '@/lib/submissionReceipt';
import { formatIst } from '@/lib/istTime';
import { createServerClock } from '@/lib/serverClock';
import { useCandidateAuth } from '@/stores/candidateAuth';
import { ResumeBanner } from '@/components/resume/ResumeBanner';

const INTERVIEW_NOTE = 'Face-to-face interview — details will be sent by email';

function ExamRow({ exam, action, note }: { exam: CandidateExamDto; action?: { label: string; to: string }; note: string }) {
  return (
    <li>
      <Card>
        <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-0.5">
            <h3 className="truncate text-base font-semibold">{examTitle(exam)}</h3>
            <p className="text-xs text-muted-foreground">
              {exam.candidateCode} · {exam.roundType === 'PROJECT' ? (exam.projectKind === 'DOCUMENT' ? 'Submission' : 'Project') : exam.roundType === 'INTERVIEW' ? 'Face-to-face interview' : `${exam.durationMinutes} minutes`}
            </p>
            <p className="text-sm text-muted-foreground">{note}</p>
          </div>
          {action && (
            <Button asChild variant="outline" className="w-full sm:w-auto">
              <Link to={action.to} aria-label={`${action.label}: ${examTitle(exam)}`}>
                {action.label}
              </Link>
            </Button>
          )}
        </CardContent>
      </Card>
    </li>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode[] }) {
  if (children.length === 0) return null;
  return (
    <section aria-label={title} className="space-y-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

export default function CandidateDashboard() {
  const candidate = useCandidateAuth((s) => s.candidate);
  const list = useCandidateExams();
  const [tick, setTick] = useState(0);

  // Re-evaluate windows now and then so "Upcoming" becomes "Available" without a reload.
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 15_000);
    return () => clearInterval(t);
  }, []);

  const sections = useMemo(() => {
    if (!list.data) return null;
    const clock = createServerClock(list.data.serverNow, list.dataUpdatedAt);
    return groupExams(list.data.exams, clock.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list.data, list.dataUpdatedAt, tick]);

  if (!candidate) return null;
  const opens = (e: CandidateExamDto) => (e.windowStart ? `Opens ${formatIst(e.windowStart)}` : 'Not open yet');
  const isProject = (e: CandidateExamDto) => e.roundType === 'PROJECT';
  const projectAction = (e: CandidateExamDto) => ({ label: e.project ? 'View submission' : e.projectKind === 'DOCUMENT' ? 'Submit file' : 'Submit project', to: examPaths.project(e.applicationId) });

  return (
    <div className="min-h-screen bg-background">
      <CandidateNavBar />

      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6">
        <h1 className="text-xl font-semibold">My exams</h1>

        <ResumeBanner required={list.data?.screening.resumeRequired ?? false} unreadable={list.data?.screening.resumeUnreadable ?? false} />

        {(list.data?.screening.rejected ?? []).map((r) => (
          <div key={r.applicationId} role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
            <p className="font-semibold">{r.jobRole.name}</p>
            <p className="mt-1 text-muted-foreground">
              Thank you for applying. After reviewing your resume against the requirements of this role, we are unable to take your
              application forward, so its exam is not available to you. We wish you the best and encourage you to apply for future openings.
            </p>
          </div>
        ))}

        {list.isPending && <p className="text-sm text-muted-foreground" role="status">Loading your exams…</p>}
        {list.isError && (
          <p role="alert" className="text-sm text-destructive">
            Couldn&apos;t load your exams. <button className="underline" onClick={() => void list.refetch()}>Retry</button>
          </p>
        )}

        {list.data && list.data.exams.length === 0 && !list.data.screening.resumeRequired && !list.data.screening.resumeUnreadable && list.data.screening.rejected.length === 0 && (
          <Card>
            <CardContent className="p-6 text-center text-sm text-muted-foreground">
              No exams have been assigned to you yet. HR will enrol you; check back later.
            </CardContent>
          </Card>
        )}

        {sections && (
          <>
            <Section title="Interview">
              {sections.interview.map((e) => (
                <ExamRow key={e.applicationId} exam={e} note={INTERVIEW_NOTE} />
              ))}
            </Section>
            <Section title="In progress">
              {sections.inProgress.map((e) => (
                <ExamRow key={e.applicationId} exam={e} action={{ label: 'Resume', to: examPaths.detail(e.applicationId) }} note="Your timer is running." />
              ))}
            </Section>
            <Section title="Available now">
              {sections.available.map((e) => (
                <ExamRow
                  key={e.applicationId}
                  exam={e}
                  action={isProject(e) ? projectAction(e) : { label: 'Open', to: examPaths.detail(e.applicationId) }}
                  note={
                    isProject(e)
                      ? `${e.project ? 'Submitted. You can update it until' : 'Submit by'} ${formatIst(e.windowEnd)}`
                      : e.windowEnd
                        ? `Open until ${formatIst(e.windowEnd)}`
                        : 'Open now'
                  }
                />
              ))}
            </Section>
            <Section title="Upcoming">
              {sections.upcoming.map((e) => (
                <ExamRow
                  key={e.applicationId}
                  exam={e}
                  action={isProject(e) ? projectAction(e) : { label: 'View details', to: examPaths.detail(e.applicationId) }}
                  note={opens(e)}
                />
              ))}
            </Section>
            <Section title="Closed / not open">
              {sections.closed.map((e) => (
                <ExamRow
                  key={e.applicationId}
                  exam={e}
                  action={isProject(e) ? projectAction(e) : { label: 'View details', to: examPaths.detail(e.applicationId) }}
                  note={
                    isProject(e)
                      ? e.windowEnd && Date.parse(e.windowEnd) < Date.now()
                        ? 'The deadline has passed.'
                        : 'Submissions are not open.'
                      : e.isOpen
                        ? 'The exam window has closed.'
                        : 'This exam is not open.'
                  }
                />
              ))}
            </Section>
            <Section title="Completed">
              {sections.completed.map((e) => (
                <ExamRow
                  key={e.applicationId}
                  exam={e}
                  action={isProject(e) ? { label: 'View submission', to: examPaths.project(e.applicationId) } : { label: 'View receipt', to: examPaths.submitted(e.applicationId) }}
                  note={
                    isProject(e) && e.project
                      ? `${e.projectKind === 'DOCUMENT' ? 'Submitted' : 'Project submitted'} ${formatIst(e.project.submittedAt)}`
                      : e.attempt?.submittedAt
                        ? `Submitted ${formatIst(e.attempt.submittedAt)}`
                        : 'Submitted'
                  }
                />
              ))}
            </Section>
          </>
        )}


        <ArihantPlusStrip className="!mt-10" />
      </main>
    </div>
  );
}
