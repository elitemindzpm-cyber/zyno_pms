import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, CheckCircle2, DollarSign, Download, Eye, Wrench } from "lucide-react";
import { showDate } from "@/lib/date-utils";
import { exportToExcel } from "@/lib/excel-export";
import { stockPosition, type StockMovement } from "@/lib/stock-ledger";

const LOCATION = "Facility Store (Rack B-04)";
const STATUS = { in: "In Stock", low: "Low Stock", out: "Out of Stock" } as const;
type StatusKey = keyof typeof STATUS;

interface Props {
  /** Store items from the item master. */
  items: any[];
  /** inventory_parts rows: quantity and average cost held today. */
  parts: any[];
  movements: StockMovement[];
  canSeePrices: boolean;
  typeLabel: Record<string, string>;
  onIssue: (item: any) => void;
  onHistory: (item: any) => void;
}

export function MaintenanceStock({ items, parts, movements, canSeePrices, typeLabel, onIssue, onHistory }: Props) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState<"all" | StatusKey>("all");
  const [asOf, setAsOf] = useState("");

  const rows = items.map((item) => {
    const part = parts.find((p) => p.sku === item.item_code) ?? parts.find((p) => p.name?.toLowerCase() === item.name?.toLowerCase());
    const code = part?.sku || item.item_code;
    const position = stockPosition(code, Number(part?.quantity_on_hand ?? 0), movements, asOf || undefined);
    const reorder = Number(item.reorder_level ?? 10);
    const unitCost = Number(part?.unit_cost ?? item.unit_price ?? 0);
    const key: StatusKey = position.onHand <= 0 ? "out" : position.onHand <= reorder ? "low" : "in";
    return { item, code, position, reorder, unitCost, value: position.onHand * unitCost, key, location: part?.location || LOCATION };
  });

  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))].sort();
  const term = search.trim().toLowerCase();
  const shown = rows.filter((r) =>
    (!term || `${r.item.item_code} ${r.item.name} ${r.item.category}`.toLowerCase().includes(term)) &&
    (category === "all" || r.item.category === category) &&
    (status === "all" || r.key === status));

  const count = (key: StatusKey) => rows.filter((r) => r.key === key).length;
  const valuation = rows.reduce((s, r) => s + r.value, 0);
  const cards = [
    { label: "Total Stock SKUs", value: rows.length, icon: Wrench, color: "text-primary" },
    { label: "In-Stock Items", value: rows.length - count("out"), icon: CheckCircle2, color: "text-emerald-500" },
    { label: "Low / Reorder Stock", value: count("low"), icon: AlertTriangle, color: "text-amber-500" },
    { label: "Inventory Valuation", value: canSeePrices ? `QAR ${valuation.toLocaleString()}` : "—", icon: DollarSign, color: "text-violet-500" },
  ];

  const exportRows = () =>
    exportToExcel(
      shown.map((r) => ({
        "Item Code": r.item.item_code,
        "Item Name": r.item.name,
        "Category": r.item.category,
        "Type": typeLabel[r.item.item_type] || r.item.item_type,
        "Received": r.position.received,
        "Issued": r.position.issued,
        "On Hand": r.position.onHand,
        "UOM": r.item.unit_of_measure || "EA",
        "Reorder Level": r.reorder,
        ...(canSeePrices ? { "Unit Cost (QAR)": r.unitCost, "Value (QAR)": r.value } : {}),
        "Stock Status": STATUS[r.key],
        "Location": r.location,
        "Stock As On": asOf || new Date().toISOString().slice(0, 10),
      })),
      `Stock_Report_${asOf || new Date().toISOString().slice(0, 10)}`,
    );

  const selectClass = "h-8 rounded-md border border-input bg-background px-2 text-xs";

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {cards.map((c) => (
          <Card key={c.label} className="bg-card/50 shadow-sm border">
            <CardContent className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-muted-foreground">{c.label}</p>
                <p className={`text-xl font-bold mt-1 ${c.color}`}>{c.value}</p>
              </div>
              <c.icon className={`h-5 w-5 ${c.color}`} />
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader className="gap-3 pb-3">
          <div>
            <CardTitle className="text-base">Maintenance Stock Inventory</CardTitle>
            <CardDescription>
              {asOf ? `Stock at the end of ${showDate(asOf)}. Values use today's average cost.` : "Spare parts and consumables held in store today."}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <Input placeholder="Search code, name, category..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 w-56 text-xs" />
            <select aria-label="Category" className={selectClass} value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <select aria-label="Stock status" className={selectClass} value={status} onChange={(e) => setStatus(e.target.value as "all" | StatusKey)}>
              <option value="all">All stock statuses</option>
              {Object.entries(STATUS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <div className="flex items-center gap-1.5">
              <Label className="text-xs text-muted-foreground">Stock as on</Label>
              <Input type="date" value={asOf} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setAsOf(e.target.value)} className="h-8 w-36 text-xs" />
              {asOf && <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => setAsOf("")}>Today</Button>}
            </div>
            <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 ml-auto" onClick={exportRows}>
              <Download className="h-3.5 w-3.5" /> Export to Excel ({shown.length})
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="border-t overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 text-xs">
                  {["Item Code", "Item Name & Spec", "Category", "Type"].map((h) => <TableHead key={h} className="font-bold">{h}</TableHead>)}
                  <TableHead className="font-bold text-right">On-Hand Qty</TableHead>
                  <TableHead className="font-bold text-right">Reorder Level</TableHead>
                  <TableHead className="font-bold">UOM</TableHead>
                  <TableHead className="font-bold text-right">Unit Cost (QAR)</TableHead>
                  <TableHead className="font-bold">Stock Status</TableHead>
                  <TableHead className="font-bold">Location</TableHead>
                  <TableHead className="font-bold text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={11} className="text-center py-8 text-muted-foreground text-xs">No maintenance stock items found.</TableCell>
                  </TableRow>
                )}
                {shown.map((r) => (
                  <TableRow key={r.item.id} className="text-xs hover:bg-muted/30">
                    <TableCell className="font-mono text-primary font-bold">{r.item.item_code}</TableCell>
                    <TableCell className="font-semibold">{r.item.name}</TableCell>
                    <TableCell className="text-muted-foreground">{r.item.category}</TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{typeLabel[r.item.item_type] || r.item.item_type}</Badge></TableCell>
                    <TableCell className="text-right font-mono font-bold">{r.position.onHand.toLocaleString()}</TableCell>
                    <TableCell className="text-right font-mono text-amber-600 font-semibold">{r.reorder.toLocaleString()}</TableCell>
                    <TableCell className="text-muted-foreground">{r.item.unit_of_measure || "EA"}</TableCell>
                    <TableCell className="text-right font-mono">{canSeePrices ? r.unitCost.toLocaleString() : "—"}</TableCell>
                    <TableCell>
                      {r.key === "out" ? <Badge variant="destructive" className="text-[10px]">Out of Stock</Badge>
                        : r.key === "low" ? <Badge className="text-[10px] bg-amber-500 hover:bg-amber-600">Low Stock</Badge>
                        : <Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-700">In Stock</Badge>}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.location}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button size="sm" variant="outline" className="h-7 text-xs gap-1 border-amber-500/40 text-amber-700 hover:bg-amber-50" onClick={() => onIssue(r.item)}>
                          <Wrench className="h-3 w-3" /> Issue to Job Card
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                          onClick={() => onHistory({ ...r.item, stock_code: r.code, current_on_hand: Number(parts.find((p) => p.sku === r.code)?.quantity_on_hand ?? 0), unit_cost: r.unitCost, display_location: r.location })}>
                          <Eye className="h-3 w-3" /> Movement History
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
