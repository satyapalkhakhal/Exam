// modules/adminUsers/adminUsers.routes.ts
// /api/admin/users. Mounted in router.ts behind authenticateAdmin and the
// "Admin users" feature switch. An HOD or Evaluator given that feature manages
// HODs and Evaluators only: they can neither create, promote to, nor edit a
// Super Admin, nor change their own account (no way to raise their own access).

import { Router, type NextFunction, type Request, type Response } from 'express';
import { prisma } from '../../infrastructure/db/prisma.js';
import { audit } from '../audit/index.js';
import { forbidden } from '../../shared/errors.js';
import { validate } from '../../shared/middleware/validate.js';
import { createAdminUsersController } from './adminUsers.controller.js';
import type { AdminUsersService } from './adminUsers.service.js';
import {
  AdminUserCreateSchema,
  AdminUserIdParamsSchema,
  AdminUserUpdateSchema,
  PageQuerySchema,
} from './adminUsers.schemas.js';

export function createAdminUsersRouter(service: AdminUsersService): Router {
  const c = createAdminUsersController(service);
  const r = Router();
  r.get('/', validate({ query: PageQuerySchema }), c.list);
  r.post('/', validate({ body: AdminUserCreateSchema }), noEscalation, c.create);
  r.patch('/:id', validate({ params: AdminUserIdParamsSchema, body: AdminUserUpdateSchema }), noEscalation, c.update);
  return r;
}

const NO_ESCALATION = 'Only a Super Admin can manage Super Admin accounts or their own account.';

/** Non-Super-Admins: no Super Admin targets, no promotion to Super Admin, no self-edit. */
function noEscalation(req: Request, _res: Response, next: NextFunction): void {
  const admin = req.admin;
  if (!admin || admin.role === 'SUPER_ADMIN') return next();
  const body = req.body as { role?: string };
  const targetId = (req.params as { id?: string }).id;
  const check = async (): Promise<boolean> => {
    if (body.role === 'SUPER_ADMIN') return false;
    if (!targetId) return true;
    if (targetId === admin.id) return false;
    const target = await prisma.adminUser.findUnique({ where: { id: targetId }, select: { role: true } });
    return target?.role !== 'SUPER_ADMIN';
  };
  check()
    .then(async (allowed) => {
      if (allowed) return next();
      await audit
        .record({
          adminId: admin.id,
          action: 'PERMISSION_DENIED',
          entity: 'admin_user',
          ...(targetId ? { entityId: targetId } : {}),
          metadata: { role: admin.role, reason: 'ADMIN_ESCALATION', requestedRole: body.role ?? null },
          ip: req.ip ?? null,
        })
        .catch(() => undefined);
      next(forbidden(NO_ESCALATION));
    })
    .catch(next);
}
