// router.ts
// Mounted under /api. Admin areas other than /auth are gated here, at the
// mount, by authenticateAdmin + authorize, so no Super Admin router can be
// mounted without its role check. The results router is mounted last at
// /admin and gates each route itself (the dashboard is open to evaluators).

import { Router } from 'express';
import { adminAuthService, createAdminAuthRouter } from './modules/adminAuth/index.js';
import { adminUsersService, createAdminUsersRouter } from './modules/adminUsers/index.js';
import { createJobRolesRouter, jobRoles } from './modules/jobRoles/index.js';
import { ats, atsScreening, createAtsCandidateRouter, createAtsSettingRouter, createJdFileRouter } from './modules/ats/index.js';
import { createDepartmentsRouter, departments } from './modules/departments/index.js';
import { createDrivesRouter, drives } from './modules/drives/index.js';
import { createQuestionsRouter, createRoundQuestionsRouter, questions } from './modules/questions/index.js';
import { candidates, createCandidatesRouter } from './modules/candidates/index.js';
import { candidateAuthService, createCandidateAuthRouter } from './modules/candidateAuth/index.js';
import { createExamRouter, examAuth, examService, ownsApplication } from './modules/exam/index.js';
import { createEvaluationRouter, evaluation } from './modules/evaluation/index.js';
import { createResultsRouter, results } from './modules/results/index.js';
import { analytics, candidateReports, createAnalyticsRouter } from './modules/analytics/index.js';
import { createSecurityRouter, security } from './modules/security/index.js';
import { createFeedbackRouter, feedback } from './modules/feedback/index.js';
import { aiEvaluation, createAiEvaluationRouter } from './modules/aiEvaluation/index.js';
import { audit, createAuditRouter } from './modules/audit/index.js';
import { createAdminResumeRouter, createCandidateResumeRouter, resumes } from './modules/resumes/index.js';
import { createAdminProjectRouter, createCandidateProjectRouter, projects } from './modules/projects/index.js';
import { createIntegrationsRouter, createIntegrationsService, integrationsRepository } from './modules/integrations/index.js';
import { createEmailTemplatesRouter, createEmailsRouter, emails } from './modules/emails/index.js';
import { sendEmail, sendSms } from './modules/messaging/index.js';
import { systemConfig } from './modules/systemConfig/index.js';
import { requireStore } from './infrastructure/storage/index.js';
import { authenticateAdmin } from './shared/middleware/authenticateAdmin.js';
import { authorize } from './shared/middleware/authorize.js';
import { createFeatureControlRouter, requireFeature } from './modules/featureControl/featureControl.js';
import { createCandidateSnapshotRouter, createProctoringRouter, createSnapshotsService, proctoringRepository } from './modules/proctoring/index.js';

const integrationsService = createIntegrationsService({
  config: systemConfig,
  audit: (entry) => audit.record(entry),
  sendSms,
  sendEmail,
  testAi: aiEvaluation.testConnection,
  countCandidatesWithoutMobile: integrationsRepository.countCandidatesWithoutMobile,
});

const snapshots = createSnapshotsService({
  openAttempt: examService.activeAttemptFor,
  store: requireStore,
  repo: proctoringRepository,
  audit: (entry) => audit.record(entry),
});

const superAdminOnly = [authenticateAdmin, authorize('SUPER_ADMIN')];

export const router = Router();

router.use('/admin/auth', createAdminAuthRouter(adminAuthService));
router.use('/admin/users', authenticateAdmin, requireFeature('ADMIN_USERS'), createAdminUsersRouter(adminUsersService));
router.use('/admin/audit', authenticateAdmin, requireFeature('AUDIT_LOG'), createAuditRouter(audit));
router.use('/admin/integrations', authenticateAdmin, requireFeature('INTEGRATIONS'), createIntegrationsRouter(integrationsService));
router.use('/admin/ai-evaluations', authenticateAdmin, requireFeature('AI_MARKING'), createAiEvaluationRouter(aiEvaluation));
// Feature Control is Super Admin only and never one of its own switches.
router.use('/admin/feature-control', ...superAdminOnly, createFeatureControlRouter());
router.use('/admin/ats-setting', ...superAdminOnly, createAtsSettingRouter());
// Templates: read and preview with "Send emails" or "Email templates"; editing needs
// "Email templates" (per route inside). Sending: "Send emails" (HOD: own department).
router.use('/admin/email-templates', authenticateAdmin, requireFeature('CANDIDATE_EMAILS', 'EMAIL_TEMPLATES'), createEmailTemplatesRouter(emails));
router.use('/admin/emails', authenticateAdmin, requireFeature('CANDIDATE_EMAILS'), createEmailsRouter(emails));
router.use('/admin/departments', authenticateAdmin, createDepartmentsRouter(departments));
// Per-route roles inside: Super Admin and HOD (own department only).
router.use('/admin/feedback', authenticateAdmin, createFeedbackRouter(feedback));
router.use('/admin/roles', authenticateAdmin, createJdFileRouter(ats));
router.use('/admin/roles', authenticateAdmin, createJobRolesRouter(jobRoles));
router.use('/admin/rounds', authenticateAdmin, createRoundQuestionsRouter(questions));
router.use('/admin/questions', authenticateAdmin, createQuestionsRouter(questions));
// Per-route Super Admin guard inside: /admin/candidates/:id/decision (results router) is also open to HODs.
router.use('/admin/candidates', authenticateAdmin, createCandidatesRouter(candidates));
router.use('/admin/candidates', authenticateAdmin, createAdminResumeRouter(resumes));
router.use('/admin/candidates', authenticateAdmin, createAtsCandidateRouter(ats, atsScreening));
router.use('/admin/candidates', authenticateAdmin, createAdminProjectRouter(projects));
router.use('/admin/submissions', authenticateAdmin, createEvaluationRouter(evaluation));
// Camera proctoring: paused exams, resume / end (HOD: own department, per route inside).
router.use(
  '/admin/proctoring',
  authenticateAdmin,
  requireFeature('PROCTORING'),
  createProctoringRouter({
    listPaused: proctoringRepository.listPaused,
    pausedAttempt: proctoringRepository.pausedAttempt,
    resume: examService.resumePaused,
    end: examService.endPaused,
  }, snapshots),
);
// Last /admin mount: dashboard, leaderboard, decisions, exports (per-route roles).
router.use('/admin', authenticateAdmin, createDrivesRouter(drives));
router.use('/admin', authenticateAdmin, createAnalyticsRouter(analytics, candidateReports));
router.use('/admin', authenticateAdmin, createSecurityRouter(security));
router.use('/admin', authenticateAdmin, createResultsRouter(results));
router.use('/candidate', createCandidateAuthRouter(candidateAuthService));
router.use('/candidate/resume', createCandidateResumeRouter(resumes, candidateAuthService.isActive, candidateAuthService.readiness));
// Before the exam router so its JSON-only body handling never sees the multipart upload.
router.use('/candidate/exams/:applicationId/project', createCandidateProjectRouter(projects, candidateAuthService.isActive, ownsApplication, candidateAuthService.readiness));
router.use('/candidate/exams/:applicationId/proctor/snapshot', createCandidateSnapshotRouter(snapshots, candidateAuthService.isActive, ownsApplication, candidateAuthService.readiness));
router.use('/candidate/exams', createExamRouter(examService, examAuth, ownsApplication));
