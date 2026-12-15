// src/components/admin/CandidateFiles.tsx
// Why: the resume and (PROJECT rounds) the project submission on the candidate
// page (spec 2026-12-02 §7.5). Downloads are plain links to the API, which
// streams the file with the admin cookie and audits it; nothing is fetched into
// a blob here. Candidate-supplied code is untrusted, hence the sandbox note. A
// DOCUMENT round's file gets View (the in-app document viewer) and Download instead of View code.

import { Link } from 'react-router';
import { Code2, Download, ExternalLink, Eye } from 'lucide-react';
import type { ProjectKind, ProjectSubmissionDto, ResumeInfoDto, RoundType } from '@exam/shared';
import { canPreviewResume, projectDownloadUrl, projectViewerPath, resumeDownloadUrl, resumePreviewUrl } from '@/api/admin/candidates';
import { documentViewerPath, rendererFor } from '@/lib/documentViewer';
import { formatFileSize } from '@/lib/emailTemplates';
import { formatIst } from '@/lib/istTime';

const linkClass = 'inline-flex items-center gap-1 text-primary hover:underline';

export function CandidateFiles({ candidateId, roundType, projectKind = 'CODE', resume, project }: {
  candidateId: string;
  roundType: RoundType;
  projectKind?: ProjectKind;
  resume: ResumeInfoDto | null;
  project: ProjectSubmissionDto | null;
}) {
  return (
    <section aria-label="Resume and project" className="space-y-3 rounded-lg border border-border bg-card p-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-medium">Resume:</span>
        {resume ? (
          <>
            <span>{resume.fileName}</span>
            <span className="text-muted-foreground">· {formatFileSize(resume.size)} · uploaded {formatIst(resume.uploadedAt)}</span>
            {canPreviewResume(resume.fileName) && (
              <a href={resumePreviewUrl(candidateId)} target="_blank" rel="noopener noreferrer" className={linkClass}>
                <Eye className="h-4 w-4" aria-hidden="true" /> Preview
              </a>
            )}
            <a href={resumeDownloadUrl(candidateId)} className={linkClass} download>
              <Download className="h-4 w-4" aria-hidden="true" /> Download
            </a>
          </>
        ) : (
          <span className="text-muted-foreground">Not uploaded</span>
        )}
      </div>

      {roundType === 'PROJECT' && (
        <div className="space-y-1 border-t border-border pt-3">
          <p className="font-medium">Project</p>
          {project ? (
            <>
              {project.githubUrl && (
                <p>
                  GitHub:{' '}
                  <a href={project.githubUrl} target="_blank" rel="noopener noreferrer" className={`${linkClass} break-all`}>
                    {project.githubUrl} <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </p>
              )}
              {project.file && projectKind === 'DOCUMENT' && (
                <p className="flex flex-wrap items-center gap-x-2">
                  <span>File: {project.file.fileName}</span>
                  <span className="text-muted-foreground">· {formatFileSize(project.file.size)}</span>
                  {rendererFor(project.file.fileName) !== 'none' && (
                    <Link to={documentViewerPath(candidateId)} className={linkClass}>
                      <Eye className="h-4 w-4" aria-hidden="true" /> View
                    </Link>
                  )}
                  <a href={projectDownloadUrl(candidateId)} className={linkClass} download>
                    <Download className="h-4 w-4" aria-hidden="true" /> Download
                  </a>
                </p>
              )}
              {project.file && projectKind !== 'DOCUMENT' && (
                <p className="flex flex-wrap items-center gap-x-2">
                  <span>Zip: {project.file.fileName}</span>
                  <span className="text-muted-foreground">· {formatFileSize(project.file.size)}</span>
                  <Link to={projectViewerPath(candidateId)} className={linkClass}>
                    <Code2 className="h-4 w-4" aria-hidden="true" /> View code
                  </Link>
                  <a href={projectDownloadUrl(candidateId)} className={linkClass} download>
                    <Download className="h-4 w-4" aria-hidden="true" /> Download
                  </a>
                </p>
              )}
              <p className="text-muted-foreground">
                Submitted {formatIst(project.submittedAt)} · last updated {formatIst(project.updatedAt)}
              </p>
              {projectKind !== 'DOCUMENT' && (
                <p className="text-xs text-muted-foreground">View code reads the zip in the app, nothing is run. Open downloaded projects in a sandbox if unsure.</p>
              )}
            </>
          ) : (
            <p className="text-muted-foreground">Not submitted yet.</p>
          )}
        </div>
      )}
    </section>
  );
}
