// src/components/admin/AtsReport.tsx
// Why: ATS resume screening on the candidate page. The resume is parsed and
// scored against the job profile's JD: a JD keyword counts when the resume has
// the same words or a known synonym of them, and each hit shows the resume line
// it came from, quoted exactly, so the score can be checked by eye.
// Loaded only when opened (it reads the resume, and the read is audited).

import { useHasFeature } from '@/lib/useHasFeature';
import { useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, ScanSearch, XCircle } from 'lucide-react';
import type { AtsKeywordDto, AtsReportDto, AtsStatus } from '@exam/shared';
import { useAtsGate, useAtsOverride, useAtsReport } from '@/api/admin/candidates';
import { Input } from '@/components/ui/input';
import { formatIst } from '@/lib/istTime';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const STATUS_TEXT: Record<Exclude<AtsStatus, 'OK'>, string> = {
  NO_RESUME: 'The candidate has not uploaded a resume.',
  NO_JD: 'This job profile has no job description yet. Add one under Job profiles to score resumes.',
  UNSUPPORTED_FORMAT: 'Old Word (.doc) resumes cannot be parsed. Ask for a PDF or DOCX.',
  NO_TEXT: 'No text could be read from the resume (it may be a scanned image).',
};

const IMPORTANCE_LABEL: Record<AtsKeywordDto['importance'], string> = { REQUIRED: 'Required', GENERAL: 'JD', PREFERRED: 'Good to have' };

function scoreTone(score: number): string {
  if (score >= 70) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 40) return 'text-amber-600 dark:text-amber-400';
  return 'text-destructive';
}

