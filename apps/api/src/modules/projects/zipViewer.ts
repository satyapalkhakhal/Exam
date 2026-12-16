// modules/projects/zipViewer.ts
// Reads a submitted project zip for the admin project viewer: the file list from
// the central directory (nothing is decompressed), and one file's text.
//
// Candidate zips are untrusted. Nothing is written to disk and nothing is run;
// only the requested entry is inflated, into a buffer of the size the central
// directory declares (fflate does not grow a given output buffer, so a lying
// entry is cut short, not inflated without bound), and only when that size is
// within maxBytes.

import { unzipSync, type UnzipFileInfo } from 'fflate';
import type { ProjectFileContentDto, ProjectFileEntryDto } from '@exam/shared';

export class ZipUnreadableError extends Error {}

/** OS clutter that is never part of a project. */
const NOISE = [/^__MACOSX\//, /(^|\/)\.DS_Store$/, /(^|\/)Thumbs\.db$/];

const cleanPath = (name: string): string => name.replace(/\\/g, '/').replace(/^\/+/, '');
const isListed = (path: string): boolean => path !== '' && !path.endsWith('/') && !NOISE.some((re) => re.test(path));

function scan(buf: Uint8Array, visit: (info: UnzipFileInfo, path: string) => boolean): Record<string, Uint8Array> {
  try {
    return unzipSync(buf, { filter: (info) => visit(info, cleanPath(info.name)) });
  } catch {
    throw new ZipUnreadableError('The project zip could not be read.');
  }
}

/** Every file in the zip (folders and OS clutter left out), sorted by path, at most maxFiles. */
export function listZipFiles(buf: Uint8Array, maxFiles: number): { files: ProjectFileEntryDto[]; truncated: boolean } {
  const files: ProjectFileEntryDto[] = [];
  let truncated = false;
  scan(buf, (info, path) => {
    if (!isListed(path)) return false;
    if (files.length >= maxFiles) truncated = true;
    else files.push({ path, size: info.originalSize });
    return false;
  });
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { files, truncated };
}

/** UTF-8 text with no NUL bytes, or null (binary). A leading BOM is dropped. */
export function decodeText(bytes: Uint8Array): string | null {
  if (bytes.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return null;
  }
}

/** One file's text, or why it is not shown. null when the zip has no such file. */
export function readZipFile(buf: Uint8Array, path: string, maxBytes: number): ProjectFileContentDto | null {
  let found: { size: number } | null = null;
  const out = scan(buf, (info, p) => {
    if (found || p !== path || !isListed(p)) return false;
    found = { size: info.originalSize };
    return info.originalSize <= maxBytes;
  });
  const entry = found as { size: number } | null;
  if (!entry) return null;
  if (entry.size > maxBytes) return { path, size: entry.size, content: null, skipped: 'TOO_LARGE' };
  const bytes = Object.values(out)[0] ?? new Uint8Array();
  const content = decodeText(bytes);
  return content === null
    ? { path, size: entry.size, content: null, skipped: 'BINARY' }
    : { path, size: entry.size, content, skipped: null };
}
