// src/components/import/ImportWizard.tsx
// Why: one 4-step import flow for candidates and questions (design §5, §6.1): choose
// the target (a drive for candidates, a round for questions; spec 2026-11-10) + file -> preview (valid / errors / duplicates) -> confirm -> summary. Step
// logic lives in lib/importState; this is the thin view. A 409 on confirm means the same
// file was imported before, so the button becomes "Import anyway" (re-sent with force).

import { useReducer, useRef, useState } from 'react';
import { Download, FileUp } from 'lucide-react';
import { ApiError } from '@/lib/api';
import {
  importReducer,
  initialImportState,
  type ImportPreview,
  type ImportResult,
  type ImportState,
} from '@/lib/importState';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { QUESTION_TYPE_LABELS, optionsSummary } from '@/lib/mcqForm';

type Row = Record<string, unknown>;

export interface ImportWizardProps {
  kind: 'CANDIDATES' | 'QUESTIONS';
  /** Drives (candidates) or rounds (questions) the file can go into, already labelled. */
  targets: Array<{ id: string; name: string }>;
  templateUrl: string;
  /** Optional filled-in example file, offered next to the header-only template. */
  sampleUrl?: string;
  previewFn: (file: File, targetId: string, opts?: { updateExisting?: boolean; section?: number; mcqMarks?: number; writtenMarks?: number }) => Promise<ImportPreview<Row>>;
  confirmFn: (a: { previewId: string; force?: boolean }) => Promise<ImportResult>;
  /** Called after a successful import so the host page can refresh. */
  onImported?: () => void;
  defaultTargetId?: string;
}

type Column = { key: string; label: string; format?: (row: Record<string, unknown>) => string };

const COLUMNS: Record<ImportWizardProps['kind'], Column[]> = {
  CANDIDATES: [
    { key: 'fullName', label: 'Name' },
    { key: 'email', label: 'Email' },
    { key: 'rollNumber', label: 'Roll no.' },
    { key: 'mobile', label: 'Mobile' },
  ],
  QUESTIONS: [
    { key: 'type', label: 'Type', format: (r) => (r.type === 'MCQ' ? QUESTION_TYPE_LABELS.MCQ : QUESTION_TYPE_LABELS.WRITTEN) },
    { key: 'questionText', label: 'Question' },
    {
      key: 'options',
      label: 'Options',
      format: (r) => (Array.isArray(r.options) ? optionsSummary(r.options as string[], typeof r.correctOption === 'number' ? r.correctOption : null) : ''),
    },
    { key: 'maxMarks', label: 'Max marks' },
    { key: 'displayOrder', label: 'Order' },
  ],
};

const DUP_TEXT = { IN_FILE: 'Repeated in this file', EXISTS: 'Already exists' } as const;
const ACCEPT = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// Questions can also come straight from a question paper written in Word or PDF.
const ACCEPT_QUESTIONS = `${ACCEPT},.docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document`;
const isDocument = (f: File | null) => !!f && /\.(docx|pdf)$/i.test(f.name);

