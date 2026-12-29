// src/App.tsx
// Route table. Candidate pages sit inside CandidateRoute; /admin/* is lazy-loaded
// behind AdminRoute so the candidate bundle never includes admin code. Pages that
// later tasks build are placeholders for now.

import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AdminRoute } from '@/components/layout/AdminRoute';
import { AdminRole } from '@exam/shared';
import { CandidateRoute } from '@/components/layout/CandidateRoute';
import CandidateLogin from '@/pages/candidate/Login';
import CandidateRegister from '@/pages/candidate/Register';
import CandidateLocation from '@/pages/candidate/Location';
import CandidateDashboard from '@/pages/candidate/Dashboard';
import CandidateExamDetail from '@/pages/candidate/ExamDetail';
import CandidateExam from '@/pages/candidate/Exam';
import CandidateSubmitted from '@/pages/candidate/Submitted';
import CandidateProject from '@/pages/candidate/Project';

const AdminLayout = lazy(() => import('@/components/layout/AdminLayout').then((m) => ({ default: m.AdminLayout })));
const Login = lazy(() => import('@/pages/admin/Login'));
const ForgotPassword = lazy(() => import('@/pages/admin/ForgotPassword'));
const ResetPassword = lazy(() => import('@/pages/admin/ResetPassword'));
const Dashboard = lazy(() => import('@/pages/admin/Dashboard'));
const AdminUsers = lazy(() => import('@/pages/admin/AdminUsers'));
const Integrations = lazy(() => import('@/pages/admin/Integrations'));
const AuditLog = lazy(() => import('@/pages/admin/AuditLog'));
const FeatureControl = lazy(() => import('@/pages/admin/FeatureControl'));
const NoAccess = lazy(() => import('@/pages/admin/NoAccess'));
const Roles = lazy(() => import('@/pages/admin/Roles'));
const Departments = lazy(() => import('@/pages/admin/Departments'));
const Colleges = lazy(() => import('@/pages/admin/Colleges'));
const Questions = lazy(() => import('@/pages/admin/Questions'));
const ProfileQuestions = lazy(() => import('@/pages/admin/Questions').then((m) => ({ default: m.ProfileQuestions })));
const Candidates = lazy(() => import('@/pages/admin/Candidates'));
const CandidateDetail = lazy(() => import('@/pages/admin/CandidateDetail'));
const ProjectViewer = lazy(() => import('@/pages/admin/ProjectViewer'));
const DocumentViewer = lazy(() => import('@/pages/admin/DocumentViewer'));
const Submissions = lazy(() => import('@/pages/admin/Submissions'));
const PausedExams = lazy(() => import('@/pages/admin/PausedExams'));
const Marking = lazy(() => import('@/pages/admin/Marking'));
const Analytics = lazy(() => import('@/pages/admin/Analytics'));
const CandidateReport = lazy(() => import('@/pages/admin/CandidateReport'));
const SecurityReports = lazy(() => import('@/pages/admin/SecurityReports'));
const Leaderboard = lazy(() => import('@/pages/admin/Leaderboard'));
const Feedback = lazy(() => import('@/pages/admin/Feedback'));
const EmailTemplates = lazy(() => import('@/pages/admin/EmailTemplates'));

const SA = [AdminRole.SUPER_ADMIN] as const;
const Fallback = <div className="p-8 text-sm text-muted-foreground" role="status">Loading…</div>;

