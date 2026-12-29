// src/pages/admin/Roles.tsx
// Why: Super Admin (and, for their own department, the HOD) sets up hiring (spec 2026-11-10): job profiles (Placement or
// Internship) -> rounds (duration, score weights, question lock; the question
// bank is shared by every college) -> drives (one college + batch: window, open
// switch, instructions). A deactivated job profile or drive keeps its
// candidates and results; it only drops out of the active lists.
// Each job profile is a collapsed one-line summary (rounds, drives, open now,
// candidates) until opened, so the page reads as a list; which ones are open is
// remembered per viewer in localStorage (a convenience only).
// An HOD sees only their department's job profiles and edits profiles and rounds; colleges,
// drives and activation stay with HR, so the drives are listed read-only with a leaderboard link.

import { useEffect, useState } from 'react';
import type React from 'react';
import { Link } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, Lock, Upload } from 'lucide-react';
import { AdminRole, PROJECT_KIND_LABELS, ROUND_TYPE_LABELS, ATS_PASS_SCORE_DEFAULT, collegeCodeOf, collegeNameOf, examAvailability, JOB_DESCRIPTION_MAX, JOB_DESCRIPTION_MIN, JOB_PROFILE_TYPES, JOB_PROFILE_TYPE_LABELS, type DriveDto, type ExamAvailability, type JobProfileType, type RoundDto, type RoundType } from '@exam/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DriveFormDialog } from '@/components/admin/DriveFormDialog';
import { CopyQuestionsDialog } from '@/components/admin/CopyQuestionsDialog';
import { useJdFromFile, useRoles, useSaveRole, type JobRole } from '@/api/admin/roles';
import { useAtsSetting } from '@/api/admin/featureControl';
import { useDepartments } from '@/api/admin/departments';
import { useAdminAuth } from '@/stores/adminAuth';
import { useAddRound, useSaveDrive, useUpdateRound } from '@/api/admin/drives';
import { WEIGHT_KEYS, parseWeights, weightsError, weightsSum } from '@/lib/aiEvaluation';
import { jobProfileLabel } from '@/lib/drivePicker';
import { formatIst } from '@/lib/istTime';

const AVAIL: Record<ExamAvailability, string> = {
  OPEN: 'Open now',
  NOT_OPEN: 'Closed',
  BEFORE_WINDOW: 'Opens later',
  AFTER_WINDOW: 'Window ended',
};

// ---- job profile: add / rename / type ----------------------------------------------

/** The job description is compulsory only while ATS screening is on (it is what resumes are scored against). */
const roleSchema = (jdRequired: boolean) => z.object({
  name: z.string().trim().min(1, 'Enter a job profile name').max(120, 'At most 120 characters'),
  description: z
    .string()
    .trim()
    .min(jdRequired ? JOB_DESCRIPTION_MIN : 0, `Enter the job description (at least ${JOB_DESCRIPTION_MIN} characters), or upload it as PDF/DOCX`)
    .max(JOB_DESCRIPTION_MAX, `At most ${JOB_DESCRIPTION_MAX} characters`),
  atsPassScore: z.coerce.number({ invalid_type_error: 'Enter a score from 0 to 100' }).int('Whole numbers only').min(0, 'At least 0').max(100, 'At most 100'),
  type: z.enum(JOB_PROFILE_TYPES),
  // '' = no department (legacy job profile); only the Super Admin sees the field.
  departmentId: z.string(),
});
type RoleValues = z.infer<ReturnType<typeof roleSchema>>;

