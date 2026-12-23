// src/components/admin/AddToDriveDialog.tsx
// Why: give a person a second entry in another drive without retyping their (masked) details.
// Unlike "Move to drive" this works after they started or submitted: the entry they have, its
// answers and marks are left alone. The server copies the profile and refuses duplicates.

import { useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { DrivePicker } from '@/components/admin/DrivePicker';
import { useAddToDrive, type CandidateRow } from '@/api/admin/candidates';

export function AddToDriveDialog({ open, candidateId, fullName, onClose }: { open: boolean; candidateId: string; fullName: string; onClose: () => void }) {
  const add = useAddToDrive(candidateId);
  const [driveId, setDriveId] = useState<string | null>(null);
  const [created, setCreated] = useState<CandidateRow | null>(null);
  const close = () => {
    if (add.isPending) return;
    setDriveId(null);
    setCreated(null);
    add.reset();
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>Add to another drive</DialogTitle>
          <DialogDescription>
            {created
              ? `${fullName} is now also in ${created.driveDisplayName}.`
              : `${fullName} gets a second entry with the same sign-in. This entry, its exam and marks do not change.`}
          </DialogDescription>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 pb-6">
          {!created && <DrivePicker value={driveId} onChange={(id) => { add.reset(); setDriveId(id); }} idPrefix="addto" />}
          <p className="text-sm text-muted-foreground">
            If the job profile has a job description, the new exam stays hidden until their resume passes ATS screening for it. You can let them through on the new entry.
          </p>
          {add.isError && <p role="alert" className="text-sm text-destructive">{add.error.message}</p>}
          <DialogFooter>
            {created ? (
              <>
                <Button type="button" variant="outline" onClick={close}>Done</Button>
                <Button asChild>
                  <Link to={`/admin/candidates/${created.id}`} onClick={close}>Open new entry</Link>
                </Button>
              </>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={close} disabled={add.isPending}>Cancel</Button>
                <Button type="button" disabled={!driveId || add.isPending} onClick={() => driveId && add.mutate(driveId, { onSuccess: setCreated })}>
                  {add.isPending ? 'Adding…' : 'Add to drive'}
                </Button>
              </>
            )}
          </DialogFooter>
        </div>
      </DialogContent>
    </Dialog>
  );
}
