// enums.ts
// String enums shared by the API (Prisma mirrors them) and the web app. Later
// tasks extend this file as their tables arrive.

/** HOD: head of one department (BRD 2.0). Sets up its job profiles, rounds and questions, marks its answers and qualifies its candidates. */
export const AdminRole = {
  SUPER_ADMIN: 'SUPER_ADMIN',
  EVALUATOR: 'EVALUATOR',
  HOD: 'HOD',
} as const;
export type AdminRole = (typeof AdminRole)[keyof typeof AdminRole];

export const SubmitType = {
  MANUAL: 'MANUAL',
  AUTO: 'AUTO',
} as const;
export type SubmitType = (typeof SubmitType)[keyof typeof SubmitType];

/**
 * TEST: timed exam with questions. PROJECT: a project submission (zip and/or GitHub URL) until the drive deadline.
 * INTERVIEW: face-to-face interview; no online exam. HR emails the invite, the HOD records the outcome.
 */
export const RoundType = {
  TEST: 'TEST',
  PROJECT: 'PROJECT',
  INTERVIEW: 'INTERVIEW',
} as const;
export type RoundType = (typeof RoundType)[keyof typeof RoundType];

/**
 * What a PROJECT round asks for. CODE: a project folder (.zip) and/or a GitHub link.
 * DOCUMENT: one PDF, Word, PowerPoint or Excel file, for job profiles that do not write code.
 */
export const ProjectKind = {
  CODE: 'CODE',
  DOCUMENT: 'DOCUMENT',
} as const;
export type ProjectKind = (typeof ProjectKind)[keyof typeof ProjectKind];

export const EvaluationStatus = {
  DRAFT: 'DRAFT',
  SUBMITTED: 'SUBMITTED',
} as const;
export type EvaluationStatus = (typeof EvaluationStatus)[keyof typeof EvaluationStatus];
