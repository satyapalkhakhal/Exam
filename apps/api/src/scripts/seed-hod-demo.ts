// scripts/seed-hod-demo.ts
// Demo data for trying the HOD module end to end on a LOCAL / test database:
//   - Departments "Technology" and "Research", each with an HOD login.
//   - "Software Developer (Demo)" (Technology): Round 1 test (MCQ + written),
//     Round 2 written test, Round 3 face-to-face interview, one drive per round.
//     Round 1 has 15 candidates in every state (marked, waiting for marks, not
//     started, already qualified / rejected); the qualified ones were moved to
//     Round 2, and the two best of those to Round 3.
//   - "Equity Research Analyst (Demo)" (Research): MCQ-only Round 1, 6 candidates,
//     so each HOD sees only their own department.
//   - Post-exam feedback on about 4 in 5 submitted demo attempts (ratings, difficulty,
//     time, technical issues, comments) for the Candidate feedback report.
// Every demo admin signs in with DEMO_PASSWORD below. The demo profiles are created
// once (the Technology job profile is the marker); a re-run only adds feedback to
// demo attempts that have none, so it also backfills an older demo seed.
// Usage: pnpm --filter @exam/api seed:hod-demo

import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import { prisma } from '../infrastructure/db/prisma.js';
import { hashFor, questionHash } from '../shared/utils/questionHash.js';
import { combinedTotals } from '../modules/evaluation/marks.js';

/** Test-only password for the demo HOD / evaluator logins. Never use it on a real server. */
export const DEMO_PASSWORD = 'DemoHod@2026';

const DEMO_ADMINS = [
  { email: 'hod.tech@example.com', name: 'Rajesh Kulkarni (HOD Technology)', dept: 'Technology' },
  { email: 'hod.research@example.com', name: 'Meera Iyer (HOD Research)', dept: 'Research' },
] as const;
const DEMO_EVALUATOR = { email: 'evaluator.demo@example.com', name: 'Demo Evaluator' };

const TECH_ROLE = 'Software Developer (Demo)';
const RESEARCH_ROLE = 'Equity Research Analyst (Demo)';
const COLLEGE = { name: 'Demo Institute of Technology', shortCode: 'DIT' };
const BATCH = '2026';

type Mcq = { text: string; options: [string, string, string, string]; correct: number; marks: number };
type Written = { text: string; marks: number; guidance: string; good: string; weak: string };

