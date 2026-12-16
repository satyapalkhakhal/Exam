// scripts/reset-admin-password.ts
// Break-glass: sets a new password for an admin (e.g. the only Super Admin is
// locked out), clears failedLoginCount/lockedUntil and signs that admin out
// everywhere (the old password may be compromised). The password is read
// from the terminal with echo off (or from piped stdin when not a TTY), never
// from argv, so it stays out of shell history and the process list.
// Usage: pnpm --filter @exam/api admin:reset-password <email>

import { AdminNewPasswordSchema } from '@exam/shared';
import { prisma } from '../infrastructure/db/prisma.js';
import { getRedis } from '../infrastructure/redis/redis.js';
import { revokeAllSessions } from '../modules/adminAuth/index.js';
import type { AuditRecord } from '../modules/audit/index.js';
import { promptHidden } from './promptHidden.js';
import { adminUsersRepository, hashPassword as bcryptHash, type AdminUsersRepository } from '../modules/adminUsers/index.js';

export async function resetAdminPassword(
  deps: {
    repo: Pick<AdminUsersRepository, 'findByEmail' | 'update'>;
    hashPassword: (p: string) => Promise<string>;
    revokeSessions: (adminId: string) => Promise<void>;
  },
  rawEmail: string,
  password: string,
): Promise<{ id: string; email: string }> {
  const checked = AdminNewPasswordSchema.safeParse(password);
  if (!checked.success) throw new Error(checked.error.issues[0]?.message ?? 'Invalid password');
  const email = rawEmail.trim().toLowerCase();
  const admin = await deps.repo.findByEmail(email);
  if (!admin) throw new Error('No admin with that email.');
  const entry: AuditRecord = {
    adminId: null,
    action: 'ADMIN_PASSWORD_RESET_CLI',
    entity: 'admin_user',
    entityId: admin.id,
    metadata: { via: 'cli', lockoutCleared: true },
  };
  await deps.repo.update(
    admin.id,
    { passwordHash: await deps.hashPassword(password), failedLoginCount: 0, lockedUntil: null },
    { keepAnotherSuperAdmin: false },
    entry,
  );
  await deps.revokeSessions(admin.id);
  return { id: admin.id, email: admin.email };
}

async function main(): Promise<void> {
  const email = process.argv[2];
  if (!email) throw new Error('Usage: pnpm --filter @exam/api admin:reset-password <email>');
  const password = await promptHidden('New password: ');
  if (process.stdin.isTTY) {
    const again = await promptHidden('Repeat password: ');
    if (again !== password) throw new Error('Passwords do not match.');
  }
  const done = await resetAdminPassword(
    { repo: adminUsersRepository, hashPassword: bcryptHash, revokeSessions: (id) => revokeAllSessions('admin', id) },
    email,
    password,
  );
  console.log(`Password reset, lockout cleared and all sessions signed out for ${done.email}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .catch((err: unknown) => {
      console.error('reset-admin-password failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => Promise.all([prisma.$disconnect(), getRedis().quit()]));
}
