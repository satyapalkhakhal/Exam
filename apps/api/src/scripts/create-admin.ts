// scripts/create-admin.ts
// Creates an admin user from the terminal by asking each value in turn (no long
// command lines to paste): email, name, mobile, role and, for an HOD, the
// department (found by name, case-insensitively, or created). The password is
// read with echo off, never from argv, and stored as a bcrypt hash. Audited as
// ADMIN_USER_CREATED with no acting admin.
// Usage: pnpm --filter @exam/api admin:create
//        (Docker: node dist/scripts/create-admin.js)

import readline from 'node:readline/promises';
import bcrypt from 'bcrypt';
import { AdminUserCreateSchema } from '@exam/shared';
import { prisma } from '../infrastructure/db/prisma.js';
import { adminUsersRepository } from '../modules/adminUsers/adminUsers.repository.js';
import { promptHidden } from './promptHidden.js';

const ROLES = ['SUPER_ADMIN', 'EVALUATOR', 'HOD'] as const;

interface Io {
  ask: (question: string) => Promise<string>;
  password: () => Promise<string>;
  close: () => void;
}

/**
 * A terminal is asked line by line (password with echo off, twice); piped input
 * (scripts, tests) is read whole first, one answer per line, the password last.
 */
async function openIo(): Promise<Io> {
  if (!process.stdin.isTTY) {
    let data = '';
    process.stdin.setEncoding('utf8');
    for await (const chunk of process.stdin) data += chunk as string;
    const lines = data.split(/\r?\n/);
    return { ask: async () => (lines.shift() ?? '').trim(), password: async () => lines.shift() ?? '', close: () => {} };
  }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return {
    ask: async (q) => (await rl.question(q)).trim(),
    password: async () => {
      rl.close();
      const p = await promptHidden('Password (min 8 characters): ');
      if ((await promptHidden('Repeat password: ')) !== p) throw new Error('Passwords do not match.');
      return p;
    },
    close: () => rl.close(),
  };
}

/** The department with this name (any case), created when missing. */
async function departmentIdFor(name: string): Promise<string> {
  const found = await prisma.department.findFirst({ where: { name: { equals: name, mode: 'insensitive' } } });
  if (found) {
    if (!found.active) throw new Error(`Department "${found.name}" is inactive.`);
    return found.id;
  }
  const created = await prisma.department.create({ data: { name } });
  console.log(`Created department "${created.name}".`);
  return created.id;
}

async function main(): Promise<void> {
  const io = await openIo();
  const answers = { email: '', name: '', mobile: '', role: '', department: '', password: '' };
  try {
    answers.email = await io.ask('Email: ');
    answers.name = await io.ask('Name: ');
    answers.mobile = await io.ask('Mobile (10 digits): ');
    const raw = (await io.ask('Role [1] Super Admin  [2] Evaluator  [3] HOD: ')) || '1';
    const role = ROLES[Number(raw) - 1] ?? ROLES.find((r) => r === raw.toUpperCase());
    if (!role) throw new Error('Choose 1, 2 or 3.');
    answers.role = role;
    if (role === 'HOD') {
      answers.department = await io.ask('Department name: ');
      if (!answers.department) throw new Error('An HOD needs a department.');
    }
    answers.password = await io.password();
  } finally {
    io.close();
  }

  // The schema checks the department only as a uuid; the real one is resolved by name below.
  const parsed = AdminUserCreateSchema.safeParse({
    email: answers.email,
    name: answers.name,
    mobile: answers.mobile,
    role: answers.role,
    password: answers.password,
    ...(answers.role === 'HOD' ? { departmentId: '00000000-0000-4000-8000-000000000000' } : {}),
  });
  if (!parsed.success) throw new Error(parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; '));
  const input = parsed.data;

  const row = await adminUsersRepository.create(
    {
      name: input.name,
      email: input.email,
      mobile: input.mobile,
      role: input.role,
      departmentId: input.role === 'HOD' ? await departmentIdFor(answers.department) : null,
      canAddDrives: false,
      passwordHash: await bcrypt.hash(input.password, 12),
    },
    (id) => ({ adminId: null, action: 'ADMIN_USER_CREATED', entity: 'admin_user', entityId: id, metadata: { role: input.role, via: 'cli' } }),
  );
  console.log(`Created ${row.role} ${row.email}${row.department ? ` (${row.department.name})` : ''}. Sign in at /admin/login.`);
}

main()
  .catch((err: unknown) => {
    console.error('create-admin failed:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