const R1_MCQ: Mcq[] = [
  { text: 'Which data structure gives O(1) average lookup by key?', options: ['Array', 'Linked list', 'Hash map', 'Binary heap'], correct: 2, marks: 2 },
  { text: 'Which HTTP status code means "Not Found"?', options: ['200', '301', '404', '500'], correct: 2, marks: 2 },
  { text: 'What does SQL JOIN without a condition produce?', options: ['Inner join', 'Cartesian product', 'Left join', 'Error'], correct: 1, marks: 2 },
  { text: 'Which git command creates a new branch and switches to it?', options: ['git branch -d', 'git switch -c', 'git merge', 'git stash'], correct: 1, marks: 2 },
];
const R1_WRITTEN: Written[] = [
  {
    text: 'Write a function that returns the second largest number in an array. Explain its time complexity.',
    marks: 10,
    guidance: 'Single pass O(n) gets full marks; sorting O(n log n) gets 6-7. Must handle duplicates.',
    good: 'Keep two variables, largest and second. One pass: if x > largest, second = largest, largest = x; else if x < largest and x > second, second = x. O(n) time, O(1) space. Duplicates of the largest are skipped.',
    weak: 'Sort the array and return arr[arr.length - 2].',
  },
  {
    text: 'Explain the difference between a process and a thread with an example.',
    marks: 10,
    guidance: 'Memory isolation, shared address space, context-switch cost, an example.',
    good: 'A process has its own memory space; threads in a process share memory and resources. A browser runs each tab as a process for isolation, while a tab uses threads for rendering and networking. Thread switches are cheaper but need synchronisation.',
    weak: 'A process is a big program and a thread is a small program.',
  },
];
const R2_MCQ: Mcq[] = [
  { text: 'Which isolation level prevents dirty reads but allows non-repeatable reads?', options: ['Read uncommitted', 'Read committed', 'Repeatable read', 'Serializable'], correct: 1, marks: 2 },
];
const R2_WRITTEN: Written[] = [
  {
    text: 'Design a URL shortener. Cover the data model, ID generation and how you would scale reads.',
    marks: 10,
    guidance: 'Base62 IDs or counter, key-value store, cache for hot links, 301 vs 302.',
    good: 'Table (code, long_url, created_at). Codes from a counter encoded in base62. Reads go through Redis with the database behind it; most traffic hits a few hot links so the cache absorbs it. Use 302 if we need click analytics.',
    weak: 'Store the URL in a database and give back the row id.',
  },
  {
    text: 'An API that was fast yesterday is slow today. Walk through how you would debug it.',
    marks: 10,
    guidance: 'Metrics first, recent deploys, DB slow query log, EXPLAIN, rollback option.',
    good: 'Check dashboards for latency and error rate, compare with recent deploys and traffic. Look at the slow query log and run EXPLAIN ANALYZE on the worst query; a missing index or a changed plan is common. Roll back if a deploy caused it.',
    weak: 'Restart the server and check again.',
  },
];
const RESEARCH_MCQ: Mcq[] = [
  { text: 'P/E ratio is calculated as:', options: ['Price / Earnings per share', 'Earnings / Price', 'Price / Book value', 'Dividend / Price'], correct: 0, marks: 2 },
  { text: 'Which statement shows a company\'s cash generation?', options: ['Balance sheet', 'Income statement', 'Cash flow statement', 'Notes to accounts'], correct: 2, marks: 2 },
  { text: 'A rise in repo rate usually makes bank loans:', options: ['Cheaper', 'Costlier', 'Unchanged', 'Interest-free'], correct: 1, marks: 2 },
  { text: 'EBITDA excludes which of these?', options: ['Revenue', 'Raw material cost', 'Depreciation', 'Employee cost'], correct: 2, marks: 2 },
  { text: 'Market capitalisation equals:', options: ['Shares outstanding x Share price', 'Total assets - Liabilities', 'Revenue x P/E', 'Debt + Equity'], correct: 0, marks: 2 },
];

type Person = { name: string; x: number; xii: number; cpi: number; discipline: string };
const TECH_PEOPLE: Person[] = [
  { name: 'Aarav Sharma', x: 94.2, xii: 91.4, cpi: 9.1, discipline: 'Computer Engineering' },
  { name: 'Diya Patel', x: 92.0, xii: 89.6, cpi: 8.8, discipline: 'Information Technology' },
  { name: 'Vihaan Mehta', x: 88.4, xii: 86.0, cpi: 8.5, discipline: 'Computer Engineering' },
  { name: 'Ananya Joshi', x: 90.6, xii: 92.2, cpi: 8.9, discipline: 'Electronics' },
  { name: 'Arjun Nair', x: 85.0, xii: 82.4, cpi: 8.1, discipline: 'Computer Engineering' },
  { name: 'Isha Deshpande', x: 83.2, xii: 80.0, cpi: 7.9, discipline: 'Information Technology' },
  { name: 'Kabir Singh', x: 79.8, xii: 77.6, cpi: 7.6, discipline: 'Mechanical' },
  { name: 'Saanvi Reddy', x: 81.4, xii: 84.2, cpi: 7.8, discipline: 'Computer Engineering' },
  { name: 'Reyansh Gupta', x: 76.0, xii: 72.8, cpi: 7.2, discipline: 'Electrical' },
  { name: 'Myra Kapoor', x: 74.6, xii: 70.2, cpi: 6.9, discipline: 'Information Technology' },
  { name: 'Ayaan Khan', x: 70.2, xii: 68.4, cpi: 6.5, discipline: 'Civil' },
  { name: 'Kiara Bose', x: 87.8, xii: 85.0, cpi: 8.3, discipline: 'Computer Engineering' },
  { name: 'Dhruv Agarwal', x: 82.6, xii: 79.4, cpi: 7.7, discipline: 'Electronics' },
  { name: 'Navya Pillai', x: 91.0, xii: 88.8, cpi: 8.6, discipline: 'Computer Engineering' },
  { name: 'Rohan Verma', x: 78.4, xii: 75.0, cpi: 7.3, discipline: 'Information Technology' },
];
const RESEARCH_PEOPLE: Person[] = [
  { name: 'Priya Shah', x: 93.0, xii: 90.4, cpi: 8.7, discipline: 'Commerce' },
  { name: 'Aditya Rao', x: 86.2, xii: 84.0, cpi: 8.0, discipline: 'Economics' },
  { name: 'Sneha Kulkarni', x: 89.4, xii: 91.6, cpi: 8.9, discipline: 'Finance' },
  { name: 'Karan Malhotra', x: 77.8, xii: 74.2, cpi: 7.1, discipline: 'Commerce' },
  { name: 'Tanvi Desai', x: 84.0, xii: 82.8, cpi: 7.9, discipline: 'Economics' },
  { name: 'Yash Jain', x: 72.6, xii: 70.0, cpi: 6.8, discipline: 'Finance' },
];

