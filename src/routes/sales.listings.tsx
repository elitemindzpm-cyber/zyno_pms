import { createFileRoute } from "@tanstack/react-router";
import { NothingRecorded } from "@/components/nothing-recorded";

export const Route = createFileRoute("/sales/listings")({
  component: SalesListings,
});

function SalesListings() {
  return (
    <NothingRecorded
      title="Active Listings"
      description="Manage and monitor property listings"
      message="Sales listings are not recorded in ZYNO yet, so there is nothing to show."
    />
  );
}
