import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, Loader2, Plus, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { showDate } from "@/lib/date-utils";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { downloadCsv } from "@/lib/download-csv";
import { BANK_GL_ACCOUNTS, COMMON_GL_ACCOUNTS, useGlAccountOptions } from "@/lib/finance/gl-account-options";
import { parseVehicle, vehicleCategory, VEHICLE_CATEGORIES } from "@/lib/finance/vehicle-expenses";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

interface ExpenseLine {
  id: string; date: string; vehicle_id: string; account_code: string; account_name: string;
  reference: string; voucher_type: string; vendor: string; description: string; amount: number;
}

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const DEFAULT_EXPENSE = "51102010"; // Vehicle Maintenance Cost
const today = () => new Date().toISOString().slice(0, 10);
const blankForm = () => ({ vehicleId: "", date: today(), account: DEFAULT_EXPENSE, paidFrom: "12100002", vendor: "", description: "", amount: "" });

/** Posted expenses charged to each company vehicle's cost center (payable invoices, journals, petty cash, payments). */
export function VehicleExpenseReportSubModule() {
  useGlAccountOptions();
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [vehicleId, setVehicleId] = useState("ALL");
  const [category, setCategory] = useState("ALL");
  const [search, setSearch] = useState("");
  const [centers, setCenters] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [lines, setLines] = useState<ExpenseLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(blankForm);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiRequest<{ vehicles: typeof centers; data: ExpenseLine[] }>(`/api/accounting/vehicle-expenses?${qs}`);
      setCenters(res?.vehicles || []);
      setLines(res?.data || []);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Could not load vehicle expenses");
    } finally {
      setLoading(false);
    }
  }, [from, to]);
  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [load]);

  const vehicles = useMemo(() => centers.map(parseVehicle), [centers]);
  const vehicleOf = useMemo(() => new Map(vehicles.map((v) => [v.id, v])), [vehicles]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lines
      .map((l) => ({ ...l, vehicle: vehicleOf.get(l.vehicle_id), category: vehicleCategory(l.description, l.account_name) }))
      .filter((l) => (vehicleId === "ALL" || l.vehicle_id === vehicleId) && (category === "ALL" || l.category === category)
        && (!q || [l.vehicle?.name, l.reference, l.vendor, l.description, l.account_name].some((x) => String(x || "").toLowerCase().includes(q))));
  }, [lines, vehicleOf, vehicleId, category, search]);

  const summary = useMemo(() => vehicles.filter((v) => vehicleId === "ALL" || v.id === vehicleId).map((v) => {
    const own = rows.filter((r) => r.vehicle_id === v.id);
    const by = VEHICLE_CATEGORIES.map((c) => own.filter((r) => r.category === c).reduce((s, r) => s + r.amount, 0));
    return { ...v, count: own.length, by, total: by.reduce((s, n) => s + n, 0) };
  }), [vehicles, rows, vehicleId]);
  const grandTotal = rows.reduce((s, r) => s + r.amount, 0);

  function exportCsv() {
    downloadCsv(`vehicle-expenses-${from}-to-${to}.csv`, [
      ["Company Vehicle-Wise Expense Report", `${showDate(from)} to ${showDate(to)}`], [],
      ["Vehicle No", "Vehicle", "Model", "Brand", "Entries", ...VEHICLE_CATEGORIES, "Total (QAR)"],
      ...summary.map((v) => [v.vehicleNo, v.vehicleName, v.model, v.brandName, v.count, ...v.by.map((n) => n.toFixed(2)), v.total.toFixed(2)]),
      ["Total", "", "", "", rows.length, ...VEHICLE_CATEGORIES.map((_, i) => summary.reduce((s, v) => s + v.by[i], 0).toFixed(2)), grandTotal.toFixed(2)], [],
      ["Date", "Reference", "Vehicle", "Category", "GL Account", "Vendor", "Description", "Amount (QAR)"],
      ...rows.map((r) => [showDate(r.date), r.reference, r.vehicle?.name, r.category, `${r.account_code} - ${r.account_name}`, r.vendor, r.description, r.amount.toFixed(2)]),
    ]);
  }

  const expenseAccounts = COMMON_GL_ACCOUNTS.filter((a) => a.code.startsWith("5"));
  const paidFromAccounts = [...COMMON_GL_ACCOUNTS.filter((a) => a.code.startsWith("12100")), ...BANK_GL_ACCOUNTS];

  async function allocate() {
    const amount = Number(form.amount) || 0;
    if (!form.vehicleId) { toast.error("Choose the vehicle."); return; }
    if (amount <= 0) { toast.error("Enter an amount above zero."); return; }
    if (!form.account || !form.paidFrom) { toast.error("Choose the expense account and what it was paid from."); return; }
    const vehicle = vehicleOf.get(form.vehicleId);
    const text = [form.description.trim() || `Expense for vehicle ${vehicle?.vehicleNo}`, form.vendor.trim() && `Paid to: ${form.vendor.trim()}`].filter(Boolean).join(" | ");
    setSaving(true);
    try {
      await apiRequest("/api/accounting/post-voucher", {
        method: "POST",
        body: JSON.stringify({
          voucher_date: form.date, voucher_type: "Payment", description: text,
          lines: [
            { account_code: form.account, debit: amount, credit: 0, description: text, cost_center_id: form.vehicleId },
            { account_code: form.paidFrom, debit: 0, credit: amount, description: text },
          ],
        }),
      });
      toast.success(`QAR ${fmt(amount)} charged to vehicle ${vehicle?.vehicleNo}`);
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      setOpen(false);
      setForm(blankForm());
    } catch (e: any) {
      toast.error(e?.message || "The expense was not posted");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Company Vehicle-Wise Expense Report</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Posted expenses charged to each vehicle's cost center on payable invoices, journals, petty cash and payments.</p>
          {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="gap-1.5 text-xs">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={!vehicles.length} className="gap-1.5 text-xs"><Download className="h-3.5 w-3.5" /> Export CSV</Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5 text-xs"><Printer className="h-3.5 w-3.5" /> Print</Button>
          <Button size="sm" onClick={() => setOpen(true)} className="gap-1.5 text-xs"><Plus className="h-3.5 w-3.5" /> Add Vehicle Expense</Button>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-4 rounded-xl border bg-muted/20">
        <div>
          <Label className="text-[11px]">Vehicle</Label>
          <Select value={vehicleId} onValueChange={setVehicleId}>
            <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All vehicles ({vehicles.length})</SelectItem>
              {vehicles.map((v) => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div>
          <Label className="text-[11px]">Category</Label>
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All categories</SelectItem>
              {VEHICLE_CATEGORIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div><Label className="text-[11px]">From</Label><Input type="date" className="h-8 text-xs bg-background" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div><Label className="text-[11px]">To</Label><Input type="date" className="h-8 text-xs bg-background" value={to} onChange={(e) => setTo(e.target.value)} /></div>
        <div className="max-md:col-span-2"><Label className="text-[11px]">Search</Label><Input className="h-8 text-xs bg-background" placeholder="Vehicle, voucher, vendor..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      </div>

      <Card className="p-4 flex flex-wrap gap-8">
        <div><p className="text-[11px] text-muted-foreground">Total vehicle expenses</p><p className="text-2xl font-bold">QAR {fmt(grandTotal)}</p></div>
        <div><p className="text-[11px] text-muted-foreground">Entries</p><p className="text-2xl font-bold">{rows.length}</p></div>
        <div><p className="text-[11px] text-muted-foreground">Period</p><p className="text-sm font-semibold mt-2">{showDate(from)} to {showDate(to)}</p></div>
      </Card>

      <div className="border rounded-lg overflow-x-auto bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Vehicle No</TableHead><TableHead className="font-bold">Vehicle</TableHead>
              <TableHead className="text-right font-bold">Entries</TableHead>
              {VEHICLE_CATEGORIES.map((c) => <TableHead key={c} className="text-right font-bold">{c}</TableHead>)}
              <TableHead className="text-right font-bold">Total (QAR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {summary.map((v) => (
              <TableRow key={v.id}>
                <TableCell className="font-mono font-bold">{v.vehicleNo}</TableCell>
                <TableCell>{v.vehicleName} ({v.brandName}{v.model !== "—" ? ` ${v.model}` : ""})</TableCell>
                <TableCell className="text-right font-mono">{v.count || "—"}</TableCell>
                {v.by.map((n, i) => <TableCell key={i} className="text-right font-mono">{n ? fmt(n) : "—"}</TableCell>)}
                <TableCell className="text-right font-mono font-bold">{v.total ? fmt(v.total) : "—"}</TableCell>
              </TableRow>
            ))}
            {!summary.length && <TableRow><TableCell colSpan={8} className="py-6 text-center text-muted-foreground">{loading ? "Loading…" : "No company vehicles are set up as cost centers."}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <div className="border rounded-lg overflow-x-auto bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              {["Date", "Reference", "Vehicle", "Category", "GL Account", "Vendor", "Description"].map((h) => <TableHead key={h} className="font-bold">{h}</TableHead>)}
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono whitespace-nowrap">{showDate(r.date)}</TableCell>
                <TableCell className="font-mono font-bold text-primary whitespace-nowrap">{r.reference}</TableCell>
                <TableCell>{r.vehicle?.name}</TableCell>
                <TableCell><Badge variant="outline" className="text-[10px]">{r.category}</Badge></TableCell>
                <TableCell>{r.account_code} - {r.account_name}</TableCell>
                <TableCell>{r.vendor || "—"}</TableCell>
                <TableCell className="max-w-xs">{r.description}</TableCell>
                <TableCell className="text-right font-mono font-bold">{fmt(r.amount)}</TableCell>
              </TableRow>
            ))}
            {!rows.length && <TableRow><TableCell colSpan={8} className="py-6 text-center text-muted-foreground">{loading ? "Loading…" : "No vehicle expenses in this period."}</TableCell></TableRow>}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader><DialogTitle className="text-base">Add Vehicle Expense</DialogTitle></DialogHeader>
          <div className="space-y-3 text-xs">
            <div>
              <Label>Vehicle *</Label>
              <SearchableSelect value={form.vehicleId} onValueChange={(v) => setForm({ ...form, vehicleId: v })} options={vehicles.map((v) => ({ label: v.name, value: v.id }))} placeholder="Select vehicle..." emptyText="No matching vehicle" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Date *</Label><Input type="date" className="h-8 text-xs" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
              <div><Label>Amount (QAR) *</Label><Input type="number" min={0} step="0.01" className="h-8 text-xs" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></div>
            </div>
            <div>
              <Label>Expense account *</Label>
              <SearchableSelect value={form.account} onValueChange={(v) => setForm({ ...form, account: v })} options={expenseAccounts.map((a) => ({ label: a.name, value: a.code }))} placeholder="Select expense account..." emptyText="No matching account" />
            </div>
            <div>
              <Label>Paid from *</Label>
              <SearchableSelect value={form.paidFrom} onValueChange={(v) => setForm({ ...form, paidFrom: v })} options={paidFromAccounts.map((a) => ({ label: a.name, value: a.code }))} placeholder="Cash, petty cash or bank..." emptyText="No matching account" />
            </div>
            <div><Label>Vendor / workshop / station</Label><Input className="h-8 text-xs" value={form.vendor} onChange={(e) => setForm({ ...form, vendor: e.target.value })} /></div>
            <div><Label>Description</Label><Input className="h-8 text-xs" placeholder="e.g. Petrol, oil change, tyres" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={() => void runSave(allocate)}>{saving ? "Posting…" : "Post Expense"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
