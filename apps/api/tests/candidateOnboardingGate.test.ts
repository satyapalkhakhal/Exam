// tests/candidateOnboardingGate.test.ts
// The candidate onboarding gate: a signed-in account needs a verified mobile,
// then (unless every eligible application is location-exempt) a LOGIN location
// for this login, before any exam or document route answers. A candidate with
// no mobile finishes the first-time registration while signed in: the session
// picks the account, and verifying keeps the current login.

import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import RedisMock from 'ioredis-mock';
import type { Redis } from 'ioredis';
import type { NextFunction, Request, Response } from 'express';
import { setRedisClient } from '../src/infrastructure/redis/redis.js';
import { AppError } from '../src/shared/errors.js';
import { errorHandler } from '../src/shared/middleware/errorHandler.js';
import { authenticateCandidate, type CandidateReadinessCheck } from '../src/shared/middleware/authenticateCandidate.js';
import { COOKIES, issueRefreshToken, peekRefreshFamily, signAccess } from '../src/modules/adminAuth/tokens.js';
import { createCandidateAuthRouter } from '../src/modules/candidateAuth/candidateAuth.routes.js';
import {
  createCandidateAuthService,
  type AccountApplication,
  type CandidateAccountRecord,
  type CandidateAuthRepository,
} from '../src/modules/candidateAuth/candidateAuth.service.js';
import type { ClientInfo } from '../src/shared/utils/clientInfo.js';

const client = { ip: '10.0.0.1', userAgent: 'test', browser: null, os: null, deviceType: null } as unknown as ClientInfo;
const MOBILE = '9876543210';

beforeEach(() => setRedisClient(new RedisMock() as unknown as Redis));

const app = (id: string, over: Partial<AccountApplication> = {}): AccountApplication => ({
  id,
  fullName: `Name ${id}`,
  rollNumber: 'R1',
  eligible: true,
  locationExempt: false,
  ...over,
});

function setup(seed: Partial<CandidateAccountRecord> = {}, granted = false) {
  const account: CandidateAccountRecord = { id: 'acc-1', email: 'p@x.in', mobile: null, applications: [app('a1')], ...seed };
  const issued: Array<{ purpose: string; subjectId: string; recipient: { email: string | null; mobile: string | null } }> = [];
  const activity: string[] = [];
  const grantedFamilies = new Set<string>();
  const repo: CandidateAuthRepository = {
    findByIdentifier: async (id) => (id.includes('@') ? (account.email === id ? account : null) : account.mobile === id ? account : null),
    findById: async (id) => (id === account.id ? account : null),
    linkMobile: async (_id, mobile) => {
      if (account.mobile !== null) return 'already_linked';
      account.mobile = mobile;
      return 'linked';
    },
    hasGrantedLogin: async (_id, fam) => granted || grantedFamilies.has(fam),
    recordLocation: async (e) => {
      if (e.permission === 'GRANTED') grantedFamilies.add(e.sessionFamily);
    },
    recordActivity: async (e) => void activity.push(`${e.candidateId}:${e.eventType}`),
  };
  const service = createCandidateAuthService({
    repo,
    audit: async () => {},
    otp: {
      issue: async (p) => void issued.push(p),
      verify: async (p) => {
        if (p.code !== '123456') throw new AppError(400, 'OTP_INVALID', 'Incorrect code.');
      },
    },
  });
  return { account, service, issued, activity };
}

async function login(sub: string) {
  const refresh = await issueRefreshToken('candidate', sub);
  const fam = (await peekRefreshFamily('candidate', refresh))!;
  return { fam, access: signAccess('candidate', { sub, fam }) };
}

// ---- readiness ------------------------------------------------------------

test('readiness: mobile first, then location for this login, then ready', async () => {
  assert.equal(await setup().service.readiness('acc-1', 'f'), 'mobile_required');
  // No mobile wins over a missing location, and over an exemption.
  assert.equal(await setup({ applications: [app('a1', { locationExempt: true })] }).service.readiness('acc-1', 'f'), 'mobile_required');
  assert.equal(await setup({ mobile: MOBILE }).service.readiness('acc-1', 'f'), 'location_required');
  assert.equal(await setup({ mobile: MOBILE }, true).service.readiness('acc-1', 'f'), 'ready');
});

