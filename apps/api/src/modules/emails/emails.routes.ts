// modules/emails/emails.routes.ts
// router.ts mounts both routers behind authenticateAdmin and Feature Control, at
// /admin/email-templates ("Send emails" or "Email templates") and /admin/emails
// ("Send emails"). Editing, resetting and test-sending templates need "Email
// templates". An HOD emails only their own department's candidates and lists one
// own-department candidate's email history at a time.

import { requireFeature } from '../featureControl/featureControl.js';
import { Router } from 'express';
import { uploadEmailAttachment } from '../../shared/middleware/upload.js';
import type { NextFunction, Request, Response } from 'express';
import { authorize } from '../../shared/middleware/authorize.js';
import { bodyField, ownDepartment, ownDepartmentCandidates, queryField } from '../../shared/middleware/departmentScope.js';
import { validate } from '../../shared/middleware/validate.js';
import { forbidden } from '../../shared/errors.js';
import { createEmailsController } from './emails.controller.js';
import type { EmailsService } from './emails.service.js';
import {
  EmailDispatchListQuerySchema,
  EmailPreviewSchema,
  EmailSendSchema,
  EmailTemplateKeyParamsSchema,
  EmailTemplateUpdateSchema,
} from './emails.schemas.js';

export function createEmailTemplatesRouter(service: EmailsService): Router {
  const c = createEmailsController(service);
  const params = EmailTemplateKeyParamsSchema;
  const r = Router();
  r.get('/', c.listTemplates);
  const superAdmin = requireFeature('EMAIL_TEMPLATES');
  r.put('/:key', superAdmin, validate({ params, body: EmailTemplateUpdateSchema }), c.saveTemplate);
  r.post('/:key/reset', superAdmin, validate({ params }), c.resetTemplate);
  r.post('/:key/preview', validate({ params, body: EmailPreviewSchema }), c.preview);
  r.post('/:key/test', superAdmin, validate({ params, body: EmailPreviewSchema }), c.test);
  return r;
}

export function createEmailsRouter(service: EmailsService): Router {
  const c = createEmailsController(service);
  const r = Router();
  r.post('/send', validate({ body: EmailSendSchema }), ownDepartmentCandidates(bodyField('candidateIds')), c.send);
  r.post('/attachments', uploadEmailAttachment(), c.uploadAttachment);
  // An HOD sees only one of their own candidates' email history at a time.
  const hodNeedsCandidate = (req: Request, _res: Response, next: NextFunction) =>
    next(req.admin?.role === 'HOD' && !(req.query as { candidateId?: string }).candidateId ? forbidden('Choose a candidate.') : undefined);
  r.get('/', validate({ query: EmailDispatchListQuerySchema }), hodNeedsCandidate, ownDepartment('candidate', queryField('candidateId')), c.list);
  return r;
}
