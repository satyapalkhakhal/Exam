// src/lib/projectDocument.ts
// Why: a DOCUMENT project round (non-tech job profiles) takes one PDF, Word,
// PowerPoint or Excel file. The same rules as the server, checked before the
// upload starts so a wrong pick fails at once instead of after the transfer.

import { PROJECT_DOCUMENT_EXTS, PROJECT_DOCUMENT_MAX_BYTES } from '@exam/shared';

/** The file picker's accept list. */
export const DOCUMENT_ACCEPT = PROJECT_DOCUMENT_EXTS.join(',');

/** Why a picked document is refused before upload, or null when it may go. */
export function documentProblem(file: { name: string; size: number }): string | null {
  const ext = /\.[^.]+$/.exec(file.name)?.[0]?.toLowerCase() ?? '';
  if (!(PROJECT_DOCUMENT_EXTS as readonly string[]).includes(ext)) return 'Choose a PDF, Word, PowerPoint or Excel file.';
  if (file.size > PROJECT_DOCUMENT_MAX_BYTES) return `The file is larger than ${PROJECT_DOCUMENT_MAX_BYTES / (1024 * 1024)} MB.`;
  return null;
}