/**
 * How a Round 1 candidate stands. `quality` 0..1 drives MCQ correctness and written
 * marks. `result` is a decision the HOD has already taken (null = still to decide).
 */
type Plan =
  | { kind: 'NOT_STARTED' }
  | { kind: 'PENDING'; quality: number }
  | { kind: 'EVALUATED'; quality: number; auto?: boolean; result?: 'SHORTLISTED' | 'REJECTED' };

const TECH_R1_PLANS: Plan[] = [
  { kind: 'EVALUATED', quality: 0.95, result: 'SHORTLISTED' },
  { kind: 'EVALUATED', quality: 0.9, result: 'SHORTLISTED' },
  { kind: 'EVALUATED', quality: 0.82, result: 'SHORTLISTED' },
  { kind: 'EVALUATED', quality: 0.86, result: 'SHORTLISTED' },
  { kind: 'EVALUATED', quality: 0.7 },
  { kind: 'EVALUATED', quality: 0.64 },
  { kind: 'EVALUATED', quality: 0.55, auto: true },
  { kind: 'EVALUATED', quality: 0.6 },
  { kind: 'EVALUATED', quality: 0.3, result: 'REJECTED' },
  { kind: 'EVALUATED', quality: 0.25, result: 'REJECTED' },
  { kind: 'EVALUATED', quality: 0.45 },
  { kind: 'PENDING', quality: 0.75 },
  { kind: 'PENDING', quality: 0.5 },
  { kind: 'NOT_STARTED' },
  { kind: 'NOT_STARTED' },
];
/** Round 2 plans for the 4 qualified Round 1 candidates, in the same order. */
const TECH_R2_PLANS: Plan[] = [
  { kind: 'EVALUATED', quality: 0.92, result: 'SHORTLISTED' },
  { kind: 'EVALUATED', quality: 0.85, result: 'SHORTLISTED' },
  { kind: 'EVALUATED', quality: 0.6 },
  { kind: 'PENDING', quality: 0.7 },
];
const RESEARCH_PLANS: Plan[] = [0.9, 0.7, 0.95, 0.4, 0.6, 0.3].map((quality) => ({ kind: 'EVALUATED', quality, auto: true }));

/** Deterministic noise so re-seeding a fresh DB gives the same leaderboard. */
let seed = 42;
const rand = (): number => {
  seed = (seed * 1103515245 + 12345) % 2 ** 31;
  return seed / 2 ** 31;
};

const daysAgo = (d: number, h = 10): Date => {
  const t = new Date();
  t.setDate(t.getDate() - d);
  t.setHours(h, 0, 0, 0);
  return t;
};
const daysAhead = (d: number, h = 10): Date => daysAgo(-d, h);
const wordCount = (s: string): number => s.trim().split(/\s+/).filter(Boolean).length;

let codeCounter = 0;
let mobileCounter = 0;
const nextCode = (prefix: string): string => `${prefix}${String(++codeCounter).padStart(3, '0')}`;

async function findOrCreateDepartment(name: string): Promise<string> {
  const found = await prisma.department.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
  return (found ?? (await prisma.department.create({ data: { name } }))).id;
}

async function ensureAdmin(email: string, name: string, role: 'HOD' | 'EVALUATOR', departmentId: string | null, hash: string): Promise<string> {
  const found = await prisma.adminUser.findUnique({ where: { email } });
  if (found) return found.id;
  return (await prisma.adminUser.create({ data: { email, name, role, departmentId, passwordHash: hash } })).id;
}

