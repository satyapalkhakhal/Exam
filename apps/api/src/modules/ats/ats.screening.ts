// modules/ats/ats.screening.ts
// The ATS gate for new applications: a candidate added after screening went
// live sees an exam only once their resume has been scored against that job
// profile's JD and reached its cut-off. The first verdict is final (a better
// resume uploaded later is not re-scored); HR can let a candidate through
// (OVERRIDE). A job profile with no JD cannot be scored and lets everyone through.
// Applications added before screening existed (ats_required = false) and Round 2
// entries are never gated.
// Super Admin can switch the whole gate off (Feature control page): then every
// exam is visible and nothing is scored. Switched back on, it applies again,
// except to candidates who started their exam or project while it was off.

import type { AtsGateDto, AtsSettingDto, CandidateScreeningDto } from '@exam/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../infrastructure/db/prisma.js';
import type { ObjectStore } from '../../infrastructure/storage/objectStore.js';
import { badRequest, notFound } from '../../shared/errors.js';
import { audit, writeAudit, type AuditRecord } from '../audit/index.js';
import { getConfig, setConfig } from '../systemConfig/index.js';
import { extractResumeText } from './ats.extract.js';
import { scoreResume } from './ats.scorer.js';

/** Began while the gate was off (any attempt, a reset one included, or a project upload): never shut out again. */
const STARTED: Prisma.CandidateWhereInput = { OR: [{ attempts: { some: {} } }, { project: { isNot: null } }] };

/** Applications whose exam may be shown and taken while ATS is on. */
const ATS_PASSED: Prisma.CandidateWhereInput = {
  OR: [{ atsRequired: false }, { atsVerdict: { in: ['SHORTLIST', 'OVERRIDE'] } }, STARTED],
};

/** system_configs row. Cached 60 s per process, so a change reaches other API processes within a minute. */
export const ATS_CONFIG_KEY = 'ats.screening';

/** On unless a Super Admin switched it off. */
export async function atsEnabled(): Promise<boolean> {
  return (await getConfig<{ enabled?: boolean }>(ATS_CONFIG_KEY))?.enabled !== false;
}

/** Prisma filter: applications whose exam may be shown and taken now. */
export async function atsVisible(): Promise<Prisma.CandidateWhereInput> {
  return (await atsEnabled()) ? ATS_PASSED : {};
}

export async function atsSetting(): Promise<AtsSettingDto> {
  const row = await prisma.systemConfig.findUnique({ where: { key: ATS_CONFIG_KEY }, select: { updatedAt: true } });
  return { enabled: await atsEnabled(), updatedAt: row?.updatedAt.toISOString() ?? null };
}

export async function setAtsEnabled(enabled: boolean, actor: { id: string; ip: string | null }): Promise<AtsSettingDto> {
  await setConfig(ATS_CONFIG_KEY, { enabled }, actor.id);
  await audit.record({ adminId: actor.id, action: 'ATS_SETTING_CHANGED', entity: 'system_config', entityId: ATS_CONFIG_KEY, metadata: { enabled }, ip: actor.ip });
  return atsSetting();
}

