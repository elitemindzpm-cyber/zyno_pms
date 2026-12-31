import { createFileRoute } from "@tanstack/react-router";
import { NothingRecorded } from "@/components/nothing-recorded";

export const Route = createFileRoute("/sales/contracts")({
  component: SalesContracts,
});

function SalesContracts() {
  return (
    <NothingRecorded
      title="Contracts"
      description="Manage sales contracts and e-signatures"
      message="Sales contracts are not recorded in ZYNO yet, so there is nothing to show."
    />
  );
}
