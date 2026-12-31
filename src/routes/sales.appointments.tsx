import { createFileRoute } from "@tanstack/react-router";
import { NothingRecorded } from "@/components/nothing-recorded";

export const Route = createFileRoute("/sales/appointments")({
  component: SalesAppointments,
});

function SalesAppointments() {
  return (
    <NothingRecorded
      title="Sales Appointments"
      description="Schedule and track customer visits"
      message="Viewing appointments are not recorded in ZYNO yet, so there is nothing to show."
    />
  );
}
