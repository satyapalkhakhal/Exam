// src/components/layout/AdminRoute.tsx
// Why: gate for /admin/*. Rehydrates the admin from /auth/me (nothing is persisted),
// bounces to the admin login when signed out, and to the dashboard when the role
// is not allowed for this branch of the tree.

import { Navigate, Outlet } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import type { AdminRole, FeatureKey } from '@exam/shared';
import { apiFetch } from '@/lib/api';
import { adminHome } from '@/lib/adminNav';
import { useAdminAuth } from '@/stores/adminAuth';
import type { AdminSelf } from '@/types/auth';

/** `feature`: the screen also needs this Feature Control switch on for the admin's role. */
export function AdminRoute({ roles, feature }: { roles?: readonly AdminRole[]; feature?: FeatureKey }) {
  const admin = useAdminAuth((s) => s.admin);
  const setAdmin = useAdminAuth((s) => s.setAdmin);
  const me = useQuery({
    queryKey: ['admin', 'me'],
    enabled: admin === null,
    queryFn: async () => {
      const { admin: a } = await apiFetch<{ admin: AdminSelf }>('admin', '/auth/me', { noRedirect: true });
      setAdmin(a);
      return a;
    },
  });

  if (admin === null) {
    if (me.isPending) return <div className="p-8 text-sm text-muted-foreground" role="status">Loading…</div>;
    return <Navigate to="/admin/login" replace />;
  }
  const blocked = (roles && !roles.includes(admin.role)) || (feature && admin.features && !admin.features.includes(feature));
  if (blocked) return <Navigate to={adminHome(admin.role, admin.features)} replace />;
  return <Outlet />;
}
