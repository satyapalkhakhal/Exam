// modules/messaging/candidateEmails.ts
// Candidate notification emails, sent manually from the admin panel
// (docs/email-templates.md):
// - buildSubmissionEmail: confirms an exam was received (manual or auto submit).
// - buildShortlistEmail: tells a shortlisted candidate they qualified for the
//   next round.
// - buildRejectionEmail: tells a candidate they were not selected.
// - buildAssignmentEmail: sends a shortlisted candidate their Round 2 project
//   assignment (the file goes as an attachment; the email names it).
// - buildRoundDetailsEmail: exam details or interview invite for the candidate's round.
// - buildTimingUpdatedEmail: tells a candidate their online round has new times.
// Each returns { subject, html, text }, the shape sendEmail takes. The subject
// and the body paragraphs come from an editable template { subject, body } with
// {placeholder} tokens (the built-in defaults below when none is given); the
// branded layout, details table, link button, instruction list and sign-off
// are always added here. The template text and every substituted value are
// HTML-escaped, so an admin cannot inject markup. A placeholder with no value
// renders empty. Candidates never see marks, scores or rankings in any email; the
// Shortlisted email's "Your assessment" card shows submission details only.
// Times are shown in IST.
// The HTML is table-based with inline styles so it renders in Gmail/Outlook.
//
// Look (approved mockup 2026-11-05): Arihant Capital header with a purple-to-green
// rule, purple headings and buttons, and on the two outcome emails a horizontal
// ArihantPlus strip as the last row. The header is text only. The strip's only
// image is the ArihantPlus icon, hot-linked from arihantplus.com (PLUS_ICON_URL);
// when an email app blocks images, its alt text and the name beside it still read.

import type { EmailTemplateKey, JobProfileType } from '@exam/shared';

export interface EmailContent {
  subject: string;
  html: string;
  text: string;
}

export interface EmailTemplate {
  subject: string;
  body: string;
}

export const DEFAULT_HR_CONTACT = 'hrd@arihantcapital.com';
const BRAND = 'Arihant Capital';
const PRODUCT = 'Arihant Capital Recruitment Assessment';

// ArihantPlus palette (matches the web banner).
const C = {
  primary: '#5b22a3',
  purple: '#a35fe0',
  green: '#00a84f',
  ink: '#1d1530',
  muted: '#5e5670',
  faint: '#7a7388',
  lav: '#f6effe',
  lav2: '#ead9fb',
  line: '#ece6f4',
  page: '#f4f2f8',
  okBg: '#e3f7ec',
  okInk: '#007a3a',
} as const;
const FONT = 'Arial,Helvetica,sans-serif';
const RISK_LINE = 'Investments in securities markets are subject to market risks. Read all related documents carefully before investing.';
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.msf.acml';
const APP_STORE_URL = 'https://apps.apple.com/in/app/arihant-plus/id1643484698';
const WEB_TRADING_URL = 'https://web.arihantplus.com';
/** Where candidates sign in to see their result (both outcome emails link to it). */
const RESULT_PORTAL_URL = 'https://onlineexam.arihantplus.com/login';
const RESULT_PORTAL_LINE = 'You can now check your result by logging in to the portal using your registered email ID and OTP.';
/** Public 32x32 ArihantPlus icon (the A+ mark), hot-linked so the exam site needs no public image URL. */
const PLUS_ICON_URL = 'https://www.arihantplus.com/favicon.ico?favicon.41oegf56223-1.ico';

// ---- helpers ------------------------------------------------------------------

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** e.g. "3 Nov 2026, 2:05 pm IST". */
export function formatIst(at: Date): string {
  const s = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(at);
  return `${s} IST`;
}

// ---- placeholders ---------------------------------------------------------------

const TOKEN = /\{([A-Za-z][A-Za-z0-9]*)\}/g;

/** Tokens in `text` that are not in `allowed` (each listed once, in order of appearance). */
export function unknownPlaceholders(text: string, allowed: readonly string[]): string[] {
  const found = new Set<string>();
  for (const m of text.matchAll(TOKEN)) if (!allowed.includes(m[1]!)) found.add(m[1]!);
  return [...found];
}

/** Single-pass substitution: a missing value renders empty and substituted text is never re-scanned. */
export function fillPlaceholders(text: string, values: Record<string, string | undefined>): string {
  return text.replace(TOKEN, (_m, name: string) => values[name] ?? '');
}

const bodyParagraphs = (body: string): string[] =>
  body
    .split(/\r?\n[ \t]*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);

const oneLine = (subject: string): string => subject.replace(/\s*[\r\n]+\s*/g, ' ').trim();

const firstName = (fullName: string): string => fullName.trim().split(/\s+/)[0] || 'Candidate';

type Row = [label: string, value: string];

