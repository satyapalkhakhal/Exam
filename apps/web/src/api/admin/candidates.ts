// src/api/admin/candidates.ts
// Why: candidate list/detail/edit/eligibility/exemption/reset and CSV/XLSX import (plan
// Task 9). DTO shapes beyond the plan's prose are assumed; see task-14-report.md.

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiFetchBlob } from '@/lib/api';
import type { ImportPreview, ImportResult } from '@/lib/importState';
import type { Paged } from './users';
import type { AtsGateDto, AtsReportDto, CandidateRoundDto, CandidateExamStatsDto, CandidateMatchingIdsDto, CandidateSource, CandidateMoveResultDto, ProjectFileContentDto, ProjectFileListDto, ProjectKind, ProjectSubmissionDto, ResumeInfoDto, RoundType } from '@exam/shared';
import { candidateQuery, type CandidateFilters } from '@/lib/candidateQuery';

/** Exam progress only; shortlist / reject and "evaluated" live under Result. */
export const CANDIDATE_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED'] as const;
/** EVALUATED / SHORTLISTED / REJECTED only on old rows. */
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number] | 'EVALUATED' | 'SHORTLISTED' | 'REJECTED';
export type CandidateResult = 'SHORTLISTED' | 'REJECTED';

export type { CandidateFilters, CandidateSort } from '@/lib/candidateQuery';

export interface CandidateRow {
  id: string;
  candidateCode: string;
  fullName: string;
  email: string;
  mobile: string | null;
  rollNumber: string | null;
  xPercentage: number | null;
  xiiPercentage: number | null;
  majorCpi: number | null;
  discipline: string | null;
  programme: string | null;
  /** Campus, LinkedIn or internal reference (BRD 2.0). */
  source: CandidateSource;
  /** LinkedIn profile URL or the referrer; null for campus. */
  sourceDetail: string | null;
  jobRoleId: string;
  jobRoleName: string;
  jobProfileType: 'PLACEMENT' | 'INTERNSHIP';
  /** The drive (round of a job profile at one college, one batch; spec 2026-11-10). */
  driveId: string;
  driveDisplayName: string;
  roundNumber: number;
  roundType: RoundType;
  projectSubmitted: boolean;
  collegeShortCode: string;
  status: CandidateStatus;
  result: CandidateResult | null;
  eligible: boolean;
  locationExempt: boolean;
  flagCount: number;
  createdAt: string;
}

/** A list row: the candidate plus their current attempt and other applications. */
export interface CandidateListItem extends CandidateRow {
  exam: CandidateExamStatsDto | null;
  /** Other candidates who started within 100 m and ±2 h; null without a start location. */
  nearbyCount: number | null;
  /** The person has a resume on file (spec 2026-12-02). */
  hasResume: boolean;
  otherApplications: { driveDisplayName: string; status: CandidateStatus; result: CandidateResult | null }[];
}

export interface CandidateDetailProfile extends CandidateRow {
  extra: Record<string, unknown>;
}

export interface LoginLog {
  id: string;
  kind: 'LOGIN' | 'START' | string;
  createdAt: string;
  permission: 'GRANTED' | 'DENIED' | 'UNAVAILABLE' | 'TIMEOUT' | string;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  ip: string | null;
  browser: string | null;
  os: string | null;
  deviceType: string | null;
}

export interface ActivityRow {
  id: string;
  type: string;
  createdAt: string;
  detail: unknown;
}

/** Review flags as built by the API's exam.getFlags (modules/exam/flagScore.ts). */
export interface IntegrityCounts {
  pasteAttempts: number;
  bulkInsert: number;
  tabHidden: number;
  blur: number;
  ipChanges: number;
}

export interface LocationFlagItem {
  code: string;
  [key: string]: unknown;
}

export interface CandidateFlags {
  integrity: IntegrityCounts;
  location: LocationFlagItem[];
}

