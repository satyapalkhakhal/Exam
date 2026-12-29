// src/pages/admin/FeatureControl.tsx
// Super Admin switches every feature on and off for HOD and Evaluator. Only Super
// Admin opens this page, and Super Admin always has every feature (shown locked on),
// so nobody can lock themselves out or hand out this page. Turning on a sensitive
// feature (admin users, integrations, audit log) asks to confirm first. A change
// applies to that role's next request (the API checks every call); their sidebar
// updates when they next load the app.

import { useState } from 'react';
import {
  Bot,
  Building2,
  ClipboardCheck,
  Video,
  Download,
  FileQuestion,
  FileUp,
  Gavel,
  LayoutDashboard,
  Mail,
  MailPlus,
  MapPin,
  MessageSquare,
  Plug,
  RotateCcw,
  School,
  ScrollText,
  Settings,
  Trophy,
  BarChart3,
  ShieldAlert,
  UserCog,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { CONTROLLED_ROLES, type ControlledRole, type FeatureKey } from '@exam/shared';
import { Switch } from '@/components/ui/switch';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useAtsSetting, useFeatureControl, useSetAts, useSetFeature } from '@/api/admin/featureControl';
import { formatIst } from '@/lib/istTime';

const ICONS: Record<FeatureKey, LucideIcon> = {
  DASHBOARD: LayoutDashboard,
  CANDIDATES: Users,
  CANDIDATE_IMPORT: UserPlus,
  DECISIONS: Gavel,
  CANDIDATE_EMAILS: Mail,
  QUESTIONS: FileQuestion,
  QUESTION_IMPORT: FileUp,
  JOB_PROFILES: Settings,
  DRIVES: MapPin,
  COLLEGES: School,
  DEPARTMENTS: Building2,
  SUBMISSIONS: ClipboardCheck,
  PROCTORING: Video,
  REOPEN_MARKING: RotateCcw,
  AI_MARKING: Bot,
  LEADERBOARD: Trophy,
  ANALYTICS: BarChart3,
  SECURITY_REPORTS: ShieldAlert,
  EXPORTS: Download,
  FEEDBACK: MessageSquare,
  EMAIL_TEMPLATES: MailPlus,
  ADMIN_USERS: UserCog,
  INTEGRATIONS: Plug,
  AUDIT_LOG: ScrollText,
};

const ROLE_LABEL: Record<ControlledRole, string> = { HOD: 'HOD', EVALUATOR: 'Evaluator' };

/** ATS screening for the whole portal. Asks first either way: it changes who can see their exam. */
function AtsSetting() {
  const q = useAtsSetting();
  const set = useSetAts();
  const [asking, setAsking] = useState(false);
  if (q.isError) return <p className="text-sm text-destructive" role="alert">{q.error.message}</p>;
  if (!q.data) return null;
  const on = q.data.enabled;
  return (
    <section aria-label="ATS resume screening" className="rounded-xl border border-border bg-card px-5 py-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-sm font-medium">ATS resume screening</h2>
          <p className="text-xs text-muted-foreground">
            {on
              ? 'On: new candidates see their exam only after their resume passes the job profile\'s cut-off.'
              : 'Off: candidates see their exam without a resume check.'}
            {q.data.updatedAt && <> Last changed {formatIst(q.data.updatedAt)}.</>}
          </p>
        </div>
        <Switch checked={on} disabled={set.isPending} aria-label="ATS resume screening" className="data-[state=checked]:bg-green-600" onCheckedChange={() => setAsking(true)} />
      </div>
      {set.isError && <p className="mt-2 text-sm text-destructive" role="alert">{set.error.message}</p>}
      <ConfirmDialog
        open={asking}
        title={on ? 'Turn off ATS screening?' : 'Turn on ATS screening?'}
        description={
          on
            ? 'Every eligible candidate will see their exam without a resume check, including those ATS rejected. Job descriptions become optional.'
            : 'New candidates who have not started will need a resume that passes the cut-off, and earlier ATS rejections apply again. Anyone who has already started keeps their exam. Job profiles without a job description can\'t be scored, so every readable resume passes there.'
        }
        confirmLabel={on ? 'Turn off' : 'Turn on'}
        isPending={set.isPending}
        onConfirm={() => {
          set.mutate(!on);
          setAsking(false);
        }}
        onOpenChange={(o) => !o && setAsking(false)}
        variant="default"
      />
    </section>
  );
}