/** "52 min 30 s", "1 h 5 min", "40 s"; empty when either time is missing (same wording as the receipt page). */
function timeTaken(startedAt: Date | null, submittedAt: Date | null): string {
  if (!startedAt || !submittedAt) return '';
  const s = Math.max(0, Math.round((submittedAt.getTime() - startedAt.getTime()) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return sec > 0 ? `${m} min ${sec} s` : `${m} min`;
  return `${sec} s`;
}

function rowsHtml(rows: Row[]): string {
  return rows
    .map(([label, value], i) => {
      const b = i < rows.length - 1 ? `border-bottom:1px solid ${C.line};` : '';
      return (
        '<tr>' +
        `<td style="padding:10px 14px;background:${C.lav};color:${C.muted};font-size:13px;width:40%;${b}">${escapeHtml(label)}</td>` +
        `<td style="padding:10px 14px;color:${C.ink};font-size:13px;font-weight:bold;${b}">${escapeHtml(value)}</td>` +
        '</tr>'
      );
    })
    .join('');
}

function detailsTableHtml(rows: Row[]): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid ${C.line};border-radius:8px;border-collapse:separate;margin:0 0 20px;overflow:hidden">${rowsHtml(rows)}</table>`;
}

const detailsText = (rows: Row[]): string => rows.map(([l, v]) => `  ${l}: ${v}`).join('\n');

const paragraphsHtml = (ps: string[]): string =>
  ps.map((p) => `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:${C.ink}">${p}</p>`).join('');

const sectionLabelHtml = (t: string): string =>
  `<p style="margin:22px 0 8px;font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${C.muted}">${escapeHtml(t)}</p>`;

function buttonHtml(href: string, label: string): string {
  return `<p style="margin:4px 0 22px"><a href="${escapeHtml(href)}" style="display:inline-block;background:${C.primary};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:8px">${escapeHtml(label)}</a></p>`;
}

/** Fixed block on both outcome emails, so it stays even when HR edits the template text. */
function resultPortalHtml(): string {
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.lav};border:1px solid ${C.lav2};border-radius:10px;margin:4px 0 20px"><tr><td style="padding:14px 16px">` +
    `<div style="font-size:14px;line-height:1.6;color:${C.ink}">${escapeHtml(RESULT_PORTAL_LINE)}</div>` +
    `<div style="font-size:14px;line-height:1.6;color:${C.ink};margin-top:6px"><b>Result Portal:</b> <a href="${RESULT_PORTAL_URL}" style="color:${C.primary};font-weight:bold">${RESULT_PORTAL_URL}</a></div>` +
    '</td></tr></table>'
  );
}

const resultPortalText = (): string => `${RESULT_PORTAL_LINE}\n\nResult Portal: ${RESULT_PORTAL_URL}`;

// ---- ArihantPlus strip (last row of the outcome emails) ------------------------

function chipHtml(label: string, featured = false): string {
  const look = featured
    ? `background:${C.primary};color:#ffffff;border:1px solid ${C.primary};`
    : `background:#ffffff;color:${C.ink};border:1px solid ${C.lav2};`;
  return `<span style="display:inline-block;${look}border-radius:999px;padding:4px 10px;margin:0 6px 6px 0;font-size:12px;font-weight:bold;white-space:nowrap">${escapeHtml(label)}</span>`;
}

function storeButtonHtml(href: string, top: string, label: string): string {
  return (
    `<a href="${href}" style="display:block;width:128px;background:#16101f;color:#ffffff;text-decoration:none;border-radius:8px;padding:7px 12px;margin:0 0 8px auto;text-align:left;font-family:${FONT}">` +
    `<span style="display:block;font-size:9px;letter-spacing:.5px;text-transform:uppercase;opacity:.75">${top}</span>` +
    `<span style="display:block;font-size:13px;font-weight:bold">${label}</span></a>`
  );
}

function plusStripHtml(): string {
  // Icon (A+ mark) beside the name spelled out in text, so it still reads with images blocked.
  const brand =
    '<table role="presentation" cellpadding="0" cellspacing="0"><tr>' +
    `<td style="padding-right:10px"><img src="${PLUS_ICON_URL}" width="32" height="32" alt="ArihantPlus" style="display:block;border:0;width:32px;height:32px"></td>` +
    `<td style="font-size:17px;font-weight:bold;color:${C.ink}">Arihant<span style="color:${C.green};font-size:13px;letter-spacing:1px;padding-left:2px">PLUS</span></td>` +
    '</tr></table>';
  return (
    `<tr><td style="padding:20px 28px 18px;background:${C.lav};background-image:linear-gradient(100deg,#faf5ff 0%,#e7d4fa 100%);border-top:1px solid ${C.lav2}">` +
    '<table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>' +
    '<td valign="middle" style="padding-right:14px">' +
    brand +
    `<div style="font-size:10px;font-weight:bold;letter-spacing:1.1px;text-transform:uppercase;color:${C.muted};margin-top:8px">Trading &amp; investing app by Arihant Capital</div>` +
    `<div style="font-size:13px;line-height:1.55;color:${C.muted};margin:10px 0 10px"><b style="color:${C.primary}">Algo Trading</b> with Quantlab, Stratzy and Trade Bridge, plus stocks, F&amp;O, IPO and mutual funds in one app.</div>` +
    chipHtml('Algo Trading', true) +
    ['F&O', 'IPO & NCD', 'Mutual Funds & SIP', 'Research', 'Commodity'].map((c) => chipHtml(c)).join('') +
    '</td>' +
    '<td valign="middle" align="right" width="140">' +
    storeButtonHtml(PLAY_STORE_URL, 'Get it on', 'Google Play') +
    storeButtonHtml(APP_STORE_URL, 'Download on the', 'App Store') +
    `<a href="${WEB_TRADING_URL}" style="display:block;text-align:right;font-size:12px;font-weight:bold;color:${C.primary};text-decoration:none">web.arihantplus.com &rarr;</a>` +
    '</td>' +
    '</tr></table>' +
    `<div style="font-size:10.5px;line-height:1.45;color:${C.muted};margin-top:12px">${escapeHtml(RISK_LINE)}</div>` +
    '</td></tr>'
  );
}

