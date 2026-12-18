// schemas/admin.ts
// Zod contracts for admin sign-in, admin user management and the audit log
// filter, shared by the API (validation) and the web forms. bcrypt only reads
// the first 72 bytes, so new passwords are capped there.

import type { FeatureKey } from './features.js';
import { z } from 'zod';
import { AdminRole } from '../enums.js';
import { normalizeMobile } from './candidates.js';

const email = z.string().trim().toLowerCase().email().max(254);
const newPassword = z.string().min(8, 'Password must be at least 8 characters').max(72);
/** A new admin password (also checked by the reset-admin-password script). */
export const AdminNewPasswordSchema = newPassword;
const roleEnum = z.enum([AdminRole.SUPER_ADMIN, AdminRole.EVALUATOR, AdminRole.HOD]);
export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = { SUPER_ADMIN: 'Super Admin', EVALUATOR: 'Evaluator', HOD: 'HOD' };
const HOD_NEEDS_DEPARTMENT = 'Choose the HOD\'s department';
// Login codes go to this number as well as the email. Same formats as candidate mobiles.
const adminMobile = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const m = normalizeMobile(v);
    if (m === null) {
      ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit Indian mobile number' });
      return z.NEVER;
    }
    return m;
  });

export const AdminLoginSchema = z.object({
  email,
  password: z.string().min(1).max(200),
});
export type AdminLoginInput = z.infer<typeof AdminLoginSchema>;

export const AdminVerifyOtpSchema = z.object({
  challengeId: z.string().min(1).max(200),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});
export type AdminVerifyOtpInput = z.infer<typeof AdminVerifyOtpSchema>;

// Self-service password reset: the request names the account, the reset carries
// the one-time token from the emailed link and the new password.
export const AdminForgotPasswordSchema = z.object({ email });
export type AdminForgotPasswordInput = z.infer<typeof AdminForgotPasswordSchema>;

export const AdminResetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: newPassword,
});
export type AdminResetPasswordInput = z.infer<typeof AdminResetPasswordSchema>;

export const AdminUserCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    email,
    role: roleEnum,
    mobile: adminMobile,
    password: newPassword,
    /** Required for an HOD; optional for a Super Admin (who then also leads it); ignored for an Evaluator. */
    departmentId: z.string().uuid().optional(),
    /** HOD only: may add off-campus drives to their department's rounds. */
    canAddDrives: z.boolean().optional(),
  })
  .refine((v) => v.role !== 'HOD' || v.departmentId !== undefined, { message: HOD_NEEDS_DEPARTMENT, path: ['departmentId'] });
export type AdminUserCreateInput = z.infer<typeof AdminUserCreateSchema>;

// `password` here is the Super Admin's reset: it also clears the lockout.
export const AdminUserUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    role: roleEnum.optional(),
    active: z.boolean().optional(),
    // null removes the mobile (codes then go by email only).
    mobile: adminMobile.nullable().optional(),
    password: newPassword.optional(),
    /**
     * The department this admin leads. An HOD needs one; a Super Admin may lead
     * one (null: none); an Evaluator has none (becoming one clears it).
     */
    departmentId: z.string().uuid().nullable().optional(),
    /** HOD only: may add off-campus drives to their department's rounds. */
    canAddDrives: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type AdminUserUpdateInput = z.infer<typeof AdminUserUpdateSchema>;

export const PageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
});

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const AuditListQuerySchema = PageQuerySchema.extend({
  entity: z.string().trim().min(1).max(64).optional(),
  adminId: z.string().uuid().optional(),
  from: day.optional(),
  to: day.optional(),
});
export type AuditListQuery = z.infer<typeof AuditListQuerySchema>;

export interface AdminPublic {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  /** An HOD's department; null for the other roles. */
  department: { id: string; name: string } | null;
  /** HOD only: a Super Admin let them add off-campus drives. False for the other roles. */
  canAddDrives: boolean;
  /** Features this admin's role has (Feature Control); Super Admin has all. */
  features: FeatureKey[];
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}
