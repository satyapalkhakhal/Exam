// shared/middleware/authenticateCandidate.ts
// Candidate routes (the token subject is a candidate account id): verifies the candidate access cookie (candidate secret +
// audience, so an admin token is rejected), requires the login-session family
// it carries, and re-checks that the account still has an eligible application so a
// deactivation takes effect on the next request. A token issued before
// revokeAllSessions('candidate', id) is refused, and so is one whose login
// family was revoked (logout, refresh-token reuse). Sets
// req.candidate = {id, sessionFamily}; every candidate query is scoped by this
// id, never by anything in the URL.
// With `ready` (every candidate route except sign-in, /me, location and mobile
// registration), the account must also have finished onboarding: a linked
// mobile (403 MOBILE_REQUIRED), then a location for this login unless exempt
// (403 LOCATION_REQUIRED). `ready` replaces the isActive lookup, not adds to it.

import type { NextFunction, Request, Response } from 'express';
import { COOKIES, assertSessionLive, verifyAccess } from '../../modules/adminAuth/tokens.js';
import { AppError, unauthorized } from '../errors.js';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      candidate?: { id: string; sessionFamily: string };
    }
  }
}

export type CandidateReadinessCheck = (
  accountId: string,
  sessionFamily: string,
) => Promise<'inactive' | 'mobile_required' | 'location_required' | 'ready'>;

const assertReady = (state: Awaited<ReturnType<CandidateReadinessCheck>>): void => {
  if (state === 'inactive') throw unauthorized();
  if (state === 'mobile_required') throw new AppError(403, 'MOBILE_REQUIRED', 'Add and verify your mobile number to continue.');
  if (state === 'location_required') throw new AppError(403, 'LOCATION_REQUIRED', 'Enable location to continue.');
};

export function authenticateCandidate(isActive: (accountId: string) => Promise<boolean>, ready?: CandidateReadinessCheck) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const token: unknown = req.cookies?.[COOKIES.candidate.access];
    if (typeof token !== 'string' || token === '') {
      next(unauthorized());
      return;
    }
    let payload: ReturnType<typeof verifyAccess>;
    try {
      payload = verifyAccess('candidate', token);
    } catch (err) {
      next(err);
      return;
    }
    const family = payload.fam;
    if (!family) {
      next(unauthorized());
      return;
    }
    assertSessionLive('candidate', payload)
      .then(async () => {
        if (ready) assertReady(await ready(payload.sub, family));
        else if (!(await isActive(payload.sub))) throw unauthorized();
        req.candidate = { id: payload.sub, sessionFamily: family };
        next();
      })
      .catch(next);
  };
}