const plusStripText = (): string =>
  [
    '---',
    'ArihantPlus, the trading & investing app by Arihant Capital',
    'Algo Trading with Quantlab, Stratzy and Trade Bridge, plus stocks, F&O, IPO and mutual funds in one app.',
    `Google Play: ${PLAY_STORE_URL}`,
    `App Store: ${APP_STORE_URL}`,
    `Web: ${WEB_TRADING_URL}`,
    RISK_LINE,
  ].join('\n');

// ---- shared shell ----------------------------------------------------------------

/** Header, body, footer and (outcome emails) the ArihantPlus strip. `bodyHtml` must already be escaped. */
function layout(opts: {
  preheader: string;
  heading: string;
  bodyHtml: string;
  contact: string;
  pill?: string;
  plusStrip?: boolean;
}): string {
  const pill = opts.pill
    ? `<span style="display:inline-block;font-size:11px;font-weight:bold;letter-spacing:.8px;text-transform:uppercase;color:${C.okInk};background:${C.okBg};border-radius:999px;padding:4px 10px;margin-bottom:12px">${escapeHtml(opts.pill)}</span>`
    : '';
  return (
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
    `<body style="margin:0;padding:0;background:${C.page}">` +
    `<div style="display:none;max-height:0;overflow:hidden">${escapeHtml(opts.preheader)}</div>` +
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.page};padding:24px 12px;font-family:${FONT}"><tr><td align="center">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" width="600" style="max-width:600px;width:100%;background:#ffffff;border-radius:12px;overflow:hidden;border:1px solid ${C.line};font-family:${FONT}">` +
    // header: text only (no logo image until there is a public URL for one)
    '<tr><td style="padding:20px 28px"><table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr>' +
    `<td style="font-size:17px;font-weight:bold;color:${C.ink}">${BRAND}<div style="font-size:12px;font-weight:normal;color:${C.muted};margin-top:2px">Talent Acquisition</div></td>` +
    '</tr></table></td></tr>' +
    `<tr><td style="height:4px;line-height:4px;font-size:0;background:${C.purple};background-image:linear-gradient(90deg,${C.purple},${C.green})">&nbsp;</td></tr>` +
    // body
    '<tr><td style="padding:28px 28px 8px">' +
    pill +
    `<h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;color:${C.primary}">${escapeHtml(opts.heading)}</h1>` +
    opts.bodyHtml +
    '</td></tr>' +
    // footer
    `<tr><td style="padding:16px 28px 20px;background:#faf8fc;border-top:1px solid ${C.line};font-size:12px;line-height:1.6;color:${C.faint}">` +
    `Questions? Write to <a href="mailto:${escapeHtml(opts.contact)}" style="color:${C.primary}">${escapeHtml(opts.contact)}</a>.<br>` +
    `This is an automated message from the ${PRODUCT}. Please do not reply to this email.` +
    '</td></tr>' +
    (opts.plusStrip ? plusStripHtml() : '') +
    '</table></td></tr></table></body></html>'
  );
}

/** Escaped paragraphs; a single newline inside one becomes a line break. */
const templateParagraphsHtml = (ps: string[]): string => paragraphsHtml(ps.map((p) => escapeHtml(p).replace(/\r?\n/g, '<br>')));

const textFooter = (contact: string, plusStrip = false) =>
  `Questions? Write to ${contact}.\nThis is an automated message from the ${PRODUCT}. Please do not reply to this email.` +
  (plusStrip ? `\n\n${plusStripText()}` : '');

// ---- built-in templates -----------------------------------------------------------