function Keywords({ items }: { items: AtsKeywordDto[] }) {
  return (
    <ul className="divide-y divide-border rounded-md border border-border">
      {items.map((k) => (
        <li key={k.term} className="flex gap-2 px-3 py-2">
          {k.matched ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label="Found" />
          ) : (
            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-label="Not found" />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{k.term}</span>
              <Badge variant={k.importance === 'REQUIRED' ? 'default' : 'outline'}>{IMPORTANCE_LABEL[k.importance]}</Badge>
              {k.occurrences > 1 && <span className="text-xs text-muted-foreground">×{k.occurrences}</span>}
            </div>
            {k.evidence && (
              <blockquote className="mt-1 border-l-2 border-primary/40 pl-2 font-mono text-xs text-muted-foreground break-words">“{k.evidence}”</blockquote>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function Report({ r }: { r: AtsReportDto }) {
  const [showSections, setShowSections] = useState(false);
  if (r.status !== 'OK' || r.score === null || !r.breakdown) {
    return <p className="text-muted-foreground">{STATUS_TEXT[r.status as Exclude<AtsStatus, 'OK'>]}</p>;
  }
  const b = r.breakdown;
  const missingRequired = r.keywords.filter((k) => k.importance === 'REQUIRED' && !k.matched);
  const reject = r.verdict === 'REJECT';
  return (
    <div className="space-y-3">
      <div
        role="status"
        className={`flex flex-wrap items-center gap-2 rounded-md border px-3 py-2 ${reject ? 'border-destructive/40 bg-destructive/10 text-destructive' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'}`}
      >
        {reject ? <XCircle className="h-5 w-5" aria-hidden /> : <CheckCircle2 className="h-5 w-5" aria-hidden />}
        <span className="text-base font-semibold">{reject ? 'ATS: Reject' : 'ATS: Shortlist'}</span>
        <span className="text-sm">
          Score {r.score} is {reject ? 'below' : 'at or above'} the cut-off of {r.passScore} for {r.jobRole.name}.
        </span>
      </div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <div>
          <p className="text-xs text-muted-foreground">ATS score vs {r.jobRole.name} (cut-off {r.passScore})</p>
          <p className={`text-3xl font-semibold tabular-nums ${scoreTone(r.score)}`}>{r.score}<span className="text-base text-muted-foreground">/100</span></p>
        </div>
        <dl className="grid grid-cols-3 gap-x-6 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Keywords</dt>
          <dt className="text-muted-foreground">Required</dt>
          <dt className="text-muted-foreground">Job title</dt>
          <dd className="font-medium tabular-nums">{b.matched}/{b.total} · {b.keywordScore}%</dd>
          <dd className="font-medium tabular-nums">{b.requiredMatched}/{b.requiredTotal}</dd>
          <dd className="font-medium">{b.titleMatched ? 'Found' : 'Not found'}</dd>
        </dl>
      </div>
      {missingRequired.length > 0 && (
        <p className="text-xs">
          <span className="font-medium text-destructive">Missing required: </span>
          {missingRequired.map((k) => k.term).join(', ')}
        </p>
      )}
      <p className="text-xs text-muted-foreground">
        Whole-word match of the JD words, ignoring case, plus common synonyms (Postgres = PostgreSQL, K8s = Kubernetes), UK/US spellings and plurals. Short acronyms like REST count only in capitals. Check misses by eye.
      </p>
      <Keywords items={r.keywords} />

      {r.parsed && (
        <div className="space-y-2">
          <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" aria-expanded={showSections} onClick={() => setShowSections((v) => !v)}>
            {showSections ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5" aria-hidden />}
            Parsed resume ({r.parsed.wordCount} words, {r.parsed.sections.length} sections)
          </button>
          {showSections && (
            <div className="space-y-2">
              <p className="text-xs text-muted-foreground">
                {[...r.parsed.emails, ...r.parsed.phones, ...r.parsed.links].join(' · ') || 'No contact details found'}
              </p>
              {r.parsed.sections.map((s, i) => (
                <div key={i} className="rounded-md border border-border p-2">
                  <p className="text-xs font-semibold">{s.heading || '(top of resume)'} <span className="font-normal text-muted-foreground">· {s.kind.toLowerCase()}</span></p>
                  <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">{s.text}</pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** New applications: whether the exam is shown, and HR's way to let them through. Old ones: their score, for information. */
function Gate({ candidateId }: { candidateId: string }) {
  const gate = useAtsGate(candidateId);
  const override = useAtsOverride(candidateId);
  const canDecide = useHasFeature('DECISIONS');
  const [reason, setReason] = useState('');
  const [asking, setAsking] = useState(false);
  const g = gate.data;
  if (!g) return null;
  if (!g.required) {
    // Old application (added before screening): scored on each resume upload, never gated.
    if (g.verdict === null) return null;
    return (
      <div className="rounded-md border border-border bg-muted/40 px-3 py-2">
        <p>
          <span className="font-medium">ATS score: </span>
          {g.score !== null ? `${g.score} (${g.verdict === 'REJECT' ? 'below' : 'meets'} the cut-off)` : 'no JD to score against'}. Added before ATS
          screening, so the exam stays visible whatever the score.
          {g.checkedAt && <span className="text-muted-foreground"> · {formatIst(g.checkedAt)}</span>}
        </p>
      </div>
    );
  }
  const text =
    g.verdict === 'REJECT' ? `Rejected by ATS (score ${g.score ?? '–'}): the exam is hidden and the candidate sees a rejection message.`
    : g.verdict === 'SHORTLIST' ? `Passed ATS${g.score !== null ? ` (score ${g.score})` : ' (no JD to score against)'}: the exam is visible.`
    : g.verdict === 'OVERRIDE' ? 'Let through by HR: the exam is visible.'
    : 'Waiting for a readable resume: the exam stays hidden until it is uploaded and screened.';
  const canOverride = canDecide && (g.verdict === 'REJECT' || g.verdict === null);
  return (
    <div className="space-y-2 rounded-md border border-border bg-muted/40 px-3 py-2">
      <p>
        <span className="font-medium">Exam access: </span>
        {text}
        {g.checkedAt && <span className="text-muted-foreground"> · {formatIst(g.checkedAt)}</span>}
      </p>
      {canOverride && !asking && (
        <Button type="button" size="sm" variant="outline" onClick={() => setAsking(true)}>Allow to take exam</Button>
      )}
      {canOverride && asking && (
        <form
          className="flex flex-wrap items-start gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            override.mutate(reason.trim(), { onSuccess: () => setAsking(false) });
          }}
        >
          <Input aria-label="Reason" placeholder="Reason (recorded in the audit log)" value={reason} onChange={(e) => setReason(e.target.value)} className="max-w-sm" />
          <Button type="submit" size="sm" disabled={override.isPending || reason.trim().length < 3}>{override.isPending ? 'Saving…' : 'Confirm'}</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(false)}>Cancel</Button>
          {override.isError && <p role="alert" className="w-full text-xs text-destructive">{override.error.message}</p>}
        </form>
      )}
    </div>
  );
}

export function AtsReport({ candidateId, hasResume }: { candidateId: string; hasResume: boolean }) {
  const [open, setOpen] = useState(false);
  const q = useAtsReport(candidateId, open);
  return (
    <section aria-label="ATS resume screening" className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="inline-flex items-center gap-1.5 font-medium"><ScanSearch className="h-4 w-4" aria-hidden /> ATS resume screening</p>
        {!open && (
          <Button type="button" size="sm" variant="outline" disabled={!hasResume} onClick={() => setOpen(true)}>
            {hasResume ? 'Parse & score resume' : 'No resume'}
          </Button>
        )}
      </div>
      <Gate candidateId={candidateId} />
      {open && q.isPending && <p className="text-muted-foreground">Parsing resume…</p>}
      {open && q.isError && <p role="alert" className="text-destructive">{q.error.message}</p>}
      {q.data && <Report r={q.data} />}
    </section>
  );
}
