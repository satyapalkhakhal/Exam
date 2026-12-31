// modules/emails/emails.templates.ts
// Display metadata for the editable templates: names, descriptions and what
// each placeholder means. The default subject/body text lives with the builders
// in modules/messaging/candidateEmails.ts.

import { EMAIL_TEMPLATE_PLACEHOLDERS, type EmailTemplateKey } from '@exam/shared';

export const EMAIL_TEMPLATE_META: Record<EmailTemplateKey, { name: string; description: string }> = {
  SUBMISSION_RECEIVED: {
    name: 'Submission received',
    description: 'Confirms to a candidate that their exam was received. Sent manually, once the exam is submitted.',
  },
  SHORTLISTED: {
    name: 'Shortlisted for next round',
    description: 'Tells a shortlisted candidate they qualified for the next round. Sent manually, with the next-round details.',
  },
  REJECTED: {
    name: 'Not selected',
    description: 'Tells a candidate they were not selected. Sent when HR rejects them, or manually.',
  },
  ASSIGNMENT: {
    name: 'Round 2 assignment',
    description:
      'Sends a shortlisted candidate their Round 2 project assignment. Works for any role: you attach the role\'s assignment file (PDF, Word, Excel, PowerPoint or ZIP, up to 5 MB) when sending.',
  },
  EXAM_DETAILS: {
    name: 'Exam details',
    description:
      'Sends a candidate the details of the online round they are now in (after the HOD qualified them and HR moved them to the next round): the window, duration and exam portal link come from their drive.',
  },
  INTERVIEW_INVITE: {
    name: 'Interview invite',
    description: 'Invites a candidate in a face-to-face interview round. You enter the date, time and venue when sending.',
  },
  TIMING_UPDATED: {
    name: 'Updated timing',
    description:
      'Tells a candidate in an online round (any round) that the timing has changed. The new times are shown at the top and come from their drive, so save them on the drive before sending.',
  },
};

const PLACEHOLDER_DESCRIPTIONS: Record<string, string> = {
  firstName: "Candidate's first name",
  fullName: "Candidate's full name",
  role: 'Job role applied for',
  candidateCode: 'Candidate code',
  contactEmail: 'HR contact email',
  submittedAt: 'When the exam was submitted (IST)',
  answeredCount: 'Questions answered',
  questionCount: 'Total questions',
  roundName: 'Name of the next round (or "next round")',
  scheduledAt: 'Date and time of the next round (IST)',
  confirmBy: 'Confirmation deadline (IST)',
  startsAt: 'When the exam window opens (IST)',
  endsAt: 'When the exam window closes (IST)',
  durationMinutes: 'Exam duration in minutes',
  loginLink: 'Exam portal login link',
  venue: 'Interview venue',
};

export const placeholderDocs = (key: EmailTemplateKey): { token: string; description: string }[] =>
  EMAIL_TEMPLATE_PLACEHOLDERS[key].map((token) => ({ token: `{${token}}`, description: PLACEHOLDER_DESCRIPTIONS[token] ?? token }));