export const DEFAULT_EMAIL_TEMPLATES: Record<EmailTemplateKey, EmailTemplate> = {
  SUBMISSION_RECEIVED: {
    subject: 'We have received your exam submission — {role}',
    body: [
      'Dear {firstName},',
      'Thank you for taking the {role} assessment. Your answers have been saved and submitted, and no further changes can be made.',
      'Our team will now review every submission. If you are shortlisted for the next round, we will contact you by email with the details. ' +
        'There is no need to take any action in the meantime.',
      'Please keep this email for your records; quote your candidate code if you contact us.',
    ].join('\n\n'),
  },
  SHORTLISTED: {
    subject: 'Congratulations! You have been shortlisted for the {roundName} — {role}',
    body: [
      'Dear {firstName},',
      'We are pleased to let you know that, based on your written assessment for the {role} role, you have been shortlisted for the {roundName}.',
      'Your submission summary is below, followed by what happens next.',
    ].join('\n\n'),
  },
  REJECTED: {
    subject: 'Update on your application — {role}',
    body: [
      'Dear {firstName},',
      'Thank you for your interest in the {role} role at Arihant Capital and for the time you put into the written assessment.',
      'After careful review, we will not be moving forward with your application at this time. This decision was not easy, given the strength of the applications we received.',
      'We will keep your details on file and may contact you about future openings that match your profile.',
      'We wish you every success.',
    ].join('\n\n'),
  },
  // Role-neutral wording from HR (2026-11-25); the assignment itself is the attached file.
  ASSIGNMENT: {
    subject: 'Congratulations! You are shortlisted for Round 2 — {role}',
    body: [
      'Dear {fullName},',
      'Congratulations!',
      'You have successfully cleared Round 1 of our selection process for the {role} role and have been shortlisted for Round 2.',
      'As part of the next round, we will be evaluating your practical skills through a profile-specific project assignment.',
      [
        'The objective of this round is to understand:',
        '• Practical Knowledge: How effectively you can apply your technical knowledge to real-world problems.',
        '• Problem-Solving Ability: How you analyse challenges and approach solutions.',
        '• Thinking & Innovation: Your ability to think independently, explore ideas and come up with innovative solutions.',
        '• Execution Capability: How you plan, design, develop and implement the assigned project.',
        '• Ownership: How you take responsibility for the project and drive it towards completion.',
      ].join('\n'),
      'Your project assignment, based on your profile, is attached to this email along with the scope, requirements and submission guidelines.',
      'We are not just evaluating the final output; we are equally interested in understanding your thought process, approach, decision-making, technical depth and how you arrive at a solution.',
      'Please ensure that the work submitted is your own and that you are prepared to explain your approach and implementation during the next evaluation round.',
      'We wish you all the best for Round 2!',
    ].join('\n\n'),
  },
  // BRD 2.0: HR sends the round's details once the HOD has qualified the candidate and they are in the drive.
  EXAM_DETAILS: {
    subject: 'Your {roundName} details — {role}',
    body: [
      'Dear {firstName},',
      'Congratulations on qualifying for the {roundName} of our selection process for the {role} role.',
      'The {roundName} is an online assessment. Please log in to the exam portal with your registered email ID and OTP during the window below. ' +
        'Use a laptop or desktop with a stable internet connection, and allow location access when asked.',
      'If you have any questions, write to us at {contactEmail} and quote your candidate code.',
    ].join('\n\n'),
  },
  INTERVIEW_INVITE: {
    subject: 'Invitation to a face-to-face interview — {role}',
    body: [
      'Dear {firstName},',
      'Congratulations! You have qualified for the {roundName}: a face-to-face interview for the {role} role.',
      'The interview details are below. Please arrive 15 minutes early and carry a government photo ID, a printed copy of your resume and this email.',
      'Please confirm your attendance by replying to {contactEmail}.',
    ].join('\n\n'),
  },
  // Any online round, Round 1 included, so nothing here says the candidate qualified. The new
  // times are in a fixed box above this text, so a blank start or end never leaves a gap in it.
  TIMING_UPDATED: {
    subject: 'Revised timing: {roundName} — {role}',
    body: [
      'Dear {firstName},',
      'The timing of your {roundName} for the {role} role has changed. Please follow the new timing shown above and ignore the timing in our earlier email.',
      'Log in to the exam portal with your registered email ID and OTP during the new timing. Use a laptop or desktop with a stable internet connection, and allow location access when asked.',
      'We are sorry for the inconvenience. If you have any questions, write to us at {contactEmail} and quote your candidate code.',
    ].join('\n\n'),
  },
};

interface CommonParams {
  fullName: string;
  candidateCode: string;
  jobRoleName: string;
  /** Internship adds "(Internship)" to the Role row (spec 2026-11-10); omitted = placement. */
  jobProfileType?: JobProfileType;
  /** Set only when the job profile has more than one round: adds a Round row. */
  roundNumber?: number | null;
  /** HR contact shown in the footer; defaults to DEFAULT_HR_CONTACT. */
  contactEmail?: string;
}

const commonValues = (p: CommonParams, contact: string): Record<string, string> => ({
  firstName: firstName(p.fullName),
  fullName: p.fullName,
  role: p.jobRoleName,
  candidateCode: p.candidateCode,
  contactEmail: contact,
});

const SIGN_OFF_TEAM = `Talent Acquisition Team, ${BRAND}`;

/** The details card's first rows: Role (with "(Internship)" when it is one), then Round when known. */
const roleRows = (p: CommonParams): Row[] => [
  ['Role', p.jobProfileType === 'INTERNSHIP' ? `${p.jobRoleName} (Internship)` : p.jobRoleName],
  ...(p.roundNumber !== undefined && p.roundNumber !== null ? ([['Round', `Round ${p.roundNumber}`]] as Row[]) : []),
];

