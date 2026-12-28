// src/pages/admin/CandidateReport.tsx
// Why: one candidate's exam report (BRD 2.0): academics, score, accuracy, AI and examiner marks,
// rank, status and every question with its time. Printing drops the menu and buttons, so the
// browser's "Save as PDF" gives a clean copy.

import { Link, useParams } from 'react-router';
import { ArrowLeft, Printer } from 'lucide-react';
import { REPORT_EXAM_STATUS_LABELS, type CandidateReportQuestionDto } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { ResultBadge } from '@/components/admin/ResultBadge';
import { candidateReportXlsxUrl, useCandidateReport } from '@/api/admin/analytics';
import { analyticsQuery, duration, marksOf, withUnit } from '@/lib/analytics';
import { formatIst } from '@/lib/istTime';
import { useHasFeature } from '@/lib/useHasFeature';

const OUTCOMES: Record<CandidateReportQuestionDto['outcome'], string> = { CORRECT: 'Correct', INCORRECT: 'Incorrect', ANSWERED: 'Answered', UNATTEMPTED: 'Unattempted' };

export default function CandidateReport() {
  const { id = '' } = useParams();
  const { data: r, error, isPending } = useCandidateReport(id);
  const canExport = useHasFeature('EXPORTS');
  const canOpen = useHasFeature('CANDIDATES');
  if (isPending) return <p className="text-sm text-muted-foreground" role="status">Loading…</p>;
  if (error) return <p className="text-sm text-destructive" role="alert">{error.message}</p>;

  return (
    <div className="space-y-4">
      <Link to={`/admin/analytics${analyticsQuery({ roundId: r.roundId }, { tab: 'report' })}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
        <ArrowLeft className="h-4 w-4" /> Candidate report
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{r.fullName}</h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{r.candidateCode}</span> · {r.jobRoleName} · Round {r.roundNumber} · {r.collegeShortCode} · {r.batch}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {canOpen && <Button asChild variant="outline"><Link to={`/admin/candidates/${r.candidateId}`}>Open candidate</Link></Button>}
          {canExport && <Button asChild variant="outline"><a href={candidateReportXlsxUrl(r.candidateId)}>Export Excel</a></Button>}
          <Button variant="outline" onClick={() => window.print()}><Printer className="mr-1.5 h-4 w-4" aria-hidden="true" />Print / save PDF</Button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3 print:grid-cols-3">
        <Facts
          title="Exam"
          facts={[
            ['Status', <>{REPORT_EXAM_STATUS_LABELS[r.examStatus]} <ResultBadge result={r.result} evaluated={r.evaluated} /></>],
            ['Rank', r.rank === null ? '-' : `${r.rank} of ${r.rankedOutOf} evaluated`],
            ['Submitted', r.submittedAt ? formatIst(r.submittedAt) : '-'],
            ['Time taken', withUnit(r.minutesTaken, ' min')],
            ['Answered', r.submittedAt ? `${r.answeredCount} of ${r.questionCount}` : '-'],
          ]}
        />
        <Facts
          title="Marks"
          facts={[
            ['Total', marksOf(r.totalMarks, r.maxMarks)],
            ['Score', withUnit(r.percentage, '%')],
            ['MCQ', marksOf(r.mcqMarks, r.mcqMaxMarks)],
            ['MCQ accuracy', withUnit(r.mcqAccuracyPct, '%')],
            ['Written, AI', marksOf(r.aiMarks, r.writtenMaxMarks)],
            ['Written, examiner', marksOf(r.examinerMarks, r.writtenMaxMarks)],
          ]}
        />
        <Facts
          title="Academics"
          facts={[
            ['X', withUnit(r.xPercentage, '%')],
            ['XII', withUnit(r.xiiPercentage, '%')],
            ['Major CPI', r.majorCpi ?? '-'],
            ['Programme', r.programme ?? '-'],
            ['Discipline', r.discipline ?? '-'],
            ['Roll number', r.rollNumber ?? '-'],
          ]}
        />
      </div>

      <section aria-label="Questions" className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground">Questions</h2>
        <div className="overflow-x-auto rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>No.</TableHead>
                <TableHead>Question</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Outcome</TableHead>
                <TableHead className="text-right">Marks</TableHead>
                <TableHead className="text-right">AI marks</TableHead>
                <TableHead className="text-right">Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {r.questions.length === 0 && <TableRow><TableCell colSpan={7} className="text-muted-foreground">Questions appear here once the exam is submitted.</TableCell></TableRow>}
              {r.questions.map((q) => (
                <TableRow key={q.order} className="break-inside-avoid">
                  <TableCell className="tabular-nums">{q.order}</TableCell>
                  <TableCell className="min-w-64 max-w-xl whitespace-pre-wrap break-words print:min-w-0">
                    {q.text}
                    {q.comment && <p className="mt-1 text-xs text-muted-foreground">Examiner: {q.comment}</p>}
                  </TableCell>
                  <TableCell>{q.type === 'MCQ' ? 'MCQ' : 'Written'}</TableCell>
                  <TableCell>{OUTCOMES[q.outcome]}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{marksOf(q.marks, q.maxMarks)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{marksOf(q.aiMarks, q.maxMarks)}</TableCell>
                  <TableCell className="whitespace-nowrap text-right tabular-nums">{duration(q.seconds)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </section>
    </div>
  );
}

function Facts({ title, facts }: { title: string; facts: [string, React.ReactNode][] }) {
  return (
    <section aria-label={title} className="rounded-lg border border-border bg-card p-4">
      <h2 className="mb-2 text-sm font-semibold text-foreground">{title}</h2>
      <dl className="divide-y divide-border text-sm">
        {facts.map(([label, value]) => (
          <div key={label} className="flex justify-between gap-4 py-1.5">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-right font-medium tabular-nums text-foreground">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
