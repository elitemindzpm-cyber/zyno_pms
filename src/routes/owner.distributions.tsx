import { createFileRoute, Link } from "@tanstack/react-router";
import { NothingRecorded } from "@/components/nothing-recorded";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/owner/distributions")({
  component: OwnerDistributions,
});

function OwnerDistributions() {
  return (
    <NothingRecorded
      title="Distributions"
      description="Owner payouts and payment history"
      message="Owner payouts are not recorded in ZYNO yet. Monthly revenue and expenses are on the Statements screen."
    >
      <Button asChild variant="outline">
        <Link to="/owner/statements">Open statements</Link>
      </Button>
    </NothingRecorded>
  );
}
