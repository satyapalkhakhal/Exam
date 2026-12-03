// src/api/candidate/auth.ts
// Why: the candidate sign-in calls (plan Task 6). request-otp is always 200 {sent:true}
// (anti-enumeration) except 429 OTP_COOLDOWN; verify-otp sets the cookies and returns the profile.

import { useMutation } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import type { CandidateSelf } from '@/types/auth';

export function useRequestOtp() {
  return useMutation({
    mutationFn: (body: { identifier: string }) =>
      apiFetch<{ sent: true }>('candidate', '/auth/request-otp', { method: 'POST', json: body, noRedirect: true }),
  });
}

export interface MobileLinkBody {
  email: string;
  rollNumber: string;
  mobile: string;
}

/** Signed in with no mobile on file: the session picks the account, so only the mobile is sent. */
export interface SessionMobileLinkBody {
  mobile: string;
}

/**
 * First-time mobile registration: always 200 {sent:true} like request-otp, except 429 OTP_COOLDOWN.
 * Signed out it takes email + roll number; signed in, just the mobile.
 */
export function useRequestMobileLink() {
  return useMutation({
    mutationFn: (body: MobileLinkBody | SessionMobileLinkBody) =>
      apiFetch<{ sent: true }>('candidate', '/auth/register-mobile/request', { method: 'POST', json: body, noRedirect: true }),
  });
}

/**
 * Links the mobile and returns the profile. Signed out it also signs the candidate in (sets
 * the cookies); signed in it keeps the current login.
 */
export function useVerifyMobileLink() {
  return useMutation({
    mutationFn: (body: (MobileLinkBody | SessionMobileLinkBody) & { code: string }) =>
      apiFetch<{ candidate: CandidateSelf }>('candidate', '/auth/register-mobile/verify', {
        method: 'POST',
        json: body,
        noRedirect: true,
      }),
  });
}

export function useCandidateVerifyOtp() {
  return useMutation({
    mutationFn: (body: { identifier: string; code: string }) =>
      apiFetch<{ candidate: CandidateSelf }>('candidate', '/auth/verify-otp', {
        method: 'POST',
        json: body,
        noRedirect: true,
      }),
  });
}
