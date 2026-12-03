// src/lib/zipFolder.ts
// Why: "Choose folder" on the project page zips the folder in the browser so
// the server stores one zip per submission (design §4). Dependency and build
// folders are skipped (they are huge and rebuildable); the 100 MB cap is checked
// on the input size before anything is read, so a low-end laptop is not asked
// to compress a 2 GB folder first. Compression runs on the main thread
// (streaming Zip + ZipDeflate, one file at a time, yielding between files):
// fflate's async zip() spawns blob: Workers, which the site's CSP blocks.

import { Zip, ZipDeflate } from 'fflate';

export const PROJECT_MAX_BYTES = 100 * 1024 * 1024;
export const SKIP_DIRS = ['node_modules', '.git', 'venv', '.venv', '__pycache__', 'dist', 'build', '.next', 'target'];

export class TooLargeError extends Error {
  constructor(public readonly bytes: number) {
    super('This folder is larger than 100 MB even after skipping dependency and build folders. Remove large files, or zip it yourself and upload the .zip.');
    this.name = 'TooLargeError';
  }
}

const pathOf = (f: File): string => (f.webkitRelativePath || f.name).replace(/^\/+/, '');

/** The skipped folder name a path falls under, or null. Only folder segments count, not the file name. */
function skippedDir(path: string): string | null {
  const dirs = path.split('/').slice(0, -1);
  return dirs.find((d) => SKIP_DIRS.includes(d)) ?? null;
}

export async function zipFolder(
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<{ blob: Blob; skipped: string[] }> {
  const skipped = new Set<string>();
  const kept: File[] = [];
  for (const f of files) {
    const dir = skippedDir(pathOf(f));
    if (dir) skipped.add(dir);
    else kept.push(f);
  }
  if (kept.length === 0) throw new Error('There are no files to upload in this folder (after skipping dependency and build folders).');
  const bytes = kept.reduce((n, f) => n + f.size, 0);
  if (bytes > PROJECT_MAX_BYTES) throw new TooLargeError(bytes);

  const chunks: Uint8Array[] = [];
  let failure = null as Error | null;
  const archive = new Zip((err, chunk) => {
    if (err) failure = err;
    else chunks.push(chunk);
  });
  let done = 0;
  for (const f of kept) {
    const entry = new ZipDeflate(pathOf(f), { level: 6 });
    archive.add(entry);
    entry.push(new Uint8Array(await f.arrayBuffer()), true);
    if (failure) throw failure;
    onProgress?.(++done, kept.length);
    // Let the page repaint (progress bar) between files.
    await new Promise((r) => setTimeout(r, 0));
  }
  archive.end();
  if (failure) throw failure;
  return { blob: new Blob(chunks as BlobPart[], { type: 'application/zip' }), skipped: [...skipped] };
}

/**
 * The files picked in a file input, copied out before the input is cleared (so
 * the same folder can be picked again). Chrome empties the FileList a handler
 * holds when the input's value is cleared, so the copy must come first.
 */
export function takePickedFiles(input: HTMLInputElement | null): File[] {
  if (!input?.files) return [];
  const files = Array.from(input.files);
  input.value = '';
  return files;
}
