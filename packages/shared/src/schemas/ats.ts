// schemas/ats.ts
// ATS (applicant tracking) report: a candidate's resume parsed and scored against the
// job description (JD) of the job profile they applied to. Verbatim technique: every
// keyword comes from the JD as written, counts only when the resume contains the same
// words (case-insensitive, whole words, no synonyms or stemming), and each match carries
// the resume line it was found on, quoted exactly.

import { z } from 'zod';

export const ATS_STATUSES = ['OK', 'NO_RESUME', 'NO_JD', 'UNSUPPORTED_FORMAT', 'NO_TEXT'] as const;
export type AtsStatus = (typeof ATS_STATUSES)[number];

/** How a JD keyword was found: in a required / preferred section, or elsewhere in the JD. */
export type AtsKeywordImportance = 'REQUIRED' | 'PREFERRED' | 'GENERAL';

export interface AtsKeywordDto {
  /** Exactly as written in the JD. */
  term: string;
  importance: AtsKeywordImportance;
  weight: number;
  matched: boolean;
  /** Times it appears in the resume. */
  occurrences: number;
  /** The resume line holding the first match, quoted verbatim (trimmed to ~200 chars). */
  evidence: string | null;
}

export interface AtsResumeSectionDto {
  /** The heading as written in the resume ('' for text before the first heading). */
  heading: string;
  /** Canonical kind for well-known headings, else OTHER. */
  kind: 'SUMMARY' | 'EXPERIENCE' | 'EDUCATION' | 'SKILLS' | 'PROJECTS' | 'CERTIFICATIONS' | 'ACHIEVEMENTS' | 'CONTACT' | 'OTHER';
  /** The section text, verbatim. */
  text: string;
}

export interface AtsParsedResumeDto {
  emails: string[];
  phones: string[];
  links: string[];
  wordCount: number;
  sections: AtsResumeSectionDto[];
}

/** SHORTLIST: score at or above the job profile's cut-off; REJECT: below it. */
export type AtsVerdict = 'SHORTLIST' | 'REJECT';

export interface AtsReportDto {
  status: AtsStatus;
  jobRole: { id: string; name: string };
  /** The job profile's cut-off score (0–100). */
  passScore: number;
  /** null unless status is OK. */
  verdict: AtsVerdict | null;
  resumeFileName: string | null;
  /** 0–100; null unless status is OK. */
  score: number | null;
  /** Keyword coverage 0–100 (weighted), and whether the job title appears verbatim. */
  breakdown: { keywordScore: number; titleMatched: boolean; matched: number; total: number; requiredMatched: number; requiredTotal: number } | null;
  keywords: AtsKeywordDto[];
  parsed: AtsParsedResumeDto | null;
  /** When this report was computed (ISO). */
  generatedAt: string;
}

/** The stored screening result of one application (new applications only). OVERRIDE = HR let them through. */
export type AtsGateVerdict = 'SHORTLIST' | 'REJECT' | 'OVERRIDE';

/** Super Admin's on/off setting for the ATS gate. */
export const AtsSettingSchema = z.object({ enabled: z.boolean() }).strict();
export type AtsSettingInput = z.infer<typeof AtsSettingSchema>;
export interface AtsSettingDto {
  /** false: nobody needs a resume or an ATS pass to see their exam. */
  enabled: boolean;
  /** null = never changed (on by default). */
  updatedAt: string | null;
}

/** Admin view of an application's ATS gate. */
export interface AtsGateDto {
  /** Whether ATS screening is switched on at all. */
  enabled: boolean;
  /** Whether the candidate can see the exam now, as far as ATS is concerned. */
  open: boolean;
  /** false = added before screening existed (or a Round 2 entry): never gated. */
  required: boolean;
  /** null = not screened yet (no readable resume). */
  verdict: AtsGateVerdict | null;
  score: number | null;
  checkedAt: string | null;
}

/** Candidate dashboard: why some exams are not listed yet. */
export interface CandidateScreeningDto {
  /** A new application is waiting for the resume. */
  resumeRequired: boolean;
  /** The resume could not be read (old .doc or a scanned image): upload a PDF or Word (.docx) file. */
  resumeUnreadable: boolean;
  /** Applications whose resume did not pass ATS screening (final). */
  rejected: { applicationId: string; jobRole: { id: string; name: string } }[];
}
