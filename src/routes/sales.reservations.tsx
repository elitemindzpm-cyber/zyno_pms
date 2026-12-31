import { createFileRoute } from "@tanstack/react-router";
import { NothingRecorded } from "@/components/nothing-recorded";

export const Route = createFileRoute("/sales/reservations")({
  component: SalesReservations,
});

function SalesReservations() {
  return (
    <NothingRecorded
      title="Reservations"
      description="Track down payments and contract status"
      message="Sales reservations are not recorded in ZYNO yet, so there is nothing to show."
    />
  );
}
