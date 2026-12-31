import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PermissionsManager } from "@/components/PermissionsManager";
import { AccessControlTabs } from "@/components/access/access-control-tabs";
import { db } from "@/lib/db";
import { resolveTenantContextId } from "@/lib/tenant-context";

export const Route = createFileRoute("/admin/permissions")({
  component: AdminPermissions,
});

function AdminPermissions() {
  const [tenantContextId, setTenantContextId] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;

    async function loadTenantContext() {
      const { data } = await db.auth.getSession();
      const session = data.session;
      if (!session?.user) return;

      const { data: profile } = await db
        .from("profiles")
        .select("*")
        .eq("id", session.user.id)
        .single();

      if (!mounted) return;
      setTenantContextId(resolveTenantContextId((profile as any) ?? null, session.user));
    }

    loadTenantContext();
    return () => {
      mounted = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Access Control
          </h1>
          <p className="text-muted-foreground">
            Set what each role and each user can open, and who approves purchases.
          </p>
        </div>
      </div>
      <AccessControlTabs roles={<PermissionsManager targetTenantId={tenantContextId} />} />
    </div>
  );
}