// ---- 1. Submission received -----------------------------------------------------

/** How the exam was submitted, in the candidate's words. */
function submissionHow(t: 'MANUAL' | 'AUTO' | 'PROCTOR'): string {
  if (t === 'AUTO') return 'Submitted automatically when the time ran out';
  if (t === 'PROCTOR') return 'Ended while paused by camera proctoring';
  return 'Submitted by you';
}

export interface SubmissionEmailParams extends CommonParams {
  submittedAt: Date;
  /** AUTO when the timer ran out; PROCTOR when ended while paused by camera proctoring. */
  submitType: 'MANUAL' | 'AUTO' | 'PROCTOR';
  answeredCount: number;
  questionCount: number;
}

export function buildSubmissionEmail(p: SubmissionEmailParams, template: EmailTemplate = DEFAULT_EMAIL_TEMPLATES.SUBMISSION_RECEIVED): EmailContent {
  const contact = p.contactEmail ?? DEFAULT_HR_CONTACT;
  const submittedAt = formatIst(p.submittedAt);
  const values = {
    ...commonValues(p, contact),
    submittedAt,
    answeredCount: String(p.answeredCount),
    questionCount: String(p.questionCount),
  };
  const subject = oneLine(fillPlaceholders(template.subject, values));
  const paras = bodyParagraphs(fillPlaceholders(template.body, values));
  const how = submissionHow(p.submitType);
  const rows: Row[] = [
    ...roleRows(p),
    ['Candidate code', p.candidateCode],
    ['Submitted at', submittedAt],
    ['Submission', how],
    ['Questions answered', `${p.answeredCount} of ${p.questionCount}`],
  ];

  const html = layout({
    preheader: `Your ${p.jobRoleName} assessment was submitted on ${submittedAt}.`,
    heading: 'Submission received',
    contact,
    bodyHtml:
      templateParagraphsHtml(paras) +
      detailsTableHtml(rows) +
      paragraphsHtml([`Best wishes,<br>${SIGN_OFF_TEAM}`]),
  });
  const text = [...paras.flatMap((x) => [x, '']), detailsText(rows), '', `Best wishes,\n${SIGN_OFF_TEAM}`, '', textFooter(contact)].join('\n');
  return { subject, html, text };
}

// ---- 2. Shortlisted for the next round -------------------------------------------

export interface NextRoundDetails {
  /** e.g. "Technical interview". Defaults to "next round" in {roundName}. */
  name?: string;
  /** e.g. "Video call (Google Meet)" or "In person". */
  mode?: string;
  scheduledAt?: Date;
  /** Address for an in-person round. */
  venue?: string;
  /** Meeting or booking link; shown as a button. Must be https. */
  link?: string;
  /** Label for the button; defaults to "Join / confirm". */
  linkLabel?: string;
  /** Free text, one paragraph per line (what to bring, duration, panel…). */
  instructions?: string;
  /** Ask the candidate to confirm by this time. */
  confirmBy?: Date;
}

/** The candidate's submission details (never marks or a score). */
export interface AssessmentSummary {
  startedAt: Date | null;
  submittedAt: Date | null;
  submitType: 'MANUAL' | 'AUTO' | 'PROCTOR' | null;
  answeredCount: number;
  questionCount: number;
}

export interface ShortlistEmailParams extends CommonParams {
  nextRound?: NextRoundDetails;
  assessment?: AssessmentSummary;
}

function assessmentRows(p: ShortlistEmailParams): Row[] {
  const rows: Row[] = [
    ...roleRows(p),
    ['Candidate code', p.candidateCode],
  ];
  const a = p.assessment;
  if (!a) return rows;
  if (a.submittedAt) rows.push(['Submitted at', formatIst(a.submittedAt)]);
  if (a.submitType) rows.push(['Submission', submissionHow(a.submitType)]);
  if (a.questionCount > 0) rows.push(['Questions answered', `${a.answeredCount} of ${a.questionCount}`]);
  const taken = timeTaken(a.startedAt, a.submittedAt);
  if (taken) rows.push(['Time taken', taken]);
  return rows;
}

function assessmentCardHtml(p: ShortlistEmailParams): string {
  return (
    sectionLabelHtml('Your assessment') +
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:1px solid ${C.lav2};border-radius:12px;border-collapse:separate;overflow:hidden;margin:0 0 8px">` +
    `<tr><td style="padding:0"><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rowsHtml(assessmentRows(p))}</table></td></tr>` +
    '</table>'
  );
}

