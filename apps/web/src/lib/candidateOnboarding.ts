// src/lib/candidateOnboarding.ts
// Why: after sign-in a candidate must (1) add and verify a mobile number, then (2) share
// their location (unless HR exempted every exam), before any other candidate page. The
// API enforces the same order (403 MOBILE_REQUIRED / LOCATION_REQUIRED); this decides
// where CandidateRoute sends the candidate, so the pages never see a half-onboarded one.

import type { CandidateSelf } from '@exam/shared';

export const VERIFY_MOBILE_PATH = '/verify-mobile';
export const LOCATION_PATH = '/location';

type Onboarding = Pick<CandidateSelf, 'mobileLinked' | 'locationCaptured' | 'locationExempt'>;

/** The next onboarding step still to do, or null when the candidate may use every page. */
export function pendingStep(c: Onboarding): typeof VERIFY_MOBILE_PATH | typeof LOCATION_PATH | null {
  if (!c.mobileLinked) return VERIFY_MOBILE_PATH;
  if (!c.locationCaptured && !c.locationExempt) return LOCATION_PATH;
  return null;
}

/** Where to redirect a signed-in candidate who asked for `pathname`, or null to let them through. */
export function onboardingRedirect(c: Onboarding, pathname: string): string | null {
  const step = pendingStep(c);
  if (step) return pathname === step ? null : step;
  // Done: the mobile step has nothing left to show. The location page stays reachable
  // (it re-captures harmlessly), so a bookmarked /location still works.
  if (pathname === VERIFY_MOBILE_PATH) return '/dashboard';
  return null;
}
