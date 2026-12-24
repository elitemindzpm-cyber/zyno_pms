import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock, LockOpen, Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { request } from "@/lib/api-client";
import { db } from "@/lib/db";
import { setPostingPeriodsCache } from "@/lib/finance/posting-periods-cache";

const DEPARTMENTS = [
  { key: "LEASING", label: "Leasing", covers: "Leases and reservations" },
  { key: "PROCUREMENT", label: "Procurement", covers: "PR, PO, shipments, GRN, vendor invoices, material issues" },
  { key: "FINANCE", label: "Finance", covers: "Every voucher and ledger posting" },
  { key: "HR", label: "HR", covers: "Attendance, leave, claims, overtime, fines, loans, payroll" },
] as const;
type Department = (typeof DEPARTMENTS)[number]["key"];
type Period = { id: string | number; period_name: string; year: number | string; month: number; status: string };
type LockRow = { module: Department; year: number; month: number; status: string; closed_by?: string | null; reopen_requested_by?: string | null; reopen_reason?: string | null };
type State = { locks: LockRow[]; finance: Period[]; heads: Partial<Record<Department, string>>; can_close: Department[]; can_reopen: Department[]; can_set_heads: boolean };

const monthName = (m: number) => new Date(2026, m - 1, 1).toLocaleString("en-GB", { month: "long" });
const labelOf = (d: Department) => DEPARTMENTS.find((x) => x.key === d)!.label;

