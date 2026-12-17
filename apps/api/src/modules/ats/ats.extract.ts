// modules/ats/ats.extract.ts
// Resume bytes -> plain text, kept verbatim: no rewording, no spelling fixes,
// only whitespace tidied (runs of spaces collapsed, line breaks kept so
// sections and evidence lines survive). PDF through unpdf (pdf.js), DOCX by
// reading word/document.xml out of the zip. Legacy .doc (OLE) is not parsed.

import { unzipSync, strFromU8 } from 'fflate';

export type ExtractResult = { kind: 'ok'; text: string } | { kind: 'unsupported' } | { kind: 'empty' };

const PDF = 'application/pdf';
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** Collapse spaces/tabs inside lines, trim each line, drop runs of blank lines. Words are untouched. */
export function tidyWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/ /g, ' ')
    .split('\n')
    .map((l) => l.replace(/[ \t\f\v]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    }
    return ENTITIES[e.toLowerCase()] ?? '';
  });

/** word/document.xml -> text: one line per paragraph, tabs and breaks kept. */
export function docxXmlToText(xml: string): string {
  const body = xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:(br|cr)\b[^>]*\/>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    // Text runs only: drop deleted-revision text and field instructions.
    .replace(/<w:delText\b[^>]*>[\s\S]*?<\/w:delText>/g, '')
    .replace(/<w:instrText\b[^>]*>[\s\S]*?<\/w:instrText>/g, '')
    .replace(/<[^>]+>/g, '');
  return decodeXml(body);
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(bytes);
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    return (Array.isArray(text) ? text : [text]).join('\n\n');
  } finally {
    await (pdf as unknown as { destroy?: () => Promise<void> }).destroy?.().catch(() => undefined);
  }
}

function docxText(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' });
  const xml = files['word/document.xml'];
  return xml ? docxXmlToText(strFromU8(xml)) : '';
}

export async function extractResumeText(bytes: Uint8Array, mimeType: string): Promise<ExtractResult> {
  let raw: string;
  if (mimeType === PDF) raw = await pdfText(bytes);
  else if (mimeType === DOCX) raw = docxText(bytes);
  else return { kind: 'unsupported' };
  const text = tidyWhitespace(raw);
  // A scanned (image-only) PDF yields no words: say so rather than scoring 0.
  return /[\p{L}\p{N}]{2,}/u.test(text) ? { kind: 'ok', text } : { kind: 'empty' };
}

/** Same extraction for any uploaded PDF/DOCX (question papers, JDs). */
export const extractDocumentText = extractResumeText;
