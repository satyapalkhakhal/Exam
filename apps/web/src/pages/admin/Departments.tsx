// src/pages/admin/Departments.tsx
// Why: Super Admin keeps the departments (BRD 2.0). Each job profile and each HOD
// belongs to one. A department is never deleted, only deactivated.

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { DepartmentCreateSchema, type DepartmentCreateInput, type DepartmentDto } from '@exam/shared';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useDepartments, useSaveDepartment } from '@/api/admin/departments';

function DepartmentDialog({ department, onClose }: { department: DepartmentDto | 'new' | null; onClose: () => void }) {
  const save = useSaveDepartment();
  const existing = department !== null && department !== 'new' ? department : null;
  const { register, handleSubmit, reset, formState: { errors } } = useForm<DepartmentCreateInput>({
    resolver: zodResolver(DepartmentCreateSchema),
    values: { name: existing?.name ?? '' },
  });
  const close = () => {
    reset();
    save.reset();
    onClose();
  };
  return (
    <Dialog open={department !== null} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{existing ? `Rename ${existing.name}` : 'Add department'}</DialogTitle>
          <DialogDescription>Job profiles and HODs are assigned to a department.</DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          noValidate
          onSubmit={handleSubmit((v) => save.mutate(existing ? { id: existing.id, name: v.name } : v, { onSuccess: close }))}
        >
          <div className="space-y-3 px-6 pb-4">
            <div className="space-y-1.5">
              <Label htmlFor="dep-name">Department name</Label>
              <Input id="dep-name" autoComplete="off" placeholder="Technology" error={errors.name?.message} {...register('name')} />
            </div>
            {save.isError && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>Cancel</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Saving…' : existing ? 'Save' : 'Add department'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Departments() {
  const { data, isPending, error } = useDepartments();
  const toggle = useSaveDepartment();
  const [editing, setEditing] = useState<DepartmentDto | 'new' | null>(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Departments</h1>
          <p className="text-sm text-muted-foreground">The department head (its HOD, or a Super Admin who leads it) qualifies candidates of its job profiles for the next rounds.</p>
        </div>
        <Button size="sm" onClick={() => setEditing('new')}>Add department</Button>
      </div>
      {(error || toggle.error) && <p className="text-sm text-destructive" role="alert">{(error ?? toggle.error)?.message}</p>}
      <div className="overflow-x-auto rounded-lg border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Department</TableHead>
              <TableHead>Heads</TableHead>
              <TableHead>Job profiles</TableHead>
              <TableHead className="w-56"><span className="sr-only">Actions</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isPending && <TableRow><TableCell colSpan={4} className="text-muted-foreground">Loading…</TableCell></TableRow>}
            {data?.length === 0 && <TableRow><TableCell colSpan={4} className="text-muted-foreground">No departments yet.</TableCell></TableRow>}
            {data?.map((d) => (
              <TableRow key={d.id}>
                <TableCell className="font-medium">{d.name} {!d.active && <Badge variant="outline">Inactive</Badge>}</TableCell>
                <TableCell className={d.hods.length ? undefined : 'text-muted-foreground'}>{d.hods.length ? d.hods.map((h) => h.name).join(', ') : 'No head yet'}</TableCell>
                <TableCell>{d.counts.jobRoles}</TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => setEditing(d)}>Rename</Button>
                    <Button size="sm" variant="outline" disabled={toggle.isPending} onClick={() => toggle.mutate({ id: d.id, active: !d.active })}>
                      {d.active ? 'Deactivate' : 'Activate'}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <DepartmentDialog department={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