async function createQuestions(roundId: string, mcqs: Mcq[], written: Written[]) {
  const out: { id: string; type: 'MCQ' | 'WRITTEN'; text: string; marks: number; mcq?: Mcq; written?: Written }[] = [];
  let order = 0;
  for (const q of mcqs) {
    const row = await prisma.question.create({
      data: {
        roundId,
        type: 'MCQ',
        text: q.text,
        options: q.options,
        correctOption: q.correct,
        normalizedTextHash: hashFor({ type: 'MCQ', text: q.text, options: [...q.options] }),
        maxMarks: q.marks,
        difficulty: 'EASY',
        displayOrder: ++order,
      },
    });
    out.push({ id: row.id, type: 'MCQ', text: q.text, marks: q.marks, mcq: q });
  }
  for (const q of written) {
    const row = await prisma.question.create({
      data: {
        roundId,
        type: 'WRITTEN',
        text: q.text,
        normalizedTextHash: questionHash(q.text),
        maxMarks: q.marks,
        evaluatorGuidance: q.guidance,
        difficulty: 'MEDIUM',
        displayOrder: ++order,
      },
    });
    out.push({ id: row.id, type: 'WRITTEN', text: q.text, marks: q.marks, written: q });
  }
  return out;
}

type Questions = Awaited<ReturnType<typeof createQuestions>>;

async function createCandidate(p: Person, prefix: string, jobRoleId: string, driveId: string, promoted?: { id: string; accountId: string }) {
  let accountId = promoted?.accountId;
  const slug = p.name.toLowerCase().replace(/[^a-z]+/g, '.');
  const email = `${slug}@demo-candidate.example.com`;
  if (!accountId) {
    const mobile = `98${String(76500000 + ++mobileCounter)}`;
    accountId = (await prisma.candidateAccount.upsert({ where: { email }, update: {}, create: { email, mobile } })).id;
  }
  const account = await prisma.candidateAccount.findUniqueOrThrow({ where: { id: accountId } });
  return prisma.candidate.create({
    data: {
      accountId,
      candidateCode: nextCode(prefix),
      fullName: p.name,
      email: account.email,
      mobile: account.mobile,
      rollNumber: `${COLLEGE.shortCode}${BATCH}${String(mobileCounter).padStart(3, '0')}`,
      xPercentage: p.x,
      xiiPercentage: p.xii,
      majorCpi: p.cpi,
      discipline: p.discipline,
      programme: 'B.Tech',
      jobRoleId,
      driveId,
      promotedFromId: promoted?.id ?? null,
    },
  });
}

