import { createFileRoute, redirect } from "@tanstack/react-router";

// The demo guest portal was removed, but the deploy job copies files to the server without deleting any, so the
// old version of this file stays there and breaks the build. This one overwrites it. It can be deleted once the
// job removes deleted files.
export const Route = createFileRoute("/guest")({
  beforeLoad: () => {
    throw redirect({ to: "/" });
  },
});
