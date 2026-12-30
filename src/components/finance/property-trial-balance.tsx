import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Building2, Download, MessageSquare, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { request as apiRequest } from "@/lib/api-client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { MultiSelectFilter } from "@/components/finance/multi-select-filter";
import { getDocumentBranding } from "@/lib/document-branding";
import { AL_AMEEN_PAGE1_HEADER_BASE64 } from "@/lib/header-banner-base64";
import { printElement } from "@/lib/print-element";

type Account = { code: string; name: string; type: string; debit: number; credit: number; month: string };
type PropertyTb = { property: string; accounts: Account[] };

const UNASSIGNED = "Corporate / Unassigned";
const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleString("en-GB", { month: "short", year: "numeric" });
/** Debit is positive, credit is shown in brackets. */
const signed = (n: number) => (Math.abs(n) < 0.005 ? "—" : n < 0 ? `(${fmt(-n)})` : fmt(n));

/** Net debit or net credit of each account, the same basis as the company Trial Balance. */
function netRows(accounts: Account[]) {
  const byCode = new Map<string, Account & { byMonth: Record<string, number> }>();
  accounts.forEach((a) => {
    const cur = byCode.get(a.code) || { ...a, debit: 0, credit: 0, byMonth: {} as Record<string, number> };
    cur.debit += a.debit;
    cur.credit += a.credit;
    cur.byMonth[a.month] = (cur.byMonth[a.month] || 0) + a.debit - a.credit;
    byCode.set(a.code, cur);
  });
  const rows = Array.from(byCode.values())
    .map((a) => ({ ...a, dr: Math.max(0, a.debit - a.credit), cr: Math.max(0, a.credit - a.debit) }))
    // An account that nets to nothing overall still shows if a month moved it.
    .filter((a) => a.dr >= 0.005 || a.cr >= 0.005 || Object.values(a.byMonth).some((v) => Math.abs(v) >= 0.005))
    .sort((a, b) => a.code.localeCompare(b.code));
  const dr = rows.reduce((s, a) => s + a.dr, 0);
  const cr = rows.reduce((s, a) => s + a.cr, 0);
  return { rows, dr, cr };
}

