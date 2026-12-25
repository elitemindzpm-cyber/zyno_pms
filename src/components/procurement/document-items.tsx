// The items on a request, order, shipment or receipt, shown the same way on every list and detail view.
import { MapPin } from "lucide-react";

export type DocItem = {
  key: string;
  name: string;
  code?: string | null;
  uom: string;
  rate: number;
  location: string;
  /** Quantity on this document. */
  quantity: number;
  /** Extra quantity columns for the detail view, e.g. Received or Balance. */
  extra?: Record<string, number>;
};

const n = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: 4 });

/** Compact list for a table cell: item, quantity and where it goes. */
export function ItemsCell({ items, quantityOf }: { items: DocItem[]; quantityOf?: (i: DocItem) => string }) {
  if (!items.length) return <span className="text-[11px] text-muted-foreground">No item details saved</span>;
  return (
    <div className="flex flex-col gap-1 min-w-[190px] max-w-[280px]">
      {items.slice(0, 3).map((i) => (
        <div key={i.key} className="bg-muted/40 p-1.5 rounded border text-[11px] leading-tight">
          <div className="flex items-start justify-between gap-2">
            <span className="font-semibold text-foreground">{i.name}</span>
            <span className="font-mono text-[10px] font-bold text-primary shrink-0">{quantityOf ? quantityOf(i) : `${n(i.quantity)} ${i.uom}`}</span>
          </div>
          <div className="flex items-center gap-1 mt-0.5 text-[10px] text-muted-foreground">
            <MapPin className="h-2.5 w-2.5 shrink-0" /><span>{i.location}</span>
          </div>
        </div>
      ))}
      {items.length > 3 && <span className="text-[10px] text-muted-foreground font-semibold">+{items.length - 3} more items</span>}
    </div>
  );
}

/** Full item table for a detail view. */
export function ItemsTable({ items, quantityLabel, extra = [], hideRates = false }: { items: DocItem[]; quantityLabel: string; extra?: string[]; hideRates?: boolean }) {
  return (
    <div className="border rounded-lg overflow-x-auto">
      <table className="w-full text-xs">
        <thead className="bg-muted/40 font-bold border-b">
          <tr>
            <th className="p-2.5 text-left">Item</th>
            <th className="p-2.5 text-left">Property / Store</th>
            <th className="p-2.5 text-center">{quantityLabel}</th>
            {extra.map((e) => <th key={e} className="p-2.5 text-center">{e}</th>)}
            {!hideRates && <><th className="p-2.5 text-right">Unit Rate</th>
            <th className="p-2.5 text-right">Total (QAR)</th></>}
          </tr>
        </thead>
        <tbody className="divide-y">
          {items.map((i) => (
            <tr key={i.key} className="hover:bg-muted/20">
              <td className="p-2.5"><p className="font-semibold text-foreground">{i.name}</p>{i.code && <p className="text-[10px] font-mono text-muted-foreground">{i.code}</p>}</td>
              <td className="p-2.5 font-medium text-foreground">{i.location}</td>
              <td className="p-2.5 text-center font-mono font-medium">{n(i.quantity)} {i.uom}</td>
              {extra.map((e) => <td key={e} className="p-2.5 text-center font-mono">{i.extra?.[e] === undefined ? "—" : n(i.extra[e])}</td>)}
              {!hideRates && <><td className="p-2.5 text-right font-mono">{i.rate > 0 ? i.rate.toLocaleString() : "—"}</td>
              <td className="p-2.5 text-right font-mono font-bold">{i.rate > 0 ? (i.quantity * i.rate).toLocaleString(undefined, { maximumFractionDigits: 2 }) : "—"}</td></>}
            </tr>
          ))}
          {!items.length && <tr><td colSpan={5 + extra.length} className="p-4 text-center text-muted-foreground">No item details were saved with this document.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}
