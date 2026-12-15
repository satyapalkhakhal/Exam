// src/pages/candidate/Project.tsx
// Why: a shortlisted candidate hands in their project for a PROJECT round
// (spec 2026-12-02 §7.4): the folder (zipped here in the browser, or a .zip they
// already have) and/or a GitHub link, at least one, replaceable until the drive
// deadline. A DOCUMENT round (non-tech job profiles) takes one PDF, Word,
// PowerPoint or Excel file instead, with no folder or GitHub link. The server judges the deadline when an upload FINISHES, so the page
// says so; the open/closed state shown here uses the server clock.

import { useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { ArrowLeft, FileUp, FolderUp, Github, Trash2, Upload } from 'lucide-react';
import { PROJECT_DOCUMENT_MAX_BYTES, type CandidateExamDto } from '@exam/shared';
import { CandidateNavBar } from '@/components/layout/CandidateNavBar';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useCandidateExam } from '@/api/candidate/exam';
import { useProject, useRemoveProjectPart, useSetGithub, useUploadProjectFile } from '@/api/candidate/uploads';
import { ApiError } from '@/lib/api';
import { formatFileSize } from '@/lib/emailTemplates';
import { formatIst } from '@/lib/istTime';
import { createServerClock } from '@/lib/serverClock';
import { examTitle } from '@/lib/submissionReceipt';
import { DOCUMENT_ACCEPT, documentProblem } from '@/lib/projectDocument';
import { PROJECT_MAX_BYTES, TooLargeError, takePickedFiles, zipFolder } from '@/lib/zipFolder';

type WindowState = 'OPEN' | 'NOT_YET' | 'PAST';

/** Mirrors the server's projectWindow (projects.service.ts). */
function windowState(e: CandidateExamDto, nowMs: number): WindowState {
  if (e.windowEnd && nowMs > Date.parse(e.windowEnd)) return 'PAST';
  if (!e.isOpen || !e.windowEnd) return 'NOT_YET';
  if (e.windowStart && nowMs < Date.parse(e.windowStart)) return 'NOT_YET';
  return 'OPEN';
}

const errorText = (err: unknown): string => (err instanceof Error ? err.message : 'Something went wrong. Try again.');

