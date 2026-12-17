// src/pages/admin/FeatureControl.tsx
// Super Admin switches features on and off per role. Super Admin always has every
// feature (shown locked on). A role a feature cannot be given yet shows a dash. A
// change applies to that role's next request (the API checks every call); their
// sidebar updates when they next load the app.

import { ClipboardCheck, FileQuestion, LayoutDashboard, Mail, MessageSquare, Trophy, Users, type LucideIcon } from 'lucide-react';
import { CONTROLLED_ROLES, type ControlledRole, type FeatureKey } from '@exam/shared';
import { Switch } from '@/components/ui/switch';
import { useFeatureControl, useSetFeature } from '@/api/admin/featureControl';
import { formatIst } from '@/lib/istTime';

const ICONS: Record<FeatureKey, LucideIcon> = {
  DASHBOARD: LayoutDashboard,
  CANDIDATES: Users,
  CANDIDATE_EMAILS: Mail,
  QUESTIONS: FileQuestion,
  SUBMISSIONS: ClipboardCheck,
  LEADERBOARD: Trophy,
  FEEDBACK: MessageSquare,
};

const ROLE_LABEL: Record<ControlledRole, string> = { HOD: 'HOD', EVALUATOR: 'Evaluator' };

export default function FeatureControl() {
  const q = useFeatureControl();
  const set = useSetFeature();
  const features = q.data?.features ?? [];

  const countFor = (role: ControlledRole) => {
    const avail = features.filter((f) => f.roles[role] !== undefined);
    return { on: avail.filter((f) => f.roles[role]).length, of: avail.length };
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Feature control</h1>
        <p className="text-sm text-muted-foreground">
          Choose which features each role can use. Changes apply straight away and are recorded in the audit log.
          {q.data?.updatedAt && <> Last changed {formatIst(q.data.updatedAt)}.</>}
        </p>
      </div>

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
                          <div className="font-medium">{f.label}</div>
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
                          {on === undefined ? (
                            <span className="text-muted-foreground" title="Not available for this role">—</span>
                          ) : (
                            <Switch
                              checked={on}
                              disabled={set.isPending}
                              aria-label={`${f.label} for ${ROLE_LABEL[role]}`}
                              className="data-[state=checked]:bg-green-600"
                              onCheckedChange={(enabled) => set.mutate({ role, feature: f.key, enabled })}
                            />
                          )}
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
    </div>
  );
}