test('readiness: an exempt account skips location; partly exempt does not', async () => {
  assert.equal(await setup({ mobile: MOBILE, applications: [app('a1', { locationExempt: true })] }).service.readiness('acc-1', 'f'), 'ready');
  const partly = setup({ mobile: MOBILE, applications: [app('a1', { locationExempt: true }), app('a2')] });
  assert.equal(await partly.service.readiness('acc-1', 'f'), 'location_required');
  // An ineligible application's exemption does not count either way.
  const viaIneligible = setup({ mobile: MOBILE, applications: [app('a1', { locationExempt: true }), app('a2', { eligible: false })] });
  assert.equal(await viaIneligible.service.readiness('acc-1', 'f'), 'ready');
});

test('readiness: unknown or ineligible account is inactive', async () => {
  assert.equal(await setup().service.readiness('nobody', 'f'), 'inactive');
  assert.equal(await setup({ mobile: MOBILE, applications: [app('a1', { eligible: false })] }).service.readiness('acc-1', 'f'), 'inactive');
});

test('readiness: location counts only for the login that captured it', async () => {
  const f = setup({ mobile: MOBILE });
  await f.service.recordLocation({ id: 'acc-1', sessionFamily: 'fam-A' }, { stage: 'LOGIN', permission: 'GRANTED', latitude: 1, longitude: 2 }, client);
  assert.equal(await f.service.readiness('acc-1', 'fam-A'), 'ready');
  assert.equal(await f.service.readiness('acc-1', 'fam-B'), 'location_required');
});

test('/me reports mobileLinked', async () => {
  assert.equal((await setup().service.me('acc-1', 'f')).candidate.mobileLinked, false);
  assert.equal((await setup({ mobile: MOBILE }).service.me('acc-1', 'f')).candidate.mobileLinked, true);
});

// ---- middleware -----------------------------------------------------------

function runAuth(token: string, ready: CandidateReadinessCheck, isActive = async () => true): Promise<{ err: unknown; req: Request }> {
  const req = { cookies: { [COOKIES.candidate.access]: token } } as unknown as Request;
  return new Promise((resolve) => {
    const next: NextFunction = (err?: unknown) => resolve({ err, req });
    authenticateCandidate(isActive, ready)(req, {} as Response, next);
  });
}

test('authenticateCandidate with the gate: 403 MOBILE_REQUIRED, 403 LOCATION_REQUIRED, 401 inactive, pass when ready', async () => {
  const { access, fam } = await login('acc-1');
  const seen: Array<[string, string]> = [];
  const gate = (state: Awaited<ReturnType<CandidateReadinessCheck>>): CandidateReadinessCheck => async (id, f) => {
    seen.push([id, f]);
    return state;
  };
  const mobile = (await runAuth(access, gate('mobile_required'))).err as AppError;
  assert.equal(mobile.statusCode, 403);
  assert.equal(mobile.code, 'MOBILE_REQUIRED');
  const location = (await runAuth(access, gate('location_required'))).err as AppError;
  assert.equal(location.statusCode, 403);
  assert.equal(location.code, 'LOCATION_REQUIRED');
  assert.equal(((await runAuth(access, gate('inactive'))).err as AppError).code, 'UNAUTHORIZED');
  const ok = await runAuth(access, gate('ready'), async () => {
    throw new Error('isActive must not be called when the gate is on');
  });
  assert.equal(ok.err, undefined);
  assert.deepEqual(ok.req.candidate, { id: 'acc-1', sessionFamily: fam });
  assert.deepEqual(seen[0], ['acc-1', fam], 'the gate checks this login');
});

// ---- signed-in mobile registration (service) -------------------------------

test('signed in without a mobile: the session picks the account, the SMS goes to the typed number', async () => {
  const f = setup({ applications: [app('a1'), app('a2')] });
  assert.deepEqual(await f.service.requestMobileLink({ accountId: 'acc-1', mobile: MOBILE, client }), { sent: true });
  assert.equal(f.issued.length, 1);
  assert.equal(f.issued[0]!.purpose, 'candidate_mobile_link');
  assert.equal(f.issued[0]!.subjectId, `acc-1:${MOBILE}`);
  assert.deepEqual(f.issued[0]!.recipient, { email: null, mobile: MOBILE });
});

