import { createFileRoute } from "@tanstack/react-router";
import { NothingRecorded } from "@/components/nothing-recorded";

export const Route = createFileRoute("/owner/approvals")({
  component: OwnerApprovals,
});

function OwnerApprovals() {
  return (
    <NothingRecorded
      title="Approvals"
      description="Lease and operational approval requests"
      message="Requests for owner approval are not recorded in ZYNO yet, so there is nothing to review."
    />
  );
}
