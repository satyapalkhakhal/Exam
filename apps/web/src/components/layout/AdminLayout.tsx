// src/components/layout/AdminLayout.tsx
// Why: the admin shell. Sidebar pattern follows the CRM's DashboardLayout (brand,
// nav, user footer, mobile drawer); items are filtered by role so an Evaluator only
// ever sees Dashboard and Submissions.

import { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router';
import {
  LayoutDashboard, Users, FileQuestion, Settings, ClipboardCheck, Trophy, Mail, UserCog, Plug, ScrollText, LogOut, Menu, X,
  SlidersHorizontal,
  type LucideIcon,
  School, Building2, PauseCircle, BarChart3, ShieldAlert,
} from 'lucide-react';
import { ADMIN_ROLE_LABELS } from '@exam/shared';
import { navFor } from '@/lib/adminNav';
import { apiFetch } from '@/lib/api';
import { usePausedExams } from '@/api/admin/proctoring';
import { cn } from '@/lib/utils';
import { useAdminAuth } from '@/stores/adminAuth';

const ICONS: Record<string, LucideIcon> = {
  '/admin': LayoutDashboard,
  '/admin/candidates': Users,
  '/admin/questions': FileQuestion,
  '/admin/settings': Settings,
  '/admin/colleges': School,
  '/admin/departments': Building2,
  '/admin/submissions': ClipboardCheck,
  '/admin/paused-exams': PauseCircle,
  '/admin/leaderboard': Trophy,
  '/admin/analytics': BarChart3,
  '/admin/security': ShieldAlert,
  '/admin/email-templates': Mail,
  '/admin/users': UserCog,
  '/admin/integrations': Plug,
  '/admin/audit': ScrollText,
  '/admin/feature-control': SlidersHorizontal,
};

export function AdminLayout() {
  const admin = useAdminAuth((s) => s.admin);
  const clear = useAdminAuth((s) => s.clear);
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const items = admin ? navFor(admin.role, admin.features) : [];
  // Exams waiting on a resume / end decision, counted next to the menu item on every screen.
  const pausedCount = usePausedExams(items.some((i) => i.to === '/admin/paused-exams')).data?.length ?? 0;

  const signOut = async () => {
    try {
      await apiFetch('admin', '/auth/logout', { method: 'POST', noRedirect: true });
    } catch {
      // The cookies expire on their own; leaving the screen is what matters.
    }
    clear();
    navigate('/admin/login', { replace: true });
  };

  const signOutEverywhere = async () => {
    try {
      await apiFetch('admin', '/auth/logout-all', { method: 'POST', noRedirect: true });
    } catch {
      // Whatever the server said, leave this device.
    }
    clear();
    navigate('/admin/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-50 flex h-screen w-60 flex-col border-r border-border bg-card transition-transform duration-300 lg:sticky lg:top-0 lg:translate-x-0 print:hidden',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-4">
          <img src="/logo-light.svg" alt="Arihant Capital" className="h-7 w-auto shrink-0 dark:hidden" />
          <img src="/logo-dark.svg" alt="Arihant Capital" className="hidden h-7 w-auto shrink-0 dark:block" />
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-bold leading-tight text-foreground">Arihant Capital</p>
            <p className="text-[10px] text-muted-foreground">Recruitment Assessment</p>
          </div>
          <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground lg:hidden" aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3" aria-label="Admin">
          {items.map(({ label, to, end }) => {
            const Icon = ICONS[to] ?? Settings;
            return (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn('sidebar-item', isActive ? 'sidebar-item-active' : 'sidebar-item-inactive')
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{label}</span>
              {to === '/admin/paused-exams' && pausedCount > 0 && (
                <span className="ml-auto rounded-full bg-destructive px-2 py-0.5 text-[10px] font-bold text-white" aria-label={`${pausedCount} waiting`}>{pausedCount}</span>
              )}
            </NavLink>
            );
          })}
        </nav>
        <div className="space-y-1 border-t border-border p-3">
          <div className="min-w-0 px-2 py-2">
            <p className="truncate text-xs font-semibold text-foreground">{admin?.name ?? admin?.email}</p>
            <p className="truncate text-[10px] text-muted-foreground">
              {admin ? ADMIN_ROLE_LABELS[admin.role] : ''}
              {admin?.department ? ` · ${admin.department.name}` : ''}
            </p>
          </div>
          <button className="sidebar-item sidebar-item-inactive w-full text-destructive hover:text-destructive" onClick={signOut}>
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Sign out</span>
          </button>
          <button className="sidebar-item sidebar-item-inactive w-full text-xs text-muted-foreground" onClick={signOutEverywhere}>
            <LogOut className="h-4 w-4 shrink-0" />
            <span>Sign out everywhere</span>
          </button>
        </div>
      </aside>

      {open && <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card/90 px-4 backdrop-blur-sm lg:hidden print:hidden">
          <button onClick={() => setOpen(true)} className="-ml-1.5 rounded-lg p-1.5 text-muted-foreground hover:bg-muted/60 hover:text-foreground" aria-label="Open menu">
            <Menu className="h-5 w-5" />
          </button>
          {admin?.department && <p className="truncate text-sm font-medium text-foreground">{admin.department.name}</p>}
        </header>
        <main className="flex-1 p-4 lg:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
