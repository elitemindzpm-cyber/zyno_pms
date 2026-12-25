import { useCallback, useEffect, useState } from "react";
import { Building, Download, Landmark, RefreshCw } from "lucide-react";
import { formatDateDDMMYYYY } from "@/lib/date-utils";
import { request as apiRequest } from "@/lib/api-client";
import { downloadCsv } from "@/lib/download-csv";
import { getDocumentBranding } from "@/lib/document-branding";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface Head { code: string; name: string; total: number; ledgers: Array<{ code: string; name: string; amount: number }> }
interface Group { name: string; total: number; heads: Head[] }
interface Sheet {
  assets: Group[]; liabilities: Group[]; equity: Group[];
  netProfit: number; totalAssets: number; totalLiabilities: number; totalEquity: number; totalLiabilitiesAndEquity: number; isBalanced: boolean;
}

/** Accounting style: a contra amount is shown in brackets. */
const fmt = (n: number) => {
  const text = Math.abs(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return n < 0 ? `(${text})` : text;
};

function Groups({ groups, showLedgers }: { groups: Group[]; showLedgers: boolean }) {
  return (
    <>
      {groups.map((g) => (
        <section key={g.name} className="space-y-1.5">
          <div className="flex justify-between gap-3 font-bold bg-muted/50 rounded px-2 py-1"><span>{g.name}</span><span className="font-mono">{fmt(g.total)}</span></div>
          {g.heads.map((h) => (
            <div key={`${h.code}-${h.name}`}>
              <div className="flex justify-between gap-3 px-2 font-semibold"><span><span className="font-mono text-muted-foreground mr-1.5">{h.code}</span>{h.name}</span><span className="font-mono">{fmt(h.total)}</span></div>
              {showLedgers && h.ledgers.map((l) => (
                <div key={l.code} className="flex justify-between gap-3 pl-6 pr-2 text-muted-foreground"><span><span className="font-mono mr-1.5">{l.code}</span>{l.name}</span><span className="font-mono">{fmt(l.amount)}</span></div>
              ))}
            </div>
          ))}
        </section>
      ))}
    </>
  );
}

const TotalRow = ({ label, amount }: { label: string; amount: number }) => (
  <div className="flex justify-between gap-3 font-bold border-t pt-2 px-2 text-sm"><span>{label}</span><span className="font-mono">QR {fmt(amount)}</span></div>
);

/** Balance sheet from posted voucher lines, in chart-of-accounts order: heading, GL head, ledger. */
export function BalanceSheetSubModule() {
  const [bs, setBs] = useState<Sheet | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showLedgers, setShowLedgers] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: Sheet }>("/api/accounting/balance-sheet");
      setBs(res.data);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Could not load the balance sheet");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [load]);

  function exportCsv() {
    if (!bs) return;
    const rows = (section: string, groups: Group[]) => groups.flatMap((g) => [
      [section, g.name, "", "", g.total.toFixed(2)],
      ...g.heads.flatMap((h) => [["", "", h.code, h.name, h.total.toFixed(2)], ...h.ledgers.map((l) => ["", "", l.code, `    ${l.name}`, l.amount.toFixed(2)])]),
    ]);
    downloadCsv(`Balance_Sheet_${new Date().toISOString().slice(0, 10)}.csv`, [
      [`Balance Sheet - ${getDocumentBranding().companyName}`, `As at ${formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))}`], [],
      ["Section", "Heading", "Code", "Account", "Amount (QAR)"],
      ...rows("Assets", bs.assets), ["TOTAL ASSETS", "", "", "", bs.totalAssets.toFixed(2)], [],
      ...rows("Liabilities", bs.liabilities), ["TOTAL LIABILITIES", "", "", "", bs.totalLiabilities.toFixed(2)], [],
      ...rows("Capital", bs.equity), ["Capital", "Current Period Net Profit / (Loss)", "", "", bs.netProfit.toFixed(2)],
      ["TOTAL CAPITAL", "", "", "", bs.totalEquity.toFixed(2)], [],
      ["TOTAL LIABILITIES & CAPITAL", "", "", "", bs.totalLiabilitiesAndEquity.toFixed(2)],
    ]);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold">Balance Sheet</h3>
          {error && <p className="text-xs text-red-600">{error}</p>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setShowLedgers((v) => !v)}>{showLedgers ? "Hide ledgers" : "Show ledgers"}</Button>
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5" onClick={exportCsv} disabled={!bs}><Download className="h-3 w-3" /> Export Excel / CSV</Button>
          <Button size="sm" variant="outline" className="h-7 text-xs gap-1.5" onClick={() => void load()} disabled={loading}><RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> Refresh</Button>
          {bs && <Badge variant="outline" className={bs.isBalanced ? "bg-emerald-50 text-emerald-700 border-emerald-300" : "bg-rose-50 text-rose-700 border-rose-300"}>{bs.isBalanced ? "✓ Balanced" : "⚠ Not balanced"}</Badge>}
        </div>
      </div>
      {!bs ? <p className="py-10 text-center text-xs text-muted-foreground">{loading ? "Loading…" : "No balance sheet to show."}</p> : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs items-start">
          <Card className="p-5 space-y-3">
            <h4 className="font-bold text-sm border-b pb-2 text-primary flex items-center gap-1.5"><Building className="h-4 w-4" /> Assets</h4>
            <Groups groups={bs.assets} showLedgers={showLedgers} />
            <TotalRow label="Total Assets" amount={bs.totalAssets} />
          </Card>
          <Card className="p-5 space-y-3">
            <h4 className="font-bold text-sm border-b pb-2 text-amber-700 flex items-center gap-1.5"><Landmark className="h-4 w-4" /> Liabilities &amp; Capital</h4>
            <Groups groups={bs.liabilities} showLedgers={showLedgers} />
            <TotalRow label="Total Liabilities" amount={bs.totalLiabilities} />
            <Groups groups={bs.equity} showLedgers={showLedgers} />
            <div className="flex justify-between gap-3 px-2 font-semibold"><span>Current Period Net Profit / (Loss)</span><span className="font-mono">{fmt(bs.netProfit)}</span></div>
            <TotalRow label="Total Capital" amount={bs.totalEquity} />
            <TotalRow label="Total Liabilities & Capital" amount={bs.totalLiabilitiesAndEquity} />
          </Card>
        </div>
      )}
    </div>
  );
}
