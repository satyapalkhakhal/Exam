// src/pages/admin/CandidateDetail.tsx
// Why: Super Admin's (and an HOD's, own department only) per-candidate view (design §6.2, §7.2a): editable profile, login and
// start locations, activity, integrity/location flags, status and result history, plus the
// eligibility, location-exempt and reset-attempt actions. Location is approximate and
// spoofable, so the disclaimer is always shown next to it.

import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Eye } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Pagination } from '@/components/ui/pagination';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { SendEmailDialog } from '@/components/admin/SendEmailDialog';
import { AddToDriveDialog } from '@/components/admin/AddToDriveDialog';
import { CameraSnapshots } from '@/components/admin/CameraSnapshots';
import { PausedExamBanner } from '@/components/admin/PausedExamDecision';
import { ResultBadge } from '@/components/admin/ResultBadge';
import { EmailDispatchTable } from '@/components/admin/EmailDispatchTable';
import { CandidateRounds } from '@/components/admin/CandidateRounds';
import { CandidateFiles } from '@/components/admin/CandidateFiles';
import { AtsReport } from '@/components/admin/AtsReport';
import { useRoles } from '@/api/admin/roles';
import { allDrives } from '@/lib/drivePicker';
import {
  useCandidate,
  useEditCandidate,
  useRevealContact,
  useResetAttempt,
  useSetEligibility,
  useSetLocationExempt,
  type CandidateDetailProfile,
  type CandidateEdit,
  type IntegrityCounts,
} from '@/api/admin/candidates';
import { formatIst } from '@/lib/istTime';
import { templateForResult } from '@/lib/emailTemplates';
import { historyChangeText } from '@/lib/historyChange';
import { contactPatch } from '@/lib/contactPatch';
import { statusText } from './Candidates';
import { AdminRole, CANDIDATE_SOURCES, CANDIDATE_SOURCE_DETAIL_LABELS, CANDIDATE_SOURCE_LABELS, roundProgressText } from '@exam/shared';
import { useHasFeature } from '@/lib/useHasFeature';
import { useAdminAuth } from '@/stores/adminAuth';

/** Activity metadata is arbitrary JSON; never hand an object to React as a child. */
function DetailCell({ value }: { value: unknown }) {
  if (value === null || value === undefined || value === '') return <>-</>;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return <>{String(value)}</>;
  if (typeof value === 'object' && !Array.isArray(value)) {
    return (
      <dl className="space-y-0.5 text-xs">
        {Object.entries(value as Record<string, unknown>).map(([k, v]) => (
          <div key={k} className="flex gap-1"><dt className="text-muted-foreground">{k}:</dt><dd className="break-all">{typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}</dd></div>
        ))}
      </dl>
    );
  }
  return <pre className="whitespace-pre-wrap text-xs">{JSON.stringify(value)}</pre>;
}

const INTEGRITY_LABELS: [keyof IntegrityCounts, string][] = [
  ['pasteAttempts', 'Paste / copy / cut / drop attempts'],
  ['bulkInsert', 'Suspicious bulk inserts'],
  ['tabHidden', 'Tab switches'],
  ['blur', 'Window blur (informational)'],
  ['ipChanges', 'IP changes during exam'],
];

const optNum = (min: number, max: number, label: string) =>
  z.string().trim().refine((v) => v === '' || (!Number.isNaN(Number(v)) && Number(v) >= min && Number(v) <= max), `${label} must be ${min} to ${max}`);

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'At least 2 characters').max(150),
  email: z.string().trim().email('Enter a valid email'),
  mobile: z.string().trim().refine((v) => v === '' || /^(\+?91|0)?[6-9]\d{9}$/.test(v.replace(/[\s-]/g, '')), 'Enter a 10-digit mobile'),
  rollNumber: z.string().trim(),
  xPercentage: optNum(0, 100, 'X %'),
  xiiPercentage: optNum(0, 100, 'XII %'),
  majorCpi: optNum(0, 10, 'CPI'),
  discipline: z.string().trim(),
  programme: z.string().trim(),
  source: z.enum(CANDIDATE_SOURCES),
  sourceDetail: z.string().trim().max(500),
  driveId: z.string().min(1),
});
type PValues = z.infer<typeof profileSchema>;
// While email and mobile are still masked they are read-only and never sent, so they are not validated.
const maskedProfileSchema = profileSchema.extend({ email: z.string(), mobile: z.string() });

