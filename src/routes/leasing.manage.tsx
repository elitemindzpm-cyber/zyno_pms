import { showDate, getTodayIST } from "@/lib/date-utils";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { useAppData } from "@/lib/app-data-context";
import { isBeforeActivation, leaseState, toLeaseFacts } from "@/lib/lease-state";
import { formatQAR } from "@/lib/portal-api";

export const Route = createFileRoute("/leasing/manage")({
  component: HostLeases,
});

const STATE_STYLES: Record<string, string> = {
  ACTIVE: "bg-green-100 text-green-700",
  EXPIRING: "bg-amber-100 text-amber-700",
  EXPIRED: "bg-red-100 text-red-700",
};

function HostLeases() {
  const { leases, pdcs, syncing } = useAppData();

  const rows = useMemo(() => {
    const facts = leases.map(toLeaseFacts);
    return leases
      .map((lease, i) => ({
        lease,
        state: isBeforeActivation(lease.status) ? "DRAFT" : leaseState(facts[i], facts),
      }))
      .sort((a, b) => String(b.lease.startDate).localeCompare(String(a.lease.startDate)));
  }, [leases]);

  // Leases that still hold their unit: closed and renewed ones have handed it on.
  const running = rows.filter((r) => r.state === "ACTIVE" || r.state === "EXPIRING" || r.state === "EXPIRED");
  const annualRentRoll = running.reduce((sum, r) => sum + (r.lease.monthlyRent || 0) * 12, 0);

  const today = getTodayIST();
  const upcoming = useMemo(
    () =>
      pdcs
        .filter((p) => ["received", "in_hand"].includes(p.status) && !p.isGuaranteeCheque && String(p.date).slice(0, 10) >= today)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .slice(0, 10),
    [pdcs, today],
  );

  const tiles = [
    { label: "Active", value: rows.filter((r) => r.state === "ACTIVE").length },
    { label: "Expiring < 90D", value: rows.filter((r) => r.state === "EXPIRING").length, tone: "text-amber-600" },
    { label: "Expired, not closed", value: rows.filter((r) => r.state === "EXPIRED").length, tone: "text-red-600" },
    { label: "Annual Rent Roll", value: formatQAR(Math.round(annualRentRoll)) },
  ];

  const loading = syncing && leases.length === 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
        {tiles.map((tile) => (
          <Card key={tile.label} className="border-border">
            <CardHeader className="pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{tile.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className={`text-2xl font-bold ${tile.tone ?? ""}`}>{loading ? "…" : tile.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-border">
        <div className="flex items-center justify-between p-6 pb-4">
          <CardTitle className="text-lg">Leases</CardTitle>
          <Button asChild className="bg-primary hover:bg-primary/90">
            <Link to="/leasing/create" search={{ tab: "reservations" }}>New lease</Link>
          </Button>
        </div>
        <CardContent className="p-0">
          <div className="max-h-[32rem] overflow-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead className="border-y border-border bg-muted/10">
                <tr>
                  {["Ref", "Tenant", "Unit", "Start", "End", "Monthly Rent", "Status"].map((heading) => (
                    <th key={heading} className="px-6 py-3 text-left font-medium text-muted-foreground uppercase text-xs tracking-wider">{heading}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rows.map(({ lease, state }) => (
                  <tr key={lease.id} className="hover:bg-muted/10 transition-colors">
                    <td className="px-6 py-4 font-mono text-xs">{lease.id}</td>
                    <td className="px-6 py-4 font-medium">{lease.tenantName}</td>
                    <td className="px-6 py-4 text-muted-foreground">{lease.unit}</td>
                    <td className="px-6 py-4 text-muted-foreground">{showDate(lease.startDate)}</td>
                    <td className="px-6 py-4 text-muted-foreground">{showDate(lease.endDate)}</td>
                    <td className="px-6 py-4 font-medium">{formatQAR(lease.monthlyRent)}</td>
                    <td className="px-6 py-4">
                      <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${STATE_STYLES[state] ?? "bg-slate-100 text-slate-700"}`}>
                        {state}
                      </span>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-6 py-10 text-center text-muted-foreground">
                      {loading ? "Loading leases…" : "No leases to show."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card className="border-border">
        <CardHeader>
          <CardTitle>Post-dated cheques (PDC)</CardTitle>
          <CardDescription>The next 10 cheques in hand, by cheque date</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-4">
            {upcoming.map((pdc) => (
              <div key={pdc.id} className="flex items-center justify-between gap-3 border-b border-border last:border-0 pb-4 last:pb-0">
                <div>
                  <div className="font-medium">{pdc.tenantName || "Tenant not recorded"}</div>
                  <div className="text-xs text-muted-foreground">
                    {[pdc.bank, pdc.chequeNo && `cheque ${pdc.chequeNo}`, showDate(pdc.date)].filter(Boolean).join(" · ")}
                  </div>
                </div>
                <div className="font-medium whitespace-nowrap">{formatQAR(pdc.amount)}</div>
              </div>
            ))}
            {upcoming.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                {syncing && pdcs.length === 0 ? "Loading cheques…" : "No upcoming cheques in hand."}
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
