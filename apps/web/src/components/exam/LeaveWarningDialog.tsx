// src/components/exam/LeaveWarningDialog.tsx
// Why: tells a candidate, on the spot, that leaving the exam tab or window was recorded. It
// opens while they are still away and stays until they press the button, so it cannot be
// missed; Escape and clicks outside do not close it. The timer keeps running, so closing it
// puts the cursor straight back where it was (Radix alone only returns to a trigger button).

import { useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { leaveWarningText, type LeaveWarning } from '@/lib/leaveWatch';

export function LeaveWarningDialog({ warning, onContinue }: { warning: LeaveWarning | null; onContinue: () => void }) {
  const cameFrom = useRef<HTMLElement | null>(null);
  if (!warning) return null;
  const { title, body } = leaveWarningText(warning);
  return (
    <Dialog open>
      <DialogContent
        className="max-w-md"
        role="alertdialog"
        hideClose
        onOpenAutoFocus={() => {
          cameFrom.current = document.activeElement as HTMLElement | null;
        }}
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          cameFrom.current?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-red-800">{title}</DialogTitle>
          <DialogDescription className="text-foreground">{body}</DialogDescription>
        </DialogHeader>
        <p className="px-6 pb-4 text-sm text-muted-foreground">
          This has been recorded and the examiners can see it. Stay on this page until you submit. The timer is still running.
        </p>
        <DialogFooter>
          <Button type="button" onClick={onContinue}>
            Continue exam
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