export default function FeatureControl() {
  const q = useFeatureControl();
  const set = useSetFeature();
  const features = q.data?.features ?? [];
  const [confirming, setConfirming] = useState<{ role: ControlledRole; key: FeatureKey; label: string } | null>(null);

  const countFor = (role: ControlledRole) => ({ on: features.filter((f) => f.roles[role]).length, of: features.length });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Feature control</h1>
        <p className="text-sm text-muted-foreground">
          Choose which features each role can use. Changes apply straight away and are recorded in the audit log.
          {q.data?.updatedAt && <> Last changed {formatIst(q.data.updatedAt)}.</>}
        </p>
      </div>

      <AtsSetting />

      {q.isPending && <p className="text-sm text-muted-foreground" role="status">Loading…</p>}
      {q.isError && <p className="text-sm text-destructive" role="alert">{q.error.message}</p>}
      {set.isError && <p className="text-sm text-destructive" role="alert">{set.error.message}</p>}

      {q.data && (
        <div className="overflow-x-auto rounded-xl border border-border bg-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th scope="col" className="px-5 py-4 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground">Feature</th>
                <th scope="col" className="w-36 px-3 py-4 text-center">
                  <div className="font-semibold">Super Admin</div>
                  <div className="text-xs font-normal text-muted-foreground">
                    {features.length} of {features.length} on
                  </div>
                  <div className="text-xs font-normal text-muted-foreground">Always on</div>
                </th>
                {CONTROLLED_ROLES.map((role) => {
                  const c = countFor(role);
                  return (
                    <th key={role} scope="col" className="w-36 px-3 py-4 text-center">
                      <div className="font-semibold">{ROLE_LABEL[role]}</div>
                      <div className="text-xs font-normal text-muted-foreground">
                        {c.on} of {c.of} on
                      </div>
                      <div className="text-xs font-normal">
                        <button
                          type="button"
                          className="text-green-600 hover:underline disabled:opacity-50"
                          disabled={set.isPending || c.on === c.of}
                          onClick={() => set.mutate({ role, enabled: true })}
                        >
                          All on
                        </button>
                        <span className="mx-1.5 text-muted-foreground">|</span>
                        <button
                          type="button"
                          className="text-destructive hover:underline disabled:opacity-50"
                          disabled={set.isPending || c.on === 0}
                          onClick={() => set.mutate({ role, enabled: false })}
                        >
                          All off
                        </button>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {features.map((f) => {
                const Icon = ICONS[f.key];
                return (
                  <tr key={f.key} className="border-b border-border last:border-0">
                    <td className="px-5 py-3">
                      <div className="flex items-start gap-3">
                        <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div>
                          <div className="font-medium">
                            {f.label}
                            {f.sensitive && <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-amber-700">Sensitive</span>}
                          </div>
                          <div className="text-xs text-muted-foreground">{f.description}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-center">
                      <Switch checked disabled aria-label={`${f.label} for Super Admin (always on)`} className="data-[state=checked]:bg-green-600" />
                    </td>
                    {CONTROLLED_ROLES.map((role) => {
                      const on = f.roles[role];
                      return (
                        <td key={role} className="px-3 py-3 text-center">
                          <Switch
                            checked={on}
                            disabled={set.isPending}
                            aria-label={`${f.label} for ${ROLE_LABEL[role]}`}
                            className="data-[state=checked]:bg-green-600"
                            onCheckedChange={(enabled) =>
                              enabled && f.sensitive
                                ? setConfirming({ role, key: f.key, label: f.label })
                                : set.mutate({ role, feature: f.key, enabled })
                            }
                          />
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={confirming ? `Give ${ROLE_LABEL[confirming.role]}s "${confirming.label}"?` : ''}
        description="This feature reaches every department and is normally kept for Super Admins. Every use is still recorded in the audit log."
        confirmLabel="Turn on"
        isPending={set.isPending}
        onConfirm={() => {
          if (confirming) set.mutate({ role: confirming.role, feature: confirming.key, enabled: true });
          setConfirming(null);
        }}
        onOpenChange={(o) => !o && setConfirming(null)}
        variant="default"
      />
    </div>
  );
}
