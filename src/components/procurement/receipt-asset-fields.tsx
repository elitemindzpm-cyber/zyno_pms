import type { ReactNode } from "react";
import { Boxes } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/** How a received fixed asset is entered in the asset register. Salvage is per unit; rate is used by WDV only. */
export interface ReceiptAsset {
  category: string;
  method: "SLM" | "WDV" | "NONE";
  life_years: string;
  rate: string;
  salvage_value: string;
}

export const defaultReceiptAsset = (category?: string): ReceiptAsset => ({
  category: category || "Furniture", method: "SLM", life_years: "5", rate: "20", salvage_value: "0",
});

// The categories offered on the Assets screen.
const CATEGORIES = ["Furniture", "Appliances", "Electronics", "Plant & Machinery", "Vehicles", "Office Equipment", "Fixtures & Fittings", "Building Improvement", "Other"];

const Cell = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="space-y-1">
    <label className="text-[11px] font-semibold text-muted-foreground">{label}</label>
    {children}
  </div>
);

export function ReceiptAssetFields({ value, unitCost, units, onChange }: {
  value: ReceiptAsset; unitCost: number; units: number; onChange: (next: ReceiptAsset) => void;
}) {
  const set = (change: Partial<ReceiptAsset>) => onChange({ ...value, ...change });
  const categories = CATEGORIES.includes(value.category) ? CATEGORIES : [value.category, ...CATEGORIES];
  const months = Math.round((Number(value.life_years) || 0) * 12);
  const base = Math.max(0, unitCost - (Number(value.salvage_value) || 0));
  const monthly = value.method === "SLM" ? (months > 0 ? base / months : 0)
    : value.method === "WDV" ? (unitCost * (Number(value.rate) || 0)) / 1200 : 0;

  return (
    <div className="space-y-2 rounded-lg border border-blue-500/30 bg-blue-500/5 p-3">
      <p className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
        <Boxes className="h-3.5 w-3.5" /> Fixed asset: {units || 0} item(s) will be added to the Asset Register, ready to allocate
      </p>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Cell label="Asset Category">
          <Select value={value.category} onValueChange={(category) => set({ category })}>
            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>{categories.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
          </Select>
        </Cell>
        <Cell label="Depreciation Method">
          <Select value={value.method} onValueChange={(method) => set({ method: method as ReceiptAsset["method"] })}>
            <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="SLM">Straight Line (SLM)</SelectItem>
              <SelectItem value="WDV">Written Down Value (WDV)</SelectItem>
              <SelectItem value="NONE">No depreciation</SelectItem>
            </SelectContent>
          </Select>
        </Cell>
        {value.method !== "NONE" && (
          <>
            <Cell label="Useful Life (years)">
              <Input type="number" min="0.5" step="0.5" className="h-9 text-xs font-mono" value={value.life_years} onChange={(e) => set({ life_years: e.target.value })} />
            </Cell>
            {value.method === "WDV" && (
              <Cell label="Yearly Rate (%)">
                <Input type="number" min="0" max="100" className="h-9 text-xs font-mono" value={value.rate} onChange={(e) => set({ rate: e.target.value })} />
              </Cell>
            )}
            <Cell label="Salvage Value per Unit (QAR)">
              <Input type="number" min="0" max={unitCost} className="h-9 text-xs font-mono" value={value.salvage_value} onChange={(e) => set({ salvage_value: e.target.value })} />
            </Cell>
          </>
        )}
      </div>
      <p className="text-[11px] text-muted-foreground">
        The cost is posted to the category's fixed asset account.
        {value.method !== "NONE" && ` First-year depreciation is about QAR ${monthly.toLocaleString(undefined, { maximumFractionDigits: 2 })} a month per unit, posted from Assets > Depreciation.`}
      </p>
    </div>
  );
}