/** One finished attempt: answers, MCQ auto marks, and (when evaluated) the written marks. */
async function createAttempt(candidateId: string, plan: Plan, questions: Questions, durationMin: number, startedAt: Date, evaluatorId: string, decidedById: string) {
  if (plan.kind === 'NOT_STARTED') return;
  const evaluated = plan.kind === 'EVALUATED';
  const auto = plan.kind === 'EVALUATED' && plan.auto === true;
  const endsAt = new Date(startedAt.getTime() + durationMin * 60_000);
  const submittedAt = auto ? endsAt : new Date(startedAt.getTime() + Math.round(durationMin * (0.6 + rand() * 0.35)) * 60_000);
  const maxMarks = questions.reduce((a, q) => a + q.marks, 0);
  const mcqQs = questions.filter((q) => q.type === 'MCQ');
  const mcqMax = mcqQs.reduce((a, q) => a + q.marks, 0);

  const attempt = await prisma.examAttempt.create({
    data: {
      candidateId,
      status: auto ? 'AUTO_SUBMITTED' : 'SUBMITTED',
      startedAt,
      endsAt,
      submittedAt,
      submitType: auto ? 'AUTO' : 'MANUAL',
      activeSessionId: randomUUID(),
      startIp: '127.0.0.1',
      userAgent: 'seed-hod-demo',
      maxMarks,
      mcqMaxMarks: mcqMax,
    },
  });

  let mcqTotal = 0;
  let written = 0;
  let writtenMax = 0;
  for (const [i, q] of questions.entries()) {
    const aq = await prisma.attemptQuestion.create({
      data: {
        attemptId: attempt.id,
        questionId: q.id,
        order: i + 1,
        typeSnapshot: q.type,
        textSnapshot: q.text,
        optionsSnapshot: q.mcq ? q.mcq.options : [],
        correctSnapshot: q.mcq ? q.mcq.correct : null,
        maxMarksSnapshot: q.marks,
        autoMarks: null,
      },
    });
    if (q.mcq) {
      const right = rand() < plan.quality;
      const skipped = !right && rand() < 0.3;
      const selected = right ? q.mcq.correct : skipped ? null : (q.mcq.correct + 1 + Math.floor(rand() * 3)) % 4;
      const marks = selected === q.mcq.correct ? q.marks : 0;
      mcqTotal += marks;
      await prisma.attemptQuestion.update({ where: { id: aq.id }, data: { autoMarks: marks } });
      await prisma.answer.create({ data: { attemptQuestionId: aq.id, selectedOption: selected, visited: true, lastSavedAt: submittedAt } });
    } else if (q.written) {
      const text = plan.quality >= 0.6 ? q.written.good : q.written.weak;
      await prisma.answer.create({ data: { attemptQuestionId: aq.id, text, wordCount: wordCount(text), visited: true, lastSavedAt: submittedAt } });
      writtenMax += q.marks;
      if (evaluated) {
        const marks = Math.max(0, Math.min(q.marks, Math.round(q.marks * (plan.quality + (rand() - 0.5) * 0.2))));
        written += marks;
        await prisma.questionEvaluation.create({
          data: { attemptQuestionId: aq.id, marks, evaluatorId, comment: marks >= q.marks * 0.7 ? 'Clear and complete.' : 'Misses key points.' },
        });
      }
    }
  }

  const hasWritten = writtenMax > 0;
  await prisma.examAttempt.update({ where: { id: attempt.id }, data: { mcqMarks: mcqQs.length > 0 ? mcqTotal : null } });
  if (evaluated) {
    const totals = hasWritten ? combinedTotals(written, writtenMax, mcqQs.length > 0 ? mcqTotal : null, mcqMax) : combinedTotals(0, 0, mcqTotal, mcqMax);
    await prisma.examAttempt.update({ where: { id: attempt.id }, data: { totalMarks: totals.totalMarks, percentage: totals.percentage } });
    await prisma.attemptEvaluation.create({
      data: { attemptId: attempt.id, status: 'SUBMITTED', evaluatorId: hasWritten ? evaluatorId : null, submittedAt: new Date(submittedAt.getTime() + 86_400_000) },
    });
  } else {
    await prisma.attemptEvaluation.create({ data: { attemptId: attempt.id } });
  }

  const status = auto ? 'AUTO_SUBMITTED' : 'SUBMITTED';
  const result = plan.kind === 'EVALUATED' ? (plan.result ?? null) : null;
  await prisma.candidate.update({
    where: { id: candidateId },
    data: { status, result, resultAt: result ? new Date(submittedAt.getTime() + 2 * 86_400_000) : null, resultById: result ? decidedById : null },
  });
  await prisma.candidateStatusHistory.create({ data: { candidateId, fromStatus: 'NOT_STARTED', toStatus: status, comment: 'Demo seed: submitted' } });
  if (result) {
    await prisma.candidateStatusHistory.create({
      data: { candidateId, fromStatus: status, toStatus: status, toResult: result, byAdminId: decidedById, comment: 'Demo seed: HOD decision' },
    });
  }
}

const FEEDBACK_COMMENTS = [
  'Questions were clear and relevant to the role.',
  'Good mix of MCQ and written questions.',
  'The written questions needed more time.',
  'Would like a sample question before the test starts.',
  'Smooth experience overall, thank you.',
  'Some MCQ options were confusing.',
  'Autosave gave me confidence. Nice platform.',
];
const FEEDBACK_ISSUES = [
  'Page reloaded once on mobile data, but my answers were saved.',
  'Location permission prompt took a while to appear.',
  'Timer looked out of sync for a few seconds after reconnecting.',
];

/**
 * Feedback for every submitted demo attempt that has none, skipping about 1 in 5 (not
 * every candidate fills the optional form). Answers follow the score: strong candidates
 * rate higher and find it about right, weak ones find it hard; auto-submitted ones
 * mostly say the time was not enough. Deterministic, so re-runs add nothing new.
 */
