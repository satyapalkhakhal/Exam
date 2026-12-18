// src/pages/admin/AdminUsers.tsx
// Why: Super Admin manages who can sign in (plan Task 5). The server refuses
// self-deactivation and demoting the last Super Admin (CONFLICT); its message is
// shown in the dialog.

import { useState } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ADMIN_ROLE_LABELS, AdminRole, normalizeMobile } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import { Pagination } from '@/components/ui/pagination';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useDepartments } from '@/api/admin/departments';
import { useAdminUsers, useCreateAdminUser, useUpdateAdminUser, type AdminUserRow } from '@/api/admin/users';

const roleSchema = z.enum([AdminRole.SUPER_ADMIN, AdminRole.EVALUATOR, AdminRole.HOD]);
const DEPT_MSG = 'Choose the HOD\'s department';
/** An HOD must have a department; for the other roles the field is ignored. */
const needsDepartment = (v: { role: AdminRole; departmentId: string }) => v.role !== AdminRole.HOD || v.departmentId !== '';
const MOBILE_MSG = 'Enter a 10-digit Indian mobile number';
const createSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name'),
    email: z.string().trim().email('Enter a valid email'),
    mobile: z.string().trim().refine((v) => normalizeMobile(v) !== null, MOBILE_MSG),
    role: roleSchema,
    departmentId: z.string(),
    canAddDrives: z.boolean(),
    password: z.string().min(8, 'At least 8 characters'),
  })
  .refine(needsDepartment, { path: ['departmentId'], message: DEPT_MSG });
const editSchema = z
  .object({
    name: z.string().trim().min(1, 'Enter a name'),
    role: roleSchema,
    departmentId: z.string(),
    canAddDrives: z.boolean(),
    active: z.boolean(),
    // Blank removes the mobile; login codes then go by email only.
    mobile: z.string().trim().refine((v) => v === '' || normalizeMobile(v) !== null, MOBILE_MSG),
    password: z.string().refine((v) => v === '' || v.length >= 8, 'At least 8 characters'),
  })
  .refine(needsDepartment, { path: ['departmentId'], message: DEPT_MSG });
type CreateValues = z.infer<typeof createSchema>;
type EditValues = z.infer<typeof editSchema>;

const ROLES = [AdminRole.EVALUATOR, AdminRole.HOD, AdminRole.SUPER_ADMIN] as const;

function RoleFields({ idPrefix, role, error, roleField, departmentField, drivesField }: { idPrefix: string; role: AdminRole; error?: string; roleField: UseFormRegisterReturn; departmentField: UseFormRegisterReturn; drivesField: UseFormRegisterReturn }) {
  const departments = useDepartments();
  return (
    <>
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-role`}>Role</Label>
        <Select id={`${idPrefix}-role`} {...roleField}>
          {ROLES.map((r) => <option key={r} value={r}>{ADMIN_ROLE_LABELS[r]}</option>)}
        </Select>
      </div>
      {(role === AdminRole.HOD || role === AdminRole.SUPER_ADMIN) && (
        <div className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-dept`}>{role === AdminRole.HOD ? 'Department' : 'Leads department (optional)'}</Label>
          <Select id={`${idPrefix}-dept`} error={error} {...departmentField}>
            <option value="">{departments.isPending ? 'Loading…' : role === AdminRole.HOD ? 'Select a department…' : 'None'}</option>
            {(departments.data ?? []).map((d) => <option key={d.id} value={d.id}>{d.name}{d.active ? '' : ' (inactive)'}</option>)}
          </Select>
        </div>
      )}
      {role === AdminRole.HOD && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" {...drivesField} />
          <span>
            Can add off-campus drives
            <span className="block text-xs text-muted-foreground">For LinkedIn and internal-reference candidates in their department. College drives stay with HR.</span>
          </span>
        </label>
      )}
    </>
  );
}
const PAGE_SIZE_FALLBACK = 20;

function CreateDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const create = useCreateAdminUser();
  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', email: '', mobile: '', role: AdminRole.EVALUATOR, departmentId: '', canAddDrives: false, password: '' },
  });
  const close = () => {
    reset();
    create.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add admin user</DialogTitle>
          <DialogDescription>They sign in with this email and password, then a one-time code sent to their email and mobile.</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" noValidate onSubmit={handleSubmit(({ departmentId, canAddDrives, ...v }) =>
          create.mutate(
            {
              ...v,
              ...(v.role === AdminRole.HOD ? { departmentId, canAddDrives } : {}),
              ...(v.role === AdminRole.SUPER_ADMIN && departmentId ? { departmentId } : {}),
            },
            { onSuccess: close },
          ),
        )}>
          <div className="space-y-1.5">
            <Label htmlFor="cu-name">Name</Label>
            <Input id="cu-name" error={errors.name?.message} {...register('name')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-email">Email</Label>
            <Input id="cu-email" type="email" error={errors.email?.message} {...register('email')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="cu-mobile">Mobile</Label>
            <Input id="cu-mobile" type="tel" inputMode="tel" error={errors.mobile?.message} {...register('mobile')} />
          </div>
          <RoleFields idPrefix="cu" role={watch('role')} error={errors.departmentId?.message} roleField={register('role')} departmentField={register('departmentId')} drivesField={register('canAddDrives')} />
          <div className="space-y-1.5">
            <Label htmlFor="cu-pw">Initial password</Label>
            <Input id="cu-pw" type="password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
          </div>
          {create.isError && <p role="alert" className="text-sm text-destructive">{create.error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={create.isPending}>{create.isPending ? 'Saving…' : 'Create'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function EditDialog({ user, onClose }: { user: AdminUserRow | null; onClose: () => void }) {
  const update = useUpdateAdminUser();
  const { register, handleSubmit, reset, watch, formState: { errors } } = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    values: user ? { name: user.name, role: user.role, departmentId: user.department?.id ?? '', canAddDrives: user.canAddDrives, active: user.active, mobile: user.mobile ?? '', password: '' } : undefined,
  });
  const close = () => {
    reset();
    update.reset();
    onClose();
  };
  return (
    <Dialog open={user !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit {user?.email}</DialogTitle>
          <DialogDescription>Leave the password blank to keep it. A new password also clears any lockout.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          noValidate
          onSubmit={handleSubmit((v) => {
            if (!user) return;
            const { password, mobile, departmentId, canAddDrives, ...rest } = v;
            // Only send the mobile when it changed, so the audit log lists real edits.
            const nextMobile = mobile === '' ? null : normalizeMobile(mobile);
            update.mutate(
              {
                id: user.id,
                ...rest,
                ...(rest.role === AdminRole.HOD && departmentId !== (user.department?.id ?? '') ? { departmentId } : {}),
                // A Super Admin may lead a department; blank = leads none.
                ...(rest.role === AdminRole.SUPER_ADMIN && departmentId !== (user.department?.id ?? '') ? { departmentId: departmentId || null } : {}),
                ...(rest.role === AdminRole.HOD && canAddDrives !== user.canAddDrives ? { canAddDrives } : {}),
                ...(nextMobile !== user.mobile ? { mobile: nextMobile } : {}),
                ...(password ? { password } : {}),
              },
              { onSuccess: close },
            );
          })}
        >
          <div className="space-y-1.5">
            <Label htmlFor="eu-name">Name</Label>
            <Input id="eu-name" error={errors.name?.message} {...register('name')} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="eu-mobile">Mobile</Label>
            <Input id="eu-mobile" type="tel" inputMode="tel" error={errors.mobile?.message} {...register('mobile')} />
            {!user?.mobile && <p className="text-xs text-muted-foreground">No mobile yet: login codes go by email only.</p>}
          </div>
          <RoleFields idPrefix="eu" role={watch('role')} error={errors.departmentId?.message} roleField={register('role')} departmentField={register('departmentId')} drivesField={register('canAddDrives')} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-primary" {...register('active')} />
            Active
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="eu-pw">Reset password</Label>
            <Input id="eu-pw" type="password" autoComplete="new-password" error={errors.password?.message} {...register('password')} />
          </div>
          {update.isError && <p role="alert" className="text-sm text-destructive">{update.error.message}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={update.isPending}>{update.isPending ? 'Saving…' : 'Save'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminUsers() {
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<AdminUserRow | null>(null);
  const { data, isPending, error } = useAdminUsers(page);
  const pageSize = data?.pageSize ?? PAGE_SIZE_FALLBACK;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-foreground">Admin Users</h1>
        <Button onClick={() => setCreating(true)}>Add user</Button>
      </div>
      {error && <p className="text-sm text-destructive" role="alert">{error.message}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Email</TableHead>
              <TableHead>Mobile</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Department</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Last login</TableHead>
              <TableHead className="w-20"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && (
              <TableRow><TableCell colSpan={8} className="text-muted-foreground">Loading…</TableCell></TableRow>
            )}
            {data?.items.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.name}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell className={u.mobile ? undefined : 'text-muted-foreground'}>{u.mobile ?? 'Not set'}</TableCell>
                <TableCell>{ADMIN_ROLE_LABELS[u.role]}</TableCell>
                <TableCell className={u.department ? undefined : 'text-muted-foreground'}>
                  {u.department?.name ?? '-'}
                  {u.canAddDrives && <span className="block text-xs text-muted-foreground">Can add off-campus drives</span>}
                </TableCell>
                <TableCell><Badge variant={u.active ? 'default' : 'outline'}>{u.active ? 'Active' : 'Inactive'}</Badge></TableCell>
                <TableCell className="text-muted-foreground">{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}</TableCell>
                <TableCell><Button size="sm" variant="outline" onClick={() => setEditing(u)}>Edit</Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {data && (
        <Pagination page={data.page} pageSize={pageSize} total={data.total} totalPages={Math.max(1, Math.ceil(data.total / pageSize))} onPageChange={setPage} />
      )}
      <CreateDialog open={creating} onClose={() => setCreating(false)} />
      <EditDialog user={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