export function PostingPeriodSubModule() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const [year, setYear] = useState(new Date().getFullYear());
  const [busy, setBusy] = useState("");
  const [adding, setAdding] = useState(false);
  const [newPeriod, setNewPeriod] = useState({ year: String(new Date().getFullYear()), month: String(new Date().getMonth() + 1) });
  const [asking, setAsking] = useState<{ module: Department; month: number } | null>(null);
  const [reason, setReason] = useState("");
  const [heads, setHeads] = useState<Partial<Record<Department, string>>>({});

  const load = useCallback(async () => {
    try {
      const { data } = await request<{ data: State }>("/api/period-locks");
      setState(data);
      setHeads(data.heads || {});
      setPostingPeriodsCache(data.finance as any);
      setError("");
    } catch (e: any) {
      setError(e?.message || "The posting periods could not be loaded.");
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const years = useMemo(() => Array.from(new Set([year, ...(state?.finance || []).map((p) => Number(p.year))])).sort((a, b) => b - a), [state, year]);
  const months = (state?.finance || []).filter((p) => Number(p.year) === year).sort((a, b) => Number(b.month) - Number(a.month));

  async function send(path: string, body: Record<string, unknown>, done: string, method = "POST") {
    setBusy(JSON.stringify(body));
    try {
      await request(`/api/period-locks/${path}`, { method, body: JSON.stringify(body) });
      toast.success(done);
      await load();
      return true;
    } catch (e: any) {
      toast.error(e?.message || "The change was not saved.");
      return false;
    } finally {
      setBusy("");
    }
  }

  async function addPeriod() {
    const y = Number(newPeriod.year), m = Number(newPeriod.month);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) { toast.error("Enter a valid year."); return; }
    const period_name = `${y}-${String(m).padStart(2, "0")}`;
    if ((state?.finance || []).some((p) => p.period_name === period_name)) { toast.error(`Period ${period_name} already exists.`); return; }
    const { error: saveError } = await db.from("fin_posting_periods").insert({ period_name, year: String(y), month: m, status: "Open" });
    if (saveError) { toast.error(saveError.message || "The period was not saved."); return; }
    toast.success(`Period ${period_name} added.`);
    setAdding(false);
    setYear(y);
    await load();
  }

  const cell = (module: Department, period: Period) => {
    const month = Number(period.month);
    const lock = state!.locks.find((l) => l.module === module && l.year === year && l.month === month);
    const closed = module === "FINANCE" ? period.status === "Closed" : lock?.status === "Closed";
    const body = { module, year, month };
    const name = `${labelOf(module)} ${monthName(month)} ${year}`;
    const requested = closed && lock?.reopen_requested_by;
    return (
      <TableCell key={module} className="align-top">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant={closed ? "destructive" : "outline"} className="text-[10px] gap-1">
            {closed ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}{closed ? "Closed" : "Open"}
          </Badge>
          {!closed && state!.can_close.includes(module) && (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!busy} aria-label={`Close ${name}`}
              onClick={() => void send("close", body, `${name} is closed.`)}>Close</Button>
          )}
          {closed && state!.can_reopen.includes(module) && (
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={!!busy} aria-label={`Reopen ${name}`}
              onClick={() => { if (window.confirm(`Reopen ${name}? Backdated entries will be possible again.`)) void send("reopen", body, `${name} is open again.`); }}>
              {requested ? "Approve reopen" : "Reopen"}
            </Button>
          )}
          {closed && !state!.can_reopen.includes(module) && !requested && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={!!busy} aria-label={`Ask to reopen ${name}`}
              onClick={() => { setReason(""); setAsking({ module, month }); }}>Ask to reopen</Button>
          )}
        </div>
        {requested && <p className="mt-1 text-[10px] text-amber-700">Reopen asked by {lock!.reopen_requested_by}: {lock!.reopen_reason}</p>}
        {closed && !requested && lock?.closed_by && <p className="mt-1 text-[10px] text-muted-foreground">by {lock.closed_by}</p>}
      </TableCell>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3 bg-card p-4 rounded-lg border shadow-sm">
        <div>
          <h3 className="text-base font-bold tracking-tight">Posting Periods by Department</h3>
          <p className="text-xs text-muted-foreground">
            Each department closes its own month. After that, no backdated entry can be made in it. Only a super admin or the department head can reopen it.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={String(year)} onValueChange={(v) => setYear(Number(v))}>
            <SelectTrigger className="h-9 w-28" aria-label="Year"><SelectValue /></SelectTrigger>
            <SelectContent>{years.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
          </Select>
          <Button size="sm" onClick={() => setAdding(true)} className="gap-2"><Plus className="h-4 w-4" /> Add Posting Period</Button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs flex items-center justify-between">
          <span>{error}</span><Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void load()}>Try again</Button>
        </div>
      )}

      {state && (
        <div className="border rounded-lg overflow-x-auto bg-card shadow-sm">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 text-xs">
                <TableHead className="font-bold">Month</TableHead>
                {DEPARTMENTS.map((d) => (
                  <TableHead key={d.key} className="min-w-32 py-2">
                    <span className="font-bold block text-foreground">{d.label}</span>
                    <span className="font-normal text-[10px]">{d.covers}</span>
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {months.map((p) => (
                <TableRow key={p.id} className="text-xs">
                  <TableCell className="font-semibold whitespace-nowrap">{monthName(Number(p.month))} <span className="font-mono text-muted-foreground">{p.period_name}</span></TableCell>
                  {DEPARTMENTS.map((d) => cell(d.key, p))}
                </TableRow>
              ))}
              {!months.length && <TableRow><TableCell colSpan={5} className="text-center py-8 text-xs text-muted-foreground">No posting periods for {year}. Add one to allow entries.</TableCell></TableRow>}
            </TableBody>
          </Table>
        </div>
      )}

      {state?.can_set_heads && (
        <div className="border rounded-lg bg-card p-4 shadow-sm space-y-3">
          <div>
            <h4 className="text-sm font-bold">Department heads</h4>
            <p className="text-xs text-muted-foreground">The sign-in email of the person who may close and reopen each department's months. Leave blank for super admins only.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {DEPARTMENTS.map((d) => (
              <div key={d.key}>
                <Label htmlFor={`head-${d.key}`} className="text-xs">{d.label}</Label>
                <div className="flex gap-1 mt-1">
                  <Input id={`head-${d.key}`} type="email" className="h-8 text-xs" value={heads[d.key] || ""} onChange={(e) => setHeads({ ...heads, [d.key]: e.target.value })} />
                  <Button size="sm" variant="outline" className="h-8 text-xs" disabled={!!busy || (heads[d.key] || "") === (state.heads[d.key] || "")}
                    onClick={() => void send("heads", { module: d.key, head_email: heads[d.key] || "" }, `${d.label} department head saved.`, "PUT")}>Save</Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Add Posting Period</DialogTitle>
            <DialogDescription className="text-xs">A new month starts open for every department.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div><Label htmlFor="period-year">Year</Label><Input id="period-year" type="number" value={newPeriod.year} onChange={(e) => setNewPeriod({ ...newPeriod, year: e.target.value })} /></div>
            <div>
              <Label>Month</Label>
              <Select value={newPeriod.month} onValueChange={(v) => setNewPeriod({ ...newPeriod, month: v })}>
                <SelectTrigger aria-label="Month"><SelectValue /></SelectTrigger>
                <SelectContent>{Array.from({ length: 12 }, (_, i) => <SelectItem key={i} value={String(i + 1)}>{monthName(i + 1)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdding(false)}>Cancel</Button>
            <Button onClick={() => void addPeriod()}>Add Period</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!asking} onOpenChange={(o) => !o && setAsking(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Ask to reopen {asking ? `${labelOf(asking.module)} ${monthName(asking.month)} ${year}` : ""}</DialogTitle>
            <DialogDescription className="text-xs">A super admin or the department head sees this request on this screen and approves it.</DialogDescription>
          </DialogHeader>
          <Label htmlFor="reopen-reason" className="text-xs">Reason</Label>
          <Textarea id="reopen-reason" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setAsking(null)}>Cancel</Button>
            <Button disabled={!reason.trim() || !!busy}
              onClick={async () => { if (asking && await send("request-reopen", { ...asking, year, reason }, "Reopen request sent.")) setAsking(null); }}>Send Request</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
