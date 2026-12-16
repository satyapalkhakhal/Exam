// Why: an HOD (or Super Admin) reads a submitted project here instead of
// downloading, unzipping and opening candidate code on their own machine. The API
// reads the zip on the server; this page only shows text. The open file is kept in
// ?file= so a link to a specific file can be shared with another reviewer.

import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { ArrowLeft, ChevronDown, ChevronRight, Download, ExternalLink, FileText, Folder, FolderOpen } from 'lucide-react';
import { PROJECT_VIEWER_MAX_FILE_BYTES, PROJECT_VIEWER_MAX_FILES } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { projectDownloadUrl, useCandidate, useProjectFile, useProjectFiles } from '@/api/admin/candidates';
import { formatIst } from '@/lib/istTime';
import { cn } from '@/lib/utils';
import {
  ancestorsOf,
  buildTree,
  defaultFile,
  formatBytes,
  initialOpenFolders,
  languageOf,
  toLines,
  tokenize,
  type TokenKind,
  type TreeNode,
} from '@/lib/projectViewer';

const TOKEN_CLASS: Record<TokenKind, string> = {
  plain: '',
  comment: 'text-muted-foreground italic',
  string: 'text-emerald-700 dark:text-emerald-400',
  number: 'text-amber-700 dark:text-amber-400',
  keyword: 'text-violet-700 dark:text-violet-400 font-medium',
};

