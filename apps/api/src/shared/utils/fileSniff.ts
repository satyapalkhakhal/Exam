// shared/utils/fileSniff.ts
// What an upload really is, from its leading bytes (the extension and the
// browser's MIME type are client claims). Plus the one place a user-supplied
// file name is made safe for a Content-Disposition header.

export type SniffedKind = 'pdf' | 'ole' | 'zip' | 'zip-empty';

const startsWith = (head: Buffer, sig: number[]) => head.length >= sig.length && sig.every((b, i) => head[i] === b);

export function sniff(head: Buffer): SniffedKind | null {
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46])) return 'pdf'; // %PDF
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole'; // .doc (OLE2)
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) return 'zip'; // .zip, .docx
  if (startsWith(head, [0x50, 0x4b, 0x05, 0x06])) return 'zip-empty'; // an empty zip
  return null;
}

/** The base name only, without control characters, quotes or backslashes; ≤ 120 chars; 'download' when nothing is left. */
export function safeDispositionName(name: string): string {
  const base = name.split(/[/\\]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = base.replace(/[\u0000-\u001f\u007f"\\]/g, '').trim().slice(0, 120);
  return clean === '' ? 'download' : clean;
}
