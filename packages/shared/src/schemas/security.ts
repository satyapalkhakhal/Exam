// Security report (BRD 2.0) of one TEST round, or one of its drives: suspicious activity per
// candidate, shared networks, exams started close together, and device / IP changes. Signals for
// review, never proof. Candidates outside the chosen round or drive are only ever counted, not
// named, so an HOD learns nothing about another department. Query: AnalyticsQuerySchema.

export interface SecurityPersonDto {
  candidateId: string;
  candidateCode: string;
  fullName: string;
  collegeShortCode: string;
  batch: string;
}

export interface SuspiciousCandidateDto extends SecurityPersonDto {
  /** The review-flag score shown on the other admin lists. */
  flagScore: number;
  /** Blocked paste, copy, cut and drag attempts. */
  blockedActions: number;
  bulkInserts: number;
  tabSwitches: number;
  focusLosses: number;
  /** Times the camera checks saw a problem, and how many of them paused the exam. */
  cameraProblems: number;
  cameraPauses: number;
  /** Exam opened in another window, tab or device after it had started. */
  reopened: number;
  ipChanges: number;
  /** Signed in again while the exam was running. */
  signIns: number;
  /** Started this far from where they signed in; null when not far (or not known). */
  farFromLoginKm: number | null;
}

export interface SharedNetworkDto {
  ip: string;
  /** Candidates listed plus those outside the chosen round or drive. */
  total: number;
  candidates: (SecurityPersonDto & { startedAt: string })[];
}

export interface NearbyStartDto extends SecurityPersonDto {
  startedAt: string;
  closestMeters: number;
  total: number;
  with: SecurityPersonDto[];
}

export const DEVICE_STEP_LABELS = {
  STARTED: 'Exam started',
  REOPENED: 'Exam opened again',
  IP_CHANGED: 'Network changed',
  SIGNED_IN: 'Signed in again',
} as const;
export type DeviceStepKind = keyof typeof DEVICE_STEP_LABELS;

export interface DeviceStepDto {
  at: string;
  kind: DeviceStepKind;
  ip: string;
  /** e.g. "Chrome on Windows". */
  device: string;
  /** Not seen in any earlier step of this exam. */
  newDevice: boolean;
  newIp: boolean;
}

export interface DeviceTrailDto extends SecurityPersonDto {
  devices: number;
  ips: number;
  steps: DeviceStepDto[];
}

export interface SecurityReportDto {
  /** Candidates of the selection who started the exam. */
  started: number;
  suspicious: SuspiciousCandidateDto[];
  networks: SharedNetworkDto[];
  nearby: NearbyStartDto[];
  devices: DeviceTrailDto[];
}