async function seedFeedback(): Promise<number> {
  const attempts = await prisma.examAttempt.findMany({
    where: {
      status: { in: ['SUBMITTED', 'AUTO_SUBMITTED'] },
      feedback: { is: null },
      candidate: { jobRole: { name: { in: [TECH_ROLE, RESEARCH_ROLE] } } },
    },
    select: { id: true, candidateId: true, status: true, submittedAt: true, percentage: true, mcqMarks: true, mcqMaxMarks: true, maxMarks: true },
    orderBy: { createdAt: 'asc' },
  });
  let created = 0;
  for (const a of attempts) {
    // Fixed per attempt (from its id), so a re-run never fills in the ones skipped before.
    if (parseInt(a.id.slice(-4), 16) % 5 === 0) continue;
    const pct =
      a.percentage !== null
        ? Number(a.percentage)
        : Number(a.mcqMaxMarks) > 0
          ? (Math.max(0, Number(a.mcqMarks ?? 0)) / Number(a.mcqMaxMarks)) * 100
          : 50;
    const auto = a.status === 'AUTO_SUBMITTED';
    const rating = Math.max(1, Math.min(5, Math.round(1.5 + pct / 30 + (rand() - 0.5))));
    const difficulty = pct >= 85 ? (rand() < 0.4 ? 'TOO_EASY' : 'JUST_RIGHT') : pct >= 50 ? 'JUST_RIGHT' : 'TOO_HARD';
    const timeEnough = auto ? rand() < 0.2 : rand() < 0.8;
    const technicalIssues = rand() < 0.18;
    const comments = rand() < 0.55 ? FEEDBACK_COMMENTS[Math.floor(rand() * FEEDBACK_COMMENTS.length)]! : null;
    const at = a.submittedAt ?? new Date();
    await prisma.examFeedback.create({
      data: {
        attemptId: a.id,
        candidateId: a.candidateId,
        overallRating: rating,
        difficulty,
        timeEnough,
        technicalIssues,
        technicalIssueDetails: technicalIssues ? FEEDBACK_ISSUES[Math.floor(rand() * FEEDBACK_ISSUES.length)]! : null,
        comments,
        createdAt: new Date(at.getTime() + (2 + Math.floor(rand() * 8)) * 60_000),
      },
    });
    created += 1;
  }
  return created;
}

