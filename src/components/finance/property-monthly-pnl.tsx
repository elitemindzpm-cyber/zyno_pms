import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2, Download, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useFinanceStore } from "@/lib/finance/finance-store";
import { getDocumentBranding } from "@/lib/document-branding";
import { printElement } from "@/lib/print-element";
import { buildPnlMatrix, ledgersByMonth, type PnlMatrixRow } from "@/lib/finance/pnl-matrix";
import {
  CORPORATE_HEAD_OFFICE_LABEL,
  matchesPropertyName,
  normalizePropertyName,
  usePropertyPnlData,
} from "@/components/finance/property-wise-pnl";

/** "No filter" lists for the shared P&L data hook. */
const NONE: string[] = [];

/** "2026-10" -> "Oct 2026" */
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

/** The twelve months that end with `last`, oldest first. */
function twelveMonthsTo(last: string): string[] {
  const [y, m] = last.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7));
}

const amt = (n: number) => {
  if (Math.abs(n) < 0.005) return "-";
  const text = Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `(${text})` : text;
};

/** Detailed (ledger-wise) profit and loss of ONE property, one column per selected month. */
export function PropertyMonthlyPnlSubModule() {
  const { allLedgerTransactions, isSyncing, refreshFinanceData } = useFinanceStore();
  const { propertiesList } = usePropertyPnlData(NONE, NONE, "");
  const company = getDocumentBranding().companyName || "ZYNO Property Management System";

  const [property, setProperty] = useState("");
  const thisMonth = new Date().toISOString().slice(0, 7);
  const [selected, setSelected] = useState<string[]>(() => twelveMonthsTo(thisMonth));
  const printRef = useRef<HTMLDivElement>(null);

  // Every month that has postings, plus the last twelve, so a quiet month can still be shown.
  const monthChoices = useMemo(() => {
    const set = new Set(twelveMonthsTo(thisMonth));
    allLedgerTransactions.forEach((tx) => { if (tx.date?.length >= 7) set.add(tx.date.slice(0, 7)); });
    return [...set].sort();
  }, [allLedgerTransactions, thisMonth]);
  const months = useMemo(() => [...selected].sort(), [selected]);

  const matrix = useMemo(() => {
    if (!property) return null;
    const buildings = new Set(propertiesList.filter((p) => p !== CORPORATE_HEAD_OFFICE_LABEL).map(normalizePropertyName));
    const own = allLedgerTransactions.filter((tx) => matchesPropertyName((tx.property_name || "").trim(), property, buildings));
    return buildPnlMatrix(ledgersByMonth(own, months));
  }, [property, propertiesList, allLedgerTransactions, months]);

  const hasRows = Boolean(matrix && (matrix.income.length || matrix.expenses.length));
  const toggle = (m: string) => setSelected((cur) => (cur.includes(m) ? cur.filter((x) => x !== m) : [...cur, m]));

  const exportCSV = () => {
    if (!matrix) return;
    const rows: string[][] = [
      ["Profit and Loss Statement (Month-wise)", property],
      [`Company: ${company}`, `Generated: ${new Date().toISOString().slice(0, 10)}`],
      [],
      ["Ledger Code", "Ledger Name", ...months.map(monthLabel), "Total"],
    ];
    const push = (list: PnlMatrixRow[]) => list.forEach((r) => rows.push([r.code, r.name, ...r.amounts.map((n) => n.toFixed(2)), r.total.toFixed(2)]));
    rows.push(["INCOME"]);
    push([...matrix.income, matrix.totalIncome]);
    rows.push(["EXPENSES"]);
    push([...matrix.expenses, matrix.totalExpenses, matrix.net]);
    const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `PnL_Monthly_${property.replace(/\W+/g, "_")}_${months[0]}_to_${months[months.length - 1]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Month-wise P&L exported to Excel/CSV");
  };

  const print = async () => {
    const ok = await printElement(printRef.current, `P&L ${property}`, "landscape");
    if (!ok) toast.error("The report could not be opened for printing.");
  };

  const line = (r: PnlMatrixRow, tone = "", netRow = false) => (
    <tr key={r.code || r.name} className={`border-b ${tone}`}>
      <td className="px-2 py-1 text-left">
        {r.code && <span className="font-mono text-muted-foreground mr-2">{r.code}</span>}
        {r.name}
      </td>
      {[...r.amounts, r.total].map((n, i) => (
        <td key={i} className={`px-2 py-1 text-right font-mono whitespace-nowrap ${i === r.amounts.length ? "font-bold border-l" : ""} ${netRow ? (n < 0 ? "text-rose-600" : "text-emerald-700") : ""}`}>{amt(n)}</td>
      ))}
    </tr>
  );
  const heading = (title: string, tone: string) => (
    <tr className={`font-bold uppercase tracking-wider ${tone}`}>
      <td className="px-2 py-1 text-left">{title}</td>
      <td colSpan={months.length + 1} />
    </tr>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Property Profit &amp; Loss (Month-wise, Ledger-wise)</h3>
          <p className="text-xs text-muted-foreground">One property, with the selected months side by side.</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Select value={property} onValueChange={setProperty}>
            <SelectTrigger className="h-8 text-xs w-[260px] bg-background">
              <Building2 className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />
              <SelectValue placeholder="Select a property" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {propertiesList.map((p) => <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={exportCSV} disabled={!hasRows} className="h-8 text-xs gap-1.5">
            <Download className="h-3.5 w-3.5" /> Export Excel / CSV
          </Button>
          <Button size="sm" variant="outline" onClick={print} disabled={!hasRows} className="h-8 text-xs gap-1.5">
            <Printer className="h-3.5 w-3.5" /> Print Report
          </Button>
          <Button size="sm" variant="outline" onClick={refreshFinanceData} disabled={isSyncing} className="h-8 text-xs gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
        <div className="flex items-center gap-2 text-xs">
          <strong>Months ({months.length} selected)</strong>
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSelected(twelveMonthsTo(thisMonth))}>Last 12 months</Button>
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSelected(monthChoices.filter((m) => m.startsWith(thisMonth.slice(0, 4))))}>This year</Button>
          <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSelected([])}>Clear</Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {monthChoices.map((m) => (
            <Button key={m} size="sm" variant={selected.includes(m) ? "default" : "outline"} aria-pressed={selected.includes(m)} className="h-7 text-xs" onClick={() => toggle(m)}>
              {monthLabel(m)}
            </Button>
          ))}
        </div>
      </div>

      {!property || months.length === 0 ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">Select a property and at least one month.</Card>
      ) : !hasRows ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">No income or expense postings for this property in the selected months.</Card>
      ) : (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <div ref={printRef} className="min-w-max print:min-w-0">
            <div className="hidden print:block pb-2">
              <h2 className="text-base font-bold">{company}</h2>
              <p className="text-xs">Profit &amp; Loss Statement (Month-wise): {property}</p>
            </div>
            <table className="w-full border-collapse text-xs print:text-[7px]">
              <thead>
                <tr className="border-b bg-muted font-bold">
                  <th className="px-2 py-1 text-left">Ledger (QAR)</th>
                  {months.map((m) => <th key={m} className="px-2 py-1 text-right whitespace-nowrap">{monthLabel(m)}</th>)}
                  <th className="px-2 py-1 text-right border-l">Total</th>
                </tr>
              </thead>
              <tbody>
                {heading("Income", "text-emerald-700")}
                {matrix!.income.map((r) => line(r))}
                {line(matrix!.totalIncome, "font-bold bg-emerald-500/10")}
                {heading("Expenses", "text-rose-700")}
                {matrix!.expenses.map((r) => line(r))}
                {line(matrix!.totalExpenses, "font-bold bg-rose-500/10")}
                {line(matrix!.net, "font-bold border-t-2", true)}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