export function PropertyWiseTrialBalanceSubModule() {
  const branding = useMemo(() => getDocumentBranding(), []);
  const printRef = useRef<HTMLDivElement>(null);
  // Comments by "property|account code", and the one being edited.
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const noteKey = (property: string, code: string) => `${property}|${code}`;
  useEffect(() => {
    apiRequest("/api/accounting/trial-balance/notes")
      .then((r: any) => setNotes(Object.fromEntries((r?.data || []).map((n: any) => [noteKey(n.property, n.account_code), n.note]))))
      .catch(() => toast.error("Could not load the trial balance comments"));
  }, []);
  async function saveNote(property: string, code: string, text: string) {
    try {
      await apiRequest("/api/accounting/trial-balance/notes", { method: "POST", body: JSON.stringify({ property, account_code: code, note: text.trim() }) });
      setNotes((n) => ({ ...n, [noteKey(property, code)]: text.trim() }));
      setEditing(null);
      toast.success(text.trim() ? "Comment saved" : "Comment removed");
    } catch (e: any) { toast.error(e?.message || "Could not save the comment"); }
  }
  const bannerUrl = branding.headerImageUrl || AL_AMEEN_PAGE1_HEADER_BASE64;
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedMonths, setSelectedMonths] = useState<string[]>([]);
  const [data, setData] = useState<PropertyTb[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      const res: any = await apiRequest(`/api/accounting/trial-balance/by-property${qs.toString() ? `?${qs}` : ""}`);
      setData((Array.isArray(res?.data) ? res.data : []).map((p: PropertyTb) => ({ ...p, property: p.property || UNASSIGNED })));
      setError(null);
    } catch (e: any) {
      setData([]);
      setError(e?.message || "Could not load the property-wise trial balance");
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate]);

  useEffect(() => {
    void load();
    const onChange = () => { void load(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [load]);

  const monthOptions = useMemo(
    () => Array.from(new Set(data.flatMap((p) => p.accounts.map((a) => a.month)))).sort().reverse()
      .map((m) => ({ value: m, label: monthLabel(m) })),
    [data],
  );
  const months = useMemo(() => [...selectedMonths].sort(), [selectedMonths]);
  const compare = months.length > 1;
  const statements = useMemo(
    () => data
      .filter((p) => !selected.length || selected.includes(p.property))
      .map((p) => ({ property: p.property, ...netRows(p.accounts.filter((a) => !months.length || months.includes(a.month))) }))
      .filter((p) => p.rows.length > 0),
    [data, selected, months],
  );
  const monthNet = (rows: ReturnType<typeof netRows>["rows"], m: string) => rows.reduce((s, a) => s + (a.byMonth[m] || 0), 0);
  const totalDr = statements.reduce((s, p) => s + p.dr, 0);
  const totalCr = statements.reduce((s, p) => s + p.cr, 0);
  const range = fromDate || toDate ? `${fromDate || "Start"} to ${toDate || "Today"}` : "";
  const periodLabel = [months.map(monthLabel).join(", "), range].filter(Boolean).join(" · ") || "All Dates";

  const exportCSV = () => {
    const rows: string[][] = [["Property-Wise Trial Balance", periodLabel], []];
    statements.forEach((p) => {
      rows.push([`PROPERTY: ${p.property}`]);
      const monthHeads = compare ? months.map((m) => `${monthLabel(m)} (Dr + / Cr -)`) : [];
      rows.push(["Code", "Account Name", "Type", ...monthHeads, "Net Debit (QAR)", "Net Credit (QAR)", "Comment"]);
      p.rows.forEach((a) => rows.push([a.code, a.name, a.type, ...(compare ? months.map((m) => (a.byMonth[m] || 0).toFixed(2)) : []), a.dr.toFixed(2), a.cr.toFixed(2), notes[noteKey(p.property, a.code)] || ""]));
      rows.push(["", compare ? "Total (month columns show debit - credit)" : "Total", "", ...(compare ? months.map((m) => monthNet(p.rows, m).toFixed(2)) : []), p.dr.toFixed(2), p.cr.toFixed(2)], []);
    });
    rows.push(["", "GRAND TOTAL", "", totalDr.toFixed(2), totalCr.toFixed(2)]);
    const csv = "\uFEFF" + rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `Property_Wise_Trial_Balance_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast.success("Property-wise Trial Balance exported");
  };

  // The account name with its comment under it. The buttons and editor are left off the printed copy.
  const noteCell = (property: string, code: string, name: string) => {
    const key = noteKey(property, code);
    const note = notes[key];
    return (
      <>
        <div className="flex items-center gap-1.5">
          <span>{name}</span>
          <button type="button" data-print-hide className={`shrink-0 hover:text-primary ${note ? "text-primary" : "text-muted-foreground/40"}`}
            title={note ? "Edit comment" : "Add comment"} aria-label={`${note ? "Edit" : "Add"} comment on ${name}`}
            onClick={() => setEditing({ key, text: note || "" })}>
            <MessageSquare className="h-3 w-3" />
          </button>
        </div>
        {editing?.key === key ? (
          <div data-print-hide className="flex gap-1.5 items-center py-1">
            <Input autoFocus className="h-7 text-xs" maxLength={1000} value={editing.text} placeholder="Comment (leave empty to remove)"
              onChange={(e) => setEditing({ key, text: e.target.value })}
              onKeyDown={(e) => { if (e.key === "Enter") void saveNote(property, code, editing.text); if (e.key === "Escape") setEditing(null); }} />
            <Button size="sm" className="h-7 text-xs" onClick={() => void saveNote(property, code, editing.text)}>Save</Button>
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditing(null)}>Cancel</Button>
          </div>
        ) : note ? (
          <p className="text-[11px] italic text-muted-foreground whitespace-pre-wrap">{note}</p>
        ) : null}
      </>
    );
  };

  const renderStatement = (p: (typeof statements)[number]) => {
    const difference = p.dr - p.cr;
    const balanced = Math.abs(difference) < 0.01;
    return (
      <Card key={p.property} className="p-0 overflow-hidden border">
        <div className="bg-muted/60 px-4 py-2.5 border-b flex justify-between items-center gap-2">
          <span className="flex items-center gap-2 font-bold text-sm"><Building2 className="h-4 w-4 text-primary" />{p.property}</span>
          <Badge variant="outline" className={`font-mono ${balanced ? "bg-emerald-50 text-emerald-700 border-emerald-300" : "bg-amber-50 text-amber-700 border-amber-300"}`}>
            {balanced ? "Balanced (Dr = Cr)" : `Difference ${fmt(Math.abs(difference))} ${difference > 0 ? "Dr" : "Cr"}`}
          </Badge>
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-muted/30 text-muted-foreground border-b">
              <th className="px-4 py-1.5 text-left">Code</th>
              <th className="px-4 py-1.5 text-left">Account Name</th>
              <th className="px-4 py-1.5 text-left">Type</th>
              {compare && months.map((m) => <th key={m} className="px-4 py-1.5 text-right whitespace-nowrap">{monthLabel(m)}</th>)}
              <th className="px-4 py-1.5 text-right">Net Debit (QAR)</th>
              <th className="px-4 py-1.5 text-right">Net Credit (QAR)</th>
            </tr>
          </thead>
          <tbody>
            {p.rows.map((a) => (
              <tr key={a.code} className="border-b border-border/50">
                <td className="px-4 py-1 font-mono text-muted-foreground">{a.code}</td>
                <td className="px-4 py-1">
                  {noteCell(p.property, a.code, a.name)}
                </td>
                <td className="px-4 py-1">{a.type}</td>
                {compare && months.map((m) => <td key={m} className="px-4 py-1 text-right font-mono whitespace-nowrap">{signed(a.byMonth[m] || 0)}</td>)}
                <td className="px-4 py-1 text-right font-mono">{a.dr ? fmt(a.dr) : "—"}</td>
                <td className="px-4 py-1 text-right font-mono">{a.cr ? fmt(a.cr) : "—"}</td>
              </tr>
            ))}
            <tr className="font-bold bg-muted/20 border-t-2">
              <td className="px-4 py-1.5" colSpan={3}>{compare ? "Total (month columns show debit − credit)" : "Total"}</td>
              {compare && months.map((m) => <td key={m} className="px-4 py-1.5 text-right font-mono whitespace-nowrap">{signed(monthNet(p.rows, m))}</td>)}
              <td className="px-4 py-1.5 text-right font-mono">{fmt(p.dr)}</td>
              <td className="px-4 py-1.5 text-right font-mono">{fmt(p.cr)}</td>
            </tr>
          </tbody>
        </table>
        </div>
      </Card>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Property Wise Trial Balance</h3>
          <p className="text-xs text-muted-foreground">Net debit and credit per account for each property, from posted vouchers. Pick two or more months to compare them side by side (debit plain, credit in brackets).</p>
          {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <MultiSelectFilter
            options={data.map((p) => ({ value: p.property, label: p.property }))}
            selected={selected}
            onChange={setSelected}
            allLabel="All Properties"
            noun="properties"
            icon={<Building2 className="h-3.5 w-3.5 text-muted-foreground" />}
          />
          <MultiSelectFilter
            options={monthOptions}
            selected={selectedMonths}
            onChange={setSelectedMonths}
            allLabel="All Months"
            noun="months"
            className="w-44"
          />
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">From</Label>
            <Input type="date" className="h-8 w-36 text-xs" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">To</Label>
            <Input type="date" className="h-8 w-36 text-xs" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </div>
          <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={exportCSV} disabled={!statements.length}>
            <Download className="h-3.5 w-3.5" /> Export Excel / CSV
          </Button>
          <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => void printElement(printRef.current, "Property Wise Trial Balance", compare ? "landscape" : "portrait")} disabled={!statements.length}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>
          <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-4 p-3 rounded-lg border bg-muted/20 text-xs font-mono">
        <span>Properties: <strong>{statements.length}</strong></span>
        <span>Total Debit: <strong>QAR {fmt(totalDr)}</strong></span>
        <span>Total Credit: <strong>QAR {fmt(totalCr)}</strong></span>
      </div>

      {statements.length === 0 ? (
        <Card className="p-8 text-center text-xs text-muted-foreground">
          {loading ? "Loading…" : "No postings for the selected property / period."}
        </Card>
      ) : (
        <div className="space-y-5">{statements.map(renderStatement)}</div>
      )}

      {/* Printed copy: printElement prints it on its own, so every page comes out. */}
      <div className="hidden">
      <div ref={printRef} className="bg-white text-foreground p-4 space-y-4">
        <img src={bannerUrl} alt={branding.companyName || "Company letterhead"} className="w-full max-h-24 object-contain" />
        <div className="flex justify-between border-b pb-2 text-xs">
          <div>
            <h2 className="text-base font-bold">{branding.companyName || "ZYNO Property Management System"}</h2>
            <p>Property-Wise Trial Balance</p>
          </div>
          <p><strong>Period:</strong> {periodLabel}</p>
        </div>
        {statements.map(renderStatement)}
      </div>
      </div>
    </div>
  );
}