async function main(): Promise<void> {
  if (await prisma.jobRole.findFirst({ where: { name: TECH_ROLE } })) {
    const added = await seedFeedback();
    console.log(`"${TECH_ROLE}" already exists: demo profiles are already seeded. Feedback added to ${added} attempt(s).`);
    return;
  }
  const hash = await bcrypt.hash(DEMO_PASSWORD, 12);
  const techDept = await findOrCreateDepartment('Technology');
  const researchDept = await findOrCreateDepartment('Research');
  const deptId = { Technology: techDept, Research: researchDept } as const;
  const hodIds: Record<string, string> = {};
  for (const a of DEMO_ADMINS) hodIds[a.dept] = await ensureAdmin(a.email, a.name, 'HOD', deptId[a.dept], hash);
  const evaluatorId = await ensureAdmin(DEMO_EVALUATOR.email, DEMO_EVALUATOR.name, 'EVALUATOR', null, hash);
  const techHod = hodIds.Technology!;
  const researchHod = hodIds.Research!;

  const college =
    (await prisma.college.findFirst({ where: { shortCode: COLLEGE.shortCode } })) ?? (await prisma.college.create({ data: COLLEGE }));

  // ---- Technology: 3 rounds ----
  const tech = await prisma.jobRole.create({ data: { name: TECH_ROLE, type: 'PLACEMENT', refApplicantCount: 15, departmentId: techDept } });
  const r1 = await prisma.examRound.create({ data: { jobRoleId: tech.id, roundNumber: 1, name: 'Aptitude & Coding', type: 'TEST', durationMinutes: 60, questionsLocked: true } });
  const r2 = await prisma.examRound.create({ data: { jobRoleId: tech.id, roundNumber: 2, name: 'Technical Written', type: 'TEST', durationMinutes: 45, questionsLocked: true } });
  const r3 = await prisma.examRound.create({ data: { jobRoleId: tech.id, roundNumber: 3, name: 'Face-to-face Interview', type: 'INTERVIEW', durationMinutes: 30 } });
  const d1 = await prisma.drive.create({ data: { roundId: r1.id, collegeId: college.id, batch: BATCH, windowStart: daysAgo(10, 9), windowEnd: daysAgo(10, 18), isOpen: false } });
  const d2 = await prisma.drive.create({ data: { roundId: r2.id, collegeId: college.id, batch: BATCH, windowStart: daysAgo(4, 9), windowEnd: daysAgo(4, 18), isOpen: false } });
  const d3 = await prisma.drive.create({ data: { roundId: r3.id, collegeId: college.id, batch: BATCH, windowStart: daysAhead(3, 10), windowEnd: daysAhead(3, 17), isOpen: false } });
  const q1 = await createQuestions(r1.id, R1_MCQ, R1_WRITTEN);
  const q2 = await createQuestions(r2.id, R2_MCQ, R2_WRITTEN);

  const qualifiedR1: { id: string; accountId: string; person: Person }[] = [];
  for (const [i, p] of TECH_PEOPLE.entries()) {
    const plan = TECH_R1_PLANS[i]!;
    const c = await createCandidate(p, 'SWD', tech.id, d1.id);
    await createAttempt(c.id, plan, q1, r1.durationMinutes, daysAgo(10, 10), evaluatorId, techHod);
    if (plan.kind === 'EVALUATED' && plan.result === 'SHORTLISTED') qualifiedR1.push({ id: c.id, accountId: c.accountId, person: p });
  }
  const qualifiedR2: { id: string; accountId: string; person: Person }[] = [];
  for (const [i, q] of qualifiedR1.entries()) {
    const plan = TECH_R2_PLANS[i]!;
    const c = await createCandidate(q.person, 'SWD', tech.id, d2.id, q);
    await createAttempt(c.id, plan, q2, r2.durationMinutes, daysAgo(4, 10), evaluatorId, techHod);
    if (plan.kind === 'EVALUATED' && plan.result === 'SHORTLISTED') qualifiedR2.push({ id: c.id, accountId: c.accountId, person: q.person });
  }
  for (const q of qualifiedR2) await createCandidate(q.person, 'SWD', tech.id, d3.id, q);

  // ---- Research: MCQ-only round, auto-marked ----
  const research = await prisma.jobRole.create({ data: { name: RESEARCH_ROLE, type: 'PLACEMENT', refApplicantCount: 6, departmentId: researchDept } });
  const rr1 = await prisma.examRound.create({ data: { jobRoleId: research.id, roundNumber: 1, name: 'Markets & Finance MCQ', type: 'TEST', durationMinutes: 20, questionsLocked: true } });
  const rd1 = await prisma.drive.create({ data: { roundId: rr1.id, collegeId: college.id, batch: BATCH, windowStart: daysAgo(6, 9), windowEnd: daysAgo(6, 18), isOpen: false } });
  const rq = await createQuestions(rr1.id, RESEARCH_MCQ, []);
  for (const [i, p] of RESEARCH_PEOPLE.entries()) {
    const c = await createCandidate(p, 'ERA', research.id, rd1.id);
    await createAttempt(c.id, RESEARCH_PLANS[i]!, rq, rr1.durationMinutes, daysAgo(6, 11), evaluatorId, researchHod);
  }

  const feedback = await seedFeedback();
  console.log('HOD demo data created.');
  console.log(`  Logins (password = DEMO_PASSWORD in src/scripts/seed-hod-demo.ts):`);
  for (const a of DEMO_ADMINS) console.log(`    ${a.email}  HOD, ${a.dept}`);
  console.log(`    ${DEMO_EVALUATOR.email}  Evaluator`);
  console.log(`  ${TECH_ROLE}: R1 ${TECH_PEOPLE.length} candidates, R2 ${qualifiedR1.length}, R3 interview ${qualifiedR2.length}`);
  console.log(`  ${RESEARCH_ROLE}: R1 ${RESEARCH_PEOPLE.length} candidates (MCQ only)`);
  console.log(`  Post-exam feedback on ${feedback} attempt(s)`);
}

main()
  .catch((err: unknown) => {
    console.error('seed-hod-demo failed', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
