import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Asset } from "@/lib/db";
import { depreciationAsOf, depreciationMethodOf, METHOD_LABEL, type DepreciationMethod } from "@/lib/asset-depreciation";
import { getTodayIST } from "@/lib/date-utils";

const qar = (v: number) => `QAR ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const month = (ym: string | null) => ym
  ? new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" })
  : "";

/** Depreciation figures and year-by-year schedule. Opens on the asset's saved method; the other one can be compared. */
export function AssetDepreciationDetails({ asset }: { asset: Asset }) {
  const saved = depreciationMethodOf(asset.depreciation_method);
  const [method, setMethod] = useState<DepreciationMethod>(saved);
  const today = getTodayIST();
  const d = depreciationAsOf({ ...asset, depreciation_method: METHOD_LABEL[method] }, today);
  const options = Array.from(new Set<DepreciationMethod>([saved, "SLM", "WDV"]));

  const figures: [string, string][] = [
    ["Rate and life", d.ratePct > 0 ? `${d.ratePct}% a year, ${+(d.lifeMonths / 12).toFixed(1)} years` : "Not applicable"],
    ["Salvage value", qar(d.salvage)],
    ["This asset year", qar(d.annualCharge)],
    ["Each month", qar(d.monthlyCharge)],
    ["Accumulated to date", qar(d.accumulated)],
    ["Book value to date", qar(d.bookValue)],
    ["Posted to ledger", qar(d.posted)],
    ["Due to post", qar(d.due)],
  ];

  return (
    <div className="p-3.5 rounded-lg border bg-card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Depreciation calculation</h5>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Depreciation method">
          {options.map((m) => (
            <Button key={m} size="sm" variant={m === method ? "default" : "outline"} aria-pressed={m === method} className="h-7 text-[11px]" onClick={() => setMethod(m)}>
              {METHOD_LABEL[m]}{m === saved ? " · saved" : ""}
            </Button>
          ))}
        </div>
      </div>

      {method !== saved && (
        <p className="text-[11px] text-amber-700 dark:text-amber-400">Comparison only. This asset is saved as {METHOD_LABEL[saved]}.</p>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {figures.map(([label, value]) => (
          <div key={label} className="p-2.5 rounded bg-muted/40 border">
            <span className="text-[10px] text-muted-foreground">{label}</span>
            <p className="font-mono font-bold text-xs mt-0.5">{value}</p>
          </div>
        ))}
      </div>

      {d.schedule.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          {method === "UOP" ? "Units of Production needs usage readings, so it is not calculated here."
            : method === "NONE" ? "This asset is not depreciated."
            : "Enter a purchase cost above the salvage value to see the schedule."}
        </p>
      ) : (
        <>
          {!asset.purchase_date && <p className="text-[11px] text-amber-700 dark:text-amber-400">Add a purchase date to calculate the figures to date.</p>}
          <div className="overflow-x-auto rounded border">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-muted/40 text-right">
                  <th className="p-2 text-left">Year</th>
                  <th className="p-2 text-left">Period</th>
                  <th className="p-2">Opening value</th>
                  <th className="p-2">Depreciation</th>
                  <th className="p-2">Accumulated</th>
                  <th className="p-2">Closing value</th>
                </tr>
              </thead>
              <tbody className="font-mono text-right">
                {d.schedule.map((y) => {
                  const current = !!asset.purchase_date && y.year === Math.floor(d.months / 12) + 1;
                  return (
                    <tr key={y.year} className={`border-b last:border-0 ${current ? "bg-primary/10 font-bold" : ""}`}>
                      <td className="p-2 text-left">{y.year}{current ? " (now)" : ""}</td>
                      <td className="p-2 text-left whitespace-nowrap">{y.from ? `${month(y.from)} to ${month(y.to)}` : `${y.months} months`}</td>
                      <td className="p-2">{y.opening.toLocaleString()}</td>
                      <td className="p-2">{y.charge.toLocaleString()}</td>
                      <td className="p-2">{y.accumulated.toLocaleString()}</td>
                      <td className="p-2">{y.closing.toLocaleString()}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
