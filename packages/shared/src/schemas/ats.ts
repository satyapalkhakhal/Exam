// schemas/ats.ts
// ATS (applicant tracking) report: a candidate's resume parsed and scored against the
// job description (JD) of the job profile they applied to. Verbatim technique: every
// keyword comes from the JD as written, counts only when the resume contains the same
// words (case-insensitive, whole words, no synonyms or stemming), and each match carries
// the resume line it was found on, quoted exactly.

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

export interface AtsReportDto {
  status: AtsStatus;
  jobRole: { id: string; name: string };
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
