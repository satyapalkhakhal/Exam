// src/components/layout/CandidateRoute.tsx
// Why: gate for the candidate pages. Rehydrates the candidate from /me and sends
// signed-out visitors to /login. A signed-in candidate is then held on the onboarding
// steps, in order, until both are done (lib/candidateOnboarding): add and verify a
// mobile number (/verify-mobile) if the account has none, then share their location
// (/location) unless HR exempted them. The API refuses the other candidate routes
// until then too (403 MOBILE_REQUIRED / LOCATION_REQUIRED).

import { Navigate, Outlet, useLocation } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { onboardingRedirect } from '@/lib/candidateOnboarding';
import { useCandidateAuth } from '@/stores/candidateAuth';
import type { CandidateSelf } from '@/types/auth';

export function CandidateRoute() {
  const { pathname } = useLocation();
  const candidate = useCandidateAuth((s) => s.candidate);
  const setCandidate = useCandidateAuth((s) => s.setCandidate);
  const me = useQuery({
    queryKey: ['candidate', 'me'],
    enabled: candidate === null,
    queryFn: async () => {
      const res = await apiFetch<{ candidate: CandidateSelf } | CandidateSelf>('candidate', '/me', { noRedirect: true });
      const c = 'candidate' in res ? res.candidate : res;
      setCandidate(c);
      return c;
    },
  });

  if (candidate === null) {
    if (me.isPending) return <div className="p-8 text-sm text-muted-foreground" role="status">Loading…</div>;
    return <Navigate to="/login" replace />;
  }
  const next = onboardingRedirect(candidate, pathname);
  if (next) return <Navigate to={next} replace />;
  return <Outlet />;
}