export function ImportWizard({ kind, targets, templateUrl, sampleUrl, previewFn, confirmFn, onImported, defaultTargetId }: ImportWizardProps) {
  const [state, dispatch] = useReducer(
    (s: ImportState<Row>, a: Parameters<typeof importReducer<Row>>[1]) => importReducer<Row>(s, a),
    initialImportState as ImportState<Row>,
  );
  const [targetId, setTargetId] = useState(defaultTargetId ?? '');
  const [file, setFile] = useState<File | null>(null);
  // Candidates only: existing (not yet started) candidates in the file are moved to the
  // chosen job profile and their details refreshed, instead of being skipped.
  const [updateExisting, setUpdateExisting] = useState(false);
  // Word/PDF question papers: marks for questions that don't state their own.
  const [mcqMarks, setMcqMarks] = useState('1');
  const [writtenMarks, setWrittenMarks] = useState('10');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const noun = kind === 'CANDIDATES' ? 'candidates' : 'questions';

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const doc = kind === 'QUESTIONS' && isDocument(file);
  const preview = (section?: number) =>
    run(async () => {
      if (!file || !targetId) return;
      const opts = kind === 'CANDIDATES'
        ? { updateExisting }
        : doc
          ? { section, mcqMarks: Number(mcqMarks) || 1, writtenMarks: Number(writtenMarks) || 10 }
          : undefined;
      dispatch({ type: 'PREVIEW_OK', preview: await previewFn(file, targetId, opts) });
    });

  const confirm = (force: boolean) =>
    run(async () => {
      const p = state.preview;
      if (!p) return;
      try {
        const result = await confirmFn(force ? { previewId: p.previewId, force: true } : { previewId: p.previewId });
        dispatch({ type: 'CONFIRM_OK', result });
        onImported?.();
      } catch (e) {
        if (e instanceof ApiError && e.status === 409 && e.code === 'CONFLICT') {
          dispatch({ type: 'CONFIRM_CONFLICT', message: e.message });
          return;
        }
        throw e;
      }
    });

  const restart = () => {
    dispatch({ type: 'RESET' });
    setFile(null);
    setError(null);
    if (fileRef.current) fileRef.current.value = '';
  };

  const p = state.preview;
  const updates = p?.updates?.length ?? 0;
  // Confirm is possible when there is anything to create or update.
  const actionable = (p?.summary.valid ?? 0) + updates;
  const cols = COLUMNS[kind];

  return (
    <div className="space-y-4">
      <ol className="flex flex-wrap gap-2 text-xs" aria-label="Import steps">
        {(['choose', 'preview', 'done'] as const).map((s, i) => (
          <li key={s}>
            <Badge variant={state.step === s ? 'default' : 'outline'} aria-current={state.step === s ? 'step' : undefined}>
              {i + 1}. {s === 'choose' ? 'Choose file' : s === 'preview' ? 'Preview and confirm' : 'Summary'}
            </Badge>
          </li>
        ))}
      </ol>

      {state.step === 'choose' && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="imp-role">{kind === 'CANDIDATES' ? 'Drive for this file' : 'Round'}</Label>
            <Select id="imp-role" value={targetId} onChange={(e) => setTargetId(e.target.value)}>
              <option value="">{kind === 'CANDIDATES' ? 'Select a drive…' : 'Select a round…'}</option>
              {targets.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </Select>
            {kind === 'CANDIDATES' && (
              <p className="text-xs text-muted-foreground">Every row goes into this drive (one college, one batch). Import each college's list separately.</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="imp-file">{kind === 'QUESTIONS' ? 'Question paper (Word or PDF) or CSV / XLSX (max 5 MB)' : 'CSV or XLSX file (max 5 MB)'}</Label>
            <input
              id="imp-file"
              ref={fileRef}
              type="file"
              accept={kind === 'QUESTIONS' ? ACCEPT_QUESTIONS : ACCEPT}
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm file:mr-3 file:rounded-md file:border file:border-input file:bg-background file:px-3 file:py-1.5 file:text-sm"
            />
          </div>
          {kind === 'QUESTIONS' && !doc && (
            <p className="text-xs text-muted-foreground">
              No spreadsheet needed: upload the question paper as .docx or .pdf. Number each question (1. …), write MCQ options as
              "A. … | B. … | C. … | D. …" or one per line, and give answers as "Answer: B" or an "Answer key: 1-B, 2-C" line.
              Questions without options are imported as written questions.
            </p>
          )}
          {doc && (
            <div className="grid grid-cols-2 gap-3 rounded-md border border-border p-3">
              <div className="space-y-1.5">
                <Label htmlFor="imp-mcq-marks">Marks per MCQ</Label>
                <Input id="imp-mcq-marks" type="number" min={0.5} max={100} step={0.5} value={mcqMarks} onChange={(e) => setMcqMarks(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="imp-written-marks">Marks per written question</Label>
                <Input id="imp-written-marks" type="number" min={0.5} max={100} step={0.5} value={writtenMarks} onChange={(e) => setWrittenMarks(e.target.value)} />
              </div>
              <p className="col-span-2 text-xs text-muted-foreground">Used when a question doesn't state its own marks, e.g. "(5 marks)". Text is imported exactly as written.</p>
            </div>
          )}
          {kind === 'CANDIDATES' && (
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 accent-primary"
                checked={updateExisting}
                onChange={(e) => setUpdateExisting(e.target.checked)}
              />
              <span>
                Update existing candidates
                <span className="block text-xs text-muted-foreground">
                  Candidates already in the system are moved to this job profile and their details updated from the file
                  (empty cells keep the current value). Candidates who have started an exam are not changed.
                </span>
              </span>
            </label>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" onClick={() => preview()} disabled={busy || !file || !targetId}>
              <FileUp className="mr-1.5 h-4 w-4" />
              {busy ? 'Reading…' : 'Preview'}
            </Button>
            <a href={templateUrl} download className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
              <Download className="h-4 w-4" /> Download template
            </a>
            {sampleUrl && (
              <a href={sampleUrl} download className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline">
                <Download className="h-4 w-4" /> Download sample
              </a>
            )}
          </div>
        </div>
      )}

      {state.step === 'preview' && p && (
        <div className="space-y-3">
          {p.document && (
            <div className="space-y-1.5 rounded-md border border-border bg-muted/40 p-3">
              <Label htmlFor="imp-section">Section of the paper to import</Label>
              <Select id="imp-section" value={String(p.document.selected)} disabled={busy} onChange={(e) => preview(Number(e.target.value))}>
                {p.document.sections.map((s, i) => (
                  <option key={i} value={i}>{s.title} ({s.questions} questions)</option>
                ))}
              </Select>
              {p.document.sections.length > 1 && (
                <p className="text-xs text-muted-foreground">
                  This paper has {p.document.sections.length} sections. The one matching this round's job profile is picked first; import each section into its own round. Row = question number.
                </p>
              )}
            </div>
          )}
          <div className="flex flex-wrap gap-2" aria-label="Preview summary">
            <Badge variant="outline">{p.summary.total} rows</Badge>
            <Badge variant="default">{p.summary.valid} valid</Badge>
            <Badge variant="outline">{p.summary.errors} errors</Badge>
            <Badge variant="outline">{p.summary.duplicates} duplicates</Badge>
            {p.updates && <Badge variant="default">{p.updates.length} to update</Badge>}
          </div>
          {(p.linkedRows ?? []).length > 0 && (
            <p role="note" className="rounded-md border border-border bg-muted/50 p-3 text-sm">
              {(p.linkedRows ?? []).length} {(p.linkedRows ?? []).length === 1 ? 'row' : 'rows'} will be added as a new role for an existing candidate.
            </p>
          )}
          <Tabs defaultValue="valid">
            <TabsList>
              <TabsTrigger value="valid">Valid ({p.valid.length})</TabsTrigger>
              <TabsTrigger value="errors">Errors ({p.errors.length})</TabsTrigger>
              <TabsTrigger value="duplicates">Duplicates ({p.duplicates.length})</TabsTrigger>
              {p.updates && <TabsTrigger value="updates">Updates ({p.updates.length})</TabsTrigger>}
            </TabsList>
            <TabsContent value="valid">
              <div className="max-h-72 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>{cols.map((c) => <TableHead key={c.key}>{c.label}</TableHead>)}</TableRow>
                  </TableHeader>
                  <TableBody>
                    {p.valid.length === 0 && (
                      <TableRow><TableCell colSpan={cols.length} className="text-muted-foreground">No valid rows.</TableCell></TableRow>
                    )}
                    {p.valid.map((r, i) => (
                      <TableRow key={i}>
                        {cols.map((c) => (
                          <TableCell key={c.key} className="max-w-xs truncate">{c.format ? c.format(r) : String(r[c.key] ?? '')}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
            <TabsContent value="errors">
              <div className="max-h-72 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Row</TableHead><TableHead>Field</TableHead><TableHead>Message</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {p.errors.length === 0 && (
                      <TableRow><TableCell colSpan={3} className="text-muted-foreground">No errors.</TableCell></TableRow>
                    )}
                    {p.errors.map((e, i) => (
                      <TableRow key={i}><TableCell>{e.row}</TableCell><TableCell>{e.field}</TableCell><TableCell>{e.message}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
            <TabsContent value="duplicates">
              <div className="max-h-72 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow><TableHead>Row</TableHead><TableHead>Reason</TableHead></TableRow>
                  </TableHeader>
                  <TableBody>
                    {p.duplicates.length === 0 && (
                      <TableRow><TableCell colSpan={2} className="text-muted-foreground">No duplicates.</TableCell></TableRow>
                    )}
                    {p.duplicates.map((d, i) => (
                      <TableRow key={i}><TableCell>{d.row}</TableCell><TableCell>{DUP_TEXT[d.reason]}</TableCell></TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
            {p.updates && (
              <TabsContent value="updates">
                <div className="max-h-72 overflow-auto rounded-lg border border-border">
                  <Table>
                    <TableHeader>
                      <TableRow>{cols.map((c) => <TableHead key={c.key}>{c.label}</TableHead>)}</TableRow>
                    </TableHeader>
                    <TableBody>
                      {p.updates.length === 0 && (
                        <TableRow><TableCell colSpan={cols.length} className="text-muted-foreground">No existing candidates to update.</TableCell></TableRow>
                      )}
                      {p.updates.map((r, i) => (
                        <TableRow key={i}>
                          {cols.map((c) => (
                            <TableCell key={c.key} className="max-w-xs truncate">{c.format ? c.format(r) : String(r[c.key] ?? '')}</TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </TabsContent>
            )}
          </Tabs>
          {state.canForce && (
            <p role="alert" className="rounded-md border border-border bg-muted/50 p-3 text-sm">
              {state.conflictMessage ?? 'This file was already imported.'} You can import it anyway.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" onClick={() => dispatch({ type: 'BACK' })} disabled={busy}>Back</Button>
            {state.canForce ? (
              <Button type="button" onClick={() => confirm(true)} disabled={busy || actionable === 0}>
                {busy ? 'Importing…' : 'Import anyway'}
              </Button>
            ) : (
              <Button type="button" onClick={() => confirm(false)} disabled={busy || actionable === 0}>
                {busy ? 'Importing…' : updates > 0 ? `Import ${p.summary.valid}, update ${updates}` : `Import ${p.summary.valid} ${noun}`}
              </Button>
            )}
          </div>
        </div>
      )}

      {state.step === 'done' && state.result && (
        <div className="space-y-3" role="status">
          <p className="text-sm">
            Imported <strong>{state.result.imported}</strong> {noun};{' '}
            {state.result.updated !== undefined && <>updated <strong>{state.result.updated}</strong> existing;{' '}</>}
            skipped <strong>{state.result.skipped}</strong> (errors or duplicates).
          </p>
          <Button type="button" variant="outline" onClick={restart}>Import another file</Button>
        </div>
      )}

      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