const num = (v: string) => (v === '' ? null : Number(v));
const txt = (v: string) => (v === '' ? null : v);

function ProfileForm({ c }: { c: CandidateDetailProfile }) {
  const roles = useRoles();
  const edit = useEditCandidate(c.id);
  const reveal = useRevealContact(c.id);
  const revealed = reveal.data !== undefined;
  const [saved, setSaved] = useState(false);
  const { register, handleSubmit, setValue, watch, formState: { errors, isDirty } } = useForm<PValues>({
    resolver: zodResolver(revealed ? profileSchema : maskedProfileSchema),
    values: {
      fullName: c.fullName,
      email: c.email,
      mobile: c.mobile ?? '',
      rollNumber: c.rollNumber ?? '',
      xPercentage: c.xPercentage?.toString() ?? '',
      xiiPercentage: c.xiiPercentage?.toString() ?? '',
      majorCpi: c.majorCpi?.toString() ?? '',
      discipline: c.discipline ?? '',
      programme: c.programme ?? '',
      source: c.source,
      sourceDetail: c.sourceDetail ?? '',
      driveId: c.driveId,
    },
  });
  const sourceDetailLabel = CANDIDATE_SOURCE_DETAIL_LABELS[watch('source')];
  // Spec 2026-11-10: any drive while not started; once started only drives of the same round (same questions).
  const started = c.status !== 'NOT_STARTED';
  const drives = allDrives(roles.data ?? []);
  const currentRound = drives.find((d) => d.id === c.driveId)?.roundId;
  const driveChoices = drives.filter((d) => d.id === c.driveId || (d.active && (!started || d.roundId === currentRound)));
  const field = (id: keyof PValues, label: string, type = 'text') => (
    <div className="space-y-1.5">
      <Label htmlFor={`cd-${id}`}>{label}</Label>
      <Input id={`cd-${id}`} type={type} step={type === 'number' ? 'any' : undefined} error={errors[id]?.message} {...register(id)} />
    </div>
  );
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={handleSubmit((v) => {
        setSaved(false);
        const body: CandidateEdit = {
          fullName: v.fullName,
          ...contactPatch(revealed, v),
          rollNumber: txt(v.rollNumber),
          xPercentage: num(v.xPercentage),
          xiiPercentage: num(v.xiiPercentage),
          majorCpi: num(v.majorCpi),
          discipline: txt(v.discipline),
          programme: txt(v.programme),
          source: v.source,
          sourceDetail: v.source === 'CAMPUS' ? null : txt(v.sourceDetail),
          // Only sent when it changed: after the start the server allows only drives of the same round.
          ...(v.driveId !== c.driveId ? { driveId: v.driveId } : {}),
        };
        edit.mutate(body, {
          onSuccess: () => {
            setSaved(true);
            // The reloaded profile is masked again; editing email or mobile needs another Show.
            reveal.reset();
          },
        });
      })}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {field('fullName', 'Name')}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="cd-email">Email</Label>
            {!revealed && (
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0"
                disabled={reveal.isPending}
                onClick={() =>
                  reveal.mutate(undefined, {
                    onSuccess: (full) => {
                      setValue('email', full.email);
                      setValue('mobile', full.mobile ?? '');
                    },
                  })
                }
              >
                <Eye className="mr-1 h-3.5 w-3.5" />
                {reveal.isPending ? 'Loading…' : 'Show email & mobile'}
              </Button>
            )}
          </div>
          <Input id="cd-email" type={revealed ? 'email' : 'text'} readOnly={!revealed} error={errors.email?.message} {...register('email')} />
          {reveal.error && <p role="alert" className="text-xs text-destructive">{reveal.error.message}</p>}
          {!revealed && <p className="text-xs text-muted-foreground">Masked. Click Show to see or edit them; this is logged.</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cd-mobile">Mobile</Label>
          <Input id="cd-mobile" readOnly={!revealed} error={errors.mobile?.message} {...register('mobile')} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="cd-source">Source</Label>
          <Select id="cd-source" {...register('source')}>
            {CANDIDATE_SOURCES.map((v) => <option key={v} value={v}>{CANDIDATE_SOURCE_LABELS[v]}</option>)}
          </Select>
        </div>
        {sourceDetailLabel ? field('sourceDetail', sourceDetailLabel) : <div className="hidden sm:block" />}
        {field('rollNumber', 'Roll number')}
        {field('xPercentage', 'X percentage', 'number')}
        {field('xiiPercentage', 'XII percentage', 'number')}
        {field('majorCpi', 'Major CPI', 'number')}
        {field('discipline', 'Discipline')}
        {field('programme', 'Programme')}
        <div className="space-y-1.5">
          <Label htmlFor="cd-driveId">Drive</Label>
          <Select id="cd-driveId" {...register('driveId')}>
            {(driveChoices.length > 0 ? driveChoices : [{ id: c.driveId, displayName: c.driveDisplayName }]).map((d) => (
              <option key={d.id} value={d.id}>{d.displayName}</option>
            ))}
          </Select>
          {started && <p className="text-xs text-muted-foreground">Started: this entry can only move to another college's drive of the same round. For a different exam, use Add to another drive at the top.</p>}
        </div>
      </div>
      {Object.keys(c.extra).length > 0 && (
        <div className="space-y-1.5">
          <h3 className="text-sm font-medium">Other imported columns</h3>
          <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
            {Object.entries(c.extra).map(([k, v]) => (
              <div key={k} className="flex gap-2"><dt className="text-muted-foreground">{k}:</dt><dd>{String(v ?? '')}</dd></div>
            ))}
          </dl>
        </div>
      )}
      {edit.isError && <p role="alert" className="text-sm text-destructive">{edit.error.message}</p>}
      {saved && !edit.isError && <p role="status" className="text-sm text-muted-foreground">Saved.</p>}
      <Button type="submit" disabled={edit.isPending || !isDirty}>{edit.isPending ? 'Saving…' : 'Save changes'}</Button>
    </form>
  );
}

const reasonSchema = z.object({ reason: z.string().trim().min(10, 'Give a reason (at least 10 characters)') });

function ReasonDialog({ open, title, description, confirmLabel, error, pending, onClose, onSubmit }: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  error: string | undefined;
  pending: boolean;
  onClose: () => void;
  onSubmit: (reason: string) => void;
}) {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<{ reason: string }>({ resolver: zodResolver(reasonSchema), defaultValues: { reason: '' } });
  const close = () => {
    reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && !pending && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3 px-6 pb-2" noValidate onSubmit={handleSubmit((v) => onSubmit(v.reason))}>
          <div className="space-y-1.5">
            <Label htmlFor="rd-reason">Reason</Label>
            <Textarea id="rd-reason" rows={3} error={errors.reason?.message} {...register('reason')} />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter className="-mx-6">
            <Button type="button" variant="outline" onClick={close} disabled={pending}>Cancel</Button>
            <Button type="submit" disabled={pending}>{pending ? 'Saving…' : confirmLabel}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export const osmUrl = (lat: number, lon: number) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}`;

/** Opening another round of the same person starts afresh (tab, activity page, dialogs). */
export default function CandidateDetail() {
  const { id = '' } = useParams();
  return <CandidateProfile key={id} id={id} />;
}

function CandidateProfile({ id }: { id: string }) {
  const [activityPage, setActivityPage] = useState(1);
  const { data, isPending, error } = useCandidate(id, activityPage);
  const eligibility = useSetEligibility(id);
  const exempt = useSetLocationExempt(id);
  const reset = useResetAttempt(id);
  const [emailOpen, setEmailOpen] = useState(false);
  const [addToDriveOpen, setAddToDriveOpen] = useState(false);
  const [exemptOpen, setExemptOpen] = useState(false);
  const [resetStep, setResetStep] = useState<'closed' | 'reason' | 'confirm'>('closed');
  const [resetReason, setResetReason] = useState('');
  // Emails: Super Admin, and an HOD while Feature Control gives the role "Send emails".
  const isHod = useAdminAuth((s) => s.admin?.role) === AdminRole.HOD;
  const canEmail = useHasFeature('CANDIDATE_EMAILS');
  const canAdd = useHasFeature('CANDIDATE_IMPORT');
  const canReport = useHasFeature('ANALYTICS');
  const canProctor = useHasFeature('PROCTORING');

  if (isPending) return <p className="text-sm text-muted-foreground" role="status">Loading…</p>;
  if (error || !data) return <p className="text-sm text-destructive" role="alert">{error?.message ?? 'Candidate not found'}</p>;
  const { candidate: c, loginLogs, activity, flags, history, attempt } = data;
  const showSnapshots = canProctor && data.roundType !== 'PROJECT' && data.roundType !== 'INTERVIEW';
  const otherApplications = data.otherApplications ?? [];
  const isInterview = data.roundType === 'INTERVIEW';
  const integrity = flags?.integrity;
  const locationFlags = flags?.location ?? [];
  const flagTotal = (integrity ? integrity.pasteAttempts + integrity.bulkInsert + integrity.ipChanges : 0) + locationFlags.length;

  return (
    <div className="space-y-4">
      <Link to="/admin/candidates" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> Candidates
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">{c.fullName}</h1>
          <p className="text-sm text-muted-foreground">
            <span className="font-mono">{c.candidateCode}</span> · {c.driveDisplayName} · {CANDIDATE_SOURCE_LABELS[c.source]}{c.sourceDetail && <> ({c.sourceDetail})</>}{c.jobProfileType === 'INTERNSHIP' && <> <Badge variant="secondary">Internship</Badge></>} · <Badge variant="outline">{roundProgressText({ ...c, evaluated: false })}</Badge>
            {(c.result || attempt?.evaluated) && <> <ResultBadge result={c.result} evaluated={attempt?.evaluated} interview={isInterview} /></>}
            {attempt && <> · attempt {statusText(attempt.status)}</>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={c.eligible} disabled={eligibility.isPending} onCheckedChange={(v) => eligibility.mutate(v)} aria-label="Eligible to take the exam" />
            Eligible
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={c.locationExempt} disabled={exempt.isPending} onCheckedChange={() => setExemptOpen(true)} aria-label="Exempt from location" />
            Location exempt
          </label>
          {canEmail && <Button variant="outline" size="sm" onClick={() => setEmailOpen(true)}>Send email</Button>}
          {canAdd && <Button variant="outline" size="sm" onClick={() => setAddToDriveOpen(true)}>Add to another drive</Button>}
          {canReport && attempt && <Button asChild variant="outline" size="sm"><Link to={`/admin/analytics/candidates/${c.id}`}>Exam report</Link></Button>}
          {data.roundType !== 'PROJECT' && <Button variant="destructive" size="sm" onClick={() => setResetStep('reason')}>Reset attempt</Button>}
        </div>
      </div>
      <PausedExamBanner key={`paused-${c.id}`} candidateId={c.id} />
      <CandidateRounds rounds={data.rounds} openId={c.id} />
      {otherApplications.length > 0 && (
        <section aria-label="Other job profiles" className="rounded-lg border border-border bg-card p-3 text-sm">
          <h2 className="mb-1 font-medium">Also applied to</h2>
          <ul className="space-y-1">
            {otherApplications.map((o) => (
              <li key={o.id}>
                <Link to={`/admin/candidates/${o.id}`} className="text-primary hover:underline">
                  <span className="font-mono">{o.candidateCode}</span> · {o.driveDisplayName}
                </Link>{' '}
                <Badge variant="outline">{statusText(o.status)}</Badge> <ResultBadge result={o.result ?? null} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <CandidateFiles candidateId={c.id} roundType={data.roundType ?? 'TEST'} projectKind={data.projectKind ?? 'CODE'} resume={data.resume ?? null} project={data.project ?? null} />
      <AtsReport key={`ats-${c.id}`} candidateId={c.id} hasResume={Boolean(data.resume)} />
      {(eligibility.error || reset.error) && (
        <p role="alert" className="text-sm text-destructive">{(eligibility.error ?? reset.error)?.message}</p>
      )}

      <Tabs defaultValue="profile">
        <TabsList>
          <TabsTrigger value="profile">Profile</TabsTrigger>
          <TabsTrigger value="location">Login &amp; location</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
          <TabsTrigger value="flags">Flags ({flagTotal})</TabsTrigger>
          {showSnapshots && <TabsTrigger value="snapshots">Snapshots</TabsTrigger>}
          <TabsTrigger value="history">History</TabsTrigger>
          {canEmail && <TabsTrigger value="emails">Emails</TabsTrigger>}
        </TabsList>

        <TabsContent value="profile"><ProfileForm c={c} /></TabsContent>

        <TabsContent value="location" className="space-y-3">
          <p className="rounded-md border border-border bg-muted/50 p-3 text-sm">
            Location is approximate. A laptop's position usually comes from Wi-Fi or IP and can be off by 20 m to several km, and it can be faked. Treat it as a signal for review, not proof.
          </p>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When (IST)</TableHead><TableHead>Type</TableHead><TableHead>Permission</TableHead>
                  <TableHead>Location</TableHead><TableHead>Accuracy</TableHead><TableHead>IP</TableHead><TableHead>Device</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loginLogs.length === 0 && <TableRow><TableCell colSpan={7} className="text-muted-foreground">No logins yet.</TableCell></TableRow>}
                {loginLogs.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell>{formatIst(l.createdAt)}</TableCell>
                    <TableCell>{l.kind === 'START' ? 'Exam start' : 'Login'}</TableCell>
                    <TableCell>{statusText(l.permission)}</TableCell>
                    <TableCell>
                      {l.latitude !== null && l.longitude !== null ? (
                        <a href={osmUrl(l.latitude, l.longitude)} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                          Open map<span className="sr-only"> (OpenStreetMap, new tab)</span>
                        </a>
                      ) : '-'}
                    </TableCell>
                    <TableCell>{l.accuracyM !== null ? `${Math.round(l.accuracyM)} m` : '-'}</TableCell>
                    <TableCell className="font-mono text-xs">{l.ip ?? '-'}</TableCell>
                    <TableCell>{[l.browser, l.os, l.deviceType].filter(Boolean).join(' · ') || '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="activity" className="space-y-2">
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>When (IST)</TableHead><TableHead>Event</TableHead><TableHead>Detail</TableHead></TableRow></TableHeader>
              <TableBody>
                {activity.items.length === 0 && <TableRow><TableCell colSpan={3} className="text-muted-foreground">No activity yet.</TableCell></TableRow>}
                {activity.items.map((a) => (
                  <TableRow key={a.id}><TableCell>{formatIst(a.createdAt)}</TableCell><TableCell>{statusText(a.type)}</TableCell><TableCell><DetailCell value={a.detail} /></TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={activity.page} pageSize={activity.pageSize} total={activity.total} totalPages={Math.max(1, Math.ceil(activity.total / activity.pageSize))} onPageChange={setActivityPage} />
        </TabsContent>

        <TabsContent value="flags">
          <p className="mb-2 text-sm text-muted-foreground">Flags are for HR review; they never disqualify a candidate automatically.</p>
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>Flag</TableHead><TableHead>Count / detail</TableHead></TableRow></TableHeader>
              <TableBody>
                {INTEGRITY_LABELS.map(([k, label]) => (
                  <TableRow key={k}><TableCell>{label}</TableCell><TableCell>{integrity ? integrity[k] : 0}</TableCell></TableRow>
                ))}
                {locationFlags.length === 0 && <TableRow><TableCell>Location flags</TableCell><TableCell className="text-muted-foreground">None</TableCell></TableRow>}
                {locationFlags.map((f, i) => (
                  <TableRow key={`${f.code}-${i}`}><TableCell>{statusText(f.code)}</TableCell><TableCell><DetailCell value={Object.fromEntries(Object.entries(f).filter(([k]) => k !== 'code'))} /></TableCell></TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        {showSnapshots && <TabsContent value="snapshots"><CameraSnapshots candidateId={c.id} /></TabsContent>}

        <TabsContent value="history">
          <div className="overflow-x-auto rounded-lg border border-border bg-card">
            <Table>
              <TableHeader><TableRow><TableHead>When (IST)</TableHead><TableHead>Change</TableHead><TableHead>By</TableHead><TableHead>Reason</TableHead></TableRow></TableHeader>
              <TableBody>
                {history.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No status changes yet.</TableCell></TableRow>}
                {history.map((h) => (
                  <TableRow key={h.id}>
                    <TableCell>{formatIst(h.createdAt)}</TableCell>
                    <TableCell>{historyChangeText(h)}</TableCell>
                    <TableCell>{h.actorName ?? 'System'}</TableCell>
                    <TableCell>{h.reason ?? '-'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
        {canEmail && <TabsContent value="emails"><EmailDispatchTable candidateId={c.id} /></TabsContent>}
      </Tabs>

      <SendEmailDialog
        open={emailOpen && canEmail}
        candidateIds={[c.id]}
        defaultTemplate={templateForResult(c.result)}
        onClose={() => setEmailOpen(false)}
      />
      <AddToDriveDialog key={`add-${c.id}`} open={addToDriveOpen && canAdd} candidateId={c.id} fullName={c.fullName} onClose={() => setAddToDriveOpen(false)} />
      <ReasonDialog
        open={exemptOpen}
        title={c.locationExempt ? 'Remove location exemption' : 'Exempt from location'}
        description={c.locationExempt ? 'The candidate will need to share location to start.' : 'For genuine cases only, such as a desktop with no location hardware. This is audited.'}
        confirmLabel={c.locationExempt ? 'Remove exemption' : 'Exempt'}
        error={exempt.error?.message}
        pending={exempt.isPending}
        onClose={() => setExemptOpen(false)}
        onSubmit={(reason) => exempt.mutate({ exempt: !c.locationExempt, reason }, { onSuccess: () => setExemptOpen(false) })}
      />
      <ReasonDialog
        open={resetStep === 'reason'}
        title="Reset attempt"
        description="Lets the candidate retake the exam. The old attempt is kept as RESET. This is audited."
        confirmLabel="Continue"
        error={undefined}
        pending={false}
        onClose={() => setResetStep('closed')}
        onSubmit={(reason) => {
          setResetReason(reason);
          setResetStep('confirm');
        }}
      />
      <ConfirmDialog
        open={resetStep === 'confirm'}
        onOpenChange={(o) => !o && setResetStep('closed')}
        title="Reset this attempt?"
        description={<><p>{c.fullName} will go back to Not started and can sit the exam again.</p><p className="text-muted-foreground">Reason: {resetReason}</p>{reset.isError && <p role="alert" className="text-destructive">{reset.error.message}</p>}</>}
        confirmLabel="Reset attempt"
        isPending={reset.isPending}
        onConfirm={() => reset.mutate(resetReason, { onSuccess: () => setResetStep('closed') })}
      />
    </div>
  );
}
