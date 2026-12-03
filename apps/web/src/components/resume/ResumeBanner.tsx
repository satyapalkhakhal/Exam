// src/components/resume/ResumeBanner.tsx
// Why: HR wants every candidate's resume on file in our own storage (spec
// 2026-12-02 §7.1). Optional and never blocking: with no resume a banner asks for
// one (hideable for this browser session); with one, a small line shows the file
// and lets them replace it. If storage is not set up yet the upload is hidden.

import { useRef, useState } from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { RESUME_ACCEPT, RESUME_MAX_BYTES, useUploadResume } from '@/api/candidate/uploads';
import { formatIst } from '@/lib/istTime';
import { formatFileSize } from '@/lib/emailTemplates';
import { useCandidateAuth } from '@/stores/candidateAuth';

const HIDE_KEY = 'exam.resumeBanner.hidden';
const readHidden = (): boolean => {
  try {
    return sessionStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return false;
  }
};

export function ResumeBanner() {
  const candidate = useCandidateAuth((s) => s.candidate);
  const upload = useUploadResume();
  const input = useRef<HTMLInputElement>(null);
  const [hidden, setHidden] = useState(readHidden);
  const [localError, setLocalError] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null);

  if (!candidate) return null;
  const resume = candidate.resume;
  const unavailable = upload.error && 'code' in upload.error && upload.error.code === 'STORAGE_NOT_CONFIGURED';
  const error = localError ?? (upload.isError && !unavailable ? upload.error.message : null);

  const choose = () => {
    setLocalError(null);
    upload.reset();
    input.current?.click();
  };
  const onFile = (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    if (!/\.(pdf|docx?)$/i.test(file.name)) return setLocalError('Choose a PDF or Word file (.pdf, .doc, .docx).');
    if (file.size > RESUME_MAX_BYTES) return setLocalError('The file is larger than 5 MB.');
    setPercent(0);
    upload.mutate(
      { file, onProgress: (l, t) => setPercent(Math.round((l / t) * 100)) },
      { onSettled: () => setPercent(null) },
    );
  };
  const hide = () => {
    setHidden(true);
    try {
      sessionStorage.setItem(HIDE_KEY, '1');
    } catch {
      /* hiding just won't survive a reload */
    }
  };

  const picker = (
    <input ref={input} type="file" accept={RESUME_ACCEPT} className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => onFile(e.target.files?.[0])} />
  );
  const status = (
    <>
      {percent !== null && <p className="text-xs text-muted-foreground" role="status">Uploading… {percent}%</p>}
      {unavailable && <p className="text-xs text-muted-foreground">File uploads are not available yet.</p>}
      {error && <p className="text-xs text-destructive" role="alert">{error}</p>}
    </>
  );

  if (resume) {
    return (
      <div className="space-y-1 text-sm">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
          <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Resume: <span className="font-medium text-foreground">{resume.fileName}</span> · {formatFileSize(resume.size)} · {formatIst(resume.uploadedAt)}
          </span>
          {!unavailable && (
            <Button variant="link" size="sm" className="h-auto p-0" disabled={upload.isPending} onClick={choose}>
              Replace
            </Button>
          )}
        </p>
        {picker}
        {status}
      </div>
    );
  }

  if (hidden) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-1">
        <p className="font-semibold">Add your resume</p>
        <p className="text-muted-foreground">PDF or Word, up to 5 MB. It doesn&apos;t affect your exams; HR keeps it with your application.</p>
        {status}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {!unavailable && (
          <Button size="sm" disabled={upload.isPending} onClick={choose}>
            <Upload className="mr-1.5 h-4 w-4" aria-hidden="true" /> {upload.isPending ? 'Uploading…' : 'Upload resume'}
          </Button>
        )}
        <Button size="sm" variant="ghost" aria-label="Hide for now" onClick={hide}>
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      {picker}
    </div>
  );
}
