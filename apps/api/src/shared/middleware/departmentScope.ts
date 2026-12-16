// shared/middleware/departmentScope.ts
// HOD module (BRD 2.0): an HOD may only touch their own department's job
// profiles and everything under them (rounds, questions, drives, candidates,
// attempts). ownDepartment() runs after authenticateAdmin + authorize: for an
// HOD it looks up the department of the resource named in the request and
// refuses (403, audited like authorize) one that belongs elsewhere or to no
// department. Other roles pass straight through. A resource that does not
// exist passes too, so the handler answers its usual 404.

import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../infrastructure/db/prisma.js';
import { logger } from '../../infrastructure/logger/logger.js';
import { audit } from '../../modules/audit/index.js';
import { forbidden } from '../errors.js';

export type ScopedResource = 'jobRole' | 'round' | 'question' | 'drive' | 'candidate' | 'attempt';

const OTHER_DEPARTMENT = 'This belongs to another department.';

/** The department of a resource: undefined = no such resource, null = it has no department. */
export async function departmentOf(kind: ScopedResource, id: string): Promise<string | null | undefined> {
  switch (kind) {
    case 'jobRole':
      return (await prisma.jobRole.findUnique({ where: { id }, select: { departmentId: true } }))?.departmentId;
    case 'round':
      return (await prisma.examRound.findUnique({ where: { id }, select: { jobRole: { select: { departmentId: true } } } }))?.jobRole.departmentId;
    case 'question':
      return (await prisma.question.findUnique({ where: { id }, select: { round: { select: { jobRole: { select: { departmentId: true } } } } } }))?.round.jobRole
        .departmentId;
    case 'drive':
      return (await prisma.drive.findUnique({ where: { id }, select: { round: { select: { jobRole: { select: { departmentId: true } } } } } }))?.round.jobRole
        .departmentId;
    case 'candidate':
      return (await prisma.candidate.findUnique({ where: { id }, select: { jobRole: { select: { departmentId: true } } } }))?.jobRole.departmentId;
    case 'attempt':
      return (await prisma.examAttempt.findUnique({ where: { id }, select: { candidate: { select: { jobRole: { select: { departmentId: true } } } } } }))?.candidate
        .jobRole.departmentId;
  }
}

const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/**
 * `pick` reads the resource id from the request (params, body or query);
 * a missing or malformed id is left to validation and the handler.
 */
export function ownDepartment(kind: ScopedResource, pick: (req: Request) => unknown) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const admin = req.admin;
    if (!admin || admin.role !== 'HOD') {
      next();
      return;
    }
    const id = pick(req);
    if (!isUuid(id)) {
      next();
      return;
    }
    departmentOf(kind, id)
      .then((dept) => {
        if (dept === undefined || (dept !== null && dept === admin.departmentId)) {
          next();
          return;
        }
        return audit
          .record({
            adminId: admin.id,
            action: 'PERMISSION_DENIED',
            entity: kind,
            entityId: id,
            metadata: { role: admin.role, reason: 'OTHER_DEPARTMENT', route: `${req.method} ${req.baseUrl}${req.path}` },
            ip: req.ip ?? null,
          })
          .catch((err: unknown) => {
            logger.error('audit write failed', { requestId: req.id, message: err instanceof Error ? err.message : 'unknown' });
          })
          .finally(() => next(forbidden(OTHER_DEPARTMENT)));
      })
      .catch(next);
  };
}

/**
 * ownDepartment for a list of candidate ids (bulk actions): an HOD is refused
 * unless every candidate that exists belongs to their department.
 */
export function ownDepartmentCandidates(pick: (req: Request) => unknown) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const admin = req.admin;
    if (!admin || admin.role !== 'HOD') {
      next();
      return;
    }
    const raw = pick(req);
    const ids = Array.isArray(raw) ? raw.filter(isUuid) : [];
    if (ids.length === 0) {
      next();
      return;
    }
    const dept = admin.departmentId;
    Promise.all([
      prisma.candidate.count({ where: { id: { in: ids } } }),
      dept ? prisma.candidate.count({ where: { id: { in: ids }, jobRole: { departmentId: dept } } }) : Promise.resolve(0),
    ])
      .then(([total, inside]) => {
        const outside = total - inside;
        if (outside === 0) {
          next();
          return;
        }
        return audit
          .record({
            adminId: admin.id,
            action: 'PERMISSION_DENIED',
            entity: 'candidate',
            metadata: { role: admin.role, reason: 'OTHER_DEPARTMENT', count: outside, route: `${req.method} ${req.baseUrl}${req.path}` },
            ip: req.ip ?? null,
          })
          .catch((err: unknown) => {
            logger.error('audit write failed', { requestId: req.id, message: err instanceof Error ? err.message : 'unknown' });
          })
          .finally(() => next(forbidden(OTHER_DEPARTMENT)));
      })
      .catch(next);
  };
}

export const param = (name: string) => (req: Request): unknown => (req.params as Record<string, unknown>)[name];
export const bodyField = (name: string) => (req: Request): unknown => (req.body as Record<string, unknown> | undefined)?.[name];
export const queryField = (name: string) => (req: Request): unknown => (req.query as Record<string, unknown>)[name];

/** An HOD's department, or null when the viewer is not an HOD (no department filter). */
export const hodDepartment = (req: Request): string | null => (req.admin?.role === 'HOD' ? req.admin.departmentId : null);
