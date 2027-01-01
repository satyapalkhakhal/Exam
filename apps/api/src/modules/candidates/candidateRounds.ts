// modules/candidates/candidateRounds.ts
// One person has one candidates row per round of a job profile (each round keeps its
// own exam, marks and result). These helpers treat those rows as one application:
// which row is where the person stands now, and what a rejection does to later rounds.

import { Prisma } from '../../generated/prisma/client.js';

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;
type Tx = Prisma.TransactionClient;

/** Nothing has happened in the round yet: no exam, no project, no decision. */
const UNTOUCHED = Prisma.sql`c.status = 'NOT_STARTED' AND c.result IS NULL AND NOT EXISTS (SELECT 1 FROM project_submissions p WHERE p.candidate_id = c.id)`;

/**
 * The entries that are NOT where their person stands now. The current entry of a person
 * and job profile is the highest round, except that an untouched round is passed over
 * when the person was rejected in an earlier round after being moved up.
 */
export async function supersededEntryIds(db: Db, accountId?: string): Promise<string[]> {
  const scope = accountId ? Prisma.sql`WHERE c.account_id = ${accountId}::uuid` : Prisma.empty;
  const rows = await db.$queryRaw<{ id: string }[]>`
    WITH entries AS (
      SELECT c.id, c.account_id, c.job_role_id, c.created_at, c.result, c.result_at, r.round_number, c.closed_by_rejection,
             (${UNTOUCHED}) AS untouched
      FROM candidates c JOIN drives d ON d.id = c.drive_id JOIN exam_rounds r ON r.id = d.round_id
      ${scope}
    ), ranked AS (
      SELECT e.id, row_number() OVER (
        PARTITION BY e.account_id, e.job_role_id
        ORDER BY (e.untouched AND (e.closed_by_rejection OR EXISTS (
          SELECT 1 FROM entries x
          WHERE x.account_id = e.account_id AND x.job_role_id = e.job_role_id AND x.round_number < e.round_number
            AND x.result = 'REJECTED' AND x.result_at >= e.created_at
        ))) ASC, e.round_number DESC, e.created_at DESC, e.id DESC
      ) AS position
      FROM entries e
    )
    SELECT id::text AS id FROM ranked WHERE position > 1`;
  return rows.map((r) => r.id);
}

/** After a rejection: the person's untouched later rounds of the same job profile become not eligible. Returns the closed ids. */
export async function closeLaterRounds(tx: Tx, candidateId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE candidates c SET eligible = false, closed_by_rejection = true, updated_at = now()
    FROM drives d, exam_rounds r, candidates base, drives bd, exam_rounds br
    WHERE d.id = c.drive_id AND r.id = d.round_id
      AND base.id = ${candidateId}::uuid AND bd.id = base.drive_id AND br.id = bd.round_id
      AND c.account_id = base.account_id AND c.job_role_id = base.job_role_id AND r.round_number > br.round_number
      AND c.eligible AND ${UNTOUCHED}
    RETURNING c.id::text AS id`;
  return rows.map((r) => r.id);
}

/** After a rejection is undone: reopens what it closed, unless another earlier round still rejects the person. */
export async function reopenLaterRounds(tx: Tx, candidateId: string): Promise<string[]> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    UPDATE candidates c SET eligible = true, closed_by_rejection = false, updated_at = now()
    FROM drives d, exam_rounds r, candidates base, drives bd, exam_rounds br
    WHERE d.id = c.drive_id AND r.id = d.round_id
      AND base.id = ${candidateId}::uuid AND bd.id = base.drive_id AND br.id = bd.round_id
      AND c.account_id = base.account_id AND c.job_role_id = base.job_role_id AND r.round_number > br.round_number
      AND c.closed_by_rejection
      AND NOT EXISTS (
        SELECT 1 FROM candidates x JOIN drives xd ON xd.id = x.drive_id JOIN exam_rounds xr ON xr.id = xd.round_id
        WHERE x.account_id = c.account_id AND x.job_role_id = c.job_role_id AND xr.round_number < r.round_number AND x.result = 'REJECTED'
      )
    RETURNING c.id::text AS id`;
  return rows.map((r) => r.id);
}