export interface HistoryRow {
  id: string;
  fromStatus: string | null;
  toStatus: string;
  fromResult: CandidateResult | null;
  toResult: CandidateResult | null;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface CandidateDetailDto {
  candidate: CandidateDetailProfile;
  loginLogs: LoginLog[];
  attempt: { id: string; status: string; startedAt: string | null; submittedAt: string | null; evaluated?: boolean } | null;
  activity: Paged<ActivityRow>;
  flags: CandidateFlags | null;
  history: HistoryRow[];
  /** Every round of this person's application to this job profile, this entry included. */
  rounds: CandidateRoundDto[];
  /** The same person's applications under other job roles (docs/multi-exam.md). Optional until the API ships. */
  otherApplications?: { id: string; candidateCode: string; jobRole: { id: string; name: string }; driveDisplayName: string; status: string; result: CandidateResult | null }[];
  /** Spec 2026-12-02: the drive's round type, the person's resume and (PROJECT rounds) the submission. */
  roundType: RoundType;
  /** PROJECT rounds: CODE (zip / GitHub) or DOCUMENT (one document). */
  projectKind: ProjectKind;
  resume: ResumeInfoDto | null;
  project: ProjectSubmissionDto | null;
}

/** Downloads go through plain links so the browser streams them with the admin cookie (audited server-side). */
export const resumeDownloadUrl = (candidateId: string) => `/api/admin/candidates/${encodeURIComponent(candidateId)}/resume`;
/** Opens a PDF resume in a new tab (the API sends it inline); other types are download-only. */
export const resumePreviewUrl = (candidateId: string) => `${resumeDownloadUrl(candidateId)}?inline=1`;
export const canPreviewResume = (fileName: string) => fileName.toLowerCase().endsWith('.pdf');
export const projectDownloadUrl = (candidateId: string) => `/api/admin/candidates/${encodeURIComponent(candidateId)}/project/download`;
/** The in-app project viewer page. */
export const projectViewerPath = (candidateId: string) => `/admin/candidates/${encodeURIComponent(candidateId)}/project`;

/**
 * A DOCUMENT round's file as bytes for the in-app viewer (audited once per fetch); disabled until wanted.
 * `version` (the upload time) is in the key so a replaced file is never shown from cache.
 */
export function useProjectDocument(candidateId: string, version: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'candidates', 'project-document', candidateId, version],
    queryFn: () => apiFetchBlob('admin', `/candidates/${encodeURIComponent(candidateId)}/project/document`),
    enabled,
    staleTime: 60_000,
    gcTime: 60_000,
    retry: false,
  });
}

/** The project zip's file list (read on the server; opening it is audited once). */
export function useProjectFiles(candidateId: string) {
  return useQuery({
    queryKey: ['admin', 'candidates', 'project-files', candidateId],
    queryFn: () => apiFetch<ProjectFileListDto>('admin', `/candidates/${encodeURIComponent(candidateId)}/project/files`),
    // A re-upload replaces the zip; a minute is short enough to notice it.
    staleTime: 60_000,
    retry: false,
  });
}

/** One file's text from the project zip; null path → not fetched. */
export function useProjectFile(candidateId: string, path: string | null) {
  return useQuery({
    queryKey: ['admin', 'candidates', 'project-file', candidateId, path],
    queryFn: () =>
      apiFetch<ProjectFileContentDto>('admin', `/candidates/${encodeURIComponent(candidateId)}/project/file?${new URLSearchParams({ path: path ?? '' }).toString()}`),
    enabled: path !== null,
    staleTime: 60_000,
    retry: false,
  });
}

export interface CandidateEdit {
  fullName?: string;
  email?: string;
  mobile?: string | null;
  rollNumber?: string | null;
  xPercentage?: number | null;
  xiiPercentage?: number | null;
  majorCpi?: number | null;
  discipline?: string | null;
  programme?: string | null;
  source?: CandidateSource;
  sourceDetail?: string | null;
  /** Move to another drive (any status within the same round; before the start otherwise). */
  driveId?: string;
}

export const CANDIDATE_TEMPLATE_URL = '/api/admin/candidates/template.csv';

/** XLSX of every candidate matching the filters, one row per person and job role with their current status. */
export const candidateExportUrl = (f: CandidateFilters) => `/api/admin/candidates/export.xlsx?${candidateQuery(f).toString()}`;

export function useCandidates(f: CandidateFilters, page: number, pageSize: number) {
  const q = candidateQuery(f, page, pageSize);
  return useQuery({
    queryKey: ['admin', 'candidates', 'list', q.toString()],
    queryFn: () => apiFetch<Paged<CandidateListItem>>('admin', `/candidates?${q.toString()}`),
    placeholderData: keepPreviousData,
  });
}

/** Every candidate matching the filters (for "select all matching"); the API refuses more than 1000. */
export function fetchMatchingCandidateIds(f: CandidateFilters): Promise<CandidateMatchingIdsDto> {
  return apiFetch<CandidateMatchingIdsDto>('admin', `/candidates/ids?${candidateQuery(f).toString()}`);
}

