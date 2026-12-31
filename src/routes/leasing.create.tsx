import { lazy } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ModuleSuspense } from "@/components/module-suspense";

// The same lease lifecycle screens Admin and Property Manager use, so what is entered here is saved.
const LeasingPage = lazy(() => import("@/components/leasing-module"));

export const Route = createFileRoute("/leasing/create")({
  validateSearch: (search: Record<string, unknown>) => ({
    tab: (search.tab as string) || "customers",
  }),
  head: () => ({ meta: [{ title: "Leasing — ZYNO Property Management" }] }),
  component: LeasingCreate,
});

function LeasingCreate() {
  return (
    <ModuleSuspense>
      <LeasingPage role="leasing" />
    </ModuleSuspense>
  );
}
