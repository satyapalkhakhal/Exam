// src/components/admin/CandidateRounds.tsx
// Why: a person has one entry per round of a job profile, each with its own exam, marks and
// result. The list shows only where they stand now; this shows the whole path in their
// profile, and opens any round's details (answers, location, activity, emails) below it.

import { Link } from 'react-router';
import { ROUND_TYPE_LABELS, currentStatusText, roundProgressText, type CandidateRoundDto } from '@exam/shared';
import { ResultBadge } from '@/components/admin/ResultBadge';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { formatIst } from '@/lib/istTime';

export function CandidateRounds({ rounds, openId }: { rounds: CandidateRoundDto[]; openId: string }) {
  const current = rounds.find((r) => r.current);
  return (
    <section aria-labelledby="cd-rounds" className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="cd-rounds" className="text-sm font-medium text-foreground">Rounds</h2>
        {current && <p className="text-sm text-muted-foreground">Current status: <strong className="font-medium text-foreground">{currentStatusText(current)}</strong></p>}
      </div>
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Round</TableHead><TableHead>Type</TableHead><TableHead>Progress</TableHead>
              <TableHead>Marks</TableHead><TableHead>Result</TableHead><TableHead>Decided (IST)</TableHead><TableHead>Details</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rounds.map((r) => (
              <TableRow key={r.id} data-state={r.id === openId ? 'selected' : undefined}>
                <TableCell className="whitespace-nowrap">
                  Round {r.roundNumber}{r.roundName ? ` · ${r.roundName}` : ''}
                  <div className="font-mono text-xs text-muted-foreground">{r.candidateCode}</div>
                </TableCell>
                <TableCell>{ROUND_TYPE_LABELS[r.roundType]}</TableCell>
                <TableCell>
                  {r.closedByRejection
                    ? <Badge variant="outline">Closed (rejected earlier)</Badge>
                    : roundProgressText(r)}
                  {!r.eligible && !r.closedByRejection && <Badge variant="outline" className="ml-1">Not eligible</Badge>}
                </TableCell>
                <TableCell className="whitespace-nowrap">{r.totalMarks !== null ? `${r.totalMarks} / ${r.maxMarks} (${r.percentage}%)` : '-'}</TableCell>
                <TableCell>{r.result ? <ResultBadge result={r.result} interview={r.roundType === 'INTERVIEW'} /> : '-'}</TableCell>
                <TableCell className="whitespace-nowrap">{r.resultAt ? formatIst(r.resultAt) : '-'}</TableCell>
                <TableCell className="whitespace-nowrap">
                  {r.id === openId
                    ? <span className="text-muted-foreground" aria-current="page">Shown below</span>
                    : <Link to={`/admin/candidates/${r.id}`} className="text-primary hover:underline">View Round {r.roundNumber}</Link>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