export default function CandidateProject() {
  const { applicationId = '' } = useParams();
  const detail = useCandidateExam(applicationId);
  const project = useProject(applicationId);
  const upload = useUploadProjectFile(applicationId);
  const setGithub = useSetGithub(applicationId);
  const remove = useRemoveProjectPart(applicationId);
  const folderInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [stage, setStage] = useState<{ label: string; percent: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const exam = detail.data?.exam;
  const nowMs = useMemo(
    () => (detail.data ? createServerClock(detail.data.serverNow, detail.dataUpdatedAt).now() : Date.now()),
    [detail.data, detail.dataUpdatedAt],
  );

  if (detail.isError) return <Navigate to="/dashboard" replace />;
  if (exam && exam.roundType !== 'PROJECT') return <Navigate to={`/exams/${applicationId}`} replace />;

  const sub = project.data ?? null;
  const isDoc = exam?.projectKind === 'DOCUMENT';
  const state = exam ? windowState(exam, nowMs) : 'NOT_YET';
  const decided = exam ? exam.selectedForNextRound !== 'AWAITED' : false;
  const editable = state === 'OPEN' && !decided;
  const busy = upload.isPending || setGithub.isPending || remove.isPending || stage !== null;
  const storageOff = [upload.error, setGithub.error].some((e) => e instanceof ApiError && e.code === 'STORAGE_NOT_CONFIGURED');
  const error = localError ?? [upload.error, setGithub.error, remove.error].find(Boolean)?.message ?? null;

  const reset = () => {
    setLocalError(null);
    setNote(null);
    upload.reset();
    setGithub.reset();
    remove.reset();
  };

  const send = (blob: Blob, fileName: string) => {
    setStage({ label: 'Uploading', percent: 0 });
    upload.mutate(
      { blob, fileName, onProgress: (l, t) => setStage({ label: 'Uploading', percent: Math.round((l / t) * 100) }) },
      { onSettled: () => setStage(null) },
    );
  };

  const onFolder = async (files: File[]) => {
    if (files.length === 0) return;
    reset();
    try {
      setStage({ label: 'Preparing your folder', percent: 0 });
      const root = (files[0]!.webkitRelativePath || files[0]!.name).split('/')[0] || 'project';
      const { blob, skipped } = await zipFolder(files, (d, t) => setStage({ label: 'Preparing your folder', percent: Math.round((d / t) * 100) }));
      if (skipped.length > 0) setNote(`Skipped ${skipped.join(', ')} (dependencies and build output are not needed).`);
      send(blob, `${root}.zip`);
    } catch (err) {
      setStage(null);
      setLocalError(err instanceof TooLargeError ? err.message : errorText(err));
    }
  };

  const onZip = (file: File | undefined) => {
    if (!file) return;
    reset();
    if (!/\.zip$/i.test(file.name)) return setLocalError('Choose a .zip file.');
    if (file.size > PROJECT_MAX_BYTES) return setLocalError('The .zip is larger than 100 MB.');
    send(file, file.name);
  };

  const onDocument = (file: File | undefined) => {
    if (!file) return;
    reset();
    const problem = documentProblem(file);
    if (problem) return setLocalError(problem);
    send(file, file.name);
  };

  const githubValue = url ?? sub?.githubUrl ?? '';

  const progress = stage && (
    <div role="status" className="space-y-1">
      <p className="text-muted-foreground">{stage.label}… {stage.percent}%</p>
      <div className="h-2 w-full overflow-hidden rounded bg-muted">
        <div className="h-full bg-primary transition-[width]" style={{ width: `${stage.percent}%` }} />
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <CandidateNavBar />
      <main className="mx-auto max-w-3xl space-y-5 px-4 py-6">
        <Link to="/dashboard" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> My exams
        </Link>

        {!exam ? (
          <p className="text-sm text-muted-foreground" role="status">Loading…</p>
        ) : (
          <>
            <div className="space-y-1">
              <h1 className="text-xl font-semibold">{examTitle(exam)}: {isDoc ? 'submission' : 'project submission'}</h1>
              <p className="text-sm text-muted-foreground">
                {exam.windowEnd ? <>Deadline: <span className="font-medium text-foreground">{formatIst(exam.windowEnd)}</span>. </> : null}
                Uploads must finish before the deadline.
              </p>
            </div>

            {decided ? (
              <p role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">Your result is out, so your submission is locked.</p>
            ) : state === 'PAST' ? (
              <p role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">The deadline has passed. Your submission below is final.</p>
            ) : state === 'NOT_YET' ? (
              <p role="status" className="rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm">
                Submissions are not open yet{exam.windowStart ? `; they open ${formatIst(exam.windowStart)}` : ''}.
              </p>
            ) : null}

            {exam.instructions && (
              <Card>
                <CardHeader><CardTitle className="text-base">Brief</CardTitle></CardHeader>
                <CardContent><p className="whitespace-pre-wrap text-sm">{exam.instructions}</p></CardContent>
              </Card>
            )}

            <Card>
              <CardHeader><CardTitle className="text-base">Your submission</CardTitle></CardHeader>
              <CardContent className="space-y-3 text-sm">
                {project.isPending ? (
                  <p className="text-muted-foreground" role="status">Loading…</p>
                ) : !sub ? (
                  <p className="text-muted-foreground">
                    {isDoc ? 'Nothing submitted yet. Upload your file below.' : 'Nothing submitted yet. Add your project folder, a GitHub link, or both.'}
                  </p>
                ) : isDoc ? (
                  <ul className="space-y-2">
                    <li>
                      <span className="text-muted-foreground">File: </span>
                      {sub.file ? `${sub.file.fileName} · ${formatFileSize(sub.file.size)} · ${formatIst(sub.file.uploadedAt)}` : 'none'}
                    </li>
                    <li className="text-xs text-muted-foreground">Submitted {formatIst(sub.submittedAt)} · last updated {formatIst(sub.updatedAt)}</li>
                  </ul>
                ) : (
                  <ul className="space-y-2">
                    <li className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="text-muted-foreground">Folder: </span>
                        {sub.file ? `${sub.file.fileName} · ${formatFileSize(sub.file.size)} · ${formatIst(sub.file.uploadedAt)}` : 'none'}
                      </span>
                      {editable && sub.file && sub.githubUrl && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => { reset(); remove.mutate('file'); }} aria-label="Remove the folder">
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      )}
                    </li>
                    <li className="flex flex-wrap items-center justify-between gap-2">
                      <span className="min-w-0 break-all">
                        <span className="text-muted-foreground">GitHub: </span>
                        {sub.githubUrl ? <a href={sub.githubUrl} target="_blank" rel="noopener noreferrer" className="underline">{sub.githubUrl}</a> : 'none'}
                      </span>
                      {editable && sub.file && sub.githubUrl && (
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => { reset(); remove.mutate('github'); }} aria-label="Remove the GitHub link">
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      )}
                    </li>
                    <li className="text-xs text-muted-foreground">Submitted {formatIst(sub.submittedAt)} · last updated {formatIst(sub.updatedAt)}</li>
                  </ul>
                )}
              </CardContent>
            </Card>

            {editable && isDoc && (
              <Card>
                <CardHeader><CardTitle className="text-base">{sub ? 'Replace your file' : 'Upload your file'}</CardTitle></CardHeader>
                <CardContent className="space-y-3 text-sm">
                  {storageOff ? (
                    <p className="text-muted-foreground">File uploads are not available right now. Please try again later.</p>
                  ) : (
                    <>
                      <p className="text-muted-foreground">
                        One file: PDF, Word, PowerPoint or Excel, up to {PROJECT_DOCUMENT_MAX_BYTES / (1024 * 1024)} MB.
                        {sub ? ' Uploading again replaces your current file.' : ''}
                      </p>
                      <Button disabled={busy} onClick={() => docInput.current?.click()}>
                        <FileUp className="mr-1.5 h-4 w-4" aria-hidden="true" /> Choose file
                      </Button>
                      <input ref={docInput} type="file" accept={DOCUMENT_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => onDocument(takePickedFiles(e.target)[0])} />
                      {progress}
                    </>
                  )}
                  {error && <p role="alert" className="text-destructive">{error}</p>}
                </CardContent>
              </Card>
            )}

            {editable && !isDoc && (
              <Card>
                <CardHeader><CardTitle className="text-base">{sub ? 'Update your submission' : 'Submit your project'}</CardTitle></CardHeader>
                <CardContent className="space-y-5 text-sm">
                  {storageOff ? (
                    <p className="text-muted-foreground">File uploads are not available yet. You can still submit a GitHub link.</p>
                  ) : (
                    <div className="space-y-2">
                      <p className="font-medium">Project folder</p>
                      <p className="text-muted-foreground">
                        Choose the folder and we&apos;ll zip it here. node_modules, .git, venv, build and similar folders are skipped. Up to 100 MB.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button disabled={busy} onClick={() => folderInput.current?.click()}>
                          <FolderUp className="mr-1.5 h-4 w-4" aria-hidden="true" /> Choose folder
                        </Button>
                        <Button variant="outline" disabled={busy} onClick={() => zipInput.current?.click()}>
                          <Upload className="mr-1.5 h-4 w-4" aria-hidden="true" /> Upload a .zip instead
                        </Button>
                      </div>
                      <input
                        ref={(el) => {
                          folderInput.current = el;
                          // webkitdirectory is not in React's input types; set it on the element.
                          if (el) el.setAttribute('webkitdirectory', '');
                        }}
                        type="file"
                        multiple
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                        onChange={(e) => void onFolder(takePickedFiles(e.target))}
                      />
                      <input ref={zipInput} type="file" accept=".zip,application/zip" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => onZip(takePickedFiles(e.target)[0])} />
                      {progress}
                      {note && <p className="text-xs text-muted-foreground">{note}</p>}
                    </div>
                  )}

                  <form
                    className="space-y-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      reset();
                      setGithub.mutate(githubValue.trim(), { onSuccess: () => setUrl(null) });
                    }}
                  >
                    <Label htmlFor="pj-github" className="flex items-center gap-1.5">
                      <Github className="h-4 w-4" aria-hidden="true" /> GitHub link
                    </Label>
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Input id="pj-github" type="url" inputMode="url" placeholder="https://github.com/your-name/your-project" value={githubValue} onChange={(e) => setUrl(e.target.value)} />
                      <Button type="submit" variant="outline" disabled={busy || githubValue.trim() === '' || githubValue.trim() === sub?.githubUrl}>
                        {setGithub.isPending ? 'Saving…' : 'Save link'}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">A private repository is fine if you have given the reviewers access.</p>
                  </form>

                  {error && <p role="alert" className="text-destructive">{error}</p>}
                </CardContent>
              </Card>
            )}
          </>
        )}
      </main>
    </div>
  );
}