test('signed in: verifying links the mobile and keeps the login (no new tokens)', async () => {
  const f = setup({ applications: [app('a1'), app('a2')] });
  const out = await f.service.verifyMobileLinkForSession({ accountId: 'acc-1', sessionFamily: 'fam', mobile: MOBILE, code: '123456', client });
  assert.equal(f.account.mobile, MOBILE);
  assert.equal(out.candidate.mobileLinked, true);
  assert.equal('accessToken' in out, false);
  assert.deepEqual(f.activity.filter((a) => a.endsWith('MOBILE_SELF_REGISTERED')).sort(), ['a1:MOBILE_SELF_REGISTERED', 'a2:MOBILE_SELF_REGISTERED']);
  assert.equal(await f.service.readiness('acc-1', 'fam'), 'location_required');
});

test('signed in: a wrong code or an account that already has a mobile is OTP_INVALID; an existing mobile gets no SMS', async () => {
  const wrong = setup();
  await assert.rejects(
    wrong.service.verifyMobileLinkForSession({ accountId: 'acc-1', sessionFamily: 'f', mobile: MOBILE, code: '000000', client }),
    (e: unknown) => e instanceof AppError && e.code === 'OTP_INVALID',
  );
  assert.equal(wrong.account.mobile, null);

  const linked = setup({ mobile: '9000000001' });
  assert.deepEqual(await linked.service.requestMobileLink({ accountId: 'acc-1', mobile: MOBILE, client }), { sent: true });
  assert.equal(linked.issued.length, 0);
  await assert.rejects(
    linked.service.verifyMobileLinkForSession({ accountId: 'acc-1', sessionFamily: 'f', mobile: MOBILE, code: '123456', client }),
    (e: unknown) => e instanceof AppError && e.code === 'OTP_INVALID',
  );
  assert.equal(linked.account.mobile, '9000000001');
});

// ---- routes -----------------------------------------------------------------

function httpApp(service: ReturnType<typeof setup>['service']) {
  // ioredis-mock has no `call`, which the rate-limit store uses (SCRIPT LOAD + EVALSHA):
  // answer it with "first hit, 10 minutes left" so the limiters always pass here.
  const redis = new RedisMock() as unknown as { call: (cmd: string) => Promise<unknown> };
  redis.call = async (cmd) => (cmd.toUpperCase() === 'SCRIPT' ? 'sha' : [1, 600_000]);
  setRedisClient(redis as unknown as Redis);
  const a = express();
  a.use(express.json());
  a.use(cookieParser());
  a.use('/api/candidate', createCandidateAuthRouter(service));
  a.use(errorHandler);
  return a;
}

test('register-mobile routes: no email in the body needs a session; with one the signed-out flow runs', async () => {
  const f = setup();
  const http = httpApp(f.service);

  const anon = await request(http).post('/api/candidate/auth/register-mobile/request').send({ mobile: MOBILE });
  assert.equal(anon.status, 401, 'the signed-in branch needs a session');

  const { access } = await login('acc-1');
  const cookie = `${COOKIES.candidate.access}=${access}`;
  const sent = await request(http).post('/api/candidate/auth/register-mobile/request').set('Cookie', cookie).send({ mobile: MOBILE });
  assert.equal(sent.status, 200);
  assert.equal(f.issued.at(-1)!.subjectId, `acc-1:${MOBILE}`);

  const verified = await request(http)
    .post('/api/candidate/auth/register-mobile/verify')
    .set('Cookie', cookie)
    .send({ mobile: MOBILE, code: '123456' });
  assert.equal(verified.status, 200);
  assert.equal(verified.body.data.candidate.mobileLinked, true);
  assert.equal(verified.headers['set-cookie'], undefined, 'the current login is kept');

  const pub = await request(http)
    .post('/api/candidate/auth/register-mobile/request')
    .send({ email: 'someone@x.in', rollNumber: 'R1', mobile: '9123456789' });
  assert.equal(pub.status, 200, 'the signed-out flow is unchanged');
});
