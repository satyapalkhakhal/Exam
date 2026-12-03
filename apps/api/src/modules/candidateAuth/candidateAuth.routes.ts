// modules/candidateAuth/candidateAuth.routes.ts
// /api/candidate: the public auth endpoints (rate limited per IP and
// identifier; refresh and logout work from the refresh cookie alone), the
// first-time mobile registration (limited per IP and email), then the
// session-protected reads and the location capture.
// Mobile registration has two callers on the same paths: signed out (email +
// roll number in the body) and signed in with no mobile on file (no email in
// the body; the session picks the account). A body without `email` takes the
// signed-in branch; next('route') hands everything else to the signed-out one.
// None of these routes is behind the onboarding gate: they are how a candidate
// gets through it.

import { Router, type NextFunction, type Request, type Response } from 'express';
import {
  CandidateMobileLinkRequestSchema,
  CandidateMobileLinkSessionRequestSchema,
  CandidateMobileLinkSessionVerifySchema,
  CandidateMobileLinkVerifySchema,
  CandidateRequestOtpSchema,
  CandidateVerifyOtpSchema,
  LocationPayloadSchema,
} from '@exam/shared';
import { authenticateCandidate } from '../../shared/middleware/authenticateCandidate.js';
import {
  candidateOtpIdentifierLimiter,
  candidateLocationLimiter,
  candidateMobileLinkIpLimiter,
  candidateMobileLinkRequestLimiter,
  candidateMobileLinkSessionRequestLimiter,
  candidateMobileLinkSessionVerifyLimiter,
  candidateMobileLinkVerifyLimiter,
  candidateOtpIpLimiter,
  candidateVerifyIdentifierLimiter,
  candidateVerifyLimiter,
} from '../../shared/middleware/rateLimit.js';
import { validate } from '../../shared/middleware/validate.js';
import { createCandidateAuthController } from './candidateAuth.controller.js';
import type { CandidateAuthService } from './candidateAuth.service.js';

const hasEmail = (req: Request) => typeof req.body === 'object' && req.body !== null && 'email' in req.body;
/** Signed-in branch of mobile registration only when the body carries no email. */
const signedInLink = (req: Request, _res: Response, next: NextFunction) => (hasEmail(req) ? next('route') : next());

export function createCandidateAuthRouter(service: CandidateAuthService): Router {
  const c = createCandidateAuthController(service);
  const auth = authenticateCandidate(service.isActive);
  const r = Router();
  r.post(
    '/auth/request-otp',
    candidateOtpIpLimiter,
    candidateOtpIdentifierLimiter,
    validate({ body: CandidateRequestOtpSchema }),
    c.requestOtp,
  );
  r.post('/auth/verify-otp', candidateVerifyLimiter, candidateVerifyIdentifierLimiter, validate({ body: CandidateVerifyOtpSchema }), c.verifyOtp);
  r.post(
    '/auth/register-mobile/request',
    candidateMobileLinkIpLimiter,
    signedInLink,
    auth,
    candidateMobileLinkSessionRequestLimiter,
    validate({ body: CandidateMobileLinkSessionRequestSchema }),
    c.requestMobileLink,
  );
  // Signed out. Reached only through next('route') above, which already counted the IP.
  r.post(
    '/auth/register-mobile/request',
    candidateMobileLinkRequestLimiter,
    validate({ body: CandidateMobileLinkRequestSchema }),
    c.requestMobileLink,
  );
  r.post(
    '/auth/register-mobile/verify',
    candidateMobileLinkIpLimiter,
    signedInLink,
    auth,
    candidateMobileLinkSessionVerifyLimiter,
    validate({ body: CandidateMobileLinkSessionVerifySchema }),
    c.verifyMobileLink,
  );
  // Signed out. Reached only through next('route') above, which already counted the IP.
  r.post(
    '/auth/register-mobile/verify',
    candidateMobileLinkVerifyLimiter,
    validate({ body: CandidateMobileLinkVerifySchema }),
    c.verifyMobileLink,
  );
  r.post('/auth/refresh', c.refresh);
  r.post('/auth/logout', c.logout);
  r.get('/me', auth, c.me);
  r.post('/location', auth, candidateLocationLimiter, validate({ body: LocationPayloadSchema }), c.location);
  return r;
}
