// modules/featureControl/featureControl.ts
// Feature Control: the per-role feature switches Super Admin sets on its page,
// stored in system_configs under 'access.features' (cached 60 s per process, so
// a change reaches other API processes within a minute). requireFeature gates a
// route; Super Admin always passes. A denial is a 403, audited like authorize().

import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  FEATURES,
  FeatureSwitchSchema,
  CONTROLLED_ROLES,
  type ControlledRole,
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
import { badRequest, forbidden, unauthorized } from '../../shared/errors.js';
import { ok } from '../../shared/http.js';
import { validate } from '../../shared/middleware/validate.js';

export const FEATURE_CONFIG_KEY = 'access.features';

const stored = () => getConfig<Partial<FeatureMatrix>>(FEATURE_CONFIG_KEY);

export async function featuresForRole(role: string): Promise<FeatureKey[]> {
  return featuresFor(role, await stored());
}

/**
 * True unless the role is one Feature Control switches for this feature and the
 * switch is off. Roles a feature cannot be given are left to the route's
 * authorize() check, so a gate never opens a route to a new role by itself.
 */
export async function hasFeature(role: string, feature: FeatureKey): Promise<boolean> {
  const def = FEATURES.find((f) => f.key === feature)!;
  if (def.defaults[role as ControlledRole] === undefined) return true;
  return (await featuresForRole(role)).includes(feature);
}

async function matrix(): Promise<FeatureControlDto> {
  const now = resolveFeatures(await stored());
  const row = await prisma.systemConfig.findUnique({ where: { key: FEATURE_CONFIG_KEY }, select: { updatedAt: true } });
  return {
    features: FEATURES.map((f) => ({
      key: f.key,
      label: f.label,
      description: f.description,
      roles: Object.fromEntries(CONTROLLED_ROLES.filter((r) => f.defaults[r] !== undefined).map((r) => [r, now[r][f.key]])),
    })),
    updatedAt: row?.updatedAt.toISOString() ?? null,
  };
}

async function setSwitch(input: FeatureSwitchInput, actor: { id: string; ip: string | null }): Promise<FeatureControlDto> {
  const keys = input.feature ? [input.feature] : FEATURES.map((f) => f.key);
  const supported = keys.filter((k) => FEATURES.find((f) => f.key === k)!.defaults[input.role] !== undefined);
  if (supported.length === 0) throw badRequest('This feature cannot be given to this role.');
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

/** Route gate: the signed-in admin's role must have the feature switched on. Follows authenticateAdmin. */
export function requireFeature(feature: FeatureKey) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const admin = req.admin;
    if (!admin) return next(unauthorized());
    hasFeature(admin.role, feature)
      .then(async (allowed) => {
        if (allowed) return next();
        await audit
          .record({
            adminId: admin.id,
            action: 'PERMISSION_DENIED',
            entity: 'route',
            entityId: `${req.method} ${req.baseUrl}${req.path}`,
            metadata: { role: admin.role, feature },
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
