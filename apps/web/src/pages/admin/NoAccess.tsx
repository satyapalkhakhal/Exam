// src/pages/admin/NoAccess.tsx
// Where an admin lands when Feature Control has switched off every screen their role had.

export default function NoAccess() {
  return (
    <div className="mx-auto max-w-lg py-16 text-center">
      <h1 className="text-lg font-semibold">No features are switched on for your role</h1>
      <p className="mt-2 text-sm text-muted-foreground">Ask a Super Admin to turn features on for you in Feature control.</p>
    </div>
  );
}
