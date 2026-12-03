// src/pages/candidate/Location.tsx
// Why: onboarding step 2, between sign-in (and the mobile step) and the dashboard (design
// 7.2a). It cannot be skipped: CandidateRoute keeps a non-exempt candidate here until a
// location is captured for this login, and the API refuses the other candidate routes too.

import { useNavigate } from 'react-router';
import { ArihantPlusBanner } from '@/components/auth/ArihantPlusBanner';
import { AuthPageShell } from '@/components/auth/AuthPageShell';
import { CandidateNavBar } from '@/components/layout/CandidateNavBar';
import { LocationGate } from '@/components/location/LocationGate';
import { useCandidateAuth } from '@/stores/candidateAuth';

export default function Location() {
  const navigate = useNavigate();
  const go = () => navigate('/dashboard', { replace: true });
  // HR-exempt candidates are never sent here, but may open it: let them leave.
  const exempt = useCandidateAuth((s) => s.candidate?.locationExempt ?? false);
  return (
    <AuthPageShell nav={<CandidateNavBar />} title="Share your location" subtitle="Required to continue to your exams." brand="plus" aside={<ArihantPlusBanner />}>
      <LocationGate onContinue={go} {...(exempt ? { onSkip: go } : {})} />
    </AuthPageShell>
  );
}
