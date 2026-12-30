// src/lib/emailTemplates.ts
// Why: pure helpers behind the email template editor and the Send email dialog, kept out
// of the components so they are unit-tested: cursor insertion for placeholder chips, an
// inline warning for unknown {tokens} (the API rejects them on save), the IST form ->
// NextRound payload mapping, and plain-words skip reasons.

import type { CandidateResult, DecisionSkipReason, EmailSkipReason, EmailTemplateKey, NextRoundInput } from '@exam/shared';
import { EMAIL_ATTACHMENT_MAX_BYTES, EMAIL_ATTACHMENT_TYPES } from '@exam/shared';
import { istInputToIso } from './istTime.js';

/** "1.2 MB" / "340 KB". */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Client-side check mirroring the API's upload rules. Returns an error message or null. */
export function attachmentFileError(file: { name: string; size: number }): string | null {
  const dot = file.name.lastIndexOf('.');
  const ext = dot >= 0 ? file.name.slice(dot).toLowerCase() : '';
  if (!(ext in EMAIL_ATTACHMENT_TYPES)) return 'Attach a PDF, Word, Excel, PowerPoint or ZIP file';
  if (file.size === 0) return 'The file is empty';
  if (file.size > EMAIL_ATTACHMENT_MAX_BYTES) return 'The file is larger than 5 MB';
  return null;
}

/** "firstName" or "{firstName}" -> "{firstName}". */
export function placeholderText(token: string): string {
  return token.startsWith('{') ? token : `{${token}}`;
}

/** Insert `token` at the selection (replacing it) and return the new text and caret position. */
export function insertAtCursor(text: string, start: number, end: number, token: string): { text: string; cursor: number } {
  const s = Math.max(0, Math.min(start, text.length));
  const e = Math.max(s, Math.min(end, text.length));
  return { text: text.slice(0, s) + token + text.slice(e), cursor: s + token.length };
}

/** Distinct {tokens} in the text that are not in `allowed` (names, with or without braces). */
export function unknownPlaceholders(text: string, allowed: readonly string[]): string[] {
  const ok = new Set(allowed.map((a) => a.replace(/^\{|\}$/g, '')));
  const found = new Set<string>();
  for (const m of text.matchAll(/\{([^{}\s]*)\}/g)) {
    if (!ok.has(m[1]!)) found.add(m[0]);
  }
  return [...found];
}

export interface NextRoundForm {
  name: string;
  mode: string;
  /** datetime-local value in IST. */
  scheduledAt: string;
  confirmBy: string;
  venue: string;
  link: string;
  linkLabel: string;
  instructions: string;
}

export const EMPTY_NEXT_ROUND: NextRoundForm = {
  name: '', mode: '', scheduledAt: '', confirmBy: '', venue: '', link: '', linkLabel: '', instructions: '',
};

/** Form -> API payload: blanks dropped, IST datetimes to ISO with offset. Undefined when nothing is filled. */
export function nextRoundPayload(f: NextRoundForm): NextRoundInput | undefined {
  const out: NextRoundInput = {};
  const text = (k: 'name' | 'mode' | 'venue' | 'link' | 'linkLabel' | 'instructions') => {
    const v = f[k].trim();
    if (v) out[k] = v;
  };
  (['name', 'mode', 'venue', 'link', 'linkLabel', 'instructions'] as const).forEach(text);
  const at = istInputToIso(f.scheduledAt);
  if (at) out.scheduledAt = at;
  const by = istInputToIso(f.confirmBy);
  if (by) out.confirmBy = by;
  return Object.keys(out).length ? out : undefined;
}

/** Client-side check mirroring the API: the link must be https. Returns an error message or null. */
export function nextRoundLinkError(link: string): string | null {
  const v = link.trim();
  if (!v) return null;
  try {
    new URL(v);
  } catch {
    return 'Enter a valid link';
  }
  return v.startsWith('https://') ? null : 'The link must start with https://';
}

export const SKIP_REASON_LABEL: Record<EmailSkipReason, string> = {
  NOT_FOUND: 'No longer exists',
  INELIGIBLE: 'Marked not eligible',
  NOT_SUBMITTED: 'Has not submitted the exam',
  NOT_SHORTLISTED: 'Is not shortlisted',
  NOT_REJECTED: 'Is not rejected',
  ALREADY_SENT: 'Already received this email',
  WRONG_ROUND: 'Not in a round this email fits',
  NO_WINDOW: 'Their drive has no start or end time',
  ALREADY_SUBMITTED: 'Already submitted the exam',
};

export function skipReasonLabel(reason: EmailSkipReason): string {
  return SKIP_REASON_LABEL[reason] ?? reason;
}

const DECISION_SKIP_LABEL: Record<DecisionSkipReason, string> = {
  NOT_FOUND: 'Not found',
  NOT_EVALUATED: 'Not evaluated yet',
  NOT_SUBMITTED: 'Project not submitted',
  ALREADY_DECIDED: 'Already has this result',
  HOD_DECIDES: 'The department HOD decides',
  OTHER_DEPARTMENT: 'Belongs to another department',
};

/** Why a candidate's result was not changed by a shortlist / reject. */
export function decisionSkipLabel(reason: DecisionSkipReason): string {
  return DECISION_SKIP_LABEL[reason] ?? reason;
}

/** The email that fits a candidate's result, preselected in "Send email". */
export function templateForResult(result: CandidateResult | null): EmailTemplateKey {
  return result ?? 'SUBMISSION_RECEIVED';
}

/** "Shortlist 12 candidates". The dialog passes the count it submitted, since the page clears its selection on success. */
export function decisionTitle(decision: CandidateResult, count: number, interview = false): string {
  const verb = decision === 'SHORTLISTED' ? (interview ? 'Select' : 'Shortlist') : 'Reject';
  return `${verb} ${count} candidate${count === 1 ? '' : 's'}`;
}

/** Which "next round" fields a template takes: SHORTLISTED all, INTERVIEW_INVITE the interview ones, EXAM_DETAILS and TIMING_UPDATED only instructions. */
export type NextRoundVariant = 'shortlist' | 'interview' | 'instructions';

export function nextRoundVariant(template: EmailTemplateKey): NextRoundVariant | null {
  if (template === 'SHORTLISTED') return 'shortlist';
  if (template === 'INTERVIEW_INVITE') return 'interview';
  if (template === 'EXAM_DETAILS' || template === 'TIMING_UPDATED') return 'instructions';
  return null;
}

/** The nextRound payload for a template; for EXAM_DETAILS and TIMING_UPDATED only the instructions go. */
export function nextRoundFor(template: EmailTemplateKey, f: NextRoundForm): NextRoundInput | undefined {
  const variant = nextRoundVariant(template);
  if (!variant) return undefined;
  if (variant === 'instructions') {
    const instructions = f.instructions.trim();
    return instructions ? { instructions } : undefined;
  }
  return nextRoundPayload(f);
}

/** What is still missing before the template can be sent (an interview invite needs a date and a venue), or null. */
export function nextRoundMissing(template: EmailTemplateKey, f: NextRoundForm): string | null {
  if (template !== 'INTERVIEW_INVITE') return null;
  if (!istInputToIso(f.scheduledAt)) return 'Enter the interview date and time';
  if (!f.venue.trim()) return 'Enter the interview venue';
  return null;
}
