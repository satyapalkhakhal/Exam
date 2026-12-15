// src/lib/candidateQuery.ts
// Why: the Candidates list filters as one value and its query string, shared by the
// list and "select all matching" (which must ask for exactly the same rows). Pure so
// it is unit tested. Min boxes are strings: '' means off, '0' is a real minimum.

import type { CandidateExamStatsDto } from '@exam/shared';

export type CandidateSort = 'fullName' | 'majorCpi' | 'xPercentage' | 'xiiPercentage' | 'createdAt' | 'timeTaken' | 'marks';

export interface CandidateFilters {
  search: string;
  jobRoleId: string;
  /** Spec 2026-11-10: narrow by round, college, drive and Placement/Internship. */
  roundId: string;
  collegeId: string;
  driveId: string;
  /** Campus dashboard links (spec 2026-11-11): the drive's batch and the round number across profiles. */
  batch: string;
  roundNumber: string;
  jobProfileType: '' | 'PLACEMENT' | 'INTERNSHIP';
  /** Campus / LinkedIn / internal reference. */
  source: '' | 'CAMPUS' | 'LINKEDIN' | 'INTERNAL_REFERENCE';
  status: string;
  /** EVALUATED / NOT_EVALUATED = no decision yet, marks confirmed or not (NONE: either, old links). */
  result: '' | 'SHORTLISTED' | 'REJECTED' | 'EVALUATED' | 'NOT_EVALUATED' | 'NONE';
  flagged: '' | 'true' | 'false';
  /** Spec 2026-12-02: whether the person has uploaded a resume. */
  hasResume: '' | 'true' | 'false';
  xMin: string;
  xiiMin: string;
  cpiMin: string;
  marksPctMin: string;
  sort: CandidateSort;
  dir: 'asc' | 'desc';
}

export const EMPTY_CANDIDATE_FILTERS: CandidateFilters = {
  search: '',
  jobRoleId: '',
  roundId: '',
  collegeId: '',
  driveId: '',
  batch: '',
  roundNumber: '',
  jobProfileType: '',
  source: '',
  status: '',
  result: '',
  flagged: '',
  hasResume: '',
  xMin: '',
  xiiMin: '',
  cpiMin: '',
  marksPctMin: '',
  sort: 'createdAt',
  dir: 'desc',
};

/** The filter keys that count toward "Clear filters". */
export const FILTER_KEYS = ['search', 'jobRoleId', 'roundId', 'collegeId', 'driveId', 'batch', 'roundNumber', 'jobProfileType', 'source', 'status', 'result', 'flagged', 'hasResume', 'xMin', 'xiiMin', 'cpiMin', 'marksPctMin'] as const;

export function candidateQuery(f: CandidateFilters, page?: number, pageSize?: number): URLSearchParams {
  const q = new URLSearchParams({ sort: f.sort, dir: f.dir });
  if (page !== undefined) q.set('page', String(page));
  if (pageSize !== undefined) q.set('pageSize', String(pageSize));
  for (const key of FILTER_KEYS) {
    const v = f[key].trim();
    if (v !== '') q.set(key, v);
  }
  return q;
}

/** "38 / 50 (76%)", or "-" until the evaluation is submitted. */
export function marksText(e: CandidateExamStatsDto | null): string {
  if (!e || e.totalMarks === null || e.percentage === null) return '-';
  return `${e.totalMarks} / ${e.maxMarks} (${e.percentage}%)`;
}
