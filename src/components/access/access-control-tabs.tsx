// Permissions page: roles, individual users and approval workflows. The open tab is kept in the address (?tab=).
import { useNavigate, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { UserAccessManager } from "@/components/access/user-access-manager";
import { WorkflowManager } from "@/components/access/workflow-manager";

const TABS = ["roles", "users", "workflows"];

export function AccessControlTabs({ roles }: { roles: ReactNode }) {
  const navigate = useNavigate();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const search = useRouterState({ select: (s) => s.location.search }) as { tab?: string };
  const tab = TABS.includes(search?.tab ?? "") ? (search.tab as string) : "roles";

  return (
    <Tabs value={tab} onValueChange={(t) => navigate({ to: pathname as any, search: { tab: t } as any })} className="space-y-4">
      <TabsList>
        <TabsTrigger value="roles">Roles</TabsTrigger>
        <TabsTrigger value="users">User access</TabsTrigger>
        <TabsTrigger value="workflows">Approval workflows</TabsTrigger>
      </TabsList>
      <TabsContent value="roles">{roles}</TabsContent>
      <TabsContent value="users"><UserAccessManager /></TabsContent>
      <TabsContent value="workflows"><WorkflowManager /></TabsContent>
    </Tabs>
  );
}
