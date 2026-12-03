// src/components/candidate/DocumentsCard.tsx
// Why: students upload their resume (everyone) and project (only once shortlisted for
// Round 2) from the portal. One file per kind; uploading again replaces the old one,
// so the button reads "Replace" once a file exists.

import { useRef, useState } from 'react';
import { CheckCircle2, Download, Eye, FileText, FolderGit2, Lock, Upload } from 'lucide-react';
import {
  CANDIDATE_DOCUMENT_MAX_BYTES,
  CANDIDATE_DOCUMENT_TYPES,
  type CandidateDocumentDto,
  type CandidateDocumentKind,
} from '@exam/shared';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { canPreview, downloadCandidateDocument, previewCandidateDocument, useCandidateDocuments, useUploadCandidateDocument } from '@/api/candidate/documents';
import { formatIst } from '@/lib/istTime';

const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const COPY: Record<CandidateDocumentKind, { title: string; empty: string; icon: typeof FileText }> = {
  RESUME: { title: 'Resume', empty: 'Upload your latest resume.', icon: FileText },
  PROJECT: { title: 'Project', empty: 'Upload your Round 2 project submission.', icon: FolderGit2 },
};

function DocumentRow({ kind, doc, locked, disabled }: { kind: CandidateDocumentKind; doc: CandidateDocumentDto | null; locked: boolean; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const upload = useUploadCandidateDocument(kind);
  const [localError, setLocalError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const exts = Object.keys(CANDIDATE_DOCUMENT_TYPES[kind]);
  const max = CANDIDATE_DOCUMENT_MAX_BYTES[kind];
  const { title, empty, icon: Icon } = COPY[kind];

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLocalError(null);
    upload.reset();
    if (file.size > max) {
      setLocalError(`The file is larger than ${formatSize(max)}.`);
      return;
    }
    upload.mutate(file);
  };

  const onDownload = async () => {
    if (!doc) return;
    setLocalError(null);
    setDownloading(true);
    try {
      await downloadCandidateDocument(kind, doc.fileName);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not download the file');
    } finally {
      setDownloading(false);
    }
  };

  const error = localError ?? (upload.isError ? upload.error.message : null);

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 gap-3">
        <Icon className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-semibold">{title}</h3>
          {locked ? (
            <p className="flex items-center gap-1 text-sm text-muted-foreground">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Opens once you are shortlisted for Round 2.
            </p>
          ) : doc ? (
            <p className="truncate text-sm text-muted-foreground" title={doc.fileName}>
              <CheckCircle2 className="mr-1 inline h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              {doc.fileName} · {formatSize(doc.size)} · {formatIst(doc.uploadedAt)}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{empty}</p>
          )}
          {!locked && (
            <p className="text-xs text-muted-foreground">
              {exts.join(', ')} · up to {formatSize(max)}
              {doc ? ' · uploading again replaces this file' : ''}
            </p>
          )}
          {upload.isSuccess && !error && <p role="status" className="text-xs text-emerald-700">{title} saved.</p>}
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
        </div>
      </div>
      {!locked && (
        <div className="flex shrink-0 gap-2">
          {doc && canPreview(doc.mimeType) && (
            <Button variant="ghost" size="sm" onClick={() => previewCandidateDocument(kind)} aria-label={`Preview ${title.toLowerCase()}`} title="Preview">
              <Eye className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          {doc && (
            <Button variant="ghost" size="sm" title="Download" onClick={() => void onDownload()} disabled={downloading} aria-label={`Download ${title.toLowerCase()}`}>
              <Download className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
          <input ref={input} type="file" accept={exts.join(',')} className="hidden" onChange={onPick} aria-label={`${title} file`} />
          <Button variant="outline" size="sm" disabled={disabled || upload.isPending} onClick={() => input.current?.click()}>
            <Upload className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {upload.isPending ? 'Uploading…' : doc ? 'Replace' : 'Upload'}
          </Button>
        </div>
      )}
    </li>
  );
}

export function DocumentsCard() {
  const docs = useCandidateDocuments();
  return (
    <section aria-label="My documents" className="space-y-2">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">My documents</h2>
      <Card>
        <CardContent className="p-4">
          {docs.isPending && <p className="text-sm text-muted-foreground" role="status">Loading…</p>}
          {docs.isError && (
            <p role="alert" className="text-sm text-destructive">
              Couldn&apos;t load your documents. <button className="underline" onClick={() => void docs.refetch()}>Retry</button>
            </p>
          )}
          {docs.data && (
            <>
              {!docs.data.uploadsEnabled && (
                <p role="status" className="mb-3 text-sm text-amber-800">File uploads are not available right now. Please check back later.</p>
              )}
              <ul className="divide-y">
                <DocumentRow kind="RESUME" doc={docs.data.resume} locked={false} disabled={!docs.data.uploadsEnabled} />
                <DocumentRow kind="PROJECT" doc={docs.data.project} locked={!docs.data.projectAllowed} disabled={!docs.data.uploadsEnabled} />
              </ul>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