export default function ProjectViewer() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const detail = useCandidate(id, 1);
  const list = useProjectFiles(id);

  const files = list.data?.files ?? [];
  const tree = useMemo(() => buildTree(files), [files]);
  const requested = params.get('file');
  const selected = requested !== null && files.some((f) => f.path === requested) ? requested : defaultFile(files);
  const [open, setOpen] = useState<Set<string> | null>(null);
  const openFolders = open ?? new Set([...initialOpenFolders(tree), ...(selected ? ancestorsOf(selected) : [])]);

  const toggle = (path: string) => {
    const next = new Set(openFolders);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setOpen(next);
  };
  const select = (path: string) => setParams({ file: path }, { replace: true });

  const c = detail.data?.candidate;
  const project = detail.data?.project ?? null;

  return (
    <div className="flex h-[calc(100vh-7rem)] min-h-[32rem] flex-col gap-3">
      <div className="space-y-2">
        <Link to={`/admin/candidates/${encodeURIComponent(id)}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" /> {c ? c.fullName : 'Candidate'}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold text-foreground">Project{c && <> · {c.fullName}</>}</h1>
            <p className="text-sm text-muted-foreground">
              {c && <><span className="font-mono">{c.candidateCode}</span> · {c.driveDisplayName}</>}
              {list.data && <> · {list.data.fileName} · {formatBytes(list.data.size)} · {files.length} {files.length === 1 ? 'file' : 'files'}</>}
              {project && <> · last updated {formatIst(project.updatedAt)}</>}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {project?.githubUrl && (
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <a href={project.githubUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="h-4 w-4" aria-hidden="true" /> GitHub
                </a>
              </Button>
            )}
            {list.data && (
              <Button asChild variant="outline" size="sm" className="gap-1.5">
                <a href={projectDownloadUrl(id)} download>
                  <Download className="h-4 w-4" aria-hidden="true" /> Download zip
                </a>
              </Button>
            )}
          </div>
        </div>
        {list.data?.truncated && (
          <p className="text-sm text-amber-700 dark:text-amber-400" role="status">
            This zip has more than {PROJECT_VIEWER_MAX_FILES.toLocaleString('en-IN')} files; only the first {PROJECT_VIEWER_MAX_FILES.toLocaleString('en-IN')} are listed. Download the zip to see the rest.
          </p>
        )}
      </div>

      {list.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">Opening the project…</p>
      ) : list.error ? (
        <div className="space-y-2 text-sm" role="alert">
          <p className="text-destructive">{list.error.message}</p>
          {project?.githubUrl && <p className="text-muted-foreground">This candidate submitted a GitHub link; use the GitHub button above.</p>}
        </div>
      ) : files.length === 0 ? (
        <p className="text-sm text-muted-foreground">The zip is empty.</p>
      ) : (
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden rounded-lg border border-border bg-card md:grid-cols-[18rem_1fr]">
          <nav aria-label="Project files" className="max-h-60 overflow-auto border-b border-border p-2 text-sm md:max-h-none md:border-b-0 md:border-r">
            <FileTree nodes={tree} depth={0} open={openFolders} selected={selected} onToggle={toggle} onSelect={select} />
          </nav>
          <FilePane candidateId={id} path={selected} />
        </div>
      )}
    </div>
  );
}

function FileTree({ nodes, depth, open, selected, onToggle, onSelect }: {
  nodes: TreeNode[];
  depth: number;
  open: Set<string>;
  selected: string | null;
  onToggle: (path: string) => void;
  onSelect: (path: string) => void;
}) {
  return (
    <ul role={depth === 0 ? 'tree' : 'group'} className="space-y-0.5">
      {nodes.map((n) => {
        const pad = { paddingLeft: `${depth * 0.875 + 0.25}rem` };
        if (n.kind === 'folder') {
          const isOpen = open.has(n.path);
          return (
            <li key={n.path} role="treeitem" aria-expanded={isOpen}>
              <button type="button" onClick={() => onToggle(n.path)} className="flex w-full items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-accent" style={pad}>
                {isOpen ? <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                {isOpen ? <FolderOpen className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" /> : <Folder className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />}
                <span className="truncate">{n.name}</span>
              </button>
              {isOpen && <FileTree nodes={n.children} depth={depth + 1} open={open} selected={selected} onToggle={onToggle} onSelect={onSelect} />}
            </li>
          );
        }
        const active = n.path === selected;
        return (
          <li key={n.path} role="treeitem" aria-selected={active}>
            <button
              type="button"
              onClick={() => onSelect(n.path)}
              className={cn('flex w-full items-center gap-1 rounded px-1 py-0.5 text-left hover:bg-accent', active && 'bg-accent font-medium text-foreground')}
              style={{ paddingLeft: `${depth * 0.875 + 1.125}rem` }}
              title={`${n.path} · ${formatBytes(n.size)}`}
            >
              <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">{n.name}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function FilePane({ candidateId, path }: { candidateId: string; path: string | null }) {
  const file = useProjectFile(candidateId, path);
  const lines = useMemo(() => (file.data?.content != null ? toLines(tokenize(file.data.content, languageOf(file.data.path))) : []), [file.data]);

  return (
    <section aria-label={path ? `File ${path}` : 'File'} className="flex min-h-0 min-w-0 flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-sm">
        <span className="truncate font-mono">{path ?? 'Choose a file'}</span>
        {file.data && <span className="shrink-0 text-muted-foreground">{formatBytes(file.data.size)}{file.data.content != null && <> · {lines.length} {lines.length === 1 ? 'line' : 'lines'}</>}</span>}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {path === null ? null : file.isPending ? (
          <p className="p-3 text-sm text-muted-foreground" role="status">Loading…</p>
        ) : file.error ? (
          <p className="p-3 text-sm text-destructive" role="alert">{file.error.message}</p>
        ) : file.data?.skipped === 'BINARY' ? (
          <p className="p-3 text-sm text-muted-foreground">This is not a text file (an image, binary or other format), so it is not shown here. Download the zip to open it.</p>
        ) : file.data?.skipped === 'TOO_LARGE' ? (
          <p className="p-3 text-sm text-muted-foreground">This file is larger than {formatBytes(PROJECT_VIEWER_MAX_FILE_BYTES)}, so it is not shown here. Download the zip to open it.</p>
        ) : (
          <pre className="min-w-max py-2 font-mono text-[13px] leading-5">
            <code>
              {lines.map((tokens, i) => (
                <div key={i} className="flex hover:bg-accent/40">
                  <span className="sticky left-0 w-12 shrink-0 select-none bg-card pr-3 text-right text-muted-foreground/70" aria-hidden="true">{i + 1}</span>
                  <span className="whitespace-pre pr-4">
                    {tokens.length === 0 ? ' ' : tokens.map((t, k) => (t.kind === 'plain' ? t.text : <span key={k} className={TOKEN_CLASS[t.kind]}>{t.text}</span>))}
                  </span>
                </div>
              ))}
            </code>
          </pre>
        )}
      </div>
    </section>
  );
}
