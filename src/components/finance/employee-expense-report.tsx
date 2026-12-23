import { showDate } from "@/lib/date-utils";
import React, { useEffect, useMemo, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { request as apiRequest } from "@/lib/api-client";
import { Download, Loader2, RefreshCw, Users } from "lucide-react";
import { toast } from "sonner";

interface EmployeeExpenseLine {
  id: string;
  date: string;
  employee_code: string;
  employee_name: string;
  account_code: string;
  account_name: string;
  reference: string;
  voucher_type: string;
  description: string;
  amount: number;
  property_name: string;
}

const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Employee-wise expense report: everything the company spent on each employee (air tickets, residence permit
 * renewals, ...), read from posted ledger lines charged to that employee's cost center.
 */
export function EmployeeExpenseReportSubModule() {
  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [employee, setEmployee] = useState("ALL");
  const [account, setAccount] = useState("ALL");
  const [search, setSearch] = useState("");
  const [lines, setLines] = useState<EmployeeExpenseLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [openCode, setOpenCode] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      const res = await apiRequest<{ data: EmployeeExpenseLine[]; truncated?: boolean }>(`/api/accounting/employee-expenses?${qs.toString()}`);
      setLines(res?.data || []);
      setTruncated(Boolean(res?.truncated));
    } catch (e: any) {
      setLines([]);
      toast.error(e?.message || "Could not load employee expenses.");
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [from, to]);

  const employeeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    lines.forEach((l) => seen.set(l.employee_code, l.employee_name));
    return [{ label: "All employees", value: "ALL" }, ...Array.from(seen.entries()).sort().map(([code, name]) => ({ label: `${code} - ${name}`, value: code }))];
  }, [lines]);
  const accountOptions = useMemo(() => {
    const seen = new Map<string, string>();
    lines.forEach((l) => seen.set(l.account_code, l.account_name));
    return [{ label: "All expense types", value: "ALL" }, ...Array.from(seen.entries()).sort().map(([code, name]) => ({ label: `${code} - ${name}`, value: code }))];
  }, [lines]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return lines.filter((l) => {
      if (employee !== "ALL" && l.employee_code !== employee) return false;
      if (account !== "ALL" && l.account_code !== account) return false;
      if (q && ![l.employee_code, l.employee_name, l.account_name, l.reference, l.description].some((x) => String(x || "").toLowerCase().includes(q))) return false;
      return true;
    });
  }, [lines, employee, account, search]);

  const perEmployee = useMemo(() => {
    type Row = { code: string; name: string; total: number; count: number; byAccount: Map<string, { name: string; total: number }>; lines: EmployeeExpenseLine[] };
    const map = new Map<string, Row>();
    filtered.forEach((l) => {
      const row: Row = map.get(l.employee_code) || { code: l.employee_code, name: l.employee_name, total: 0, count: 0, byAccount: new Map(), lines: [] };
      row.total += l.amount;
      row.count += 1;
      const acc = row.byAccount.get(l.account_code) || { name: l.account_name, total: 0 };
      acc.total += l.amount;
      row.byAccount.set(l.account_code, acc);
      row.lines.push(l);
      map.set(l.employee_code, row);
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filtered]);

  const grandTotal = perEmployee.reduce((s, r) => s + r.total, 0);

  function exportCsv() {
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const head = ["Employee Code", "Employee", "Date", "Reference", "Expense Account", "Description", "Property", "Amount (QAR)"];
    const body = filtered.map((l) => [l.employee_code, l.employee_name, l.date, l.reference, `${l.account_code} - ${l.account_name}`, l.description, l.property_name, l.amount.toFixed(2)]);
    const csv = [head, ...body].map((r) => r.map(esc).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `employee-expenses-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold flex items-center gap-2"><Users className="h-5 w-5 text-primary" /> Employee-Wise Expense Report</h3>
          <p className="text-xs text-muted-foreground">
            Posted expenses charged to each employee's cost center on payable invoices and journal vouchers (air tickets, residence permit renewals, etc.).
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading} className="gap-1.5 text-xs">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={exportCsv} disabled={filtered.length === 0} className="gap-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="p-3 grid grid-cols-2 md:grid-cols-5 gap-3 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
          <div className="space-y-1"><Label className="text-xs">From</Label><Input type="date" className="h-8 text-xs" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="space-y-1"><Label className="text-xs">To</Label><Input type="date" className="h-8 text-xs" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="space-y-1"><Label className="text-xs">Employee</Label><SearchableSelect value={employee} onValueChange={(v) => setEmployee(v || "ALL")} options={employeeOptions} placeholder="All employees" emptyText="No employee" /></div>
          <div className="space-y-1"><Label className="text-xs">Expense type</Label><SearchableSelect value={account} onValueChange={(v) => setAccount(v || "ALL")} options={accountOptions} placeholder="All expense types" emptyText="No match" /></div>
          <div className="space-y-1"><Label className="text-xs">Search</Label><Input className="h-8 text-xs" placeholder="Reference, description..." value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground uppercase font-semibold">Total spent on employees</p><p className="text-xl font-bold font-mono">QAR {fmt(grandTotal)}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground uppercase font-semibold">Employees with expenses</p><p className="text-xl font-bold">{perEmployee.length}</p></CardContent></Card>
        <Card><CardContent className="p-3"><p className="text-[11px] text-muted-foreground uppercase font-semibold">Expense entries</p><p className="text-xl font-bold">{filtered.length}</p></CardContent></Card>
      </div>

      {truncated && <p className="text-xs text-amber-700">Only the first 20,000 entries are shown. Narrow the date range.</p>}

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Employee Code</TableHead>
              <TableHead className="font-bold">Employee</TableHead>
              <TableHead className="font-bold">Breakdown by expense type</TableHead>
              <TableHead className="text-right font-bold">Entries</TableHead>
              <TableHead className="text-right font-bold">Total (QAR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {perEmployee.length === 0 && (
              <TableRow><TableCell colSpan={5} className="text-center text-xs text-muted-foreground py-8">
                {loading ? "Loading..." : "No expenses are charged to an employee in this period. Pick the employee's cost center on the invoice or journal line to record one."}
              </TableCell></TableRow>
            )}
            {perEmployee.map((r) => (
              <React.Fragment key={r.code}>
                <TableRow className="text-xs hover:bg-muted/30 cursor-pointer" onClick={() => setOpenCode(openCode === r.code ? null : r.code)}>
                  <TableCell className="font-mono font-bold text-primary">{r.code}</TableCell>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell>
                    <div className="flex flex-wrap gap-1">
                      {Array.from(r.byAccount.entries()).sort((a, b) => b[1].total - a[1].total).map(([code, a]) => (
                        <Badge key={code} variant="outline" className="text-[10px] font-normal">{a.name}: {fmt(a.total)}</Badge>
                      ))}
                    </div>
                  </TableCell>
                  <TableCell className="text-right">{r.count}</TableCell>
                  <TableCell className="text-right font-mono font-bold">{fmt(r.total)}</TableCell>
                </TableRow>
                {openCode === r.code && (
                  <TableRow className="bg-muted/20">
                    <TableCell colSpan={5} className="p-0">
                      <Table>
                        <TableHeader>
                          <TableRow className="text-[11px]">
                            <TableHead>Date</TableHead><TableHead>Reference</TableHead><TableHead>Expense account</TableHead><TableHead>Description</TableHead><TableHead className="text-right">Amount (QAR)</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {r.lines.map((l) => (
                            <TableRow key={l.id} className="text-[11px]">
                              <TableCell className="font-mono">{showDate(l.date)}</TableCell>
                              <TableCell className="font-mono">{l.reference}</TableCell>
                              <TableCell>{l.account_code} - {l.account_name}</TableCell>
                              <TableCell className="max-w-[320px] truncate" title={l.description}>{l.description}</TableCell>
                              <TableCell className="text-right font-mono">{fmt(l.amount)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableCell>
                  </TableRow>
                )}
              </React.Fragment>
            ))}
            {perEmployee.length > 0 && (
              <TableRow className="bg-muted/40 text-xs font-bold">
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="text-right">{filtered.length}</TableCell>
                <TableCell className="text-right font-mono">{fmt(grandTotal)}</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
