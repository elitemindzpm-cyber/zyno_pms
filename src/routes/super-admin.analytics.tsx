import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  BarChart3, TrendingUp, TrendingDown, Building2,
  Users, FileSignature, Wallet, Activity, RefreshCw,
  Sparkles, Globe, MapPin, CheckCircle2, Layers,
  DoorOpen, ShieldCheck, Receipt, CreditCard
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { db } from "@/lib/db";
import { toast } from "sonner";

export const Route = createFileRoute("/super-admin/analytics")({
  head: () => ({ meta: [{ title: "Platform Analytics & Revenue Insights — ZYNO Super Admin" }] }),
  component: AnalyticsPage,
});

function MiniBar({ value, max }: { value: number; max: number }) {
  const pct = max > 0 ? Math.round((value / max) * 100) : 0;
  return (
    <div className="h-2.5 rounded-full bg-muted overflow-hidden">
      <div
        className="h-full rounded-full bg-gradient-to-r from-primary to-indigo-600 transition-all duration-500"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

export function AnalyticsPage() {
  const [stats, setStats] = useState({
    totalTenants: 0,
    totalProperties: 0,
    totalUnits: 0,
    totalLeases: 0,
    activeLeases: 0,
    totalUsers: 0,
    totalRevenue: 0,
    subscriptionMRR: 0,
    occupancyRate: 0,
  });
  const [propertiesByCity, setPropertiesByCity] = useState<{ city: string; count: number }[]>([]);
  const [usersByRole, setUsersByRole] = useState<{ role: string; count: number }[]>([]);
  const [tenantsByPlan, setTenantsByPlan] = useState<{ plan: string; count: number }[]>([]);
  const [paidByMonth, setPaidByMonth] = useState<{ month: string; label: string; amount: number }[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadAnalytics();
  }, []);

  async function loadAnalytics() {
    setLoading(true);
    try {
      const [propRes, unitRes, leaseRes, profileRes, orgRes, invoiceRes] = await Promise.all([
        db.from("properties").select("id, city, is_active"),
        db.from("units").select("id, status"),
        db.from("leases").select("id, lease_status, rental_amount"),
        db.from("profiles").select("id, role"),
        db.from("tenant_organisations").select("id, plan, status, subscription_amount"),
        db.from("tenant_subscription_invoices").select("issue_date, total_amount, status"),
      ]);

      const props = propRes.data || [];
      const units = unitRes.data || [];
      const leases = leaseRes.data || [];
      const profiles = profileRes.data || [];
      const orgs = orgRes.data || [];

      const activeLeases = leases.filter((l: any) => ["active", "expiring", "fully_signed"].includes(String(l.lease_status).toLowerCase()));
      const leaseRevenue = activeLeases.reduce((s: any, l: any) => s + (Number(l.rental_amount) || 0), 0);
      const subMRR = orgs.reduce((s: any, o: any) => s + (Number(o.subscription_amount) || 0), 0);
      const occupiedUnits = units.filter((u: any) => ["occupied", "leased"].includes(String(u.status).toLowerCase())).length;
      const occupancyRate = units.length > 0 ? Math.round((occupiedUnits / units.length) * 100) : 0;

      setStats({
        totalTenants: orgs.length,
        totalProperties: props.length,
        totalUnits: units.length,
        totalLeases: leases.length,
        activeLeases: activeLeases.length,
        totalUsers: profiles.length,
        totalRevenue: leaseRevenue,
        subscriptionMRR: subMRR,
        occupancyRate,
      });

      const paid: Record<string, number> = {};
      (invoiceRes.data || []).forEach((i: any) => {
        if (String(i.status).toLowerCase() !== "paid") return;
        const month = String(i.issue_date).slice(0, 7);
        paid[month] = (paid[month] || 0) + (Number(i.total_amount) || 0);
      });
      setPaidByMonth(
        Object.keys(paid)
          .sort()
          .slice(-7)
          .map((month) => ({ month, amount: paid[month], label: new Date(`${month}-01T00:00:00`).toLocaleString("en-US", { month: "short", year: "2-digit" }) }))
      );

      // Properties by city (Qatar hubs)
      const cityMap: Record<string, number> = {};
      props.forEach((p: any) => {
        if (p.city) cityMap[p.city] = (cityMap[p.city] || 0) + 1;
      });
      setPropertiesByCity(
        Object.entries(cityMap)
          .map(([city, count]) => ({ city, count }))
          .sort((a, b) => b.count - a.count)
      );

      // Users by role
      const roleMap: Record<string, number> = {};
      profiles.forEach((p: any) => {
        if (p.role) roleMap[p.role] = (roleMap[p.role] || 0) + 1;
      });
      setUsersByRole(
        Object.entries(roleMap)
          .map(([role, count]) => ({ role, count }))
          .sort((a, b) => b.count - a.count)
      );

      // Tenants by plan
      const planMap: Record<string, number> = {};
      orgs.forEach((o: any) => {
        if (o.plan) planMap[o.plan] = (planMap[o.plan] || 0) + 1;
      });
      setTenantsByPlan(Object.entries(planMap).map(([plan, count]) => ({ plan, count })));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  const maxCityCount = Math.max(...propertiesByCity.map((c) => c.count), 1);
  const maxRoleCount = Math.max(...usersByRole.map((r) => r.count), 1);

  const kpiCards = [
    { label: "Tenant Organisations", value: String(stats.totalTenants), icon: <Building2 className="h-4 w-4" /> },
    { label: "Total Managed Units", value: String(stats.totalUnits), sub: `${stats.totalProperties} properties`, icon: <DoorOpen className="h-4 w-4" /> },
    { label: "Platform Occupancy", value: stats.totalUnits ? `${stats.occupancyRate}%` : "—", icon: <BarChart3 className="h-4 w-4" /> },
    { label: "Subscription MRR", value: `QAR ${stats.subscriptionMRR.toLocaleString()}`, icon: <Wallet className="h-4 w-4" /> },
    { label: "Active Leases", value: String(stats.activeLeases), sub: `of ${stats.totalLeases} total`, icon: <FileSignature className="h-4 w-4" /> },
    { label: "Platform Users", value: String(stats.totalUsers), icon: <Activity className="h-4 w-4" /> },
  ];

  const maxPaid = Math.max(...paidByMonth.map((p) => p.amount), 1);

  return (
    <div className="space-y-8 pb-12">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-8 text-white border border-indigo-500/20 shadow-xl">
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full bg-primary/20 border border-primary/30 px-3 py-1 text-xs font-semibold text-primary-foreground backdrop-blur-md">
              <BarChart3 className="h-3.5 w-3.5 text-amber-300" />
              <span>Real-Time Business Intelligence</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Platform Analytics & Insights</h1>
            <p className="text-sm text-slate-300 max-w-2xl">
              Cross-tenant occupancy rates, Qatar regional distribution, recurring subscription revenue, and user role allocation.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={loadAnalytics}
              disabled={loading}
              className="bg-white/10 hover:bg-white/20 text-white border-white/20 text-xs h-9 gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh Metrics
            </Button>
          </div>
        </div>

        <div className="absolute -right-10 -bottom-10 h-64 w-64 rounded-full bg-indigo-500/10 blur-3xl pointer-events-none" />
        <div className="absolute -left-10 -top-10 h-64 w-64 rounded-full bg-primary/10 blur-3xl pointer-events-none" />
      </div>

      {/* KPI Metric Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        {kpiCards.map((card) => (
          <Card key={card.label} className="border border-border/80 shadow-sm bg-card hover:shadow-md transition-all">
            <CardContent className="p-5">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs font-semibold text-muted-foreground uppercase">{card.label}</p>
                <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                  {card.icon}
                </div>
              </div>
              <p className="text-2xl font-extrabold text-foreground">{loading ? "—" : card.value}</p>
              {card.sub && <p className="text-xs text-muted-foreground mt-1.5">{card.sub}</p>}
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Monthly Revenue Trend */}
        <Card className="border border-border/80 shadow-sm bg-card">
          <CardHeader className="pb-2 border-b border-border/40">
            <CardTitle className="text-base font-bold">Subscription Invoices Paid</CardTitle>
            <CardDescription className="text-xs">By month of issue, in Qatari Riyals (QAR)</CardDescription>
          </CardHeader>
          <CardContent className="pt-6">
            <div className="flex items-end gap-3 h-48">
              {paidByMonth.map((item) => (
                <div key={item.month} className="flex-1 flex flex-col items-center gap-2">
                  <span className="text-[11px] font-bold text-foreground">{item.amount.toLocaleString()}</span>
                  <div className="w-full max-w-16 rounded-t-lg bg-muted/40 relative overflow-hidden" style={{ height: "130px" }}>
                    <div
                      className="absolute bottom-0 w-full rounded-t-lg bg-gradient-to-t from-primary to-indigo-600 transition-all duration-500 shadow-sm"
                      style={{ height: `${Math.round((item.amount / maxPaid) * 100)}%` }}
                    />
                  </div>
                  <span className="text-xs font-medium text-muted-foreground">{item.label}</span>
                </div>
              ))}
              {paidByMonth.length === 0 && (
                <p className="self-center w-full text-center text-sm text-muted-foreground">
                  {loading ? "Loading invoices…" : "No paid subscription invoices yet."}
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Properties by City */}
        <Card className="border border-border/80 shadow-sm bg-card">
          <CardHeader className="pb-2 border-b border-border/40">
            <CardTitle className="text-base font-bold">Properties by Qatar Location</CardTitle>
            <CardDescription className="text-xs">Geographic portfolio distribution across municipalities</CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {propertiesByCity.map((item) => (
              <div key={item.city} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="text-foreground flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5 text-primary" /> {item.city}
                  </span>
                  <span className="font-bold text-foreground">{item.count} properties</span>
                </div>
                <MiniBar value={item.count} max={maxCityCount} />
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Users by Platform Role */}
        <Card className="border border-border/80 shadow-sm bg-card">
          <CardHeader className="pb-2 border-b border-border/40">
            <CardTitle className="text-base font-bold">Platform Users by Role</CardTitle>
            <CardDescription className="text-xs">User identity allocation across {stats.totalUsers} accounts</CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-3.5">
            {usersByRole.slice(0, 6).map((item) => (
              <div key={item.role} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="font-semibold text-foreground">{item.role}</span>
                  <span className="text-muted-foreground font-mono">{item.count} users</span>
                </div>
                <MiniBar value={item.count} max={maxRoleCount} />
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Subscription Plan Distribution */}
        <Card className="border border-border/80 shadow-sm bg-card">
          <CardHeader className="pb-2 border-b border-border/40">
            <CardTitle className="text-base font-bold">Active Subscriptions by Tier</CardTitle>
            <CardDescription className="text-xs">Client breakdown by subscription package</CardDescription>
          </CardHeader>
          <CardContent className="pt-5 space-y-4">
            {tenantsByPlan.map((item) => (
              <div key={item.plan} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <CreditCard className="h-3.5 w-3.5 text-indigo-500" /> {item.plan} Plan
                  </span>
                  <Badge className="bg-primary/15 text-primary text-[10px] font-bold">
                    {item.count} Org{item.count > 1 ? "s" : ""}
                  </Badge>
                </div>
                <MiniBar value={item.count} max={Math.max(...tenantsByPlan.map((t) => t.count), 1)} />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
