import { kvStore } from "@/lib/kv-store";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  Building2, Users, CreditCard, TrendingUp, ShieldCheck,
  ArrowUpRight, AlertTriangle, CheckCircle2, Clock, Globe,
  Wallet, Activity, RefreshCw, Sparkles, Plus, Receipt,
  DoorOpen, Check, Layers, ArrowRight, ShieldAlert, Zap
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { formatUptime, useApiHealth } from "@/lib/api-health";
import { RBAC_MODULES } from "@/lib/rbac";
import { toast } from "sonner";

export const Route = createFileRoute("/super-admin/")({
  head: () => ({ meta: [{ title: "Platform Governance Overview — ZYNO Super Admin" }] }),
  component: SuperAdminDashboard,
});

function StatCard({
  label, value, hint, icon, tone = "default", delta
}: {
  label: string; value: string; hint?: string;
  icon?: React.ReactNode; tone?: "default" | "success" | "warning" | "danger";
  delta?: string;
}) {
  const toneStyles = {
    default: "text-foreground",
    success: "text-emerald-600 dark:text-emerald-400",
    warning: "text-amber-600 dark:text-amber-400",
    danger: "text-red-600 dark:text-red-400",
  };

  return (
    <Card className="border border-border/80 shadow-sm bg-card hover:shadow-md transition-all">
      <CardContent className="p-3 sm:p-5">
        <div className="flex items-center justify-between gap-1 mb-2">
          <p className="text-xs font-semibold text-muted-foreground uppercase">{label}</p>
          <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
            {icon}
          </div>
        </div>
        <p className={`text-xl sm:text-2xl font-extrabold ${toneStyles[tone]}`}>{value}</p>
        {(hint || delta) && (
          <div className="flex items-center gap-2 mt-1.5">
            {delta && <span className={`text-xs font-bold ${toneStyles[tone]}`}>{delta}</span>}
            {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function SuperAdminDashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState({
    totalTenants: 0,
    activeTenants: 0,
    totalProperties: 0,
    totalUnits: 0,
    totalLeases: 0,
    activeLeases: 0,
    totalUsers: 0,
    totalRevenue: 0,
    subscriptionMRR: 0,
    activePdcs: 0,
  });
  const [recentTenants, setRecentTenants] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const health = useApiHealth();

  useEffect(() => {
    loadDashboardStats();
  }, []);

  async function loadDashboardStats() {
    setLoading(true);
    try {
      const [orgsRes, propsRes, unitsRes, leasesRes, profilesRes, pdcRes] = await Promise.all([
        db.from("tenant_organisations").select("*").order("created_at", { ascending: false }),
        db.from("properties").select("id, host_id, title, city, is_active"),
        db.from("units").select("id, status, current_rent, price"),
        db.from("leases").select("id, lease_status, rental_amount"),
        db.from("profiles").select("id, full_name, role, created_at"),
        db.from("fin_pdc_register").select("id", { count: "exact", head: true }).in("status", ["In Hand", "in_hand", "received"]),
      ]);

      const orgs = orgsRes.data || [];
      const properties = propsRes.data || [];
      const units = unitsRes.data || [];
      const leases = leasesRes.data || [];
      const profiles = profilesRes.data || [];

      // Calculate totals
      const activeOrgs = orgs.filter((o: any) => o.status === "Active");
      const activeLeases = leases.filter((l: any) => ["active", "expiring", "fully_signed"].includes(String(l.lease_status).toLowerCase()));
      const leaseRevenue = activeLeases.reduce((s: any, l: any) => s + (Number(l.rental_amount) || 0), 0);
      const subMRR = orgs.reduce((s: any, o: any) => s + (Number(o.subscription_amount) || 0), 0);

      setStats({
        totalTenants: orgs.length,
        activeTenants: activeOrgs.length,
        totalProperties: properties.length,
        totalUnits: units.length,
        totalLeases: leases.length,
        activeLeases: activeLeases.length,
        totalUsers: profiles.length,
        totalRevenue: leaseRevenue,
        subscriptionMRR: subMRR,
        activePdcs: pdcRes.count || 0,
      });

      setRecentTenants(orgs.slice(0, 5));
    } catch (err) {
      console.error("Dashboard stats query error:", err);
    } finally {
      setLoading(false);
    }
  }

  const systemHealthItems = [
    { label: "API", ok: health.apiUp, text: health.apiUp ? "Running" : "Not reachable" },
    { label: "Database", ok: health.dbUp, text: health.dbUp ? "Connected" : "Not reachable" },
  ];
  const healthBadge = health.dbUp == null ? "Checking" : health.apiUp && health.dbUp ? "Up" : "Problem";

  return (
    <div className="space-y-8 pb-12">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-8 text-white border border-indigo-500/20 shadow-xl">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-primary/20 border border-primary/30 px-3 py-1 text-xs font-semibold text-primary-foreground backdrop-blur-md">
              <Sparkles className="h-3.5 w-3.5 text-amber-300" />
              <span>Platform Governance & Multi-Tenant Operations</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Platform Master Overview</h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Real-time monitoring across all tenant organisations, Qatar financial books, properties, and background cron automations.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={loadDashboardStats}
              disabled={loading}
              className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs h-9 gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={async () => {
                if (!window.confirm("⚠️ DANGER: This will permanently delete ALL platform data — properties, units, leases, payments, employees, HRMS records, audit logs, subscriptions, and tenant organisations.\n\nThis action CANNOT be undone. Are you absolutely sure?")) {
                  return;
                }
                if (!window.confirm("⚠️ SECOND CONFIRMATION: Last chance. Wipe EVERYTHING and start fresh?")) {
                  return;
                }
                try {
                  toast.loading("Wiping all platform data...", { id: "wipe-all" });

                  // Order matters — delete child tables first to avoid FK constraint errors
                  const tables = [
                    "tenant_subscription_invoices",
                    "journal_entry_lines",
                    "journal_entries",
                    "payments",
                    "leases",
                    "reservations",
                    "units",
                    "properties",
                    "employees",
                    "leave_applications",
                    "attendance_records",
                    "payroll_cycles",
                    "payslips",
                    "expense_claims",
                    "fnf_settlements",
                    "resignation_requests",
                    "helpdesk_tickets",
                    "maintenance_tickets",
                    "security_deposits",
                    "security_audit_logs",
                    "tenant_organisations",
                  ];

                  for (const table of tables) {
                    try {
                      await db.from(table).delete().neq("id", "00000000-0000-0000-0000-000000000000");
                    } catch {
                      // Silently continue if table doesn't exist
                    }
                  }

                  // Clear kvStore audit cache too
                  kvStore.removeItem("pms_security_audit_logs");

                  toast.success("✅ All platform data wiped. Ready for fresh tenant onboarding!", { id: "wipe-all" });
                  loadDashboardStats();
                } catch (e: any) {
                  toast.error("Failed to wipe data: " + e.message, { id: "wipe-all" });
                }
              }}
              disabled={loading}
              className="bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border-rose-500/40 text-xs h-9 gap-1.5 font-semibold"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-rose-300" /> Wipe ALL Data
            </Button>
          </div>
        </div>

        <div className="absolute -right-10 -bottom-10 h-64 w-64 rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />
        <div className="absolute -left-10 -top-10 h-64 w-64 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
      </div>

      {/* Primary KPI Stats */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard
          label="Tenant Organisations"
          value={String(stats.totalTenants)}
          hint={`${stats.activeTenants} active client organisations`}
          icon={<Building2 className="h-4 w-4" />}
          tone="default"
        />
        <StatCard
          label="Managed Properties"
          value={String(stats.totalProperties)}
          hint={`${stats.totalUnits} total residential/commercial units`}
          icon={<Globe className="h-4 w-4" />}
          tone="default"
        />
        <StatCard
          label="Active Leases"
          value={String(stats.activeLeases)}
          hint={`${stats.totalLeases} total recorded leases`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          tone="success"
        />
        <StatCard
          label="Subscription MRR"
          value={`QAR ${stats.subscriptionMRR.toLocaleString()}`}
          hint="Recurring platform revenue"
          icon={<Wallet className="h-4 w-4" />}
          tone="success"
          delta={stats.subscriptionMRR > 0 ? "▲ Active" : "No active subs"}
        />
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <StatCard
          label="Total Registered Users"
          value={String(stats.totalUsers)}
          hint="Staff, Admins & Tenants"
          icon={<Users className="h-4 w-4" />}
          tone="default"
        />
        <StatCard
          label="API Uptime"
          value={health.uptimeSeconds == null ? "—" : formatUptime(health.uptimeSeconds)}
          hint="Since the API last restarted"
          icon={<Activity className="h-4 w-4" />}
          tone="default"
        />
        <StatCard
          label="Cheques In Hand"
          value={String(stats.activePdcs)}
          hint="Post-dated cheques not yet cleared"
          icon={<Clock className="h-4 w-4" />}
          tone={stats.activePdcs > 0 ? "warning" : "default"}
        />
      </div>

      {/* Middle Section: Recent Organisations & System Health */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Recent Organisations */}
        <Card className="lg:col-span-2 border border-border/80 shadow-sm bg-card">
          <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-4 border-b border-border/40">
            <div>
              <CardTitle className="text-base font-bold">Onboarded Organisations</CardTitle>
              <CardDescription className="text-xs">Latest client companies active on the platform</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm" className="gap-1 text-xs text-primary">
              <Link to="/super-admin/tenants">
                View All Organisations <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-3">
              {loading ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  <RefreshCw className="h-6 w-6 animate-spin mx-auto mb-2 text-primary" />
                  Loading client organisations...
                </div>
              ) : recentTenants.length === 0 ? (
                <div className="py-8 text-center text-xs text-muted-foreground">
                  <Building2 className="h-8 w-8 mx-auto mb-2 opacity-30 text-primary" />
                  No organisations found. Click &quot;Onboard Tenant Organisation&quot; to begin.
                </div>
              ) : (
                recentTenants.map((org) => (
                  <div
                    key={org.id}
                    className="flex items-center justify-between p-3.5 rounded-xl border border-border/60 hover:bg-muted/30 transition-all"
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-10 w-10 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div>
                        <p className="text-sm font-bold text-foreground">{org.name}</p>
                        <p className="text-xs text-muted-foreground font-mono">{org.tenant_key} • {org.admin_email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Badge className="bg-primary/15 text-primary text-[10px] uppercase font-bold">
                        {org.plan}
                      </Badge>
                      <Badge className="bg-emerald-500/15 text-emerald-600 border-emerald-500/20 text-[10px]">
                        {org.status}
                      </Badge>
                    </div>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        {/* System Health & Quick Actions */}
        <div className="space-y-6">
          <Card className="border border-border/80 shadow-sm bg-card">
            <CardHeader className="pb-3 border-b border-border/40">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base font-bold">System Health</CardTitle>
                <Badge className={`text-[10px] ${healthBadge === "Up" ? "bg-emerald-500/15 text-emerald-600 border-emerald-500/20" : healthBadge === "Problem" ? "bg-rose-500/15 text-rose-600 border-rose-500/20" : "bg-slate-500/15 text-slate-500 border-slate-500/20"}`}>
                  {healthBadge}
                </Badge>
              </div>
              <CardDescription className="text-xs">From the API health check</CardDescription>
            </CardHeader>
            <CardContent className="pt-3 space-y-2.5">
              {systemHealthItems.map((item) => (
                <div key={item.label} className="flex items-center justify-between py-1 text-xs">
                  <span className="text-muted-foreground">{item.label}</span>
                  {item.ok == null ? (
                    <span className="text-muted-foreground">Checking…</span>
                  ) : (
                    <span className={`flex items-center gap-1.5 font-semibold ${item.ok ? "text-emerald-600" : "text-rose-600"}`}>
                      {item.ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      {item.text}
                    </span>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="border border-border/80 shadow-sm bg-card">
            <CardHeader className="pb-3 border-b border-border/40">
              <CardTitle className="text-base font-bold">Governance Actions</CardTitle>
            </CardHeader>
            <CardContent className="pt-3 space-y-2">
              <Button
                variant="outline"
                onClick={() => navigate({ to: "/super-admin/billing" as any })}
                className="w-full justify-start text-xs font-semibold gap-2 h-9"
              >
                <CreditCard className="h-4 w-4 text-primary" /> Manage Plans & Pricing
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate({ to: "/super-admin/invoices" as any })}
                className="w-full justify-start text-xs font-semibold gap-2 h-9"
              >
                <Receipt className="h-4 w-4 text-indigo-500" /> Platform Invoices & Tax
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate({ to: "/super-admin/security" as any })}
                className="w-full justify-start text-xs font-semibold gap-2 h-9"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-500" /> View Immutable Audit Log
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>

    </div>
  );
}
