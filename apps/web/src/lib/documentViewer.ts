// src/lib/documentViewer.ts
// Why: a DOCUMENT project round's file is read inside the app, because browsers
// either download a PDF (when their PDF viewer is off, as in some embedded
// browsers) or cannot show Office files at all. This module holds the pure parts:
// which renderer a file gets, PowerPoint slide text, and sheet sizing. The page
// does the drawing (pdf.js, docx-preview, SheetJS).

import { strFromU8, unzipSync } from 'fflate';

/** How a document is shown: pdf (pages), docx (Word pages), sheet (Excel tables), slides (PowerPoint text), none (download only). */
export type DocumentRenderer = 'pdf' | 'docx' | 'sheet' | 'slides' | 'none';

export function rendererFor(fileName: string): DocumentRenderer {
  const ext = /\.([^.]+)$/.exec(fileName)?.[1]?.toLowerCase() ?? '';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  // SheetJS reads the old binary .xls as well as .xlsx.
  if (ext === 'xlsx' || ext === 'xls') return 'sheet';
  if (ext === 'pptx') return 'slides';
  // .doc and .ppt are the old binary formats: nothing in the browser reads them well.
  return 'none';
}

/** In-app viewer page for a DOCUMENT round's file. */
export const documentViewerPath = (candidateId: string) => `/admin/candidates/${encodeURIComponent(candidateId)}/document`;

// ---- PowerPoint: the words on each slide ------------------------------------------------

export interface SlideText {
  number: number;
  /** One entry per paragraph that has text. */
  paragraphs: string[];
}

/** Larger slide decks are cut here (the rest is in the download). */
export const SLIDES_MAX = 300;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
    const k = e.toLowerCase();
    if (k.startsWith('#x')) return safeChar(parseInt(k.slice(2), 16), m);
    if (k.startsWith('#')) return safeChar(parseInt(k.slice(1), 10), m);
    return ENTITIES[k] ?? m;
  });
}

const safeChar = (code: number, fallback: string): string => {
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
};

/** The text of one slide's XML, paragraph by paragraph (<a:p> holding <a:t> runs). */
export function slideParagraphs(xml: string): string[] {
  const out: string[] = [];
  for (const p of xml.match(/<a:p[\s>][\s\S]*?<\/a:p>/g) ?? []) {
    const text = [...p.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXml(m[1] ?? '')).join('');
    if (text.trim() !== '') out.push(text);
  }
  return out;
}

/** Slide part paths in presentation order (presentation.xml + its rels), falling back to slide numbers. */
function slideOrder(files: Record<string, Uint8Array>): string[] {
  const all = Object.keys(files).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k));
  const byNumber = all.sort((a, b) => Number(/(\d+)\.xml$/.exec(a)?.[1]) - Number(/(\d+)\.xml$/.exec(b)?.[1]));
  const pres = files['ppt/presentation.xml'];
  const rels = files['ppt/_rels/presentation.xml.rels'];
  if (!pres || !rels) return byNumber;
  const targets = new Map<string, string>();
  for (const m of strFromU8(rels).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `ppt/${target}`);
  }
  const ordered = [...strFromU8(pres).matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)]
    .map((m) => targets.get(m[1] ?? ''))
    .filter((t): t is string => t !== undefined && t in files);
  return ordered.length > 0 ? ordered : byNumber;
}

/** Each slide's text from a .pptx; throws when the file is not a readable PowerPoint. */
export function pptxSlides(bytes: Uint8Array): { slides: SlideText[]; truncated: boolean } {
  const files = unzipSync(bytes, { filter: (f) => (f.name.startsWith('ppt/') && f.name.endsWith('.xml')) || f.name === 'ppt/_rels/presentation.xml.rels' });
  const order = slideOrder(files);
  if (order.length === 0) throw new Error('No slides found in this file.');
  const slides = order.slice(0, SLIDES_MAX).map((path, i) => ({ number: i + 1, paragraphs: slideParagraphs(strFromU8(files[path]!)) }));
  return { slides, truncated: order.length > SLIDES_MAX };
}

// ---- Excel: how much of a sheet is drawn ------------------------------------------------

export const SHEET_MAX_ROWS = 1000;
export const SHEET_MAX_COLS = 60;

/** Rows of cell text cut to the drawing limits, padded so every row has the same width. */
export function clipSheet(rows: unknown[][]): { rows: string[][]; cols: number; truncated: boolean } {
  const kept = rows.slice(0, SHEET_MAX_ROWS);
  const width = Math.min(SHEET_MAX_COLS, kept.reduce((w, r) => Math.max(w, r.length), 0));
  const text = (v: unknown): string => (v === null || v === undefined ? '' : String(v));
  return {
    rows: kept.map((r) => Array.from({ length: width }, (_, i) => text(r[i]))),
    cols: width,
    truncated: rows.length > SHEET_MAX_ROWS || rows.some((r) => r.length > SHEET_MAX_COLS),
  };
}

/** Spreadsheet column letters: 0 → A, 25 → Z, 26 → AA. */
export function columnName(index: number): string {
  let n = index + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
