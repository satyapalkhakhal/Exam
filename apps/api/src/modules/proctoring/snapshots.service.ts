// modules/proctoring/snapshots.service.ts
// Camera snapshots (docs/camera-proctoring.md): the candidate's page sends one at the
// start, one every 90 s and one per violation; they are stored in the object store under
// proctoring/<attemptId>/ and reviewed on the candidate page.
// Order: put the object, then the row. A failed row write deletes the object again.

import { Readable } from 'node:stream';
import type { AttemptSnapshotsDto, ProctorSnapshotInput, ProctorSnapshotKind } from '@exam/shared';
import { newObjectKey, type ObjectStore } from '../../infrastructure/storage/objectStore.js';
import { conflict, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';

/** Far above a normal exam (40 an hour plus violations); stops a runaway page filling the bucket. */
export const MAX_SNAPSHOTS_PER_ATTEMPT = 1_000;

export interface SnapshotsDeps {
  /** The candidate's open attempt; throws when it is over or another window holds the session. */
  openAttempt: (applicationId: string, sessionId: string) => Promise<{ id: string }>;
  /** requireStore: throws 503 STORAGE_NOT_CONFIGURED when storage is not set up. */
  store: () => ObjectStore;
  repo: {
    snapshotContext(attemptId: string): Promise<{ cameraRequired: boolean; count: number; hasStart: boolean }>;
    addSnapshot(data: { attemptId: string; kind: ProctorSnapshotKind; reason: string | null; objectKey: string; sizeBytes: number; takenAt: Date }): Promise<void>;
    candidateSnapshots(candidateId: string): Promise<AttemptSnapshotsDto[]>;
    snapshotKey(attemptId: string, id: string): Promise<string | null>;
  };
  audit: (entry: AuditRecord) => Promise<void>;
  now?: () => Date;
}

export function createSnapshotsService(deps: SnapshotsDeps) {
  const now = deps.now ?? (() => new Date());

  async function add(applicationId: string, input: ProctorSnapshotInput, image: Buffer): Promise<{ stored: boolean }> {
    const takenAt = now();
    const attempt = await deps.openAttempt(applicationId, input.sessionId);
    const ctx = await deps.repo.snapshotContext(attempt.id);
    if (!ctx.cameraRequired) throw conflict('This exam does not use the camera.', 'CONFLICT');
    if (ctx.count >= MAX_SNAPSHOTS_PER_ATTEMPT) return { stored: false };
    const store = deps.store();
    // A reloaded page sends a start picture again: only the first one is the start.
    const kind = input.kind === 'START' && ctx.hasStart ? 'PERIODIC' : input.kind;
    const objectKey = newObjectKey('proctoring', attempt.id, 'jpg');
    await store.put(objectKey, Readable.from([image]), 'image/jpeg');
    try {
      await deps.repo.addSnapshot({ attemptId: attempt.id, kind, reason: input.reason ?? null, objectKey, sizeBytes: image.length, takenAt });
    } catch (err) {
      await store.delete(objectKey).catch(() => undefined);
      throw err;
    }
    return { stored: true };
  }

  /** The list opens the review, so this is what the audit log records (not every picture). */
  async function listForCandidate(candidateId: string, actor: { id: string; ip: string | null }): Promise<AttemptSnapshotsDto[]> {
    const attempts = await deps.repo.candidateSnapshots(candidateId);
    const count = attempts.reduce((n, a) => n + a.snapshots.length, 0);
    if (count > 0) await deps.audit({ adminId: actor.id, action: 'PROCTOR_SNAPSHOTS_VIEWED', entity: 'candidate', entityId: candidateId, metadata: { count }, ip: actor.ip });
    return attempts;
  }

  async function open(attemptId: string, id: string): Promise<Readable> {
    const key = await deps.repo.snapshotKey(attemptId, id);
    if (!key) throw notFound('Snapshot not found');
    return deps.store().get(key);
  }

  return { add, listForCandidate, open };
}

export type SnapshotsService = ReturnType<typeof createSnapshotsService>;
