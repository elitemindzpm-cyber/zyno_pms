import { createFileRoute } from "@tanstack/react-router";
import { PermissionsManager } from "@/components/PermissionsManager";
import { AccessControlTabs } from "@/components/access/access-control-tabs";

export const Route = createFileRoute("/super-admin/permissions")({
  component: SuperAdminPermissions,
});

function SuperAdminPermissions() {
  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Access Control</h1>
          <p className="text-muted-foreground">Set what each role and each user can open, and who approves purchases.</p>
        </div>
      </div>
      <AccessControlTabs roles={<PermissionsManager />} />
    </div>
  );
}
