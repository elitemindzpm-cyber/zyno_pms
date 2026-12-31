import { createFileRoute } from "@tanstack/react-router";
import { Activity, AlertTriangle, CheckCircle2, Clock, Database, RefreshCw, Server, Timer } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { formatUptime, useApiHealth } from "@/lib/api-health";

export const Route = createFileRoute("/super-admin/health")({
  head: () => ({ meta: [{ title: "Platform Health — ZYNO Super Admin" }] }),
  component: HealthDashboardPage,
});

export function HealthDashboardPage() {
  const health = useApiHealth();
  const checked = health.apiUp != null;
  const healthy = !!health.apiUp && !!health.dbUp;

  const tone = (ok: boolean | null) => (ok == null ? "text-muted-foreground" : ok ? "text-emerald-600" : "text-rose-600");
  const cards = [
    { label: "API", icon: <Server className="h-5 w-5 text-primary/60" />, value: !checked ? "…" : health.apiUp ? "Running" : "Not reachable", tone: tone(health.apiUp), note: "Answers the health check" },
    { label: "Database", icon: <Database className="h-5 w-5 text-primary/60" />, value: !checked ? "…" : health.dbUp ? "Connected" : "Not reachable", tone: tone(health.dbUp), note: "The API runs a test query" },
    { label: "API Uptime", icon: <Clock className="h-5 w-5 text-primary/60" />, value: health.uptimeSeconds == null ? "—" : formatUptime(health.uptimeSeconds), tone: "text-foreground", note: "Since the API last restarted" },
    { label: "Response Time", icon: <Timer className="h-5 w-5 text-primary/60" />, value: health.responseMs == null ? "—" : `${health.responseMs} ms`, tone: "text-foreground", note: "From this browser, including the test query" },
  ];

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
            <Activity className="h-6 w-6 text-primary" /> Platform Health
          </h1>
          <p className="text-sm text-muted-foreground mt-1">What the API health check reports, refreshed every 30 seconds</p>
        </div>
        <div className="flex items-center gap-2">
          {health.checkedAt && (
            <span className="text-xs text-muted-foreground">Checked {health.checkedAt.toLocaleTimeString()}</span>
          )}
          <Button variant="outline" size="sm" onClick={health.refresh} disabled={health.checking} className="text-xs gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${health.checking ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      <div className={`rounded-2xl border p-5 flex items-center gap-3 ${!checked ? "bg-muted/30" : healthy ? "bg-emerald-500/10 border-emerald-500/20" : "bg-rose-500/10 border-rose-500/20"}`}>
        {healthy
          ? <CheckCircle2 className="h-7 w-7 text-emerald-500" />
          : <AlertTriangle className={`h-7 w-7 ${checked ? "text-rose-500" : "text-muted-foreground"}`} />}
        <p className="text-lg font-bold text-foreground">
          {!checked ? "Checking…" : healthy ? "API and database are up" : health.apiUp ? "The database cannot be reached" : "The API cannot be reached"}
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((card) => (
          <Card key={card.label} className="border border-border/80 shadow-sm bg-card">
            <CardContent className="p-4">
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wide">{card.label}</p>
                {card.icon}
              </div>
              <p className={`text-2xl font-bold mt-2 ${card.tone}`}>{card.value}</p>
              <p className="text-[11px] text-muted-foreground mt-1">{card.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border border-border/80 shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-semibold">Not monitored</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">
          ZYNO does not measure email delivery, file storage, caching, request rates or an uptime percentage, and keeps no
          incident log. This screen shows no figures for them.
        </CardContent>
      </Card>
    </div>
  );
}
