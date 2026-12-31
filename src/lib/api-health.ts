import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/api-client";

export interface ApiHealth {
  /** both are null until the first check has come back */
  apiUp: boolean | null;
  dbUp: boolean | null;
  uptimeSeconds: number | null;
  /** round trip from this browser, including the database query the health check runs */
  responseMs: number | null;
  checkedAt: Date | null;
  checking: boolean;
  refresh: () => Promise<void>;
}

/** "3d 4h", "5h 12m" or "7m": how long the API has run since it last started. */
export function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (days) return `${days}d ${hours}h`;
  if (hours) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** What GET /api/health actually reports. Nothing else about the platform is monitored. */
export function useApiHealth(refreshMs = 30000): ApiHealth {
  const [state, setState] = useState<Omit<ApiHealth, "refresh">>({
    apiUp: null, dbUp: null, uptimeSeconds: null, responseMs: null, checkedAt: null, checking: true,
  });

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, checking: true }));
    const startedAt = performance.now();
    try {
      const health = await request<{ status: string; db: string; uptime_s: number }>("/api/health");
      setState({
        apiUp: true,
        dbUp: health.db === "up",
        uptimeSeconds: health.uptime_s,
        responseMs: Math.round(performance.now() - startedAt),
        checkedAt: new Date(),
        checking: false,
      });
    } catch (e) {
      // The API answers 503 when it is running but cannot reach its database.
      const dbDown = e instanceof Error && e.message === "HTTP 503";
      setState({ apiUp: dbDown, dbUp: false, uptimeSeconds: null, responseMs: null, checkedAt: new Date(), checking: false });
    }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, refreshMs);
    return () => clearInterval(timer);
  }, [refresh, refreshMs]);

  return { ...state, refresh };
}