const READABLE = new Set(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']);

export interface ScreeningDeps {
  store: () => ObjectStore;
  now: () => Date;
  warn: (message: string, meta: Record<string, unknown>) => void;
}

export function createAtsScreening(deps: ScreeningDeps) {
  /** The account's resume text: cached, or extracted now and cached. null = no resume or not readable. */
  async function resumeText(accountId: string): Promise<{ text: string | null; hasResume: boolean }> {
    const a = await prisma.candidateAccount.findUnique({
      where: { id: accountId },
      select: { resumeKey: true, resumeMimeType: true, resumeText: true },
    });
    if (!a?.resumeKey) return { text: null, hasResume: false };
    if (a.resumeText !== null) return { text: a.resumeText || null, hasResume: true };
    if (!READABLE.has(a.resumeMimeType ?? '')) return { text: null, hasResume: true };
    const chunks: Buffer[] = [];
    for await (const c of (await deps.store().get(a.resumeKey)) as AsyncIterable<Buffer | string>) chunks.push(typeof c === 'string' ? Buffer.from(c) : c);
    const out = await extractResumeText(new Uint8Array(Buffer.concat(chunks)), a.resumeMimeType!);
    const text = out.kind === 'ok' ? out.text : '';
    if (out.kind !== 'unsupported') {
      await prisma.candidateAccount.updateMany({ where: { id: accountId, resumeKey: a.resumeKey }, data: { resumeText: text } });
    }
    return { text: text || null, hasResume: true };
  }

  /**
   * Scores every gated application of the account that has no verdict yet. Safe to
   * call often (on upload and whenever the exam list is read); never throws, so a
   * storage hiccup only delays screening.
   */
  async function screenAccount(accountId: string): Promise<void> {
    try {
      if (!(await atsEnabled())) return;
      const pending = await prisma.candidate.findMany({
        where: { accountId, atsRequired: true, atsVerdict: null, NOT: STARTED },
        select: { id: true, jobRole: { select: { name: true, description: true, atsPassScore: true } } },
      });
      if (pending.length === 0) return;
      const { text } = await resumeText(accountId);
      if (!text) return;
      for (const app of pending) {
        const jd = app.jobRole.description.trim();
        const score = jd ? scoreResume(text, jd, app.jobRole.name).score : null;
        const verdict = score === null || score >= app.jobRole.atsPassScore ? 'SHORTLIST' : 'REJECT';
        await prisma.$transaction(async (tx) => {
          // atsVerdict: null in the filter keeps the first verdict final under concurrent calls.
          const { count } = await tx.candidate.updateMany({
            where: { id: app.id, atsVerdict: null },
            data: { atsVerdict: verdict, atsScore: score, atsCheckedAt: deps.now() },
          });
          if (count === 1) {
            await writeAudit(tx, {
              adminId: null,
              action: 'ATS_SCREENED',
              entity: 'candidate',
              entityId: app.id,
              metadata: { verdict, score, cutOff: app.jobRole.atsPassScore, ...(jd ? {} : { reason: 'no job description' }) },
            });
          }
        });
      }
    } catch (err) {
      deps.warn('ATS screening failed', { accountId, message: err instanceof Error ? err.message : 'unknown' });
    }
  }

  /** What the candidate dashboard says about applications not listed. */
  async function screeningFor(accountId: string): Promise<CandidateScreeningDto> {
    if (!(await atsEnabled())) return { resumeRequired: false, resumeUnreadable: false, rejected: [] };
    const gated = await prisma.candidate.findMany({
      where: { accountId, eligible: true, atsRequired: true, OR: [{ atsVerdict: null }, { atsVerdict: 'REJECT' }], NOT: STARTED },
      select: { id: true, atsVerdict: true, jobRole: { select: { id: true, name: true } } },
      orderBy: [{ jobRole: { name: 'asc' } }, { id: 'asc' }],
    });
    const waiting = gated.some((g) => g.atsVerdict === null);
    const account = waiting
      ? await prisma.candidateAccount.findUnique({ where: { id: accountId }, select: { resumeKey: true } })
      : null;
    return {
      resumeRequired: waiting && !account?.resumeKey,
      resumeUnreadable: waiting && !!account?.resumeKey,
      rejected: gated.filter((g) => g.atsVerdict === 'REJECT').map((g) => ({ applicationId: g.id, jobRole: g.jobRole })),
    };
  }

  async function gateFor(candidateId: string): Promise<AtsGateDto> {
    const c = await prisma.candidate.findUnique({
      where: { id: candidateId },
      select: { atsRequired: true, atsVerdict: true, atsScore: true, atsCheckedAt: true },
    });
    if (!c) throw notFound('Candidate not found');
    const open = (await prisma.candidate.count({ where: { AND: [{ id: candidateId }, await atsVisible()] } })) > 0;
    return { enabled: await atsEnabled(), open, required: c.atsRequired, verdict: c.atsVerdict, score: c.atsScore, checkedAt: c.atsCheckedAt?.toISOString() ?? null };
  }

  /** HR lets a gated candidate through (rejected, or still waiting for a readable resume). Audited. */
  async function override(candidateId: string, reason: string, actor: { id: string; ip: string | null }): Promise<AtsGateDto> {
    const c = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { atsRequired: true, atsVerdict: true } });
    if (!c) throw notFound('Candidate not found');
    if (!c.atsRequired) throw badRequest('This candidate is not screened by ATS.');
    if (c.atsVerdict === 'SHORTLIST' || c.atsVerdict === 'OVERRIDE') throw badRequest('This candidate has already passed ATS screening.');
    const entry: AuditRecord = {
      adminId: actor.id,
      action: 'ATS_OVERRIDDEN',
      entity: 'candidate',
      entityId: candidateId,
      metadata: { from: c.atsVerdict, reason },
      ip: actor.ip,
    };
    await prisma.$transaction(async (tx) => {
      await tx.candidate.update({ where: { id: candidateId }, data: { atsVerdict: 'OVERRIDE', atsCheckedAt: deps.now() } });
      await writeAudit(tx, entry);
    });
    return gateFor(candidateId);
  }

  return { screenAccount, screeningFor, gateFor, override };
}

export type AtsScreening = ReturnType<typeof createAtsScreening>;
