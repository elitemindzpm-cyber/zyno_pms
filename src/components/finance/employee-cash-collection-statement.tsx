// Employee Cash Collection Statement: every cash receipt tagged with the employee who collected it (for example cash
// taken in place of a PDC), the cash account it was posted to, and the tenant's unit. Grouped per employee with totals.
import { useEffect, useMemo, useState } from "react";
import { Download, RefreshCw, Wallet } from "lucide-react";
import { toast } from "sonner";
import { request as apiRequest } from "@/lib/api-client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

type Row = {
  voucher_number: string;
  d: string;
  reference_no: string | null;
  description: string | null;
  employee_id: string;
  employee_name: string | null;
  account_code: string;
  account_name: string | null;
  amount: number;
  unit: string | null;
  property: string | null;
};

const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (ymd: string) => (ymd ? ymd.split("-").reverse().join("-") : "");

export function EmployeeCashCollectionStatement() {
  const yearStart = `${new Date().getFullYear()}-01-01`;
  const today = new Date().toISOString().slice(0, 10);
  const [from, setFrom] = useState(yearStart);
  const [to, setTo] = useState(today);
  const [employeeId, setEmployeeId] = useState("ALL");
  const [employees, setEmployees] = useState<{ id: string; name: string; code?: string | null }[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest("/api/accounting/collectors")
      .then((r: any) => setEmployees(Array.isArray(r?.data) ? r.data : []))
      .catch(() => setEmployees([]));
  }, []);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ from, to, ...(employeeId !== "ALL" ? { employee_id: employeeId } : {}) });
      const r: any = await apiRequest(`/api/accounting/employee-cash-collections?${qs.toString()}`);
      setRows(Array.isArray(r?.data) ? r.data : []);
    } catch (e: any) {
      toast.error(e?.message || "Could not load cash collections.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, [from, to, employeeId]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => {
    const m = new Map<string, { name: string; rows: Row[]; total: number }>();
    for (const r of rows) {
      const g = m.get(r.employee_id) || { name: r.employee_name || "Employee", rows: [], total: 0 };
      g.rows.push(r);
      g.total += r.amount;
      m.set(r.employee_id, g);
    }
    return Array.from(m.values());
  }, [rows]);
  const grandTotal = rows.reduce((s, r) => s + r.amount, 0);

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Employee", "Date", "Voucher #", "Reference", "Property", "Unit", "Cash Account", "Narration", "Amount (QAR)"].map(esc).join(","),
      ...rows.map((r) => [r.employee_name, dmy(r.d), r.voucher_number, r.reference_no, r.property, r.unit, `${r.account_code} ${r.account_name || ""}`, r.description, r.amount.toFixed(2)].map(esc).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `employee-cash-collections_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="p-4 flex flex-wrap items-end gap-3">
          <div className="space-y-1 min-w-[260px]">
            <Label className="text-[11px] font-semibold">Employee</Label>
            <SearchableSelect
              value={employeeId}
              onValueChange={setEmployeeId}
              options={[
                { label: "All employees", value: "ALL" },
                ...employees.map((e) => ({ label: e.code ? `${e.name} (${e.code})` : e.name, value: e.id })),
              ]}
              placeholder="All employees"
              emptyText="No matching employee"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">From</Label>
            <Input type="date" className="h-8 text-xs w-36" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold">To</Label>
            <Input type="date" className="h-8 text-xs w-36" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <Button size="sm" variant="outline" className="h-8 gap-1" onClick={exportCsv} disabled={rows.length === 0}>
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <div className="ml-auto text-right">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-bold">Total Cash Collected</p>
            <p className="text-lg font-bold font-mono text-primary">QAR {fmt(grandTotal)}</p>
          </div>
        </CardContent>
      </Card>

      {groups.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            <Wallet className="h-6 w-6 mx-auto mb-2 opacity-50" />
            {loading ? "Loading..." : "No cash collections recorded against an employee for this period."}
          </CardContent>
        </Card>
      ) : groups.map((g) => (
        <Card key={g.name}>
          <CardContent className="p-0">
            <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30">
              <span className="font-semibold text-sm">{g.name}</span>
              <div className="flex items-center gap-2">
                <Badge variant="outline">{g.rows.length} receipt{g.rows.length === 1 ? "" : "s"}</Badge>
                <span className="font-mono font-bold text-sm">QAR {fmt(g.total)}</span>
              </div>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Voucher #</TableHead>
                  <TableHead>Property &amp; Unit</TableHead>
                  <TableHead>Cash Account</TableHead>
                  <TableHead>Narration</TableHead>
                  <TableHead className="text-right">Amount (QAR)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {g.rows.map((r) => (
                  <TableRow key={`${r.voucher_number}-${r.account_code}`}>
                    <TableCell className="font-mono text-xs">{dmy(r.d)}</TableCell>
                    <TableCell className="font-mono text-xs">{r.voucher_number}</TableCell>
                    <TableCell className="text-xs">{[r.property, r.unit].filter(Boolean).join(" • ") || "—"}</TableCell>
                    <TableCell className="text-xs">{r.account_code} {r.account_name}</TableCell>
                    <TableCell className="text-xs text-muted-foreground">{r.description}</TableCell>
                    <TableCell className="text-right font-mono text-xs font-semibold">{fmt(r.amount)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}
