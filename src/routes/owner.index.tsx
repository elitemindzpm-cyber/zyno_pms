import { createFileRoute, Navigate } from "@tanstack/react-router";

// The owner console has no home screen of its own; /owner opens the statements.
export const Route = createFileRoute("/owner/")({
  component: () => <Navigate to="/owner/statements" replace />,
});
