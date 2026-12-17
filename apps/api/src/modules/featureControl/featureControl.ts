// modules/featureControl/featureControl.ts
// Feature Control: the per-role feature switches Super Admin sets on its page,
// stored in system_configs under 'access.features' (cached 60 s per process, so
// a change reaches other API processes within a minute). requireFeature is the
// access check for every admin feature route: Super Admin always passes, HOD and
// Evaluator pass while their role has the feature on. Department scoping
// (ownDepartment) still follows it for HODs. A denial is a 403, audited.

import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  FEATURES,
  FeatureSwitchSchema,
  CONTROLLED_ROLES,
  featuresFor,
  resolveFeatures,
  type FeatureControlDto,
  type FeatureKey,
  type FeatureMatrix,
  type FeatureSwitchInput,
} from '@exam/shared';
import { logger } from '../../infrastructure/logger/logger.js';
import { prisma } from '../../infrastructure/db/prisma.js';
import { audit } from '../audit/index.js';
import { getConfig, setConfig } from '../systemConfig/index.js';
import { forbidden, unauthorized } from '../../shared/errors.js';
import { ok } from '../../shared/http.js';
import { validate } from '../../shared/middleware/validate.js';

export const FEATURE_CONFIG_KEY = 'access.features';

const stored = () => getConfig<Partial<FeatureMatrix>>(FEATURE_CONFIG_KEY);

export async function featuresForRole(role: string): Promise<FeatureKey[]> {
  return featuresFor(role, await stored());
}

/** Super Admin: always. HOD / Evaluator: while the switch is on. Any other role: never. */
export async function hasFeature(role: string, feature: FeatureKey): Promise<boolean> {
  if (role === 'SUPER_ADMIN') return true;
  if (!(CONTROLLED_ROLES as readonly string[]).includes(role)) return false;
  return (await featuresForRole(role)).includes(feature);
}

async function hasAny(role: string, features: readonly FeatureKey[]): Promise<boolean> {
  for (const f of features) if (await hasFeature(role, f)) return true;
  return false;
}

async function matrix(): Promise<FeatureControlDto> {
  const now = resolveFeatures(await stored());
  const row = await prisma.systemConfig.findUnique({ where: { key: FEATURE_CONFIG_KEY }, select: { updatedAt: true } });
  return {
    features: FEATURES.map((f) => ({
      key: f.key,
      label: f.label,
      description: f.description,
      sensitive: f.sensitive ?? false,
      roles: { HOD: now.HOD[f.key], EVALUATOR: now.EVALUATOR[f.key] },
    })),
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

async function setSwitch(input: FeatureSwitchInput, actor: { id: string; ip: string | null }): Promise<FeatureControlDto> {
  const supported = input.feature ? [input.feature] : FEATURES.map((f) => f.key);
  const current = resolveFeatures(await stored());
  const next: FeatureMatrix = { HOD: { ...current.HOD }, EVALUATOR: { ...current.EVALUATOR } };
  for (const k of supported) next[input.role][k] = input.enabled;
  await setConfig(FEATURE_CONFIG_KEY, next as unknown as Record<string, unknown>, actor.id);
  await audit.record({
    adminId: actor.id,
    action: 'FEATURE_ACCESS_CHANGED',
    entity: 'system_config',
    entityId: FEATURE_CONFIG_KEY,
    metadata: { role: input.role, features: supported, enabled: input.enabled },
    ip: actor.ip,
  });
  return matrix();
}

/** Route gate: the signed-in admin's role must have one of these features on. Follows authenticateAdmin. */
export function requireFeature(...features: FeatureKey[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const admin = req.admin;
    if (!admin) return next(unauthorized());
    hasAny(admin.role, features)
      .then(async (allowed) => {
        if (allowed) return next();
        await audit
          .record({
            adminId: admin.id,
            action: 'PERMISSION_DENIED',
            entity: 'route',
            entityId: `${req.method} ${req.baseUrl}${req.path}`,
            metadata: { role: admin.role, features },
            ip: req.ip ?? null,
          })
          .catch((err: unknown) => logger.error('audit write failed', { requestId: req.id, message: err instanceof Error ? err.message : 'unknown' }));
        next(forbidden('This feature is switched off for your role.'));
      })
      .catch(next);
  };
}

/** Mounted Super Admin only at /admin/feature-control. */
export function createFeatureControlRouter(): Router {
  const r = Router();
  r.get('/', (_req, res, next) => {
    matrix().then((m) => ok(res, m)).catch(next);
  });
  r.put('/', validate({ body: FeatureSwitchSchema }), (req, res, next) => {
    if (!req.admin) return next(unauthorized());
    setSwitch(req.body as FeatureSwitchInput, { id: req.admin.id, ip: req.ip ?? null }).then((m) => ok(res, m)).catch(next);
  });
  return r;
}
