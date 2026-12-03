// shared/utils/fileName.ts
// Uploaded-file helpers shared by email attachments and student documents.

import path from 'node:path';

/**
 * Multer hands over the name as latin1; restore UTF-8, drop any path and control
 * characters, and cap the length (keeping the extension).
 */
export function cleanFileName(raw: string, fallbackStem = 'attachment'): string {
  const latin1Only = !/[^\u0000-\u00ff]/.test(raw);
  const utf8 = latin1Only ? Buffer.from(raw, 'latin1').toString('utf8') : raw;
  const name = (utf8.includes('\uFFFD') ? raw : utf8)
    .split(/[\\/]/)
    .pop()!
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f"<>|:*?]/g, '')
    .trim();
  const ext = path.extname(name);
  const stem = name.slice(0, name.length - ext.length).slice(0, 150).trim();
  return `${stem || fallbackStem}${ext.toLowerCase()}`;
}

// Leading bytes per stored type: PDF, OLE2 (.doc), ZIP container (.docx/.xlsx/.pptx/.zip).
const MAGIC: Record<string, number[]> = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46],
  'application/msword': [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1],
};
const ZIP = [0x50, 0x4b, 0x03, 0x04];

/** True when the buffer starts with the signature expected for this MIME type (ZIP for Office/zip). */
export function contentMatchesType(buf: Buffer, mimeType: string): boolean {
  const sig = MAGIC[mimeType] ?? ZIP;
  return buf.length >= sig.length && sig.every((b, i) => buf[i] === b);
}