export function buildShortlistEmail(p: ShortlistEmailParams, template: EmailTemplate = DEFAULT_EMAIL_TEMPLATES.SHORTLISTED): EmailContent {
  const contact = p.contactEmail ?? DEFAULT_HR_CONTACT;
  const r = p.nextRound ?? {};
  const roundLabel = r.name?.trim() || 'next round';
  const values = {
    ...commonValues(p, contact),
    roundName: roundLabel,
    scheduledAt: r.scheduledAt ? formatIst(r.scheduledAt) : '',
    confirmBy: r.confirmBy ? formatIst(r.confirmBy) : '',
  };
  const subject = oneLine(fillPlaceholders(template.subject, values));
  const paras = bodyParagraphs(fillPlaceholders(template.body, values));

  const roundRows: Row[] = [];
  if (r.mode) roundRows.push(['Mode', r.mode]);
  if (r.scheduledAt) roundRows.push(['Date and time', formatIst(r.scheduledAt)]);
  if (r.venue) roundRows.push(['Venue', r.venue]);
  if (r.confirmBy) roundRows.push(['Please confirm by', formatIst(r.confirmBy)]);
  // The round's name alone is already in the body text; it only leads a table of real details.
  if (roundRows.length && r.name?.trim()) roundRows.unshift(['Round', r.name.trim()]);

  const link = r.link && /^https:\/\//i.test(r.link) ? r.link : undefined;
  const linkLabel = r.linkLabel?.trim() || 'Join / confirm';
  const instructionLines = (r.instructions ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const scheduled = Boolean(r.scheduledAt);

  // "What happens next": until a date is set, the candidate is told we will be in touch.
  const soonTitle = 'Our team will contact you soon';
  const soonBody =
    `We will email you the date, time and format of the ${roundLabel} within the next few working days. ` +
    'Please keep an eye on your inbox, including the spam folder, and on calls from Arihant Capital.';
  const confirmLine = `Please confirm your availability by writing to ${contact}${r.confirmBy ? ` before ${formatIst(r.confirmBy)}` : ''}.`;

  const soonHtml =
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-left:4px solid ${C.green};background:#f1fbf5;border-radius:0 10px 10px 0;margin:0 0 20px"><tr><td style="padding:14px 16px">` +
    `<div style="font-size:14px;font-weight:bold;color:${C.ink}">${soonTitle}</div>` +
    `<div style="font-size:13px;line-height:1.6;color:${C.muted};margin-top:4px">${escapeHtml(soonBody)}</div>` +
    '</td></tr></table>';
  const instructionsHtml = instructionLines.length
    ? `<p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:${C.ink}">Before the round</p>` +
      `<ul style="margin:0 0 16px;padding-left:20px;font-size:14px;line-height:1.65;color:${C.ink}">${instructionLines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
    : '';
  const nextHtml =
    sectionLabelHtml(scheduled ? 'Next round' : 'What happens next') +
    (scheduled ? '' : soonHtml) +
    (roundRows.length ? detailsTableHtml(roundRows) : '') +
    (link ? buttonHtml(link, linkLabel) : '') +
    instructionsHtml +
    (scheduled ? paragraphsHtml([escapeHtml(confirmLine)]) : '');

  const html = layout({
    preheader: `You have been shortlisted for the ${roundLabel} for the ${p.jobRoleName} role.`,
    heading: 'Congratulations, you have been shortlisted',
    pill: 'Shortlisted',
    contact,
    plusStrip: true,
    bodyHtml:
      templateParagraphsHtml(paras) +
      assessmentCardHtml(p) +
      nextHtml +
      resultPortalHtml() +
      paragraphsHtml(['Congratulations once again. We look forward to speaking with you.', `Warm regards,<br>${SIGN_OFF_TEAM}`]),
  });

  const text = [
    ...paras.flatMap((x) => [x, '']),
    'Your assessment:',
    detailsText(assessmentRows(p)),
    '',
    scheduled ? 'Next round:' : `What happens next: ${soonTitle}.`,
    ...(scheduled ? [] : [soonBody]),
    ...(roundRows.length ? [detailsText(roundRows)] : []),
    ...(link ? [`${linkLabel}: ${link}`] : []),
    ...(instructionLines.length ? ['Before the round:', ...instructionLines.map((l) => `  - ${l}`)] : []),
    ...(scheduled ? [confirmLine] : []),
    '',
    resultPortalText(),
    '',
    'Congratulations once again. We look forward to speaking with you.',
    '',
    `Warm regards,\n${SIGN_OFF_TEAM}`,
    '',
    textFooter(contact, true),
  ].join('\n');
  return { subject, html, text };
}

// ---- 3. Not selected --------------------------------------------------------------

export function buildRejectionEmail(p: CommonParams, template: EmailTemplate = DEFAULT_EMAIL_TEMPLATES.REJECTED): EmailContent {
  const contact = p.contactEmail ?? DEFAULT_HR_CONTACT;
  const values = commonValues(p, contact);
  const subject = oneLine(fillPlaceholders(template.subject, values));
  const paras = bodyParagraphs(fillPlaceholders(template.body, values));
  const rows: Row[] = [
    ...roleRows(p),
    ['Candidate code', p.candidateCode],
  ];
  const html = layout({
    preheader: `An update on your application for the ${p.jobRoleName} role.`,
    heading: 'Update on your application',
    contact,
    plusStrip: true,
    bodyHtml: templateParagraphsHtml(paras) + detailsTableHtml(rows) + resultPortalHtml() + paragraphsHtml([`Best wishes,<br>${SIGN_OFF_TEAM}`]),
  });
  const text = [
    ...paras.flatMap((x) => [x, '']),
    detailsText(rows),
    '',
    resultPortalText(),
    '',
    `Best wishes,\n${SIGN_OFF_TEAM}`,
    '',
    textFooter(contact, true),
  ].join('\n');
  return { subject, html, text };
}

// ---- 4. Round 2 assignment ---------------------------------------------------

export interface AssignmentEmailParams extends CommonParams {
  /** Name of the attached file, shown in the "Your assignment" card. */
  attachmentName: string;
}

const SIGN_OFF_ASSIGNMENT = 'Talent Acquisition Team<br>Arihant Capital Markets Ltd.';

export function buildAssignmentEmail(p: AssignmentEmailParams, template: EmailTemplate = DEFAULT_EMAIL_TEMPLATES.ASSIGNMENT): EmailContent {
  const contact = p.contactEmail ?? DEFAULT_HR_CONTACT;
  const values = commonValues(p, contact);
  const subject = oneLine(fillPlaceholders(template.subject, values));
  const paras = bodyParagraphs(fillPlaceholders(template.body, values));
  // No Round row: it would show the round just cleared beside a "Round 2" email.
  const rows: Row[] = [...roleRows({ ...p, roundNumber: null }), ['Candidate code', p.candidateCode], ['Assignment', `${p.attachmentName} (attached)`]];
  const html = layout({
    preheader: `Your Round 2 project assignment for the ${p.jobRoleName} role is attached.`,
    heading: 'You are through to Round 2',
    pill: 'Shortlisted',
    contact,
    plusStrip: true,
    bodyHtml:
      templateParagraphsHtml(paras) +
      sectionLabelHtml('Your assignment') +
      detailsTableHtml(rows) +
      paragraphsHtml([`Regards,<br>${SIGN_OFF_ASSIGNMENT}`]),
  });
  const text = [
    ...paras.flatMap((x) => [x, '']),
    'Your assignment:',
    detailsText(rows),
    '',
    `Regards,\n${SIGN_OFF_ASSIGNMENT.replace('<br>', '\n')}`,
    '',
    textFooter(contact, true),
  ].join('\n');
  return { subject, html, text };
}

// ---- 5. Round details: exam details / interview invite (BRD 2.0) ------------------

export interface RoundDetailsEmailParams extends CommonParams {
  /** The round the candidate is now in, e.g. "Round 2" or its name. */
  roundName: string;
  /** EXAM_DETAILS: the drive's window and the round's duration. */
  startsAt?: Date | null;
  endsAt?: Date | null;
  durationMinutes?: number | null;
  /** Candidate login page; defaults to the exam portal. */
  loginUrl?: string;
  /** INTERVIEW_INVITE and optional extras (entered by HR when sending). */
  details?: NextRoundDetails;
}

export function buildRoundDetailsEmail(kind: 'EXAM_DETAILS' | 'INTERVIEW_INVITE', p: RoundDetailsEmailParams, template: EmailTemplate = DEFAULT_EMAIL_TEMPLATES[kind]): EmailContent {
  const contact = p.contactEmail ?? DEFAULT_HR_CONTACT;
  const d = p.details ?? {};
  const loginUrl = p.loginUrl ?? RESULT_PORTAL_URL;
  const values = {
    ...commonValues(p, contact),
    roundName: p.roundName,
    startsAt: p.startsAt ? formatIst(p.startsAt) : '',
    endsAt: p.endsAt ? formatIst(p.endsAt) : '',
    durationMinutes: p.durationMinutes ? String(p.durationMinutes) : '',
    loginLink: loginUrl,
    scheduledAt: d.scheduledAt ? formatIst(d.scheduledAt) : '',
    venue: d.venue ?? '',
  };
  const subject = oneLine(fillPlaceholders(template.subject, values));
  const paras = bodyParagraphs(fillPlaceholders(template.body, values));

  const rows: Row[] = [...roleRows({ ...p, roundNumber: null }), ['Candidate code', p.candidateCode], ['Round', p.roundName]];
  let link: { href: string; label: string } | undefined;
  if (kind === 'EXAM_DETAILS') {
    rows.push(['Mode', 'Online']);
    if (p.startsAt) rows.push(['Opens', formatIst(p.startsAt)]);
    if (p.endsAt) rows.push(['Closes', formatIst(p.endsAt)]);
    if (p.durationMinutes) rows.push(['Duration', `${p.durationMinutes} minutes`]);
    link = { href: loginUrl, label: 'Log in to the exam portal' };
  } else {
    rows.push(['Mode', d.mode?.trim() || 'Face-to-face interview']);
    if (d.scheduledAt) rows.push(['Date and time', formatIst(d.scheduledAt)]);
    if (d.venue) rows.push(['Venue', d.venue]);
    if (d.confirmBy) rows.push(['Please confirm by', formatIst(d.confirmBy)]);
    if (d.link && /^https:\/\//i.test(d.link)) link = { href: d.link, label: d.linkLabel?.trim() || 'Open location / details' };
  }
  const instructionLines = (d.instructions ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const instructionsHtml = instructionLines.length
    ? `<p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:${C.ink}">Please note</p>` +
      `<ul style="margin:0 0 16px;padding-left:20px;font-size:14px;line-height:1.65;color:${C.ink}">${instructionLines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
    : '';
  const interview = kind === 'INTERVIEW_INVITE';
  const html = layout({
    preheader: interview ? `Your face-to-face interview for the ${p.jobRoleName} role.` : `Your ${p.roundName} details for the ${p.jobRoleName} role.`,
    heading: interview ? 'You are invited to an interview' : `Your ${p.roundName} details`,
    pill: 'Shortlisted',
    contact,
    plusStrip: true,
    bodyHtml:
      templateParagraphsHtml(paras) +
      sectionLabelHtml(interview ? 'Interview details' : 'Exam details') +
      detailsTableHtml(rows) +
      (link ? buttonHtml(link.href, link.label) : '') +
      instructionsHtml +
      paragraphsHtml([`Best wishes,<br>${SIGN_OFF_TEAM}`]),
  });
  const text = [
    ...paras.flatMap((x) => [x, '']),
    interview ? 'Interview details:' : 'Exam details:',
    detailsText(rows),
    ...(link ? ['', `${link.label}: ${link.href}`] : []),
    ...(instructionLines.length ? ['', 'Please note:', ...instructionLines.map((l) => `  - ${l}`)] : []),
    '',
    `Best wishes,\n${SIGN_OFF_TEAM}`,
    '',
    textFooter(contact, true),
  ].join('\n');
  return { subject, html, text };
}

// ---- 6. Updated timing of an online round ------------------------------------------

/** The new window leads the email in a fixed box. No "Shortlisted" pill: it also goes to Round 1 candidates. */
export function buildTimingUpdatedEmail(p: RoundDetailsEmailParams, template: EmailTemplate = DEFAULT_EMAIL_TEMPLATES.TIMING_UPDATED): EmailContent {
  const contact = p.contactEmail ?? DEFAULT_HR_CONTACT;
  const loginUrl = p.loginUrl ?? RESULT_PORTAL_URL;
  const startsAt = p.startsAt ? formatIst(p.startsAt) : '';
  const endsAt = p.endsAt ? formatIst(p.endsAt) : '';
  const values = {
    ...commonValues(p, contact),
    roundName: p.roundName,
    startsAt,
    endsAt,
    durationMinutes: p.durationMinutes ? String(p.durationMinutes) : '',
    loginLink: loginUrl,
  };
  const subject = oneLine(fillPlaceholders(template.subject, values));
  const paras = bodyParagraphs(fillPlaceholders(template.body, values));

  const times: Row[] = [];
  if (startsAt) times.push(['Opens', startsAt]);
  if (endsAt) times.push(['Closes', endsAt]);
  const rows: Row[] = [...roleRows({ ...p, roundNumber: null }), ['Candidate code', p.candidateCode], ['Round', p.roundName], ['Mode', 'Online']];
  if (p.durationMinutes) rows.push(['Duration', `${p.durationMinutes} minutes`]);
  const notes = (p.details?.instructions ?? '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const timesHtml =
    `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border:2px solid ${C.primary};background:${C.lav};border-radius:10px;margin:0 0 20px"><tr><td style="padding:14px 16px">` +
    `<div style="font-size:11px;font-weight:bold;letter-spacing:1px;text-transform:uppercase;color:${C.primary}">New timing</div>` +
    times.map(([label, value]) => `<div style="font-size:16px;line-height:1.5;color:${C.ink};margin-top:6px">${label}: <b>${escapeHtml(value)}</b></div>`).join('') +
    '</td></tr></table>';
  const notesHtml = notes.length
    ? `<p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:${C.ink}">Please note</p>` +
      `<ul style="margin:0 0 16px;padding-left:20px;font-size:14px;line-height:1.65;color:${C.ink}">${notes.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul>`
    : '';
  const html = layout({
    preheader: `New timing: ${times.map(([label, value]) => `${label} ${value}`).join(', ')}.`,
    heading: `Your ${p.roundName} timing has changed`,
    contact,
    bodyHtml:
      timesHtml +
      templateParagraphsHtml(paras) +
      detailsTableHtml(rows) +
      buttonHtml(loginUrl, 'Log in to the exam portal') +
      notesHtml +
      paragraphsHtml([`Best wishes,<br>${SIGN_OFF_TEAM}`]),
  });
  const text = [
    'New timing:',
    detailsText(times),
    '',
    ...paras.flatMap((x) => [x, '']),
    detailsText(rows),
    '',
    `Log in to the exam portal: ${loginUrl}`,
    ...(notes.length ? ['', 'Please note:', ...notes.map((l) => `  - ${l}`)] : []),
    '',
    `Best wishes,\n${SIGN_OFF_TEAM}`,
    '',
    textFooter(contact),
  ].join('\n');
  return { subject, html, text };
}
