import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onboardingRedirect, pendingStep } from '../src/lib/candidateOnboarding.js';
import { apiFetch, ApiError } from '../src/lib/api.js';
import { useCandidateAuth } from '../src/stores/candidateAuth.js';

const fresh = { mobileLinked: false, locationCaptured: false, locationExempt: false };

test('the mobile comes first, even for a location-exempt candidate or one whose location is captured', () => {
  assert.equal(pendingStep(fresh), '/verify-mobile');
  assert.equal(pendingStep({ ...fresh, locationExempt: true }), '/verify-mobile');
  assert.equal(pendingStep({ ...fresh, locationCaptured: true }), '/verify-mobile');
  for (const path of ['/dashboard', '/location', '/exams/abc', '/exams/abc/take', '/exams/abc/submitted']) {
    assert.equal(onboardingRedirect(fresh, path), '/verify-mobile', path);
  }
  assert.equal(onboardingRedirect(fresh, '/verify-mobile'), null);
});

test('with a mobile, location is next unless exempt', () => {
  const linked = { ...fresh, mobileLinked: true };
  assert.equal(pendingStep(linked), '/location');
  for (const path of ['/dashboard', '/exams/abc', '/exams/abc/take', '/verify-mobile']) {
    assert.equal(onboardingRedirect(linked, path), '/location', path);
  }
  assert.equal(onboardingRedirect(linked, '/location'), null);
  assert.equal(pendingStep({ ...linked, locationExempt: true }), null);
});

test('once done every page is open, and the mobile step sends to the dashboard', () => {
  const done = { mobileLinked: true, locationCaptured: true, locationExempt: false };
  assert.equal(pendingStep(done), null);
  for (const path of ['/dashboard', '/exams/abc', '/exams/abc/take', '/location']) {
    assert.equal(onboardingRedirect(done, path), null, path);
  }
  assert.equal(onboardingRedirect(done, '/verify-mobile'), '/dashboard');
  assert.equal(onboardingRedirect({ ...done, locationCaptured: false, locationExempt: true }, '/dashboard'), null);
});

// ---- apiFetch keeps the stored profile in step with the server's gate ------

const signedIn = { id: 'a1', fullName: 'T', email: 't@x.in', mobileLinked: true, locationCaptured: true, locationExempt: false, examCount: 1, resume: null };
const failWith = (status: number, code: string) => {
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ success: false, error: { message: 'no', code } }), {
      status,
      headers: { 'content-type': 'application/json' },
    })) as typeof fetch;
};

test('a 403 MOBILE_REQUIRED / LOCATION_REQUIRED from a candidate route marks that step undone', async () => {
  useCandidateAuth.getState().setCandidate({ ...signedIn });
  failWith(403, 'LOCATION_REQUIRED');
  await assert.rejects(apiFetch('candidate', '/exams', { noRedirect: true }), (e) => e instanceof ApiError && e.code === 'LOCATION_REQUIRED');
  assert.equal(useCandidateAuth.getState().candidate?.locationCaptured, false);
  assert.equal(useCandidateAuth.getState().candidate?.mobileLinked, true);

  failWith(403, 'MOBILE_REQUIRED');
  await assert.rejects(apiFetch('candidate', '/resume', { method: 'PUT', noRedirect: true }));
  assert.equal(useCandidateAuth.getState().candidate?.mobileLinked, false);
});

test("the exam start's own 400 LOCATION_REQUIRED leaves the login location alone", async () => {
  useCandidateAuth.getState().setCandidate({ ...signedIn });
  failWith(400, 'LOCATION_REQUIRED');
  await assert.rejects(apiFetch('candidate', '/exams/x/start', { method: 'POST', noRedirect: true }));
  assert.equal(useCandidateAuth.getState().candidate?.locationCaptured, true);
  useCandidateAuth.getState().clear();
});