/** The full email and mobile of one candidate (the "Show" button). The API audits every call. */
export function useRevealContact(id: string) {
  return useMutation({
    mutationFn: () => apiFetch<{ email: string; mobile: string | null }>('admin', `/candidates/${id}/contact`),
  });
}

export function useCandidate(id: string, activityPage: number) {
  return useQuery({
    queryKey: ['admin', 'candidates', 'detail', id, activityPage],
    queryFn: () => apiFetch<CandidateDetailDto>('admin', `/candidates/${id}?activityPage=${activityPage}`),
    placeholderData: keepPreviousData,
  });
}

function useCandidateMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin', 'candidates'] }),
  });
}

/** One candidate added by hand: name, email and drive are required, the rest optional. */
export interface CandidateCreate extends Omit<CandidateEdit, 'fullName' | 'email' | 'driveId'> {
  fullName: string;
  email: string;
  driveId: string;
}

export type MoveSkipReason = CandidateMoveResultDto['skipped'][number]['reason'];

/**
 * Moves the given candidates into one drive. Within the same round anyone moves (same
 * questions); into another round only those who have not started.
 */
export function useMoveToDrive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { candidateIds: string[]; driveId: string }) =>
      apiFetch<CandidateMoveResultDto>('admin', '/candidates/bulk/move', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
}

export function useCreateCandidate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: CandidateCreate) => apiFetch<CandidateRow>('admin', '/candidates', { method: 'POST', json: body }),
    // Dashboard counts change too, so refresh everything under 'admin'.
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
}

/** A second entry for the same person in another drive; the server copies their details. */
export function useAddToDrive(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (driveId: string) => apiFetch<CandidateRow>('admin', `/candidates/${id}/add-to-drive`, { method: 'POST', json: { driveId } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['admin'] }),
  });
}

export const useEditCandidate = (id: string) =>
  useCandidateMutation((body: CandidateEdit) => apiFetch('admin', `/candidates/${id}`, { method: 'PATCH', json: body }));

export const useSetEligibility = (id: string) =>
  useCandidateMutation((eligible: boolean) =>
    apiFetch('admin', `/candidates/${id}/eligibility`, { method: 'PATCH', json: { eligible } }),
  );

export const useSetLocationExempt = (id: string) =>
  useCandidateMutation((v: { exempt: boolean; reason: string }) =>
    apiFetch('admin', `/candidates/${id}/location-exempt`, { method: 'PATCH', json: v }),
  );

export const useResetAttempt = (id: string) =>
  useCandidateMutation((reason: string) =>
    apiFetch('admin', `/candidates/${id}/reset-attempt`, { method: 'POST', json: { reason } }),
  );

export function previewCandidateImport(
  file: File,
  driveId: string,
  opts: { updateExisting?: boolean } = {},
): Promise<ImportPreview<Record<string, unknown>>> {
  const body = new FormData();
  body.append('file', file);
  body.append('driveId', driveId);
  if (opts.updateExisting) body.append('updateExisting', 'true');
  return apiFetch('admin', '/candidates/import/preview', { method: 'POST', body });
}

export function confirmCandidateImport(a: { previewId: string; force?: boolean }): Promise<ImportResult> {
  return apiFetch('admin', '/candidates/import/confirm', { method: 'POST', json: a.force ? a : { previewId: a.previewId } });
}

/** ATS report: the candidate's resume parsed and scored verbatim against the job profile's JD. Fetched on demand. */
export function useAtsReport(candidateId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'candidates', candidateId, 'ats'],
    queryFn: () => apiFetch<AtsReportDto>('admin', `/candidates/${encodeURIComponent(candidateId)}/ats`),
    enabled,
    staleTime: 60_000,
  });
}

const atsGateKey = (candidateId: string) => ['admin', 'candidates', candidateId, 'ats-gate'] as const;

/** The stored ATS screening result of a new application (whether its exam is shown to the candidate). */
export function useAtsGate(candidateId: string) {
  return useQuery({ queryKey: atsGateKey(candidateId), queryFn: () => apiFetch<AtsGateDto>('admin', `/candidates/${encodeURIComponent(candidateId)}/ats-gate`) });
}

/** HR lets a rejected (or unscreenable) new candidate see and take the exam. Audited. */
export function useAtsOverride(candidateId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason: string) => apiFetch<AtsGateDto>('admin', `/candidates/${encodeURIComponent(candidateId)}/ats-override`, { method: 'POST', json: { reason } }),
    onSuccess: (gate) => qc.setQueryData(atsGateKey(candidateId), gate),
  });
}
