// Why: an HOD reads a DOCUMENT round's submission (a pitch deck, a report, a model)
// inside the app. Browsers cannot show Word, PowerPoint or Excel at all, and some
// download a PDF instead of showing it, so the file is fetched as bytes and drawn
// here: PDF pages with pdf.js, Word pages with docx-preview, Excel sheets with
// SheetJS, PowerPoint as the text of each slide. The heavy libraries load only on
// this page. Candidate files are untrusted: Word output goes into a sandboxed
// frame with scripts off, PDF scripting stays off, and sheets/slides are plain text.

import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { projectDownloadUrl, useCandidate, useProjectDocument } from '@/api/admin/candidates';
import { clipSheet, columnName, pptxSlides, rendererFor, SHEET_MAX_COLS, SHEET_MAX_ROWS, SLIDES_MAX, type DocumentRenderer } from '@/lib/documentViewer';
import { formatIst } from '@/lib/istTime';
import { formatBytes } from '@/lib/projectViewer';
import { cn } from '@/lib/utils';

const CANT_SHOW = 'This file couldn’t be shown here. Download it to open it in Office or a PDF reader.';

export default function DocumentViewer() {
  const { id = '' } = useParams();
  const detail = useCandidate(id, 1);
  const c = detail.data?.candidate;
  const file = detail.data?.project?.file ?? null;
  const isDocumentRound = detail.data?.projectKind === 'DOCUMENT';
  const renderer: DocumentRenderer = file ? rendererFor(file.fileName) : 'none';
  const doc = useProjectDocument(id, file?.uploadedAt ?? null, Boolean(file) && isDocumentRound && renderer !== 'none');

  return (
    <div className="space-y-3">
      <Link to={`/admin/candidates/${encodeURIComponent(id)}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" /> {c ? c.fullName : 'Candidate'}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Submission{c && <> · {c.fullName}</>}</h1>
          <p className="text-sm text-muted-foreground">
            {c && <><span className="font-mono">{c.candidateCode}</span> · {c.driveDisplayName}</>}
            {file && <> · {file.fileName} · {formatBytes(file.size)} · uploaded {formatIst(file.uploadedAt)}</>}
          </p>
        </div>
        {file && (
          <Button asChild variant="outline" size="sm" className="gap-1.5">
            <a href={projectDownloadUrl(id)} download>
              <Download className="h-4 w-4" aria-hidden="true" /> Download
            </a>
          </Button>
        )}
      </div>

      {detail.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">Loading…</p>
      ) : detail.error ? (
        <p className="text-sm text-destructive" role="alert">{detail.error.message}</p>
      ) : !file || !isDocumentRound ? (
        <p className="text-sm text-muted-foreground">No document uploaded.</p>
      ) : renderer === 'none' ? (
        <p className="text-sm text-muted-foreground">
          {file.fileName.split('.').pop()?.toUpperCase()} is an older Office format that can’t be shown in the browser. Use Download to open it.
        </p>
      ) : doc.isPending ? (
        <p className="text-sm text-muted-foreground" role="status">Opening the document…</p>
      ) : doc.error ? (
        <p className="text-sm text-destructive" role="alert">{doc.error.message}</p>
      ) : (
        <DocumentBody renderer={renderer} blob={doc.data} />
      )}
    </div>
  );
}

function DocumentBody({ renderer, blob }: { renderer: DocumentRenderer; blob: Blob }) {
  const [bytes, setBytes] = useState<ArrayBuffer | null>(null);
  useEffect(() => {
    let live = true;
    void blob.arrayBuffer().then((b) => live && setBytes(b));
    return () => {
      live = false;
    };
  }, [blob]);
  if (!bytes) return <p className="text-sm text-muted-foreground" role="status">Opening the document…</p>;
  if (renderer === 'pdf') return <PdfView bytes={bytes} />;
  if (renderer === 'docx') return <DocxView bytes={bytes} />;
  if (renderer === 'sheet') return <SheetView bytes={bytes} />;
  return <SlidesView bytes={bytes} />;
}

const Frame = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={cn('rounded-lg border border-border bg-muted/40 p-3', className)}>{children}</div>
);

// ---- PDF --------------------------------------------------------------------------------

const PDF_MAX_PAGES = 200;

function PdfView({ bytes }: { bytes: ArrayBuffer }) {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ pages: number; shown: number } | 'error' | null>(null);
  useEffect(() => {
    let cancelled = false;
    let destroy: (() => void) | null = null;
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        // pdf.js copies (and detaches) what it is given; keep ours intact for a re-render.
        const task = pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)), enableXfa: false });
        destroy = () => void task.destroy();
        const pdf = await task.promise;
        const shown = Math.min(pdf.numPages, PDF_MAX_PAGES);
        if (cancelled || !host.current) return;
        host.current.replaceChildren();
        const width = Math.min(host.current.clientWidth || 900, 900);
        const ratio = window.devicePixelRatio || 1;
        for (let n = 1; n <= shown && !cancelled; n += 1) {
          const page = await pdf.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const viewport = page.getViewport({ scale: (width / base.width) * ratio });
          const canvas = document.createElement('canvas');
          canvas.width = Math.floor(viewport.width);
          canvas.height = Math.floor(viewport.height);
          canvas.style.width = `${Math.floor(viewport.width / ratio)}px`;
          canvas.className = 'mx-auto block max-w-full bg-white shadow-sm';
          canvas.setAttribute('aria-label', `Page ${n}`);
          host.current?.append(canvas);
          await page.render({ canvas, viewport }).promise;
        }
        if (!cancelled) setState({ pages: pdf.numPages, shown });
      } catch {
        if (!cancelled) setState('error');
      }
    })();
    return () => {
      cancelled = true;
      destroy?.();
    };
  }, [bytes]);
  return (
    <div className="space-y-2">
      {state === 'error' && <p className="text-sm text-destructive" role="alert">{CANT_SHOW}</p>}
      {state && state !== 'error' && (
        <p className="text-xs text-muted-foreground">
          {state.pages} {state.pages === 1 ? 'page' : 'pages'}
          {state.shown < state.pages ? ` · showing the first ${state.shown}; download for the rest` : ''}
        </p>
      )}
      {state === null && <p className="text-sm text-muted-foreground" role="status">Drawing pages…</p>}
      <Frame className={state === 'error' ? 'hidden' : undefined}>
        <div ref={host} className="space-y-3" />
      </Frame>
    </div>
  );
}

// ---- Word ---------------------------------------------------------------------------------

/** Links in a candidate's document: only web and mail links survive, and they open in a new tab. */
function tameLinks(root: Document): void {
  for (const a of Array.from(root.querySelectorAll('a'))) {
    const href = a.getAttribute('href') ?? '';
    if (/^(https?:|mailto:)/i.test(href)) {
      a.setAttribute('target', '_blank');
      a.setAttribute('rel', 'noopener noreferrer');
    } else if (!href.startsWith('#')) {
      a.removeAttribute('href');
    }
  }
}

function DocxView({ bytes }: { bytes: ArrayBuffer }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [status, setStatus] = useState<'drawing' | 'done' | 'error'>('drawing');
  const [height, setHeight] = useState(600);
  useEffect(() => {
    let cancelled = false;
    const iframe = frame.current;
    if (!iframe) return;
    // A frame with no src keeps its first (about:blank) document, available at once and never
    // replaced later (a srcdoc would load over whatever was drawn before it finished).
    const draw = async () => {
      const doc = iframe.contentDocument;
      if (!doc?.body) throw new Error('no frame');
      doc.body.replaceChildren();
      doc.head.replaceChildren();
      doc.body.style.margin = '0';
      const { renderAsync } = await import('docx-preview');
      // Embedded HTML chunks (altChunk) are dropped; images become data URLs inside the frame.
      await renderAsync(new Blob([bytes]), doc.body, doc.head, {
        renderAltChunks: false,
        useBase64URL: true,
        inWrapper: true,
        breakPages: true,
        renderComments: false,
        experimental: false,
      });
      tameLinks(doc);
      if (!cancelled) {
        setHeight(Math.max(400, doc.documentElement.scrollHeight + 16));
        setStatus('done');
      }
    };
    void draw().catch(() => !cancelled && setStatus('error'));
    return () => {
      cancelled = true;
    };
  }, [bytes]);
  return (
    <div className="space-y-2">
      {status === 'drawing' && <p className="text-sm text-muted-foreground" role="status">Drawing pages…</p>}
      {status === 'error' && <p className="text-sm text-destructive" role="alert">{CANT_SHOW}</p>}
      <p className="text-xs text-muted-foreground">Layout is close to Word’s but not exact; download for the original.</p>
      {/* allow-same-origin only: the page fills the frame, nothing inside it can run script or open windows. */}
      <iframe
        ref={frame}
        title="Word document"
        sandbox="allow-same-origin"
        className={cn('w-full rounded-lg border border-border bg-muted/40', status === 'error' && 'hidden')}
        style={{ height }}
      />
    </div>
  );
}

// ---- Excel --------------------------------------------------------------------------------

interface SheetData {
  name: string;
  rows: string[][];
  cols: number;
  truncated: boolean;
}

function SheetView({ bytes }: { bytes: ArrayBuffer }) {
  const [sheets, setSheets] = useState<SheetData[] | 'error' | null>(null);
  const [active, setActive] = useState(0);
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const XLSX = await import('xlsx');
        // Values as Excel formats them (dates, percentages); formulas are never evaluated here.
        const wb = XLSX.read(new Uint8Array(bytes), { type: 'array', cellHTML: false, cellFormula: false });
        const out = wb.SheetNames.map((name) => {
          const ws = wb.Sheets[name];
          const raw = ws ? (XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: false, defval: '', blankrows: true }) as unknown[][]) : [];
          return { name, ...clipSheet(raw) };
        });
        if (!cancelled) setSheets(out);
      } catch {
        if (!cancelled) setSheets('error');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bytes]);
  if (sheets === null) return <p className="text-sm text-muted-foreground" role="status">Reading the workbook…</p>;
  if (sheets === 'error' || sheets.length === 0) return <p className="text-sm text-destructive" role="alert">{CANT_SHOW}</p>;
  const sheet = sheets[Math.min(active, sheets.length - 1)]!;
  return (
    <div className="space-y-2">
      {sheets.length > 1 && (
        <div role="tablist" aria-label="Sheets" className="flex flex-wrap gap-1">
          {sheets.map((s, i) => (
            <button
              key={s.name}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={() => setActive(i)}
              className={cn('rounded-md border px-2.5 py-1 text-sm', i === active ? 'border-primary bg-primary/10 font-medium text-primary' : 'border-border hover:bg-accent')}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
      {sheet.truncated && (
        <p className="text-xs text-muted-foreground">Showing the first {SHEET_MAX_ROWS.toLocaleString('en-IN')} rows and {SHEET_MAX_COLS} columns; download for the rest.</p>
      )}
      <p className="text-xs text-muted-foreground">Values as Excel shows them. Charts, colours and formulas aren’t shown; download for those.</p>
      {sheet.rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">This sheet is empty.</p>
      ) : (
        <div className="max-h-[70vh] overflow-auto rounded-lg border border-border bg-card">
          <table className="border-collapse text-xs">
            <thead className="sticky top-0 bg-muted">
              <tr>
                <th className="sticky left-0 z-10 border border-border bg-muted px-2 py-1" />
                {Array.from({ length: sheet.cols }, (_, i) => (
                  <th key={i} scope="col" className="border border-border px-2 py-1 font-medium text-muted-foreground">{columnName(i)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sheet.rows.map((row, r) => (
                <tr key={r}>
                  <th scope="row" className="sticky left-0 border border-border bg-muted px-2 py-1 text-right font-medium text-muted-foreground">{r + 1}</th>
                  {row.map((cell, i) => (
                    <td key={i} className="max-w-72 truncate whitespace-nowrap border border-border px-2 py-1" title={cell.length > 40 ? cell : undefined}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---- PowerPoint ---------------------------------------------------------------------------

function SlidesView({ bytes }: { bytes: ArrayBuffer }) {
  const parsed = useMemo(() => {
    try {
      return pptxSlides(new Uint8Array(bytes));
    } catch {
      return null;
    }
  }, [bytes]);
  if (!parsed) return <p className="text-sm text-destructive" role="alert">{CANT_SHOW}</p>;
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        The text of each slide, in order. Pictures, charts and design aren’t shown; download the deck to see the slides as designed.
        {parsed.truncated ? ` Only the first ${SLIDES_MAX} slides are listed.` : ''}
      </p>
      <ol className="grid gap-3 lg:grid-cols-2">
        {parsed.slides.map((s) => (
          <li key={s.number} className="rounded-lg border border-border bg-card p-4">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Slide {s.number}</p>
            {s.paragraphs.length === 0 ? (
              <p className="text-sm italic text-muted-foreground">No text on this slide.</p>
            ) : (
              <div className="space-y-1.5 text-sm">
                {s.paragraphs.map((p, i) => (
                  <p key={i} className={cn('whitespace-pre-wrap', i === 0 && 'text-base font-semibold')}>{p}</p>
                ))}
              </div>
            )}
          </li>
        ))}
      </ol>
    </div>
  );
}
