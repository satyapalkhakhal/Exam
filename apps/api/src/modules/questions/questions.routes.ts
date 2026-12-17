// modules/questions/questions.routes.ts
// Two routers, both mounted behind authenticateAdmin in router.ts: /admin/questions
// (reads open to any admin so Evaluators see guidance; writes Super Admin or HOD) and the
// round-scoped /admin/rounds/:id/questions/* (order, unlock, copy; Super Admin or HOD).
// An HOD is held to their own department's rounds by ownDepartment (BRD 2.0 HOD module).

import { Router } from 'express';
import { authorize } from '../../shared/middleware/authorize.js';
import { adminUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { uploadSpreadsheet } from '../../shared/middleware/upload.js';
import { validate } from '../../shared/middleware/validate.js';
import { bodyField, ownDepartment, param, queryField } from '../../shared/middleware/departmentScope.js';
import { createQuestionsController } from './questions.controller.js';
import type { QuestionsService } from './questions.service.js';
import {
  CopyQuestionsSchema,
  IdParamsSchema,
  ImportConfirmSchema,
  ImportPreviewBodySchema,
  QuestionActiveSchema,
  QuestionCreateSchema,
  QuestionListQuerySchema,
  QuestionOrderSchema,
  QuestionUnlockSchema,
  QuestionUpdateSchema,
} from './questions.schemas.js';

const superAdmin = authorize('SUPER_ADMIN', 'HOD');
const ownRound = (pick: Parameters<typeof ownDepartment>[1]) => ownDepartment('round', pick);
const ownQuestion = ownDepartment('question', param('id'));

export function createQuestionsRouter(service: QuestionsService): Router {
  const c = createQuestionsController(service);
  const r = Router();
  r.get('/', validate({ query: QuestionListQuerySchema }), ownRound(queryField('roundId')), c.list);
  r.get('/template.csv', superAdmin, c.template);
  r.get('/sample.csv', superAdmin, c.sample);
  r.post('/', superAdmin, validate({ body: QuestionCreateSchema }), ownRound(bodyField('roundId')), c.create);
  r.post(
    '/import/preview',
    superAdmin,
    adminUploadLimiter,
    uploadSpreadsheet('file', { documents: true }),
    validate({ body: ImportPreviewBodySchema }),
    ownRound(bodyField('roundId')),
    c.preview,
  );
  r.post('/import/confirm', superAdmin, validate({ body: ImportConfirmSchema }), c.confirm);
  r.patch('/:id', superAdmin, validate({ params: IdParamsSchema, body: QuestionUpdateSchema }), ownQuestion, c.update);
  r.patch('/:id/active', superAdmin, validate({ params: IdParamsSchema, body: QuestionActiveSchema }), ownQuestion, c.setActive);
  return r;
}

export function createRoundQuestionsRouter(service: QuestionsService): Router {
  const c = createQuestionsController(service);
  const r = Router();
  r.patch('/:id/questions/order', superAdmin, validate({ params: IdParamsSchema, body: QuestionOrderSchema }), ownRound(param('id')), c.reorder);
  r.post('/:id/questions/unlock', superAdmin, validate({ params: IdParamsSchema, body: QuestionUnlockSchema }), ownRound(param('id')), c.unlock);
  r.post(
    '/:id/questions/copy',
    superAdmin,
    validate({ params: IdParamsSchema, body: CopyQuestionsSchema }),
    ownRound(param('id')),
    ownRound(bodyField('fromRoundId')),
    c.copyFrom,
  );
  return r;
}