export function App() {
  return (
    <Suspense fallback={Fallback}>
      <Routes>
        <Route path="/login" element={<CandidateLogin />} />
        <Route path="/register" element={<CandidateRegister />} />
        <Route element={<CandidateRoute />}>
          {/* Onboarding, in this order (CandidateRoute enforces it): mobile, then location. */}
          <Route path="/verify-mobile" element={<CandidateRegister signedIn />} />
          <Route path="/location" element={<CandidateLocation />} />
          <Route path="/dashboard" element={<CandidateDashboard />} />
          <Route path="/exams/:applicationId" element={<CandidateExamDetail />} />
          <Route path="/exams/:applicationId/take" element={<CandidateExam />} />
          <Route path="/exams/:applicationId/submitted" element={<CandidateSubmitted />} />
          <Route path="/exams/:applicationId/project" element={<CandidateProject />} />
          <Route path="/exam" element={<Navigate to="/dashboard" replace />} />
          <Route path="/submitted" element={<Navigate to="/dashboard" replace />} />
        </Route>

        <Route path="/admin/login" element={<Login />} />
        <Route path="/admin/forgot-password" element={<ForgotPassword />} />
        <Route path="/admin/reset-password" element={<ResetPassword />} />
        <Route element={<AdminRoute />}>
          <Route element={<AdminLayout />}>
            <Route path="/admin/no-access" element={<NoAccess />} />
            <Route element={<AdminRoute features={['DASHBOARD']} />}>
              <Route path="/admin" element={<Dashboard />} />
            </Route>
            <Route element={<AdminRoute features={['SUBMISSIONS']} />}>
              <Route path="/admin/submissions" element={<Submissions />} />
              <Route path="/admin/submissions/:attemptId" element={<Marking />} />
            </Route>
            <Route element={<AdminRoute features={['JOB_PROFILES', 'DRIVES']} />}>
              <Route path="/admin/settings" element={<Roles />} />
            </Route>
            <Route element={<AdminRoute features={['QUESTIONS', 'QUESTION_IMPORT']} />}>
              <Route path="/admin/questions" element={<Questions />} />
              <Route path="/admin/questions/:jobRoleId" element={<ProfileQuestions />} />
            </Route>
            <Route element={<AdminRoute features={['PROCTORING']} />}>
              <Route path="/admin/paused-exams" element={<PausedExams />} />
            </Route>
            <Route element={<AdminRoute features={['LEADERBOARD']} />}>
              <Route path="/admin/leaderboard" element={<Leaderboard />} />
            </Route>
            <Route element={<AdminRoute features={['ANALYTICS']} />}>
              <Route path="/admin/analytics" element={<Analytics />} />
              <Route path="/admin/analytics/candidates/:id" element={<CandidateReport />} />
            </Route>
            <Route element={<AdminRoute features={['SECURITY_REPORTS']} />}>
              <Route path="/admin/security" element={<SecurityReports />} />
            </Route>
            <Route element={<AdminRoute features={['FEEDBACK']} />}>
              <Route path="/admin/feedback" element={<Feedback />} />
            </Route>
            <Route element={<AdminRoute features={['CANDIDATES']} />}>
              {/* HOD: own department's candidates only (the API scopes every call). */}
              <Route path="/admin/candidates" element={<Candidates />} />
              <Route path="/admin/candidates/:id" element={<CandidateDetail />} />
              <Route path="/admin/candidates/:id/project" element={<ProjectViewer />} />
              <Route path="/admin/candidates/:id/document" element={<DocumentViewer />} />
            </Route>
            <Route element={<AdminRoute features={['COLLEGES']} />}>
              <Route path="/admin/colleges" element={<Colleges />} />
            </Route>
            <Route element={<AdminRoute features={['DEPARTMENTS']} />}>
              <Route path="/admin/departments" element={<Departments />} />
            </Route>
            <Route element={<AdminRoute features={['EMAIL_TEMPLATES']} />}>
              <Route path="/admin/email-templates" element={<EmailTemplates />} />
            </Route>
            <Route element={<AdminRoute features={['ADMIN_USERS']} />}>
              <Route path="/admin/users" element={<AdminUsers />} />
            </Route>
            <Route element={<AdminRoute features={['INTEGRATIONS']} />}>
              <Route path="/admin/integrations" element={<Integrations />} />
            </Route>
            <Route element={<AdminRoute features={['AUDIT_LOG']} />}>
              <Route path="/admin/audit" element={<AuditLog />} />
            </Route>
            {/* Feature Control: Super Admin only, never one of its own switches. */}
            <Route element={<AdminRoute roles={SA} />}>
              <Route path="/admin/feature-control" element={<FeatureControl />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    </Suspense>
  );
}