function RoleDialog({ role, canPickDepartment, onClose }: { role: JobRole | 'new' | null; canPickDepartment: boolean; onClose: () => void }) {
  const save = useSaveRole();
  const jdFile = useJdFromFile();
  const departments = useDepartments(canPickDepartment);
  // Until it loads, assume ATS is on; the server decides on save anyway.
  const atsOn = useAtsSetting().data?.enabled ?? true;
  const existing = role !== null && role !== 'new' ? role : null;
  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm<RoleValues>({
    resolver: zodResolver(roleSchema(atsOn)),
    values: { name: existing?.name ?? '', description: existing?.description ?? '', atsPassScore: existing?.atsPassScore ?? ATS_PASS_SCORE_DEFAULT, type: existing?.type ?? 'PLACEMENT', departmentId: existing?.department?.id ?? '' },
  });
  const jdLength = watch('description')?.trim().length ?? 0;
  const close = () => {
    reset();
    save.reset();
    jdFile.reset();
    onClose();
  };
  const onJdFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    // The file's text replaces the field verbatim; it can still be edited before saving.
    jdFile.mutate(file, { onSuccess: (r) => setValue('description', r.text, { shouldValidate: true, shouldDirty: true }) });
  };
  return (
    <Dialog open={role !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{existing ? `Edit ${existing.name}` : 'Add job profile'}</DialogTitle>
          <DialogDescription>
            {existing ? 'Rounds, drives, questions and results stay with the job profile.' : 'Round 1 is created with it. Add a drive per college to run it.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          noValidate
          onSubmit={handleSubmit((v) => {
            // An HOD never sends a department: the server puts the profile in theirs.
            const before = existing?.department?.id ?? '';
            if (existing) {
              save.mutate(
                { id: existing.id, name: v.name, description: v.description, atsPassScore: v.atsPassScore, type: v.type, ...(canPickDepartment && v.departmentId !== before ? { departmentId: v.departmentId || null } : {}) },
                { onSuccess: close },
              );
            } else {
              save.mutate({ name: v.name, description: v.description, atsPassScore: v.atsPassScore, type: v.type, ...(canPickDepartment && v.departmentId ? { departmentId: v.departmentId } : {}) }, { onSuccess: close });
            }
          })}
        >
          <div className="space-y-3 px-6 pb-4">
            <div className="space-y-1.5">
              <Label htmlFor="role-name">Job profile name (job title)</Label>
              <Input id="role-name" autoComplete="off" error={errors.name?.message} {...register('name')} />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="role-jd">Job description {atsOn ? <span className="text-destructive">*</span> : '(optional)'}</Label>
                <label className="inline-flex cursor-pointer items-center gap-1 text-xs font-medium text-primary hover:underline">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  {jdFile.isPending ? 'Reading…' : 'Upload PDF / DOCX'}
                  <input type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="sr-only" disabled={jdFile.isPending} onChange={onJdFile} />
                </label>
              </div>
              <Textarea
                id="role-jd"
                rows={8}
                className="max-h-72 font-mono text-xs"
                placeholder={'Paste the JD, or upload it.\n\nRequirements:\n- Node.js, SQL\nGood to have:\n- AWS'}
                error={errors.description?.message}
                {...register('description')}
              />
              {jdFile.isError && <p role="alert" className="text-xs text-destructive">{jdFile.error.message}</p>}
              {jdFile.isSuccess && <p className="text-xs text-muted-foreground">Text taken from {jdFile.data.fileName}. Review it before saving.</p>}
              <p className="text-xs text-muted-foreground">
                {atsOn ? 'Required' : 'Optional while ATS screening is off'} ({jdLength}/{JOB_DESCRIPTION_MAX}). {atsOn
                  ? 'Resumes are ATS-scored against its keywords (whole words, plus common synonyms); list skills under headings like "Requirements:" and "Good to have:".'
                  : 'If ATS is switched on later, a job profile without one can’t be scored: every readable resume passes.'}
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role-ats">ATS cut-off score (0–100)</Label>
              <Input id="role-ats" type="number" min={0} max={100} step={1} className="w-32" error={errors.atsPassScore?.message} {...register('atsPassScore')} />
              <p className="text-xs text-muted-foreground">Resumes scoring below this are marked <strong>Reject</strong>; at or above, <strong>Shortlist</strong>.{!atsOn && ' Not used while ATS screening is off.'}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="role-type">Type</Label>
              <Select id="role-type" {...register('type')}>
                {JOB_PROFILE_TYPES.map((t) => (
                  <option key={t} value={t}>{JOB_PROFILE_TYPE_LABELS[t]}</option>
                ))}
              </Select>
              <p className="text-xs text-muted-foreground">Placement and internship are ranked separately. The same name can exist once for each.</p>
            </div>
            {canPickDepartment && (
              <div className="space-y-1.5">
                <Label htmlFor="role-dept">Department (optional)</Label>
                <Select id="role-dept" {...register('departmentId')}>
                  <option value="">No department</option>
                  {(departments.data ?? []).filter((d) => d.active || d.id === existing?.department?.id).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </Select>
                <p className="text-xs text-muted-foreground">With a department, only its HOD qualifies the candidates. Without one, HR does.</p>
              </div>
            )}
            {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : existing ? 'Save' : 'Add job profile'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- round settings -------------------------------------------------------------------

const roundSchema = z
  .object({
    name: z.string().trim().max(60, 'At most 60 characters'),
    type: z.enum(['TEST', 'PROJECT', 'INTERVIEW']),
    projectKind: z.enum(['CODE', 'DOCUMENT']),
    durationMinutes: z.number({ invalid_type_error: 'Enter minutes' }).int('Whole minutes').min(10, 'At least 10').max(240, 'At most 240'),
    mcqNegativeMarks: z
      .number({ invalid_type_error: 'Enter 0 for no negative marking' })
      .min(0, 'At least 0')
      .max(50, 'At most 50')
      .refine((n) => Number.isInteger(n * 4), 'Use steps of 0.25'),
    weights: z.object({ exam: z.number(), x: z.number(), xii: z.number(), cpi: z.number() }),
  })
  .refine((v) => !weightsError(v.weights), { path: ['weights'], message: 'Fix the composite weights' });
type RoundValues = z.infer<typeof roundSchema>;

function RoundDialog({ round, label, onClose }: { round: RoundDto | null; label: string; onClose: () => void }) {
  const save = useUpdateRound();
  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<RoundValues>({
    resolver: zodResolver(roundSchema),
    values: round ? { name: round.name ?? '', type: round.type, projectKind: round.projectKind, durationMinutes: round.durationMinutes, mcqNegativeMarks: round.mcqNegativeMarks, weights: { ...round.weights } } : undefined,
  });
  const weights = watch('weights');
  const roundType = watch('type');
  // A project or interview round has no questions, timer, marks or composite score: those settings are hidden and kept as stored.
  const isProject = roundType === 'PROJECT';
  const hasExam = roundType === 'TEST';
  const wError = weights && hasExam ? weightsError(weights) : null;
  const close = () => {
    reset();
    save.reset();
    onClose();
  };
  return (
    <Dialog open={round !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Round settings: {label}</DialogTitle>
          <DialogDescription>The same for every college's drive of this round. Window and open switch are set per drive.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          noValidate
          onSubmit={handleSubmit((v) => {
            if (!round) return;
            save.mutate(
              {
                id: round.id,
                name: v.name.trim() || null,
                ...(v.type !== round.type ? { type: v.type } : {}),
                ...(v.type === 'PROJECT' && v.projectKind !== round.projectKind ? { projectKind: v.projectKind } : {}),
                // The API always wants a duration; the stored one (or 60) goes when the round has no timer.
                durationMinutes: v.type === 'TEST' ? v.durationMinutes : round.durationMinutes || 60,
                // Locked with the questions once candidates have started: never sent then.
                ...(round.questionsLocked || v.type !== 'TEST' ? {} : { mcqNegativeMarks: v.mcqNegativeMarks }),
                ...(v.type === 'TEST' ? { weights: parseWeights(v.weights) } : {}),
              },
              { onSuccess: close },
            );
          })}
        >
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rd-name">Label (optional)</Label>
                <Input id="rd-name" placeholder="Aptitude" error={errors.name?.message} {...register('name')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="rd-type">Type</Label>
                <Select id="rd-type" aria-describedby="rd-type-note" {...register('type')}>
                  <option value="TEST">Test (timed exam)</option>
                  <option value="PROJECT">Project (upload by deadline)</option>
                  <option value="INTERVIEW">{ROUND_TYPE_LABELS.INTERVIEW}</option>
                </Select>
              </div>
            </div>
            {isProject && (
              <div className="space-y-1.5">
                <Label htmlFor="rd-kind">Candidates submit</Label>
                <Select id="rd-kind" className="sm:max-w-sm" {...register('projectKind')}>
                  <option value="CODE">{PROJECT_KIND_LABELS.CODE}</option>
                  <option value="DOCUMENT">{PROJECT_KIND_LABELS.DOCUMENT}</option>
                </Select>
              </div>
            )}
            <p id="rd-type-note" className="text-xs text-muted-foreground">
              {isProject
                ? watch('projectKind') === 'DOCUMENT'
                  ? 'Candidates upload one file (PDF, Word, PowerPoint or Excel, up to 25 MB) until the drive deadline. No GitHub link, questions, timer or marks. This can’t change once a candidate has submitted.'
                  : 'Candidates upload their project folder and/or a GitHub link until the drive deadline. No questions, timer or marks. This can’t change once a candidate has submitted.'
                : roundType === 'INTERVIEW'
                  ? 'Candidates meet the panel in person. No online exam, questions or marks. HR emails the details; the HOD records Selected or Rejected on the leaderboard.'
                  : 'The type can’t change once a candidate has started this round.'}
            </p>
            {hasExam && (
            <>
            <div className="space-y-1.5">
              <Label htmlFor="rd-duration">Duration (minutes)</Label>
              <Input id="rd-duration" type="number" min={10} max={240} className="max-w-[10rem]" error={errors.durationMinutes?.message} {...register('durationMinutes', { valueAsNumber: true })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rd-negative">Negative marking per wrong MCQ answer</Label>
              <Input
                id="rd-negative"
                type="number"
                min={0}
                max={50}
                step={0.25}
                className="max-w-[10rem]"
                disabled={round?.questionsLocked}
                aria-describedby="rd-negative-note"
                error={errors.mcqNegativeMarks?.message}
                {...register('mcqNegativeMarks', { valueAsNumber: true })}
              />
              <p id="rd-negative-note" className="text-xs text-muted-foreground">
                {round?.questionsLocked
                  ? 'Locked because candidates have started this round. Unlock the questions to change it.'
                  : 'Marks taken off for each wrong MCQ answer. 0 = no negative marking; unanswered questions never lose marks. It can’t be more than the smallest MCQ’s marks.'}
              </p>
            </div>
            <fieldset className="space-y-2 rounded-lg border border-border p-3">
              <legend className="px-1 text-sm font-medium">Composite score weights (%)</legend>
              <p className="text-xs text-muted-foreground">
                How the leaderboard Composite mixes exam %, Class X %, Class XII % and CPI. Must add up to 100. A missing X, XII or CPI is skipped and its weight shared among the rest.
              </p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {WEIGHT_KEYS.map((k) => (
                  <div key={k} className="space-y-1.5">
                    <Label htmlFor={`rd-w-${k}`}>{k === 'exam' ? 'Exam' : k === 'cpi' ? 'CPI' : k.toUpperCase()}</Label>
                    <Input id={`rd-w-${k}`} type="number" min={0} max={100} step={1} aria-describedby="rd-w-sum" {...register(`weights.${k}`, { valueAsNumber: true })} />
                  </div>
                ))}
              </div>
              <p id="rd-w-sum" aria-live="polite" className={wError ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'}>
                {weights ? `Total ${weightsSum(weights)} / 100` : ''}{wError ? `. ${wError}` : ''}
              </p>
            </fieldset>
            </>
            )}
            {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={save.isPending || Boolean(wError)}>{save.isPending ? 'Saving…' : 'Save round'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---- one round: settings line + its drives --------------------------------------------

interface RoundActions {
  editRound: (round: RoundDto, label: string) => void;
  copyInto: (round: RoundDto, label: string) => void;
  addDrive: (round: RoundDto, label: string) => void;
  editDrive: (drive: DriveDto, round: RoundDto, label: string) => void;
}

function RoundSection({ role, round, actions, readOnlyDrives, canAddOffCampus }: { role: JobRole; round: RoundDto; actions: RoundActions; readOnlyDrives: boolean; canAddOffCampus: boolean }) {
  const toggle = useSaveDrive();
  const label = `${jobProfileLabel(role)} · Round ${round.roundNumber}`;
  const drives = round.drives ?? [];
  const now = new Date();
  return (
    <section className="space-y-2 rounded-lg border border-border p-3" aria-label={label}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="font-medium">Round {round.roundNumber}{round.name ? ` · ${round.name}` : ''}</span>
          {round.type === 'PROJECT' ? (
            <Badge variant="outline">{round.projectKind === 'DOCUMENT' ? 'Project round · document' : 'Project round · code'}</Badge>
          ) : round.type === 'INTERVIEW' ? (
            <Badge variant="outline">{ROUND_TYPE_LABELS.INTERVIEW}</Badge>
          ) : (
            <span className="text-muted-foreground">
              {round.durationMinutes} min · {round.counts.questions} questions{round.mcqNegativeMarks > 0 ? ` · −${round.mcqNegativeMarks} per wrong MCQ` : ''}
            </span>
          )}
          {round.questionsLocked && (
            <Badge variant="outline" className="gap-1"><Lock className="h-3 w-3" aria-hidden /> Questions locked</Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => actions.editRound(round, label)}>Round settings</Button>
          {round.type === 'TEST' && (
            <Button size="sm" variant="outline" disabled={round.questionsLocked} onClick={() => actions.copyInto(round, label)}>Copy questions…</Button>
          )}
          {(!readOnlyDrives || canAddOffCampus) && <Button size="sm" onClick={() => actions.addDrive(round, label)}>{readOnlyDrives ? 'Add off-campus drive' : 'Add drive'}</Button>}
        </div>
      </div>
      {drives.length === 0 ? (
        <p className="text-sm text-muted-foreground">{readOnlyDrives ? (canAddOffCampus ? 'No drives yet. HR adds college drives; add an off-campus drive for LinkedIn and internal-reference candidates.' : 'No drives yet. HR adds them per college.') : 'No drives yet. Add one per college (and batch) that takes this round.'}</p>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>College</TableHead>
                <TableHead>Batch</TableHead>
                <TableHead>{round.type === 'PROJECT' ? 'Submission window (IST)' : round.type === 'INTERVIEW' ? 'Dates (IST)' : 'Window (IST)'}</TableHead>
                <TableHead>Availability</TableHead>
                <TableHead>Candidates</TableHead>
                <TableHead className="w-64"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {drives.map((d) => {
                const avail = examAvailability(d, now);
                return (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium" title={collegeNameOf(d.college)}>
                      {collegeCodeOf(d.college)} {!d.active && <Badge variant="outline">Inactive</Badge>}
                    </TableCell>
                    <TableCell>{d.batch}</TableCell>
                    <TableCell className="text-muted-foreground">
                      {d.windowStart || d.windowEnd ? `${formatIst(d.windowStart)} to ${formatIst(d.windowEnd)}` : 'No window'}
                    </TableCell>
                    <TableCell><Badge variant={avail === 'OPEN' ? 'default' : 'outline'}>{AVAIL[avail]}</Badge></TableCell>
                    <TableCell>{d.counts.candidates} ({d.counts.started} started)</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link to={`/admin/leaderboard?driveId=${encodeURIComponent(d.id)}`}>Leaderboard</Link>
                        </Button>
                        {!readOnlyDrives && (
                          <>
                            <Button size="sm" variant="outline" onClick={() => actions.editDrive(d, round, label)}>Edit</Button>
                            <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: d.id, active: !d.active })}>
                              {d.active ? 'Deactivate' : 'Activate'}
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
      {toggle.isError && <p role="alert" className="text-sm text-destructive">{toggle.error.message}</p>}
    </section>
  );
}

// ---- page ---------------------------------------------------------------------------------

const EXPANDED_KEY = 'exam.jobProfiles.expanded';

function loadExpanded(): Set<string> {
  try {
    const raw = window.localStorage.getItem(EXPANDED_KEY);
    const ids: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** One-line facts for a collapsed job profile. */
function roleSummary(role: JobRole, now: Date) {
  const drives = role.rounds.flatMap((r) => r.drives ?? []);
  return {
    rounds: role.rounds.length,
    drives: drives.length,
    openNow: drives.filter((d) => d.active && examAvailability(d, now) === 'OPEN').length,
  };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

type DriveDialogState = { roundId: string; roundType: RoundType; label: string; drive: DriveDto | null } | null;

export default function Roles() {
  const isHod = useAdminAuth((s) => s.admin?.role) === AdminRole.HOD;
  // A Super Admin decides which HODs may add (off-campus) drives.
  const hodCanAddDrives = useAdminAuth((s) => s.admin?.canAddDrives === true);
  const { data, isPending, error } = useRoles();
  const atsOn = useAtsSetting().data?.enabled ?? true;
  const toggle = useSaveRole();
  const addRound = useAddRound();
  const [naming, setNaming] = useState<JobRole | 'new' | null>(null);
  const [toggling, setToggling] = useState<JobRole | null>(null);
  const [round, setRound] = useState<{ round: RoundDto; label: string } | null>(null);
  const [copyTarget, setCopyTarget] = useState<{ roundId: string; label: string } | null>(null);
  const [driveDialog, setDriveDialog] = useState<DriveDialogState>(null);
  const [typeFilter, setTypeFilter] = useState<JobProfileType | ''>('');
  // Collapsed by default; ids of the job profiles the viewer opened.
  const [expanded, setExpanded] = useState<Set<string>>(loadExpanded);
  useEffect(() => {
    try {
      window.localStorage.setItem(EXPANDED_KEY, JSON.stringify([...expanded]));
    } catch {
      /* storage unavailable: still works, just not remembered */
    }
  }, [expanded]);
  const setOpen = (id: string, open: boolean) =>
    setExpanded((cur) => {
      const next = new Set(cur);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });

  const actions: RoundActions = {
    editRound: (r, label) => setRound({ round: r, label }),
    copyInto: (r, label) => setCopyTarget({ roundId: r.id, label }),
    addDrive: (r, label) => setDriveDialog({ roundId: r.id, roundType: r.type, label, drive: null }),
    editDrive: (d, r, label) => setDriveDialog({ roundId: r.id, roundType: r.type, label, drive: d }),
  };
  const closeToggle = () => {
    toggle.reset();
    setToggling(null);
  };
  const roles = (data ?? []).filter((r) => !typeFilter || r.type === typeFilter);
  const allOpen = roles.length > 0 && roles.every((r) => expanded.has(r.id));
  const now = new Date();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{isHod ? 'Job profiles' : 'Job profiles & drives'}</h1>
          <p className="text-sm text-muted-foreground">
            {isHod ? 'Set up your department\'s job profiles and rounds. HR runs the drives; open a drive\'s leaderboard to qualify candidates.' : 'Questions and duration are set per round; each college\'s date and window per drive.'}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-40">
            <Label htmlFor="jp-type" className="sr-only">Type</Label>
            <Select id="jp-type" value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as JobProfileType | '')}>
              <option value="">All types</option>
              {JOB_PROFILE_TYPES.map((t) => <option key={t} value={t}>{JOB_PROFILE_TYPE_LABELS[t]}</option>)}
            </Select>
          </div>
          {roles.length > 0 && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setExpanded(allOpen ? new Set() : new Set(roles.map((r) => r.id)))}
            >
              {allOpen ? <ChevronsDownUp className="mr-1 h-4 w-4" aria-hidden /> : <ChevronsUpDown className="mr-1 h-4 w-4" aria-hidden />}
              {allOpen ? 'Collapse all' : 'Expand all'}
            </Button>
          )}
          <Button size="sm" onClick={() => setNaming('new')}>Add job profile</Button>
        </div>
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
      {isPending && <p className="text-sm text-muted-foreground">Loading…</p>}
      {data && roles.length === 0 && <p className="text-sm text-muted-foreground">No job profiles yet.</p>}

      {roles.map((r) => {
        const open = expanded.has(r.id);
        const sum = roleSummary(r, now);
        const bodyId = `jp-body-${r.id}`;
        return (
          <article key={r.id} className={`rounded-lg border border-border bg-card ${r.active ? '' : 'opacity-75'}`} aria-label={jobProfileLabel(r)}>
            <div className="flex flex-wrap items-center justify-between gap-2 p-3">
              {/* The whole summary is the toggle; the action buttons sit outside it. */}
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-expanded={open}
                aria-controls={bodyId}
                onClick={() => setOpen(r.id, !open)}
              >
                {open ? <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />}
                <h2 className="truncate text-base font-semibold">{r.name}</h2>
                <Badge variant={r.type === 'INTERNSHIP' ? 'secondary' : 'outline'}>{JOB_PROFILE_TYPE_LABELS[r.type]}</Badge>
                {r.department ? <Badge variant="secondary">{r.department.name}</Badge> : !isHod && <Badge variant="outline" title="HR qualifies its candidates">No department</Badge>}
                {!r.active && <Badge variant="outline">Inactive</Badge>}
                {atsOn && !r.description.trim() && <Badge variant="destructive" title="Add a job description: it is required, and ATS resume scoring needs it">JD missing</Badge>}
                {sum.openNow > 0 && (
                  <Badge className="border-transparent bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">{sum.openNow} open now</Badge>
                )}
                <span className="hidden text-sm text-muted-foreground sm:inline">
                  {plural(sum.rounds, 'round')} · {plural(sum.drives, 'drive')} · {plural(r.counts.candidates, 'candidate')}
                </span>
              </button>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => setNaming(r)}>Edit</Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={addRound.isPending}
                  onClick={() => addRound.mutate({ jobRoleId: r.id }, { onSuccess: () => setOpen(r.id, true) })}
                >
                  Add round {r.rounds.length + 1}
                </Button>
                {isHod ? null : r.active ? (
                  <Button size="sm" variant="outline" onClick={() => setToggling(r)}>Deactivate</Button>
                ) : (
                  <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: r.id, active: true })}>Activate</Button>
                )}
              </div>
            </div>
            {open && (
              <div id={bodyId} className="space-y-3 border-t border-border p-3">
                {r.rounds.length === 0 && <p className="text-sm text-muted-foreground">No rounds yet. Use "Add round 1" to set the exam duration and questions.</p>}
                {[...r.rounds].sort((a, b) => a.roundNumber - b.roundNumber).map((round) => (
                  <RoundSection key={round.id} role={r} round={round} actions={actions} readOnlyDrives={isHod} canAddOffCampus={hodCanAddDrives} />
                ))}
              </div>
            )}
          </article>
        );
      })}
      {(addRound.isError || (toggle.isError && toggling === null)) && (
        <p className="text-sm text-destructive" role="alert">{(addRound.error ?? toggle.error)?.message}</p>
      )}

      <RoleDialog role={naming} canPickDepartment={!isHod} onClose={() => setNaming(null)} />
      <RoundDialog round={round?.round ?? null} label={round?.label ?? ''} onClose={() => setRound(null)} />
      <CopyQuestionsDialog target={copyTarget} onClose={() => setCopyTarget(null)} />
      {(!isHod || hodCanAddDrives) && <DriveFormDialog
        open={driveDialog !== null}
        offCampusOnly={isHod}
        roundId={driveDialog?.roundId ?? ''}
        roundLabel={driveDialog?.label ?? ''}
        roundType={driveDialog?.roundType ?? 'TEST'}
        drive={driveDialog?.drive ?? null}
        onClose={() => setDriveDialog(null)}
      />}
      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(o) => !o && closeToggle()}
        title={`Deactivate ${toggling?.name ?? 'job profile'}?`}
        description={
          <>
            It drops out of the active list. Its rounds, drives, candidates and results are kept, and you can activate it again.
            Close its drives if candidates must not start.
            {toggle.isError && <span className="mt-2 block text-destructive" role="alert">{toggle.error.message}</span>}
          </>
        }
        confirmLabel="Deactivate"
        isPending={toggle.isPending}
        onConfirm={() => toggling && toggle.mutate({ id: toggling.id, active: false }, { onSuccess: closeToggle })}
      />
    </div>
  );
}
