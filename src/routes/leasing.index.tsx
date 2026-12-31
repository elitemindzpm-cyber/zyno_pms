import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo } from "react";
import { useAppData } from "@/lib/app-data-context";
import { isBeforeActivation, leaseState, toLeaseFacts } from "@/lib/lease-state";
import { formatQAR } from "@/lib/portal-api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Building, FileSignature, Clock } from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Button } from "@/components/ui/button";
import { checkExpiringReservationsAndNotify } from "@/lib/notificationService";

export const Route = createFileRoute("/leasing/")
({
  component: LeasingDashboard,
});

function LeasingDashboard() {
  const { leases, units, syncing } = useAppData();
  const loading = syncing && leases.length === 0;

  useEffect(() => {
    const intervalId = setInterval(() => {
      checkExpiringReservationsAndNotify();
    }, 5 * 60 * 1000);

    return () => clearInterval(intervalId);
  }, []);

  const states = useMemo(() => {
    const facts = leases.map(toLeaseFacts);
    return leases.map((lease, i) => (isBeforeActivation(lease.status) ? "DRAFT" : leaseState(facts[i], facts)));
  }, [leases]);

  const expiringLeases = states.filter((state) => state === "EXPIRING").length;
  const activeLeases = states.filter((state) => state === "ACTIVE").length + expiringLeases;
  const pendingLeases = states.filter((state) => state === "DRAFT").length;
  const occupiedUnits = units.filter((u) => u.status === "Occupied").length;
  const occupancy = units.length ? `${Math.round((occupiedUnits / units.length) * 100)}%` : "—";

  // Leases starting in each of the last six months. A renewal follows an earlier lease of the same tenant on the same unit.
  const chartData = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => {
      const date = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
      return {
        key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
        name: date.toLocaleString("en-US", { month: "short" }),
        newLeases: 0,
        renewals: 0,
      };
    });
    const holder = (l: (typeof leases)[number]) => `${l.property}|${l.unit}|${l.tenantName}`.toLowerCase();
    const firstStart = new Map<string, string>();
    leases.forEach((l) => {
      const key = holder(l);
      const known = firstStart.get(key);
      if (!known || l.startDate < known) firstStart.set(key, l.startDate);
    });
    leases.forEach((l) => {
      const month = months.find((m) => m.key === String(l.startDate).slice(0, 7));
      if (!month || isBeforeActivation(l.status)) return;
      if (l.previousLeaseId || (firstStart.get(holder(l)) ?? l.startDate) < l.startDate) month.renewals += 1;
      else month.newLeases += 1;
    });
    return months;
  }, [leases]);

  const recentLeases = useMemo(
    () => [...leases].sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? ""))).slice(0, 5),
    [leases],
  );

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Leasing Overview</h1>
          <p className="text-muted-foreground mt-1">Monitor occupancy, lease executions, and renewals.</p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6 md:grid-cols-3 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
        <Card className="bg-white/50 dark:bg-slate-950/50 backdrop-blur-xl border-border/50 shadow-sm transition-all hover:shadow-md">
          <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Active Leases</CardTitle>
            <div className="h-9 w-9 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center">
              <FileSignature className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{activeLeases}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {expiringLeases} expiring within 90 days
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white/50 dark:bg-slate-950/50 backdrop-blur-xl border-border/50 shadow-sm transition-all hover:shadow-md">
          <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Approvals</CardTitle>
            <div className="h-9 w-9 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center">
              <Clock className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{pendingLeases}</div>
            <p className="text-xs text-muted-foreground mt-1">
              Awaiting signatures or deposit
            </p>
          </CardContent>
        </Card>

        <Card className="bg-white/50 dark:bg-slate-950/50 backdrop-blur-xl border-border/50 shadow-sm transition-all hover:shadow-md">
          <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Overall Occupancy</CardTitle>
            <div className="h-9 w-9 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center">
              <Building className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-3xl font-bold">{occupancy}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {occupiedUnits} of {units.length} units occupied
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle>Leasing Activity</CardTitle>
          </CardHeader>
          <CardContent className="h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip 
                  contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                  cursor={{ fill: '#f1f5f9' }}
                />
                <Bar dataKey="newLeases" name="New Leases" fill="#3b82f6" radius={[4, 4, 0, 0]} barSize={32} />
                <Bar dataKey="renewals" name="Renewals" fill="#10b981" radius={[4, 4, 0, 0]} barSize={32} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="border-border/50 shadow-sm">
          <CardHeader>
            <CardTitle>Recent Leases</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-4">
              {recentLeases.map((lease) => (
                <div key={lease.id} className="flex items-center justify-between gap-3 p-3 rounded-lg hover:bg-muted/50 transition-colors border border-transparent hover:border-border">
                  <div className="flex flex-col">
                    <span className="font-medium">{lease.id}</span>
                    <span className="text-sm text-muted-foreground">{lease.tenantName} &bull; {formatQAR(lease.monthlyRent)} a month</span>
                  </div>
                  <div className={`px-2.5 py-1 rounded-full text-xs font-medium capitalize ${
                    lease.status === 'active' ? 'bg-emerald-100 text-emerald-700' :
                    isBeforeActivation(lease.status) ? 'bg-amber-100 text-amber-700' :
                    'bg-slate-100 text-slate-700'
                  }`}>
                    {String(lease.status).replace(/_/g, " ")}
                  </div>
                </div>
              ))}
              {leases.length === 0 && (
                <div className="text-center py-8 text-muted-foreground text-sm">
                  No leases found.
                </div>
              )}
            </div>
          </CardContent>
        </Card>

      </div>

      {/* Expiry reservation check button */}
      <div className="flex justify-center mt-6">
        <Button onClick={checkExpiringReservationsAndNotify} className="bg-yellow-600 text-white px-4 py-2 rounded">
          Check Expiring Reservations
        </Button>
      </div>
    </div>
  );
}
