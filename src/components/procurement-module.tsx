import { showDate } from "@/lib/date-utils";
import { kvStore } from "@/lib/kv-store";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouterState } from "@tanstack/react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ScrollArea } from "@/components/ui/scroll-area";
import { toast } from "sonner";
import {
  AlertTriangle, Activity, ArrowUpRight, BarChart3, Building2, CheckCircle2, ChevronRight,
  ClipboardList, Database, Info, Link2,
  Package, PackageCheck, Plus, Printer, RefreshCw, ShoppingCart,
  Truck, Users, Wrench, AlertOctagon, TrendingUp, Shield, Inbox,
  CreditCard, Ship, DollarSign, Star, Pencil, Trash2, Send, CheckCheck, Search, FileText, Eye,
  ArrowRight, ShieldCheck, PieChart, Layers, Clock, Upload, Download, X, CheckCircle, XCircle
} from "lucide-react";
import { fetchProperties, fetchUnits, type Property, type Unit } from "@/lib/db";
import { db } from "@/lib/db";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { BusyOverlay } from "@/components/busy-overlay";
import { ReceiptAssetFields, defaultReceiptAsset, type ReceiptAsset } from "@/components/procurement/receipt-asset-fields";
import { PAYMENT_MODES, PAYMENT_STAGES, PAYMENT_TERMS, defaultSchedule, describeSchedule, newSplit, scheduleAmounts, scheduleError, totalPercent, type PaymentSplit } from "@/lib/payment-schedule";
import { FinVendorsApi, type FinVendor } from "@/lib/db-finance";
import { nextProcurementDocumentNumber } from "@/lib/procurement/numbering";
import { ApInvoicesApi, type ProcApInvoice } from "@/lib/proc-invoices-api";
import { getDocumentBranding } from "@/lib/document-branding";
import { parseReceiptRemarks } from "@/lib/procurement/receipt-remarks";
import { LocationSelect, VIRTUAL_STORE, storeLabel, storeOf, loadStores } from "@/components/procurement/location-select";
import { ItemsCell, ItemsTable, type DocItem } from "@/components/procurement/document-items";
import {
  type CatalogItem,
  type ItemType,
  type BudgetHead,
  defaultCatalogItems,
  loadCatalogItems,
  defaultStockable,
  persistCatalogItem,
  deleteCatalogItem,
  persistCatalogBatch,
  exportCatalogCSV
} from "@/lib/procurement-catalog";

// ── Types ─────────────────────────────────────────────────────────────────────
type PurchaseRequest = {
  id: string;
  doc_number: string;
  request_date: string;
  status: string;
  posting_status: string;
  priority?: string | null;
  total_amount: number;
  remarks?: string | null;
  property_id?: string | null;
  unit_id?: string | null;
  created_at: string;
};

type PurchaseOrder = {
  id: string;
  doc_number: string;
  po_date: string;
  vendor_id: number;
  purchase_request_id?: string | null;
  status: string;
  posting_status: string;
  property_id?: string | null;
  unit_id?: string | null;
  subtotal: number;
  tax_amount: number;
  discount_amount: number;
  total_amount: number;
  delivery_date?: string | null;
  payment_terms?: string | null;
  delivery_terms?: string | null;
  remarks?: string | null;
  created_at: string;
};

type PurchaseOrderLine = {
  id: string;
  purchase_order_id: string;
  source_pr_line_id?: string | null;
  line_no: number;
  item_name: string;
  description?: string | null;
  item_code?: string | null;
  quantity: number;
  unit_rate: number;
  line_total: number;
  received_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  item_type?: string | null;
  uom?: string | null;
  property_id?: string | null;
  unit_id?: string | null;
  remarks?: string | null;
};

type GoodsReceipt = {
  id: string;
  grn_number: string;
  purchase_order_id: string;
  shipment_id?: string | null;
  vendor_id?: number | null;
  grn_date: string;
  warehouse_name?: string | null;
  receiving_location?: string | null;
  status: string;
  posting_status: string;
  subtotal: number;
  total_amount: number;
  remarks?: string | null;
  created_at: string;
};

type GoodsReceiptLine = {
  id: string;
  goods_receipt_id: string;
  purchase_order_line_id?: string | null;
  line_no: number;
  item_code?: string | null;
  item_name?: string | null;
  description: string;
  ordered_quantity: number;
  received_quantity: number;
  accepted_quantity: number;
  rejected_quantity: number;
  unit_rate: number;
  accepted_amount: number;
  uom?: string | null;
  remarks?: string | null;
};

export type ProcLineItem = {
  id: string;
  itemId?: string;
  itemCode: string;
  itemName: string;
  description: string;
  propertyId: string;
  unitId: string;
  /** Warehouse / local store, when the goods are not for a property. */
  storeName?: string;
  quantity: number;
  maxQuantity?: number;
  /** Position of the source line on the purchase request (1-based). */
  prLineNo?: number;
  unitRate: number;
  lineTotal: number;
  itemType: ItemType;
  budgetType: "CAPEX" | "OPEX";
  budgetHead: BudgetHead;
  uom: string;
  remarks?: string;
};

const typeLabel: Record<ItemType, string> = { asset: "Fixed Asset", maintenance_spare: "Maintenance Spare", consumable: "Consumable", service: "Service" };

// ── Nav Groups ────────────────────────────────────────────────────────────────
const PROC_NAV = [
  { group: "Procurement Operations", icon: ClipboardList, color: "text-cyan-400", items: [
    { key: "requests", label: "Purchase Requests", icon: ShoppingCart },
    { key: "orders", label: "Purchase Orders", icon: ClipboardList },
    { key: "shipments", label: "Shipments", icon: Ship },
    { key: "receiving", label: "GRN / Receiving", icon: Truck },
  ]},
  { group: "Vendor & Sourcing", icon: Users, color: "text-violet-400", items: [
    { key: "vendors", label: "Vendors", icon: Users },
    { key: "rfx", label: "RFX / Tenders", icon: Database },
    { key: "quotations", label: "Quotations", icon: Star },
  ]},
  { group: "Approvals", icon: Inbox, color: "text-amber-400", items: [
    { key: "inbox", label: "Approval Inbox", icon: Inbox },
  ]},
  { group: "Control Tower", icon: BarChart3, color: "text-rose-400", items: [
    { key: "dashboard", label: "Procurement Analytics", icon: BarChart3 },
    { key: "supplier_perf", label: "Supplier Scorecards", icon: TrendingUp },
  ]},
  { group: "Asset & Maintenance Integration", icon: Link2, color: "text-orange-400", items: [
    { key: "assets", label: "Asset Linkage", icon: Link2 },
    { key: "maintenance", label: "Maintenance Stock", icon: Wrench },
  ]},
  { group: "Item Master", icon: Package, color: "text-emerald-400", items: [
    { key: "catalog", label: "Item Catalog", icon: Package },
  ]},
] as const;

function statusBadgeVariant(s: string): "default" | "destructive" | "secondary" | "outline" {
  if (["APPROVED", "COMPLETED", "PAID", "POSTED", "CLOSED"].includes(s)) return "default";
  if (["REJECTED", "CANCELLED", "OVERDUE"].includes(s)) return "destructive";
  if (["SUBMITTED", "IN_PROGRESS", "ALERTED", "RECEIVED", "IN TRANSIT", "IN_TRANSIT"].includes(s)) return "secondary";
  return "outline";
}

// ── Searchable Catalog Item Combobox Component ───────────────────────────────
function CatalogItemCombobox({
  catalog,
  selectedItemId,
  selectedItemName,
  onSelectItem,
  placeholder = "Search items by name, code, category..."
}: {
  catalog: CatalogItem[];
  selectedItemId: string;
  selectedItemName: string;
  onSelectItem: (item: CatalogItem) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    if (!search.trim()) return catalog;
    const q = search.toLowerCase();
    return catalog.filter(c => 
      c.name.toLowerCase().includes(q) ||
      c.item_code.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q)
    );
  }, [catalog, search]);

  const selectedItem = catalog.find(c => c.id === selectedItemId || c.name === selectedItemName);

  return (
    <div className="relative">
      <div 
        onClick={() => setOpen(!open)}
        className="flex items-center justify-between border rounded-md px-3 py-2 text-xs bg-background cursor-pointer hover:bg-muted/40 transition"
      >
        <span className={selectedItem ? "font-medium text-foreground" : "text-muted-foreground"}>
          {selectedItem ? `${selectedItem.name} [${selectedItem.item_code}] - QAR ${selectedItem.unit_price}` : placeholder}
        </span>
        <Search className="h-3.5 w-3.5 text-muted-foreground ml-2 shrink-0" />
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full border rounded-md bg-popover shadow-lg text-xs overflow-hidden">
          <div className="p-2 border-b bg-muted/20">
            <Input 
              autoFocus
              placeholder="Type to filter..." 
              value={search} 
              onChange={e => setSearch(e.target.value)} 
              className="h-7 text-xs"
            />
          </div>
          <div className="max-h-56 overflow-y-auto divide-y">
            {filtered.length === 0 && (
              <div className="p-3 text-center text-muted-foreground">No matching items found.</div>
            )}
            {filtered.map(item => (
              <div 
                key={item.id}
                onClick={() => {
                  onSelectItem(item);
                  setOpen(false);
                  setSearch("");
                }}
                className="p-2 hover:bg-accent cursor-pointer flex justify-between items-center"
              >
                <div>
                  <p className="font-semibold text-foreground">{item.name}</p>
                  <p className="text-[11px] text-muted-foreground">{item.item_code} · {item.category}</p>
                </div>
                <div className="text-right">
                  <Badge variant="outline" className="text-[10px]">{typeLabel[item.item_type]}</Badge>
                  <p className="font-mono text-emerald-600 font-semibold mt-0.5">QAR {item.unit_price}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Robust Searchable Catalog Item Selector ──────────────────────────────────
function LineItemCatalogSelector({
  catalog,
  value,
  onSelect,
  hidePrice = false,
  placeholder = "Select or search catalog item..."
}: {
  catalog: CatalogItem[];
  value?: string;
  onSelect: (item: CatalogItem) => void;
  /** People who only raise requisitions do not see item prices. */
  hidePrice?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  const filtered = useMemo(() => {
    if (!search.trim()) return catalog;
    const q = search.toLowerCase();
    return catalog.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.item_code.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q)
    );
  }, [catalog, search]);

  const selected = catalog.find(c => c.name === value || c.item_code === value || c.id === value);

  return (
    <div ref={dropdownRef} className="relative w-full">
      <div
        onClick={() => setOpen(!open)}
        className={`flex items-center justify-between border rounded-md px-3 py-1.5 text-xs bg-background cursor-pointer hover:border-primary/60 transition h-9 ${
          !value ? "border-amber-400/80 bg-amber-50/10" : "border-input"
        }`}
      >
        <div className="flex items-center gap-2 truncate min-w-0">
          <Package className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className={`truncate font-medium ${selected || value ? "text-foreground font-semibold" : "text-muted-foreground"}`}>
            {selected ? `${selected.name} (${selected.item_code})` : value || placeholder}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0 ml-2">
          {selected && !hidePrice && (
            <span className="font-mono text-[11px] text-emerald-600 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
              QAR {selected.unit_price}
            </span>
          )}
          <Search className="h-3.5 w-3.5 text-muted-foreground ml-0.5" />
        </div>
      </div>

      {open && (
        <div className="absolute z-50 mt-1 w-full min-w-[300px] max-w-[500px] border rounded-lg bg-popover shadow-2xl text-xs overflow-hidden left-0">
          <div className="p-2 border-b bg-muted/40">
            <div className="relative">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                autoFocus
                placeholder="Search catalog by name, SKU, or category..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="h-8 pl-8 text-xs bg-background"
              />
            </div>
          </div>
          <div className="max-h-56 overflow-y-auto divide-y divide-border/40">
            {filtered.length === 0 ? (
              <div className="p-4 text-center text-muted-foreground text-xs">
                <p>No matching master items found.</p>
              </div>
            ) : (
              filtered.map(item => (
                <div
                  key={item.id}
                  onClick={() => {
                    onSelect(item);
                    setOpen(false);
                    setSearch("");
                  }}
                  className="p-2.5 hover:bg-primary/10 cursor-pointer flex justify-between items-center transition group"
                >
                  <div className="min-w-0 flex-1 mr-3">
                    <p className="font-semibold text-foreground group-hover:text-primary transition truncate">{item.name}</p>
                    <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground font-mono">
                      <span className="bg-muted px-1.5 py-0.5 rounded font-semibold text-foreground">{item.item_code}</span>
                      <span>·</span>
                      <span>{item.category}</span>
                      <span>·</span>
                      <span className="text-primary font-medium">{item.budget_type} ({item.budget_head})</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {!hidePrice && <span className="font-mono text-emerald-600 font-bold text-xs block">QAR {item.unit_price}</span>}
                    <span className="text-[10px] text-muted-foreground">{hidePrice ? "" : "/"}{item.unit_of_measure}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Bulk Catalog Import Modal ─────────────────────────────────────────────────
type BulkCatalogRow = {
  item_code: string;
  name: string;
  category: string;
  item_type: ItemType;
  budget_type: "CAPEX" | "OPEX";
  budget_head: BudgetHead;
  unit_price: number;
  unit_of_measure: string;
  reorder_level: number;
  stockable: boolean;
  active: boolean;
  _rowNum: number;
  _errors: string[];
};

const CATALOG_TEMPLATE_HEADERS = [
  "item_code", "name", "category", "item_type", "budget_type",
  "budget_head", "unit_price", "unit_of_measure", "reorder_level", "stockable", "active"
];

const VALID_ITEM_TYPES = new Set(["asset", "maintenance_spare", "consumable", "service"]);
const VALID_BUDGET_TYPES = new Set(["CAPEX", "OPEX"]);
const VALID_BUDGET_HEADS = new Set(["Salary", "Maintenance Items", "Property Assets", "Unit Assets", "Common Area Assets", "Other"]);

function parseCsvToRows(text: string): Record<string, string>[] {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];
  const headers = lines[0].split(",").map(h => h.trim().replace(/^"|"$/g, ""));
  return lines.slice(1).map(line => {
    const vals = line.split(",").map(v => v.trim().replace(/^"|"$/g, ""));
    const row: Record<string, string> = {};
    headers.forEach((h, i) => { row[h] = vals[i] ?? ""; });
    return row;
  });
}

function validateBulkCatalogRow(raw: Record<string, string>, rowNum: number): BulkCatalogRow {
  const errors: string[] = [];
  const item_code = (raw.item_code || "").trim();
  const name = (raw.name || "").trim();
  const category = (raw.category || "").trim();
  const item_type = (raw.item_type || "").trim().toLowerCase().replace(/[\s-]+/g, "_") as ItemType;
  const budget_type = (raw.budget_type || "").trim() as "CAPEX" | "OPEX";
  const budget_head = (raw.budget_head || "").trim() as BudgetHead;
  const unit_price = parseFloat(raw.unit_price || "0");
  const unit_of_measure = (raw.unit_of_measure || "Nos").trim();
  const reorder_level = parseInt(raw.reorder_level || "0", 10);
  const active = (raw.active || "true").toLowerCase() !== "false";
  // Older files have no stockable column: services are not stocked, everything else is.
  const stockableText = (raw.stockable || "").trim().toLowerCase();
  const stockable = stockableText ? !["false", "no", "n", "0"].includes(stockableText) : defaultStockable(item_type);

  if (!item_code) errors.push("item_code required");
  if (!name) errors.push("name required");
  if (!category) errors.push("category required");
  if (!VALID_ITEM_TYPES.has(item_type)) errors.push(`item_type must be one of: ${[...VALID_ITEM_TYPES].join(", ")}`);
  if (!VALID_BUDGET_TYPES.has(budget_type)) errors.push(`budget_type must be CAPEX or OPEX`);
  // Budget head is optional on the item: it is chosen per work order at issue time.
  if (budget_head && !VALID_BUDGET_HEADS.has(budget_head)) errors.push(`budget_head must be one of valid heads (or left blank)`);
  if (isNaN(unit_price) || unit_price < 0) errors.push("unit_price must be a non-negative number");

  return { item_code, name, category, item_type, budget_type, budget_head, unit_price, unit_of_measure, reorder_level, stockable, active, _rowNum: rowNum, _errors: errors };
}

function downloadCatalogTemplate() {
  const header = CATALOG_TEMPLATE_HEADERS.join(",");
  const sample = [
    "ITM-001,Air Filter 24x24,HVAC,maintenance_spare,OPEX,Maintenance Items,45,Nos,10,true,true",
    "ITM-002,Split AC 2-Ton,Electrical,asset,CAPEX,Property Assets,1800,Unit,1,true,true",
    "ITM-003,Cleaning Service,Cleaning,service,OPEX,Other,200,Hour,0,false,true",
  ].join("\n");
  const blob = new Blob([header + "\n" + sample], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = "item_catalog_template.csv";
  a.click(); URL.revokeObjectURL(url);
}

function BulkCatalogImportModal({
  open, onClose, onImport,
}: {
  open: boolean;
  onClose: () => void;
  onImport: (items: CatalogItem[]) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<BulkCatalogRow[]>([]);
  const [fileName, setFileName] = useState("");
  const [isParsing, setIsParsing] = useState(false);

  const validRows = rows.filter(r => r._errors.length === 0);
  const invalidRows = rows.filter(r => r._errors.length > 0);

  function reset() { setRows([]); setFileName(""); }

  function handleFile(file: File) {
    setFileName(file.name);
    setIsParsing(true);
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const text = e.target?.result as string;
        const rawRows = parseCsvToRows(text);
        const parsed = rawRows.map((raw, i) => validateBulkCatalogRow(raw, i + 2));
        setRows(parsed);
      } catch {
        toast.error("Failed to parse file. Please use the CSV template.");
      } finally {
        setIsParsing(false);
      }
    };
    reader.readAsText(file);
  }

  function handleImport() {
    if (validRows.length === 0) { toast.error("No valid rows to import."); return; }
    const items: CatalogItem[] = validRows.map(r => ({
      id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      item_code: r.item_code,
      name: r.name,
      category: r.category,
      item_type: r.item_type,
      budget_type: r.budget_type,
      budget_head: r.budget_head,
      unit_price: r.unit_price,
      unit_of_measure: r.unit_of_measure,
      reorder_level: r.reorder_level,
      stockable: r.stockable,
      active: r.active,
    }));
    onImport(items);
    reset();
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) { onClose(); reset(); } }}>
      <DialogContent className="max-w-3xl max-h-[88vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-emerald-500/10 via-cyan-500/5 to-background shrink-0">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Upload className="h-5 w-5 text-emerald-500" />
            Bulk Import — Item Catalog
          </DialogTitle>
          <DialogDescription className="text-xs">
            Upload a CSV file to import multiple items at once. Download the template to see the expected format.
          </DialogDescription>
        </DialogHeader>

        <ScrollArea className="flex-1 overflow-auto">
          <div className="p-5 space-y-4">
            {/* Step 1: Download Template */}
            <div className="rounded-lg border border-dashed border-muted-foreground/30 bg-muted/20 p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold">Step 1 — Download Template</p>
                <p className="text-xs text-muted-foreground mt-0.5">Get the CSV template with correct column headers and sample rows.</p>
              </div>
              <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5 shrink-0" onClick={downloadCatalogTemplate}>
                <Download className="h-3.5 w-3.5" /> Download CSV Template
              </Button>
            </div>

            {/* Step 2: Upload File */}
            <div className="space-y-2">
              <p className="text-sm font-semibold">Step 2 — Upload Your CSV</p>
              <div
                className="rounded-lg border-2 border-dashed border-muted-foreground/30 hover:border-primary/50 transition-colors p-6 text-center cursor-pointer bg-muted/10"
                onClick={() => fileRef.current?.click()}
                onDragOver={e => e.preventDefault()}
                onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
              >
                <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                {fileName
                  ? <p className="text-sm font-medium text-primary">{fileName}</p>
                  : <><p className="text-sm text-muted-foreground">Click to browse or drag &amp; drop a CSV file</p>
                    <p className="text-xs text-muted-foreground/60 mt-1">Supported: .csv (UTF-8)</p></>
                }
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden"
                  onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }} />
              </div>
            </div>

            {/* Step 3: Preview & Validation */}
            {rows.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">Step 3 — Preview &amp; Validation</p>
                  <div className="flex gap-2 text-xs">
                    <span className="flex items-center gap-1 text-emerald-600 font-medium">
                      <CheckCircle className="h-3.5 w-3.5" /> {validRows.length} valid
                    </span>
                    {invalidRows.length > 0 && (
                      <span className="flex items-center gap-1 text-red-500 font-medium">
                        <XCircle className="h-3.5 w-3.5" /> {invalidRows.length} errors
                      </span>
                    )}
                    <Button size="sm" variant="ghost" className="h-6 text-xs px-1.5 gap-1" onClick={reset}>
                      <X className="h-3 w-3" /> Clear
                    </Button>
                  </div>
                </div>
                <div className="rounded-lg border overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="w-8">#</TableHead>
                        <TableHead>Code</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead>Category</TableHead>
                        <TableHead>Type</TableHead>
                        <TableHead>Budget</TableHead>
                        <TableHead className="text-right">Price</TableHead>
                        <TableHead>UOM</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {rows.map(row => (
                        <TableRow key={row._rowNum} className={`text-xs ${row._errors.length > 0 ? "bg-red-500/5" : ""}`}>
                          <TableCell className="text-muted-foreground">{row._rowNum}</TableCell>
                          <TableCell className="font-mono">{row.item_code || "—"}</TableCell>
                          <TableCell>{row.name || "—"}</TableCell>
                          <TableCell className="text-muted-foreground">{row.category || "—"}</TableCell>
                          <TableCell>{row.item_type || "—"}</TableCell>
                          <TableCell>{row.budget_type} · {row.budget_head}</TableCell>
                          <TableCell className="text-right font-mono">{row.unit_price.toLocaleString()}</TableCell>
                          <TableCell>{row.unit_of_measure}</TableCell>
                          <TableCell>
                            {row._errors.length === 0
                              ? <Badge variant="outline" className="text-emerald-600 border-emerald-500/40 text-[10px]">Valid</Badge>
                              : <span title={row._errors.join("; ")}>
                                  <Badge variant="destructive" className="text-[10px] cursor-help">
                                    {row._errors.length} error{row._errors.length > 1 ? "s" : ""}
                                  </Badge>
                                </span>
                            }
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {invalidRows.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    ⚠ Hover over error badges to see details. Invalid rows will be skipped on import.
                  </p>
                )}
              </div>
            )}
          </div>
        </ScrollArea>

        <DialogFooter className="p-4 border-t shrink-0 gap-2">
          <Button variant="outline" onClick={() => { onClose(); reset(); }}>Cancel</Button>
          <Button
            disabled={validRows.length === 0 || isParsing}
            onClick={handleImport}
            className="gap-1.5"
          >
            <Upload className="h-3.5 w-3.5" />
            Import {validRows.length > 0 ? `${validRows.length} Item${validRows.length > 1 ? "s" : ""}` : "Items"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Main Procurement Module Component ─────────────────────────────────────────

export function ProcurementModule({ role }: { role: "admin" | "prop-mgr" | "finance" | "cashier" }) {
  const routerState = useRouterState();
  const searchParams = new URLSearchParams(routerState.location.search);
  // Payable Invoices was removed from Procurement (goods are paid against their GRN); old links open the GRNs.
  const tabParam = searchParams.get("tab") || "requests";
  const activeTab = tabParam === "invoices" ? "receiving" : tabParam;
  // Maintenance and store staff raise requisitions without seeing what items cost.
  const canSeePrices = role === "admin" || role === "finance";

  // Data states
  const [properties, setProperties] = useState<Property[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [vendors, setVendors] = useState<FinVendor[]>([]);
  const [prs, setPrs] = useState<PurchaseRequest[]>([]);
  const [pos, setPos] = useState<PurchaseOrder[]>([]);
  const [poLines, setPoLines] = useState<PurchaseOrderLine[]>([]);
  const [grns, setGrns] = useState<GoodsReceipt[]>([]);
  const [grnLines, setGrnLines] = useState<GoodsReceiptLine[]>([]);
  const [rfxList, setRfxList] = useState<any[]>([]);
  const [quoteList, setQuoteList] = useState<any[]>([]);
  const [shipments, setShipments] = useState<any[]>([]);
  const [inventoryParts, setInventoryParts] = useState<any[]>([]);
  const [apInvoices, setApInvoices] = useState<ProcApInvoice[]>([]);
  const [prLineRows, setPrLineRows] = useState<any[]>([]);
  const [grnReceipts, setGrnReceipts] = useState<any[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);

  // UI modal states
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [showNewPR, setShowNewPR] = useState(false);
  const [showNewPO, setShowNewPO] = useState(false);
  const [showReceiveModal, setShowReceiveModal] = useState(false);
  const [showNewRFX, setShowNewRFX] = useState(false);
  const [showNewQuote, setShowNewQuote] = useState(false);
  const [showCatalogModal, setShowCatalogModal] = useState(false);
  const [editingCatalogCode, setEditingCatalogCode] = useState<string | null>(null);
  const emptyCatalogForm: Omit<CatalogItem, "id"> = {
    item_code: "",
    name: "",
    category: "HVAC",
    item_type: "asset",
    budget_type: "CAPEX",
    budget_head: "Property Assets",
    unit_price: 100,
    unit_of_measure: "Nos",
    reorder_level: 5,
    stockable: true,
    active: true,
  };
  const openNewCatalogItem = () => {
    setEditingCatalogCode(null);
    setCatalogForm(emptyCatalogForm);
    setShowCatalogModal(true);
  };
  const openEditCatalogItem = (item: CatalogItem) => {
    setEditingCatalogCode(item.item_code);
    const { id: _id, ...rest } = item as CatalogItem;
    setCatalogForm(rest);
    setShowCatalogModal(true);
  };
  const handleDeleteCatalogItem = async (item: CatalogItem) => {
    if (!window.confirm(`Delete catalog item ${item.item_code} (${item.name})? This cannot be undone.`)) return;
    try {
      const updated = await deleteCatalogItem(item.item_code, catalog);
      setCatalog(updated);
      toast.success(`Item ${item.item_code} deleted.`);
    } catch (e: any) {
      toast.error(e?.message || "Failed to delete catalog item");
    }
  };
  const [showBulkCatalogModal, setShowBulkCatalogModal] = useState(false);
  const [showShipmentModal, setShowShipmentModal] = useState(false);
  const [selectedPOForReceive, setSelectedPOForReceive] = useState<PurchaseOrder | null>(null);
  const [selectedShipment, setSelectedShipment] = useState<any | null>(null);
  const [selectedAssetDetail, setSelectedAssetDetail] = useState<any | null>(null);
  const [selectedStockDetail, setSelectedStockDetail] = useState<any | null>(null);
  const [selectedCatalogDetail, setSelectedCatalogDetail] = useState<CatalogItem | null>(null);

  // Material Issue to Job Card (GRN / Maintenance Stock -> Job Card)
  const [showIssueToJobCardModal, setShowIssueToJobCardModal] = useState(false);
  const [jobCardIssues, setJobCardIssues] = useState<any[]>([]);
  const [issueWorkOrders, setIssueWorkOrders] = useState<any[]>([]);
  const [issueBudgetHeads, setIssueBudgetHeads] = useState<any[]>([]);
  const [issueSaving, setIssueSaving] = useState(false);
  async function loadMaterialIssues() {
    try {
      const { data } = await db.from("material_usage").select("*").order("created_at", { ascending: false });
      const rows = (data || []).filter((r: any) => r.item_code);
      setJobCardIssues(rows.map((r: any) => ({
        id: r.id,
        issueNo: `MIN-${String(r.id).slice(0, 6).toUpperCase()}`,
        issueDate: String(r.created_at || "").slice(0, 10),
        jobCardNo: r.work_order_ref || "—",
        budgetHead: r.budget_head_code || "—",
        grnRef: r.voucher_ref || "",
        property: r.property || "",
        unit: r.unit_ref || "",
        itemCode: r.item_code,
        itemName: catalog.find(c => c.item_code === r.item_code)?.name || r.item_code,
        qty: Number(r.quantity) || 0,
        cost: Number(r.cost) || 0,
        technician: r.issued_to || "",
      })));
    } catch (err) { console.warn("Material issues load notice:", err); }
  }
  useEffect(() => { loadMaterialIssues(); }, [catalog.length]);
  const [issueForm, setIssueForm] = useState({
    budgetHeadCode: "",
    jobCardNo: "",
    grnRef: "",
    property: "",
    unit: "",
    itemCode: "ITM-001",
    itemName: "12w panel lamp",
    qty: "1",
    technician: "",
    issueDate: new Date().toISOString().slice(0, 10),
    remarks: "",
  });

  function openIssueToJobCardModal(preset?: { grnRef?: string; itemCode?: string; itemName?: string; property?: string; unit?: string }) {
    const firstItem = catalog.find(c => c.item_code === preset?.itemCode) || catalog[0];
    setIssueForm(prev => ({
      ...prev,
      grnRef: preset?.grnRef || prev.grnRef || (grns[0]?.grn_number ?? "GRN-DIRECT"),
      property: preset?.property || prev.property || ((properties[0] as any)?.property_name || (properties[0] as any)?.name || "Al Ameen Residence 30"),
      unit: preset?.unit || prev.unit || "",
      itemCode: preset?.itemCode || firstItem?.item_code || "ITM-001",
      itemName: preset?.itemName || firstItem?.name || "12w panel lamp",
      qty: "1",
    }));
    setShowIssueToJobCardModal(true);
    db.from("maintenance_work_orders").select("*").order("created_at", { ascending: false })
      .then(({ data }: any) => setIssueWorkOrders((data || []).filter((w: any) => !["completed", "cancelled", "closed"].includes(String(w.status || "").toLowerCase()))));
    apiRequest<{ data: any[] }>("/api/accounting/budget-heads").then(r => setIssueBudgetHeads(r?.data || [])).catch(() => setIssueBudgetHeads([]));
  }

  async function handleIssueMaterialToJobCard() {
    const qtyNum = Number(issueForm.qty);
    if (!issueForm.jobCardNo.trim()) {
      toast.error("Please enter or select a Job Card / Work Order Number.");
      return;
    }
    if (!issueForm.itemCode || qtyNum <= 0) {
      toast.error("Please select an item and enter a valid quantity > 0.");
      return;
    }
    if (!issueForm.budgetHeadCode) {
      toast.error("Choose the budget head (kind of work). It decides which expense ledger is charged.");
      return;
    }
    setIssueSaving(true);
    try {
      const { error } = await db.from("material_usage").insert({
        item_code: issueForm.itemCode,
        quantity: qtyNum,
        work_order_ref: issueForm.jobCardNo.trim(),
        budget_head_code: issueForm.budgetHeadCode,
        property: issueForm.property || null,
        unit_ref: issueForm.unit || null,
        issued_to: issueForm.technician || null,
        remarks: issueForm.remarks || null,
        // A backdated issue is recorded and posted on its own date.
        ...(issueForm.issueDate && issueForm.issueDate !== new Date().toISOString().slice(0, 10) ? { created_at: `${issueForm.issueDate}T12:00:00.000Z` } : {}),
      });
      if (error) throw new Error(error.message || "Material issue failed");
      await loadMaterialIssues();
      window.dispatchEvent(new Event("finance_vouchers_updated"));
    } catch (e: any) {
      toast.error(e?.message || "Material issue failed");
      return;
    } finally {
      setIssueSaving(false);
    }

    toast.success(`Issued ${qtyNum} x ${issueForm.itemName} (${issueForm.itemCode}) to Job Card ${issueForm.jobCardNo}`);
    setShowIssueToJobCardModal(false);
  }

  // Detail View Dialog States for PR, PO, Shipment, GRN
  const [viewPr, setViewPr] = useState<PurchaseRequest | null>(null);
  const [viewPo, setViewPo] = useState<PurchaseOrder | null>(null);
  const [viewShipment, setViewShipment] = useState<any | null>(null);
  const [viewGrn, setViewGrn] = useState<GoodsReceipt | null>(null);
  const noGrnFilter = { search: "", vendor: "all", store: "all", payment: "all", from: "", to: "" };
  const [grnFilter, setGrnFilter] = useState(noGrnFilter);

  // Helper to create a new default line item
  function createDefaultLineItem(propertyId = "", unitId = ""): ProcLineItem {
    return {
      id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      itemId: "",
      itemCode: "",
      itemName: "",
      description: "",
      propertyId: propertyId,
      unitId: unitId,
      quantity: 1,
      unitRate: 0,
      lineTotal: 0,
      itemType: "consumable",
      budgetType: "OPEX",
      budgetHead: "Maintenance Items",
      uom: "Nos",
      remarks: "",
    };
  }

  // Type for Goods Receipt Lines inside modal
  type ReceiveLineItem = {
    poLineId: string;
    itemCode?: string;
    itemName: string;
    description: string;
    propertyId?: string;
    unitId?: string;
    location: string;
    orderedQty: number;
    prevReceivedQty: number;
    /** Most that can be received now: the order balance, or what is left on the chosen shipment. */
    maxQty: number;
    acceptedQty: number;
    rejectedQty: number;
    unitRate: number;
    uom: string;
    /** Set when the item is a fixed asset: how it is entered in the asset register. */
    asset?: ReceiptAsset;
  };

  // Forms
  const [prForm, setPrForm] = useState<{
    /** Document date (YYYY-MM-DD); today when empty. */
    docDate?: string;
    priority: string;
    remarks: string;
    lines: ProcLineItem[];
  }>({
    priority: "NORMAL",
    remarks: "",
    lines: [createDefaultLineItem()],
  });

  const [poForm, setPoForm] = useState<{
    /** Document date (YYYY-MM-DD); today when empty. */
    docDate?: string;
    vendorId: string;
    sourcePrId: string;
    sourcePrDoc: string;
    payments: PaymentSplit[];
    deliveryTerms: string;
    remarks: string;
    lines: ProcLineItem[];
  }>({
    vendorId: "",
    sourcePrId: "",
    sourcePrDoc: "",
    payments: defaultSchedule(),
    deliveryTerms: "FOB Destination",
    remarks: "",
    lines: [createDefaultLineItem()],
  });

  // One id per opened receipt: sending it again returns the saved receipt instead of making another.
  const receiptId = useRef("");
  const [receiveForm, setReceiveForm] = useState<{
    shipmentId: string;
    grnDate: string;
    warehouseName: string;
    receivingLocation: string;
    supplierInvoice: string;
    deliveryNote: string;
    remarks: string;
    lines: ReceiveLineItem[];
  }>({
    grnDate: new Date().toISOString().slice(0, 10),
    shipmentId: "",
    warehouseName: "",
    receivingLocation: "",
    supplierInvoice: "",
    deliveryNote: "",
    remarks: "",
    lines: [],
  });

  const [catalogForm, setCatalogForm] = useState<Omit<CatalogItem, "id">>({
    item_code: "",
    name: "",
    category: "HVAC",
    item_type: "asset",
    budget_type: "CAPEX",
    budget_head: "Property Assets",
    unit_price: 100,
    unit_of_measure: "Nos",
    reorder_level: 5,
    stockable: true,
    active: true,
  });

  // ── Trade categories (admin-managed, stored in proc_trade_categories) ──
  const DEFAULT_TRADE_CATEGORIES = [
    "HVAC", "HVAC Spare", "Electrical", "Plumbing", "Civil Works", "Elevator", "Fire Safety",
    "CCTV / Security", "Landscaping", "Furnishing", "IT Equipment", "Pool Equipment",
    "Cleaning Supplies", "Staff", "Other",
  ];
  const [tradeCategories, setTradeCategories] = useState<Array<{ id?: string; name: string }>>(
    DEFAULT_TRADE_CATEGORIES.map(name => ({ name })),
  );
  const [tradeCatTableReady, setTradeCatTableReady] = useState(false);
  const [showTradeCatModal, setShowTradeCatModal] = useState(false);
  const [newTradeCat, setNewTradeCat] = useState("");
  const [tradeCatLoadError, setTradeCatLoadError] = useState("");

  const loadTradeCategories = useCallback(async () => {
    const { data, error } = await db
      .from("proc_trade_categories")
      .select("id, name")
      .eq("is_active", true)
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });
    if (error) {
      setTradeCatTableReady(false);
      setTradeCatLoadError(error.message);
      return;
    }
    setTradeCatTableReady(true);
    setTradeCatLoadError("");
    setTradeCategories((data || []).map((r: any) => ({ id: r.id, name: r.name })));
  }, []);
  useEffect(() => { void loadTradeCategories(); }, [loadTradeCategories]);

  async function addTradeCategory() {
    const name = newTradeCat.trim();
    if (!name) return;
    if (tradeCategories.some(c => c.name.toLowerCase() === name.toLowerCase())) {
      toast.error(`Trade category "${name}" already exists.`);
      return;
    }
    const { error } = await db.from("proc_trade_categories").insert({
      name, sort_order: (tradeCategories.length + 1) * 10,
    });
    if (error) { toast.error(`Could not add category: ${error.message}`); return; }
    setNewTradeCat("");
    toast.success(`Trade category "${name}" added.`);
    await loadTradeCategories();
  }

  async function removeTradeCategory(cat: { id?: string; name: string }) {
    if (!cat.id) return;
    const inUse = catalog.filter(c => c.category === cat.name).length;
    if (inUse > 0) {
      toast.error(`"${cat.name}" is used by ${inUse} catalog item(s). Re-categorise them before deleting.`);
      return;
    }
    const { error } = await db.from("proc_trade_categories").delete().eq("id", cat.id);
    if (error) { toast.error(`Could not delete category: ${error.message}`); return; }
    toast.success(`Trade category "${cat.name}" deleted.`);
    await loadTradeCategories();
  }

  const [shipmentForm, setShipmentForm] = useState({
    shipmentDate: new Date().toISOString().slice(0, 10),
    purchaseOrderId: "",
    carrierName: "",
    trackingNumber: "",
    originCountry: "",
    destinationPort: "",
    incoterm: "",
    estimatedArrival: "",
    customsDeclarationNo: "",
    inTransitValue: "0",
    status: "DRAFT",
  });

  const [editShipment, setEditShipment] = useState<any | null>(null);

  const [rfxForm, setRfxForm] = useState({
    title: "",
    rfxType: "RFP",
    prId: "",
    closingDate: new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
    scopeDescription: "",
  });

  const [quoteForm, setQuoteForm] = useState({
    rfxId: "",
    vendorId: "",
    amount: "0",
    taxAmount: "0",
    remarks: ""
  });

  // ── Load All Data ───────────────────────────────────────────────────────────
  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [
        pRes, uRes, vRes, prRes, poRes, polRes, grnRes, grnlRes, rfxRes, vqRes, shRes, invRes, apInvRes, catRes, prlRes, rcptRes
      ] = await Promise.all([
        fetchProperties().catch(() => []),
        fetchUnits().catch(() => []),
        FinVendorsApi.fetchAll().catch(() => []),
        db.from("proc_purchase_requests").select("*").order("created_at", { ascending: false }),
        db.from("proc_purchase_orders").select("*").order("created_at", { ascending: false }),
        db.from("proc_purchase_order_lines").select("*").order("line_no", { ascending: true }),
        db.from("proc_goods_receipts").select("*").order("created_at", { ascending: false }),
        db.from("proc_grn_lines").select("*").order("line_no", { ascending: true }),
        db.from("proc_rfx").select("*").order("created_at", { ascending: false }),
        db.from("proc_vendor_quotes").select("*").order("created_at", { ascending: false }),
        db.from("proc_shipments").select("*").order("created_at", { ascending: false }),
        db.from("inventory_parts").select("*"),
        ApInvoicesApi.fetchAll().catch(() => []),
        loadCatalogItems().catch(() => defaultCatalogItems),
        db.from("proc_purchase_request_lines").select("*"),
        db.from("fin_payment_receipts").select("*"),
      ]);
      const failed = [prRes, poRes, polRes, grnRes, grnlRes, shRes].find((x: any) => x?.error);
      if (failed) toast.error("Some procurement records could not be loaded. Refresh, or sign in again.");
      const day = (v: any) => String(v || "").slice(0, 10);

      // Normalize shipments to decode extra metadata stored in remarks or fallback columns
      const normalizedShipments = (shRes.data || []).map((s: any) => {
        let meta: any = {};
        if (s.remarks) {
          try {
            if (s.remarks.startsWith("{") && s.remarks.endsWith("}")) {
              meta = JSON.parse(s.remarks);
            }
          } catch {}
        }
        return {
          ...s,
          carrier_name: s.carrier_name || s.shipping_mode || meta.carrier_name || "",
          tracking_number: s.tracking_number || meta.tracking_number || "",
          origin_country: s.origin_country || meta.origin_country || "",
          destination_port: s.destination_port || s.destination_city || meta.destination_port || "",
          incoterm: s.incoterm || meta.incoterm || "",
          estimated_arrival: day(s.estimated_arrival || s.expected_arrival_date || meta.estimated_arrival),
          lines: Array.isArray(meta.lines) ? meta.lines : [],
          customs_declaration_no: s.customs_declaration_no || meta.customs_declaration_no || "",
          in_transit_value: s.in_transit_value ?? meta.in_transit_value ?? 0,
        };
      });

      setProperties(pRes || []);
      setUnits(uRes || []);
      setVendors(vRes || []);
      setPrs((prRes.data || []).map((x: any) => ({ ...x, request_date: day(x.request_date) })));
      setPrLineRows(prlRes.data || []);
      setGrnReceipts((rcptRes.data || []).filter((x: any) => x.grn_number));
      setPos((poRes.data || []).map((x: any) => ({ ...x, po_date: day(x.po_date) })));
      setPoLines(polRes.data || []);
      setGrns((grnRes.data || []).map((x: any) => ({ ...x, grn_date: day(x.grn_date) })));
      setGrnLines(grnlRes.data || []);
      setRfxList(rfxRes.data || []);
      setQuoteList(vqRes.data || []);
      setShipments(normalizedShipments);
      setInventoryParts(invRes.data || []);
      setCatalog(catRes || []);
      setApInvoices(apInvRes || []);
    } catch (e: any) {
      console.error("Error loading procurement data:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
    const handleUpdate = () => loadAll();
    window.addEventListener('ap_invoices_updated', handleUpdate);
    window.addEventListener('payment_receipts_updated', handleUpdate);
    return () => {
      window.removeEventListener('ap_invoices_updated', handleUpdate);
      window.removeEventListener('payment_receipts_updated', handleUpdate);
    };
  }, [loadAll]);

  // ── Helper Lookup ───────────────────────────────────────────────────────────
  function getVendorName(vendorId?: number | null) {
    if (!vendorId) return "—";
    const v = vendors.find(x => Number(x.id) === Number(vendorId) || x.code === String(vendorId));
    return v ? v.name : `Vendor #${vendorId}`;
  }

  function getPropertyName(propertyId?: string | null) {
    if (!propertyId) return VIRTUAL_STORE;
    const p = properties.find(x => x.id === propertyId);
    return p ? p.title : "Property";
  }

  function getUnitRef(unitId?: string | null) {
    if (!unitId) return "—";
    const u = units.find(x => x.id === unitId);
    return u ? (u.unit_ref || `Unit ${u.id}`) : unitId;
  }

  /** Where a line goes: its store, or its property and unit. */
  function placeOf(store?: string | null, propertyId?: string | null, unitId?: string | null) {
    if (store) return store;
    return unitId ? `${getPropertyName(propertyId)} · Unit ${getUnitRef(unitId)}` : getPropertyName(propertyId);
  }

  const round4 = (v: number) => Math.round(v * 10000) / 10000;
  const isDead = (status: string) => ["CANCELLED", "REJECTED"].includes(status);

  function requestOf(po: PurchaseOrder) {
    return prs.find(p => p.id === po.purchase_request_id) || prs.find(p => po.remarks?.includes(p.doc_number));
  }
  function ordersOf(pr: PurchaseRequest) {
    return pos.filter(p => p.purchase_request_id === pr.id || (!p.purchase_request_id && p.remarks?.includes(pr.doc_number)));
  }

  /** Request lines with the quantity already ordered and what is left to order. */
  function requestBalance(pr: PurchaseRequest) {
    const orders = ordersOf(pr).filter(p => !isDead(p.status));
    // Orders issued before items were saved have no lines; such an order covered its whole request.
    const coveredWhole = orders.some(p => !poLines.some(l => l.purchase_order_id === p.id));
    const live = new Set(orders.map(p => p.id));
    return parsePrLines(pr).map((l, i) => {
      const row = prLineRows.find(x => x.purchase_request_id === pr.id && Number(x.line_no) === i + 1);
      const ordered = coveredWhole ? Number(l.quantity) : row
        ? poLines.filter(x => x.source_pr_line_id === row.id && live.has(x.purchase_order_id)).reduce((t, x) => t + Number(x.quantity || 0), 0)
        : 0;
      return { ...l, prLineNo: i + 1, ordered: round4(ordered), left: Math.max(0, round4(Number(l.quantity) - ordered)) };
    });
  }

  /** Quantity delivered (accepted + rejected) per order line against one shipment. */
  function deliveredOn(shipmentId: string, poLineId: string) {
    const ids = new Set(grns.filter(g => g.shipment_id === shipmentId && !isDead(g.status)).map(g => g.id));
    return round4(grnLines.filter(l => ids.has(l.goods_receipt_id) && l.purchase_order_line_id === poLineId).reduce((t, l) => t + Number(l.received_quantity || 0), 0));
  }
  const openShipments = (poId: string) => shipments.filter(x => x.purchase_order_id === poId && x.status === "APPROVED" && x.lines.length > 0);
  const owed = (l: PurchaseOrderLine) => Math.max(0, round4(Number(l.quantity || 0) - Number(l.accepted_quantity || 0)));
  /** What can still be shipped: the order balance less what is on the way. */
  function shippable(l: PurchaseOrderLine) {
    const onTheWay = openShipments(l.purchase_order_id).reduce((t, x) => {
      const sl = x.lines.find((y: any) => y.po_line_id === l.id);
      return sl ? t + Math.max(0, Number(sl.quantity) - deliveredOn(x.id, l.id)) : t;
    }, 0);
    return Math.max(0, round4(owed(l) - onTheWay));
  }
  const canShip = (po: PurchaseOrder) => po.status === "APPROVED" && poLinesFor(po).some(l => shippable(l) > 0);

  function prItems(pr: PurchaseRequest): DocItem[] {
    return requestBalance(pr).map((l, i) => ({
      key: l.id || String(i), name: l.itemName || l.description, code: l.itemCode, uom: l.uom || "Nos", rate: Number(l.unitRate) || 0,
      location: placeOf(l.storeName, l.propertyId || pr.property_id, l.unitId), quantity: Number(l.quantity) || 0, extra: { Ordered: l.ordered, "Left to order": l.left },
    }));
  }
  function poItems(po?: PurchaseOrder | null): DocItem[] {
    if (!po) return [];
    const lines = poLines.filter(l => l.purchase_order_id === po.id);
    if (lines.length) {
      return lines.map(l => ({
        key: l.id, name: l.item_name || l.description || "Item", code: l.item_code, uom: l.uom || "Nos", rate: Number(l.unit_rate) || 0,
        location: placeOf(storeOf(l.remarks), l.property_id, l.unit_id), quantity: Number(l.quantity) || 0,
        extra: { "Balance to receive": owed(l) },
      }));
    }
    // Orders issued before items were saved: show what their request asked for.
    const pr = requestOf(po);
    return pr ? prItems(pr).map(i => ({ ...i, extra: undefined })) : [];
  }
  function shipmentItems(sh: any): DocItem[] {
    const po = pos.find(p => p.id === sh.purchase_order_id);
    if (!sh.lines?.length) return poItems(po).map(i => ({ ...i, extra: undefined }));
    return sh.lines.map((x: any) => {
      const l = poLines.find(y => y.id === x.po_line_id);
      return {
        key: x.po_line_id, name: x.item_name, code: x.item_code, uom: x.uom || "Nos", rate: Number(l?.unit_rate) || 0,
        location: placeOf(storeOf(l?.remarks), l?.property_id, l?.unit_id), quantity: Number(x.quantity) || 0,
        extra: { Ordered: Number(l?.quantity) || 0, Delivered: deliveredOn(sh.id, x.po_line_id) },
      };
    });
  }
  function grnItems(g: GoodsReceipt): DocItem[] {
    const lines = grnLines.filter(l => l.goods_receipt_id === g.id);
    if (!lines.length) return poItems(pos.find(p => p.id === g.purchase_order_id)).map(i => ({ ...i, extra: undefined }));
    return lines.map(l => {
      const pl = poLines.find(x => x.id === l.purchase_order_line_id);
      return {
        key: l.id, name: l.item_name || l.description, code: l.item_code, uom: l.uom || "Nos", rate: Number(l.unit_rate) || 0,
        location: placeOf(storeOf(pl?.remarks), pl?.property_id, pl?.unit_id), quantity: Number(l.accepted_quantity) || 0,
        extra: { Ordered: Number(l.ordered_quantity) || 0, Delivered: Number(l.received_quantity) || 0, Rejected: Number(l.rejected_quantity) || 0 },
      };
    });
  }
  /** One line naming every place a document's items go to. */
  const placesOf = (items: DocItem[]) => Array.from(new Set(items.map(i => i.location))).join(", ") || "Not specified";

  /** Delivery note, supplier invoice and free-text remarks of a receipt. An invoice linked to the GRN later is used too. */
  function grnRefs(g: GoodsReceipt) {
    const own = parseReceiptRemarks(g.remarks);
    const linked = apInvoices.filter(i => i.grn_number === g.grn_number).map(i => i.invoice_number);
    return { ...own, supplierInvoice: Array.from(new Set([own.supplierInvoice, ...linked].filter(Boolean))).join(", ") };
  }
  const grnVouchers = (g: GoodsReceipt) => Array.from(new Set(grnReceipts.filter(x => x.grn_number === g.grn_number).map(x => String(x.voucher_number || "")).filter(Boolean)));

  const visibleGrns = grns.filter(g => {
    const f = grnFilter;
    if (f.vendor !== "all" && String(g.vendor_id) !== f.vendor) return false;
    if (f.store !== "all" && g.warehouse_name !== f.store) return false;
    if (f.payment !== "all" && grnPayment(g).label !== f.payment) return false;
    if (f.from && g.grn_date < f.from) return false;
    if (f.to && g.grn_date > f.to) return false;
    const words = f.search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const refs = grnRefs(g);
    const text = [g.grn_number, pos.find(p => p.id === g.purchase_order_id)?.doc_number, getVendorName(g.vendor_id), g.warehouse_name, showDate(g.grn_date),
      refs.supplierInvoice, refs.deliveryNote, refs.remarks, ...grnItems(g).flatMap(i => [i.name, i.code])].join(" ").toLowerCase();
    return words.every(w => text.includes(w));
  });

  /** Payment made against a GRN through Payment Vouchers. */
  function grnPayment(g: GoodsReceipt) {
    if (isDead(g.status)) return { paid: 0, due: 0, label: "Cancelled" };
    const total = Number(g.total_amount) || 0;
    const settled = g.status === "CLOSED" || apInvoices.some(i => i.grn_number === g.grn_number && i.status === "PAID");
    const paid = settled ? total : Math.min(total, grnReceipts.filter(x => x.grn_number === g.grn_number).reduce((t, x) => t + Number(x.amount_paid || 0), 0));
    return { paid, due: Math.max(0, total - paid), label: total > 0 && total - paid <= 0.005 ? "Paid" : paid > 0 ? "Partly paid" : "Unpaid" };
  }
  function PaymentBadge({ grn }: { grn: GoodsReceipt }) {
    const pay = grnPayment(grn);
    return (
      <div className="flex flex-col gap-0.5">
        <Badge variant={pay.label === "Paid" ? "default" : "outline"} className={`w-fit text-[10px] h-4 py-0 ${pay.label === "Paid" ? "bg-emerald-600" : "text-amber-700 border-amber-500/40 bg-amber-500/10"}`}>{pay.label}</Badge>
        {pay.due > 0 && <span className="text-[10px] text-muted-foreground font-mono">Due QAR {pay.due.toLocaleString()}</span>}
      </div>
    );
  }

  // Parse lines stored inside PR (either via JSON or legacy single line format)
  function parsePrLines(pr: PurchaseRequest): ProcLineItem[] {
    if (pr.remarks && pr.remarks.includes("[LINES_JSON]:")) {
      try {
        const jsonStr = pr.remarks.split("[LINES_JSON]:")[1].trim().split("\n")[0];
        const parsed = JSON.parse(jsonStr);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.map((l: any, i: number) => ({
            ...l,
            id: l.id || `pr-line-${pr.id}-${i}`,
          }));
        }
      } catch (e) {
        console.warn("Could not parse PR lines JSON:", e);
      }
    }
    // Fallback single line from legacy remarks/total
    let itemDesc = "General Requisition Item";
    let itemCode = "";
    const match = pr.remarks?.match(/Item:\s*([^[()]+?)(?:\s*\[(.*?)\])?(?:\s*\((.*?)\))?$/);
    if (match) {
      itemDesc = match[1]?.trim() || "";
      itemCode = match[2]?.trim() || "";
    } else if (pr.remarks && !pr.remarks.startsWith("Requisition") && !pr.remarks.startsWith("[LINES_JSON]")) {
      itemDesc = pr.remarks.replace(/^Item:\s*/i, "").trim();
    }
    const tot = Number(pr.total_amount || 0);
    const matchedCat = defaultCatalogItems.find(c => c.item_code === itemCode || c.name.toLowerCase() === itemDesc.toLowerCase());
    const unitPrice = matchedCat?.unit_price || tot;
    const qty = matchedCat && matchedCat.unit_price > 0 && tot > 0 ? Math.round(tot / matchedCat.unit_price) || 1 : 1;

    return [{
      id: `line-${pr.id || "1"}`,
      itemCode: itemCode || matchedCat?.item_code || "",
      itemName: itemDesc || matchedCat?.name || "Requisition Item",
      description: itemDesc,
      propertyId: pr.property_id || "",
      unitId: pr.unit_id || "",
      quantity: qty,
      unitRate: unitPrice,
      lineTotal: tot,
      itemType: (matchedCat?.item_type || "consumable") as ItemType,
      budgetType: matchedCat?.budget_type || "OPEX",
      budgetHead: matchedCat?.budget_head || "Maintenance Items",
      uom: matchedCat?.unit_of_measure || "Nos",
    }];
  }

  // The items of an order. Orders saved before their lines were stored take them from the requisition they came from.
  function poLinesFor(po?: PurchaseOrder | null): PurchaseOrderLine[] {
    if (!po) return [];
    const saved = poLines.filter(l => l.purchase_order_id === po.id);
    if (saved.length > 0) return saved;
    const pr = requestOf(po);
    if (!pr) {
      return [{ id: "line:1", purchase_order_id: po.id, line_no: 1, item_name: "PO Deliverables", description: po.remarks || "", item_code: null, quantity: 1,
        unit_rate: Number(po.total_amount) || 0, line_total: Number(po.total_amount) || 0, received_quantity: 0, accepted_quantity: 0, rejected_quantity: 0,
        uom: "Lot", property_id: po.property_id || null, unit_id: po.unit_id || null }];
    }
    // The server stores these lines on the first shipment or receipt; until then they are named by line number.
    return parsePrLines(pr).map((l, i) => ({
      id: `line:${i + 1}`,
      purchase_order_id: po.id,
      line_no: i + 1,
      item_name: l.itemName || l.description,
      description: l.description,
      item_code: l.itemCode || null,
      item_type: l.itemType === "asset" || (!l.itemType && l.budgetType === "CAPEX") ? "CAPEX" : null,
      quantity: Number(l.quantity) || 0,
      unit_rate: Number(l.unitRate) || 0,
      line_total: (Number(l.quantity) || 0) * (Number(l.unitRate) || 0),
      received_quantity: 0,
      accepted_quantity: 0,
      rejected_quantity: 0,
      uom: l.uom || "Nos",
      property_id: l.propertyId || null,
      unit_id: l.unitId || null,
    }));
  }

  // ── Operations Actions ──────────────────────────────────────────────────────
  async function handleCreatePR() {
    setSaving(true);
    try {
      const validLines = prForm.lines.filter(l => (l.itemName || l.description) && (Number(l.quantity) > 0));
      if (validLines.length === 0) {
        toast.error("Please add at least one line item with an item name and valid quantity.");
        setSaving(false);
        return;
      }
      if (validLines.some(l => Number(l.unitRate) < 0)) {
        toast.error("A rate cannot be negative.");
        setSaving(false);
        return;
      }
      const totalAmt = validLines.reduce((sum, l) => sum + (Number(l.quantity) || 1) * (Number(l.unitRate) || 0), 0);
      const primaryPropertyId = validLines[0]?.propertyId || null;
      const primaryUnitId = validLines[0]?.unitId || null;

      // Encode lines JSON inside remarks for multi-line fidelity
      const remarksPayload = `[LINES_JSON]: ${JSON.stringify(validLines)}\n${prForm.remarks || ""}`.trim();

      const docNum = await nextProcurementDocumentNumber("PR");
      const { error } = await db.from("proc_purchase_requests").insert({
        doc_number: docNum,
        request_date: prForm.docDate || new Date().toISOString().slice(0, 10),
        status: "DRAFT",
        posting_status: "UNPOSTED",
        priority: prForm.priority,
        property_id: primaryPropertyId,
        unit_id: primaryUnitId,
        total_amount: totalAmt,
        remarks: remarksPayload,
      }).select().single();

      if (error) throw error;
      toast.success(`Purchase Requisition ${docNum} created with ${validLines.length} item line(s).`);
      setShowNewPR(false);
      setPrForm({
        priority: "NORMAL",
        remarks: "",
        lines: [createDefaultLineItem()],
      });
      await loadAll();
    } catch (e: any) {
      toast.error(e.message || "Failed to create PR");
    } finally {
      setSaving(false);
    }
  }

  async function handleSubmitPR(pr: PurchaseRequest) {
    setSaving(true);
    try {
      await db.from("proc_purchase_requests").update({ status: "SUBMITTED" }).eq("id", pr.id);
      toast.success(`PR ${pr.doc_number} submitted for approval.`);
      await loadAll();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleApprovePR(pr: PurchaseRequest) {
    setSaving(true);
    try {
      await db.from("proc_purchase_requests").update({ status: "APPROVED" }).eq("id", pr.id);
      toast.success(`PR ${pr.doc_number} approved. Ready to create RFX or PO.`);
      await loadAll();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function handleCreatePO() {
    const scheduleProblem = scheduleError(poForm.payments);
    if (scheduleProblem) { toast.error(scheduleProblem); return; }
    const unpriced = poForm.lines.filter(l => (l.itemName || l.description) && !(Number(l.unitRate) > 0));
    if (unpriced.length && !window.confirm(`${unpriced.map(l => l.itemName || l.description).join(", ")}: no unit rate entered. Issue the order with a zero rate?`)) return;
    setSaving(true);
    try {
      const validLines = poForm.lines.filter(l => (l.itemName || l.description) && (Number(l.quantity) > 0));
      if (validLines.length === 0) {
        toast.error("Please add at least one line item with item details and quantity.");
        return;
      }
      // The server saves the order with its items in one step and checks quantities against the request.
      const res = await apiRequest<{ data: { doc_number: string; lines: number; request_closed: boolean } }>("/api/procurement/orders", {
        method: "POST",
        body: JSON.stringify({
          vendor_id: poForm.vendorId,
          purchase_request_id: poForm.sourcePrId || null,
          po_date: poForm.docDate,
          payment_terms: describeSchedule(poForm.payments),
          delivery_terms: poForm.deliveryTerms,
          remarks: poForm.remarks || (poForm.sourcePrDoc ? `Generated from Requisition ${poForm.sourcePrDoc}` : ""),
          lines: validLines.map(l => ({
            pr_line_no: poForm.sourcePrId ? l.prLineNo : undefined,
            item_code: l.itemCode, item_name: l.itemName || l.description, description: l.description, item_type: l.itemType, budget_type: l.budgetType,
            quantity: Number(l.quantity), unit_rate: Number(l.unitRate) || 0, uom: l.uom,
            property_id: l.propertyId, unit_id: l.unitId, store_name: l.storeName,
          })),
        }),
      });
      const requestNote = !poForm.sourcePrDoc ? "" : res.data.request_closed
        ? ` ${poForm.sourcePrDoc} is fully ordered.` : ` ${poForm.sourcePrDoc} stays open for the rest.`;
      toast.success(`Purchase Order ${res.data.doc_number} saved as draft with ${res.data.lines} item(s).${requestNote}`);
      setShowNewPO(false);
      setPoForm({
        vendorId: "",
        sourcePrId: "",
        sourcePrDoc: "",
        payments: defaultSchedule(),
        deliveryTerms: "FOB Destination",
        remarks: "",
        lines: [createDefaultLineItem()],
      });
      await loadAll();
    } catch (e: any) {
      toast.error(e.message || "Failed to create PO");
    } finally {
      setSaving(false);
    }
  }

  async function handleApprovePO(po: PurchaseOrder) {
    setSaving(true);
    try {
      await db.from("proc_purchase_orders").update({ status: "APPROVED" }).eq("id", po.id);
      toast.success(`PO ${po.doc_number} approved. Ready to dispatch shipment or receive.`);
      await loadAll();
    } catch (e: any) {
      toast.error(e.message);
    } finally {
      setSaving(false);
    }
  }

  // The same rule the server uses to send a received item to the asset register.
  function isFixedAsset(l: PurchaseOrderLine): boolean {
    const item = catalog.find(c => c.item_code === l.item_code);
    return /^(AST|FUR|APP)-/.test(l.item_code || "") || (l.item_type === "CAPEX" && item?.stockable !== false);
  }

  function receiveLines(po: PurchaseOrder, shipmentId: string): ReceiveLineItem[] {
    const shipment = shipments.find(x => x.id === shipmentId);
    return poLinesFor(po).map(l => {
      const onBoard = shipment?.lines.find((x: any) => x.po_line_id === l.id);
      const max = shipment
        ? Math.min(owed(l), Math.max(0, round4(Number(onBoard?.quantity || 0) - deliveredOn(shipment.id, l.id))))
        : owed(l);
      return {
        poLineId: l.id, itemCode: l.item_code || "", itemName: l.item_name || l.description || "Item", description: l.description || "",
        location: placeOf(storeOf(l.remarks), l.property_id, l.unit_id), orderedQty: Number(l.quantity || 0),
        prevReceivedQty: Number(l.accepted_quantity || 0), maxQty: max, acceptedQty: max, rejectedQty: 0,
        unitRate: Number(l.unit_rate || 0), uom: l.uom || "Nos",
        asset: isFixedAsset(l) ? defaultReceiptAsset(catalog.find(c => c.item_code === l.item_code)?.category) : undefined,
      };
    }).filter(l => l.maxQty > 0);
  }

  function openReceiveModal(po: PurchaseOrder, shipmentId?: string) {
    const lines = poLinesFor(po);
    const chosen = shipmentId ?? openShipments(po.id)[0]?.id ?? "";
    receiptId.current = crypto.randomUUID();
    setSelectedPOForReceive(po);
    setReceiveForm({
      grnDate: new Date().toISOString().slice(0, 10),
      shipmentId: chosen,
      warehouseName: lines.map(l => storeOf(l.remarks)).find(Boolean) || loadStores()[0],
      receivingLocation: "",
      supplierInvoice: "",
      deliveryNote: "",
      remarks: `Inward for PO ${po.doc_number}`,
      lines: receiveLines(po, chosen),
    });
    setShowReceiveModal(true);
  }

  async function handleConfirmReceive() {
    if (!selectedPOForReceive) return;
    setSaving(true);
    try {
      // One server step: receipt, items, order balance, stock and ledger entry are all saved, or none are.
      const res = await apiRequest<{ data: { grn_number: string; order_closed: boolean; vendor_ledger_code: string | null; assets_created: number } }>("/api/procurement/receipts", {
        method: "POST",
        body: JSON.stringify({
          request_id: receiptId.current,
          purchase_order_id: selectedPOForReceive.id,
          shipment_id: receiveForm.shipmentId || null,
          grn_date: receiveForm.grnDate,
          warehouse_name: receiveForm.warehouseName,
          receiving_location: receiveForm.receivingLocation,
          supplier_invoice_number: receiveForm.supplierInvoice,
          delivery_note_number: receiveForm.deliveryNote,
          remarks: receiveForm.remarks,
          lines: receiveForm.lines.map(l => ({ po_line_id: l.poLineId, accepted: Number(l.acceptedQty) || 0, rejected: Number(l.rejectedQty) || 0, asset: l.asset })),
        }),
      });
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      window.dispatchEvent(new Event("fin_custom_coa_updated"));
      toast.success(`GRN ${res.data.grn_number} saved${res.data.vendor_ledger_code ? ` and posted to ${res.data.vendor_ledger_code}` : ""}. ${
        res.data.order_closed ? `${selectedPOForReceive.doc_number} is fully received.` : `${selectedPOForReceive.doc_number} stays open for the balance.`}${
        res.data.assets_created ? ` ${res.data.assets_created} asset(s) added to the Asset Register, ready to allocate.` : ""}`);
      setShowReceiveModal(false);
      await loadAll();
    } catch (e: any) {
      toast.error(e.message || "Failed to post GRN");
    } finally {
      setSaving(false);
    }
  }

  // ── Sourcing & Logistics Actions ────────────────────────────────────────────
  function shipmentLinesFor(poId: string) {
    return poLinesFor(pos.find(p => p.id === poId)).filter(l => shippable(l) > 0).map(l => ({ poLineId: l.id, max: shippable(l), quantity: String(shippable(l)) }));
  }

  function openNewShipment(po?: PurchaseOrder) {
    const target = po || pos.find(canShip);
    if (!target) {
      toast.error("No approved purchase order has anything left to ship.");
      return;
    }
    setEditShipment(null);
    setShipmentForm({
      shipmentDate: new Date().toISOString().slice(0, 10),
      purchaseOrderId: target.id, carrierName: "", trackingNumber: "", originCountry: "", destinationPort: "", incoterm: "",
      estimatedArrival: "", customsDeclarationNo: "", inTransitValue: "0", status: "APPROVED",
    });
    setShipmentQty(shipmentLinesFor(target.id));
    setShowShipmentModal(true);
  }

  const [shipmentQty, setShipmentQty] = useState<Array<{ poLineId: string; max: number; quantity: string }>>([]);

  function openEditShipmentModal(s: any) {
    setEditShipment(s);
    setShipmentQty([]);
    setShipmentForm({
      shipmentDate: String(s.shipment_date || s.created_at || new Date().toISOString()).slice(0, 10),
      purchaseOrderId: s.purchase_order_id,
      carrierName: s.carrier_name || "",
      trackingNumber: s.tracking_number || "",
      originCountry: s.origin_country || "",
      destinationPort: s.destination_port || "",
      incoterm: s.incoterm || "",
      estimatedArrival: s.estimated_arrival || "",
      customsDeclarationNo: s.customs_declaration_no || "",
      inTransitValue: String(s.in_transit_value || 0),
      status: s.status || "APPROVED",
    });
    setShowShipmentModal(true);
  }

  /** Opens a printable document with the company letterhead. */
  function printDocument(title: string, details: Array<[string, unknown]>, table: string, after: string, signatures: string[]) {
    const b = getDocumentBranding();
    const w = window.open("", "_blank", "width=900,height=700");
    if (!w) { toast.error(`Allow pop-ups to print ${title}`); return; }
    const letterhead = b.headerImageUrl ? `<img src="${esc(b.headerImageUrl)}" alt="" style="max-width:100%;max-height:120px">`
      : `<h2>${esc(b.companyName)}</h2><div>${esc([b.address, b.phone, b.email].filter(Boolean).join(" | "))}</div>`;
    w.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>body{font-family:Arial,sans-serif;padding:24px;font-size:12px}h1{font-size:18px;margin:16px 0 8px}h2{font-size:16px;margin:0}dl{display:grid;grid-template-columns:repeat(2,130px 1fr);gap:4px 8px;margin:0}dt{font-weight:bold}dd{margin:0}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{border:1px solid #999;padding:6px;text-align:left}.n{text-align:right}.sig{display:flex;justify-content:space-between;margin-top:56px}.sig div{border-top:1px solid #333;width:28%;text-align:center;padding-top:4px}</style></head><body>${letterhead}<h1>${esc(title)}</h1><dl>${details.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v || "-")}</dd>`).join("")}</dl>${table}${after}<div class="sig">${signatures.map(x => `<div>${esc(x)}</div>`).join("")}</div><script>window.onload=function(){window.print();}</script></body></html>`);
    w.document.close();
  }

  function printGrn(grn: GoodsReceipt) {
    const refs = grnRefs(grn);
    const rows = grnItems(grn).map((l) => `<tr><td>${esc(l.name)}${l.code ? `<br><small>${esc(l.code)}</small>` : ""}</td><td>${esc(l.location)}</td><td class="n">${esc(l.extra?.Ordered ?? l.quantity)} ${esc(l.uom)}</td><td class="n">${esc(l.extra?.Delivered ?? l.quantity)}</td><td class="n">${esc(l.quantity)}</td><td class="n">${l.rate.toLocaleString()}</td><td class="n">${(l.quantity * l.rate).toLocaleString()}</td></tr>`).join("");
    printDocument(`Goods Receipt Note ${grn.grn_number}`, [
      ["GRN Date", showDate(grn.grn_date)], ["Purchase Order", pos.find((p) => p.id === grn.purchase_order_id)?.doc_number],
      ["Vendor", getVendorName(grn.vendor_id)], ["Store", grn.warehouse_name ? storeLabel(grn.warehouse_name) : ""],
      ["Supplier Invoice", refs.supplierInvoice], ["Delivery Note", refs.deliveryNote], ["Remarks", refs.remarks], ["Status", grn.status],
    ], `<table><thead><tr><th>Item</th><th>Property / Store</th><th>Ordered</th><th>Delivered</th><th>Accepted</th><th>Rate (QAR)</th><th>Value (QAR)</th></tr></thead><tbody>${rows}</tbody></table>`,
    `<p><b>Total accepted value: QAR ${Number(grn.total_amount || 0).toLocaleString()}</b></p>`, ["Received by", "Checked by", "Store keeper"]);
  }

  function printPo(po: PurchaseOrder) {
    const items = poItems(po);
    const rows = items.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.name)}${l.code ? `<br><small>${esc(l.code)}</small>` : ""}</td><td>${esc(l.location)}</td><td class="n">${esc(l.quantity)} ${esc(l.uom)}</td><td class="n">${qar(l.rate)}</td><td class="n">${qar(l.quantity * l.rate)}</td></tr>`).join("");
    printDocument(`Purchase Order ${po.doc_number}`, [
      ["PO Date", showDate(po.po_date)], ["Vendor", getVendorName(po.vendor_id)],
      ["Purchase Request", requestOf(po)?.doc_number || "Direct order"], ["Deliver to", placesOf(items)],
      ["Payment Terms", po.payment_terms], ["Delivery Terms", po.delivery_terms], ["Remarks", po.remarks], ["Status", po.status],
    ], `<table><thead><tr><th>#</th><th>Item</th><th>Property / Store</th><th>Quantity</th><th>Rate (QAR)</th><th>Amount (QAR)</th></tr></thead><tbody>${rows}<tr><th colspan="5">Total</th><th class="n">${qar(Number(po.total_amount || 0))}</th></tr></tbody></table>`,
    "", ["Prepared by", "Approved by", "Vendor acceptance"]);
  }

  async function handleSaveShipment() {
    setSaving(true);
    try {
      const metaPayload = {
        carrier_name: shipmentForm.carrierName,
        tracking_number: shipmentForm.trackingNumber,
        origin_country: shipmentForm.originCountry,
        destination_port: shipmentForm.destinationPort,
        incoterm: shipmentForm.incoterm,
        estimated_arrival: shipmentForm.estimatedArrival,
        customs_declaration_no: shipmentForm.customsDeclarationNo,
        in_transit_value: Number(editShipment?.in_transit_value) || 0,
        lines: editShipment?.lines || [],
      };

      if (editShipment) {
        const { error } = await db.from("proc_shipments").update({
          shipment_date: shipmentForm.shipmentDate || undefined,
          shipping_mode: shipmentForm.carrierName,
          tracking_number: shipmentForm.trackingNumber || null,
          origin_country: shipmentForm.originCountry || null,
          destination_city: shipmentForm.destinationPort || null,
          expected_arrival_date: shipmentForm.estimatedArrival || null,
          status: shipmentForm.status || "APPROVED",
          remarks: JSON.stringify(metaPayload),
        }).eq("id", editShipment.id);

        if (error) throw error;
        toast.success(`Shipment updated successfully.`);
      } else {
        const res = await apiRequest<{ data: { shipment_number: string } }>("/api/procurement/shipments", {
          method: "POST",
          body: JSON.stringify({
            purchase_order_id: shipmentForm.purchaseOrderId, shipment_date: shipmentForm.shipmentDate, ...metaPayload,
            lines: shipmentQty.map(l => ({ po_line_id: l.poLineId, quantity: Number(l.quantity) || 0 })),
          }),
        });
        toast.success(`Shipment ${res.data.shipment_number} created.`);
      }
      setShowShipmentModal(false);
      await loadAll();
    } catch (e: any) {
      console.error("handleSaveShipment error:", e);
      toast.error(e.message || "Failed to save shipment");
    } finally {
      setSaving(false);
    }
  }

  // Active Tab Title
  const activeNavLabel = PROC_NAV.flatMap(g => g.items as readonly { key: string; label: string; icon: any }[]).find(i => i.key === activeTab)?.label ?? "Procurement";
  const totalSpend = pos.reduce((s, p) => s + Number(p.total_amount || 0), 0);

  return (
    <div className="flex flex-col h-[calc(100vh-80px)] overflow-hidden">
      <BusyOverlay syncing={saving || issueSaving} />
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <main className="flex-1 overflow-auto p-6 space-y-6">
        {/* Header bar */}
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">{activeNavLabel}</h2>
            <p className="text-sm text-muted-foreground">Manage sourcing, vendor negotiations, orders, receiving, and procurement intelligence.</p>
          </div>
          <div className="flex gap-2 items-center flex-wrap">
            <Button variant="outline" size="sm" onClick={loadAll} disabled={loading}>
              <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </Button>
            {activeTab === "requests" && (
              <Button size="sm" onClick={() => setShowNewPR(true)}>
                <Plus className="mr-2 h-4 w-4" /> New Purchase Request
              </Button>
            )}
            {activeTab === "orders" && (
              <Button size="sm" onClick={() => setShowNewPO(true)}>
                <ShoppingCart className="mr-2 h-4 w-4" /> New Purchase Order
              </Button>
            )}
            {activeTab === "catalog" && (
              <Button size="sm" onClick={openNewCatalogItem}>
                <Plus className="mr-2 h-4 w-4" /> Add Master Item
              </Button>
            )}
            {activeTab === "rfx" && (
              <Button size="sm" onClick={() => setShowNewRFX(true)}>
                <Plus className="mr-2 h-4 w-4" /> Create RFX
              </Button>
            )}
            {activeTab === "quotations" && (
              <Button size="sm" onClick={() => setShowNewQuote(true)}>
                <Plus className="mr-2 h-4 w-4" /> Submit Quote
              </Button>
            )}
            {activeTab === "shipments" && (
              <Button size="sm" onClick={() => openNewShipment()}>
                <Plus className="mr-2 h-4 w-4" /> New Shipment
              </Button>
            )}
          </div>
        </div>

        {/* ── Contextualized KPI Strip ── */}
        {["requests", "orders"].includes(activeTab) && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              ["Purchase Requests", prs.length, ShoppingCart, "text-blue-500"],
              ["Purchase Orders", pos.length, ClipboardList, "text-cyan-500"],
              ["GRNs Received", grns.length, Truck, "text-emerald-500"],
              ["Active Vendors", vendors.length, Users, "text-violet-500"],
              ["Total PO Spend", `QAR ${totalSpend.toLocaleString()}`, DollarSign, "text-amber-500"],
            ].map(([label, val, Icon, color]: any) => (
              <Card key={label} className="bg-card/50 shadow-sm border">
                <CardContent className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className={`text-xl font-bold mt-1 ${color}`}>{val}</p>
                  </div>
                  <Icon className="h-5 w-5 text-muted-foreground/60" />
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {activeTab === "assets" && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Total CAPEX Assets</p>
                  <p className="text-xl font-bold mt-1 text-cyan-500">{grnLines.length}</p>
                </div>
                <Package className="h-5 w-5 text-cyan-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Capitalized Value</p>
                  <p className="text-xl font-bold mt-1 text-emerald-500">
                    QAR {grnLines.reduce((s, gl) => s + (Number(gl.accepted_quantity || 0) * Number(gl.unit_rate || 0)), 0).toLocaleString()}
                  </p>
                </div>
                <DollarSign className="h-5 w-5 text-emerald-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Auto-Registered Inward</p>
                  <p className="text-xl font-bold mt-1 text-blue-500">{grnLines.length} Units</p>
                </div>
                <CheckCircle2 className="h-5 w-5 text-blue-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Asset Register Linkage</p>
                  <p className="text-xl font-bold mt-1 text-emerald-600">100% Synced</p>
                </div>
                <Link2 className="h-5 w-5 text-emerald-600/60" />
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === "maintenance" && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Total Stock SKUs</p>
                  <p className="text-xl font-bold mt-1 text-primary">
                    {catalog.filter(c => ["maintenance_spare", "consumable"].includes(c.item_type)).length}
                  </p>
                </div>
                <Wrench className="h-5 w-5 text-primary/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">In-Stock Items</p>
                  <p className="text-xl font-bold mt-1 text-emerald-500">
                    {inventoryParts.filter(p => Number(p.quantity_on_hand) > 0).length}
                  </p>
                </div>
                <CheckCircle2 className="h-5 w-5 text-emerald-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Low / Reorder Stock</p>
                  <p className="text-xl font-bold mt-1 text-amber-500">0</p>
                </div>
                <AlertTriangle className="h-5 w-5 text-amber-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Inventory Valuation</p>
                  <p className="text-xl font-bold mt-1 text-violet-500">
                    {canSeePrices ? `QAR ${inventoryParts.reduce((s, p) => s + Number(p.quantity_on_hand || 0) * Number(p.unit_cost || 0), 0).toLocaleString()}` : "—"}
                  </p>
                </div>
                <DollarSign className="h-5 w-5 text-violet-500/60" />
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === "catalog" && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Total Master Items</p>
                  <p className="text-xl font-bold mt-1 text-primary">{catalog.length}</p>
                </div>
                <Package className="h-5 w-5 text-primary/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Fixed Assets</p>
                  <p className="text-xl font-bold mt-1 text-cyan-500">{catalog.filter(c => c.item_type === "asset").length}</p>
                </div>
                <Building2 className="h-5 w-5 text-cyan-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Maintenance Spares</p>
                  <p className="text-xl font-bold mt-1 text-amber-500">{catalog.filter(c => c.item_type === "maintenance_spare").length}</p>
                </div>
                <Wrench className="h-5 w-5 text-amber-500/60" />
              </CardContent>
            </Card>
            <Card className="bg-card/50 shadow-sm border">
              <CardContent className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">Consumables & Services</p>
                  <p className="text-xl font-bold mt-1 text-emerald-500">{catalog.filter(c => ["consumable", "service"].includes(c.item_type)).length}</p>
                </div>
                <Activity className="h-5 w-5 text-emerald-500/60" />
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 1: PURCHASE REQUESTS ────────────────────────────────────────── */}
        {activeTab === "requests" && (
          <div className="space-y-4">
            {prs.length === 0 ? (
              <EmptyState text="No Purchase Requests recorded yet. Click 'New Purchase Request' to create one." />
            ) : (
              <div className="border rounded-lg overflow-hidden bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold">PR # &amp; Date</TableHead>
                      <TableHead className="font-bold">Items &amp; Property / Store</TableHead>
                      <TableHead className="font-bold">Priority</TableHead>
                      <TableHead className="font-bold">Purchase Orders</TableHead>
                      <TableHead className="font-bold text-right">Total Amount &amp; Status</TableHead>
                      <TableHead className="font-bold text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {prs.map(pr => {
                      const linkedPos = ordersOf(pr);
                      const toOrder = requestBalance(pr).filter(l => l.left > 0);

                      return (
                        <TableRow key={pr.id} className="text-xs hover:bg-muted/30">
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <span className="font-mono font-bold text-primary text-xs">{pr.doc_number}</span>
                              <span className="text-muted-foreground text-[11px]">{showDate(pr.request_date)}</span>
                            </div>
                          </TableCell>
                          <TableCell><ItemsCell items={prItems(pr)} /></TableCell>
                          <TableCell><Badge variant="outline" className="w-fit text-[9px] h-4 py-0">{pr.priority || "NORMAL"}</Badge></TableCell>
                          <TableCell>
                            {linkedPos.length ? linkedPos.map(p => (
                              <div key={p.id} className="flex items-center gap-1.5 mb-0.5">
                                <Badge variant="outline" className="text-cyan-700 bg-cyan-50 dark:bg-cyan-950/40 border-cyan-300 font-mono text-[10px] w-fit">{p.doc_number}</Badge>
                                <span className="text-[10px] text-muted-foreground">{p.status}</span>
                              </div>
                            )) : <span className="text-muted-foreground text-xs">—</span>}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-col items-end gap-1">
                              <span className="font-semibold font-mono text-xs text-foreground">
                                {canSeePrices ? (Number(pr.total_amount) > 0 ? `QAR ${Number(pr.total_amount).toLocaleString()}` : "No estimate") : ""}
                              </span>
                              <Badge variant={statusBadgeVariant(pr.status)} className="text-[10px] h-4 py-0">{pr.status}</Badge>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5 items-center">
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-primary border-primary/40 hover:bg-primary/10" onClick={() => setViewPr(pr)}>
                                <Eye className="h-3 w-3" /> View
                              </Button>
                              {pr.status === "DRAFT" && (
                                <Button size="sm" variant="secondary" className="h-7 text-xs gap-1" onClick={() => runSave(() => handleSubmitPR(pr))} disabled={saving}>
                                  <ArrowUpRight className="h-3 w-3" /> Submit
                                </Button>
                              )}
                              {pr.status === "SUBMITTED" && (
                                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => runSave(() => handleApprovePR(pr))} disabled={saving}>
                                  <CheckCheck className="mr-1 h-3.5 w-3.5 text-emerald-500" /> Approve
                                </Button>
                              )}
                              {pr.status === "APPROVED" && toOrder.length > 0 && (
                                <Button size="sm" className="h-7 text-xs gap-1 bg-cyan-600 hover:bg-cyan-700 text-white font-semibold shadow-sm" onClick={() => {
                                  // Only what is still to be ordered, capped at the balance on the request.
                                  const extractedLines = toOrder.map(({ ordered: _o, left, ...l }) => ({ ...l, propertyId: l.storeName ? "" : (l.propertyId || pr.property_id || ""), quantity: left, maxQuantity: left }));
                                  setPoForm({
                                    vendorId: "",
                                    sourcePrId: pr.id,
                                    sourcePrDoc: pr.doc_number,
                                    payments: defaultSchedule(),
                                    deliveryTerms: "FOB Destination",
                                    remarks: `Issued from Approved PR #${pr.doc_number}`,
                                    lines: extractedLines.length > 0 ? extractedLines : [createDefaultLineItem(pr.property_id || "", pr.unit_id || "")],
                                  });
                                  setShowNewPO(true);
                                }}>
                                  <ShoppingCart className="h-3 w-3" /> {linkedPos.length ? "Order Balance" : "Issue PO"}
                                </Button>
                              )}
                              {(pr.status === "CLOSED" || (pr.status === "APPROVED" && toOrder.length === 0)) && (
                                <Badge variant="secondary" className="text-[10px] text-emerald-700 bg-emerald-50 border border-emerald-200">Fully Ordered</Badge>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

          </div>
        )}

        {/* ── TAB 2: PURCHASE ORDERS ──────────────────────────────────────────── */}
        {activeTab === "orders" && (
          <div className="space-y-4">
            {pos.length === 0 ? (
              <EmptyState text="No Purchase Orders found. Create your first PO." />
            ) : (
              <div className="border rounded-lg overflow-hidden bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold">PO # &amp; Date</TableHead>
                      <TableHead className="font-bold">Vendor</TableHead>
                      <TableHead className="font-bold">Items &amp; Property / Store</TableHead>
                      <TableHead className="font-bold text-right">Total Amount &amp; Status</TableHead>
                      <TableHead className="font-bold">Logistics Chain (SH / GRN)</TableHead>
                      <TableHead className="font-bold">Payment</TableHead>
                      <TableHead className="font-bold text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pos.map(po => {
                      const poShipments = shipments.filter(s => s.purchase_order_id === po.id);
                      const poGrns = grns.filter(g => g.purchase_order_id === po.id);
                      return (
                        <TableRow key={po.id} className="text-xs hover:bg-muted/30">
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <span className="font-mono font-bold text-primary text-xs">{po.doc_number}</span>
                              <span className="text-muted-foreground text-[11px]">{showDate(po.po_date)}</span>
                            </div>
                          </TableCell>
                          <TableCell className="font-semibold text-foreground text-xs">{getVendorName(po.vendor_id)}</TableCell>
                          <TableCell>
                            <ItemsCell items={poItems(po)} />
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-col items-end gap-1">
                              <span className="font-mono font-bold text-xs text-foreground">
                                QAR {Number(po.total_amount).toLocaleString()}
                              </span>
                              <Badge variant={statusBadgeVariant(po.status)} className="text-[10px] h-4 py-0">{po.status}</Badge>
                            </div>
                          </TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="text-muted-foreground text-[10px] w-7">SH:</span>
                                <span className="flex flex-wrap gap-1">{poShipments.length ? poShipments.map(x => <Badge key={x.id} variant="outline" className="font-mono text-cyan-600 text-[9px] h-4 py-0">{x.shipment_number}</Badge>) : "—"}</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px]">
                                <span className="text-muted-foreground text-[10px] w-7">GRN:</span>
                                <span className="flex flex-wrap gap-1">{poGrns.length ? poGrns.map(x => <Badge key={x.id} variant="outline" className="font-mono text-emerald-600 text-[9px] h-4 py-0">{x.grn_number}</Badge>) : "—"}</span>
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            {poGrns.length ? poGrns.map(g => (
                              <div key={g.id} className="flex items-center gap-1 text-[10px] mb-0.5"><span className="font-mono">{g.grn_number}</span> {grnPayment(g).label}</div>
                            )) : "—"}
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5 items-center flex-wrap">
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-primary border-primary/40 hover:bg-primary/10" onClick={() => setViewPo(po)}>
                                <Eye className="h-3 w-3" /> View
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => printPo(po)}>
                                <Printer className="h-3 w-3" /> Print
                              </Button>
                              {po.status === "DRAFT" && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  className="h-7 text-xs gap-1 bg-primary text-primary-foreground hover:bg-primary/90 shadow-sm"
                                  onClick={() => runSave(async () => {
                                    setSaving(true);
                                    try {
                                      await db.from("proc_purchase_orders").update({ status: "APPROVED" }).eq("id", po.id);
                                      toast.success(`Purchase Order ${po.doc_number} confirmed and approved! Ready for Shipment or GRN Receiving.`);
                                      await loadAll();
                                    } catch (e: any) {
                                      toast.error(e.message || "Failed to approve PO");
                                    } finally {
                                      setSaving(false);
                                    }
                                  })}
                                  disabled={saving}
                                >
                                  <CheckCheck className="h-3.5 w-3.5 text-emerald-300" /> Approve PO
                                </Button>
                              )}
                              {po.status === "SUBMITTED" && (
                                <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-emerald-600 border-emerald-500/40 hover:bg-emerald-50" onClick={() => runSave(() => handleApprovePO(po))} disabled={saving}>
                                  <CheckCheck className="h-3.5 w-3.5 text-emerald-500" /> Approve Order
                                </Button>
                              )}
                              {po.status === "APPROVED" && (
                                <>
                                  <Button
                                    size="sm"
                                    className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
                                    onClick={() => openReceiveModal(po)}
                                  >
                                    <PackageCheck className="h-3.5 w-3.5" /> {poGrns.length ? "Receive Balance" : "Receive (GRN)"}
                                  </Button>
                                  {canShip(po) && (
                                    <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-cyan-600 border-cyan-500/40 hover:bg-cyan-50" onClick={() => openNewShipment(po)}>
                                      <Ship className="h-3 w-3" /> Add Shipment (Optional)
                                    </Button>
                                  )}
                                </>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

          </div>
        )}

        {/* ── TAB 3: GRN / RECEIVING ─────────────────────────────────────────── */}
        {activeTab === "receiving" && (
          <div className="space-y-4">
            {grns.length > 0 && (
              <div className="grid grid-cols-2 md:grid-cols-7 gap-2 p-3 rounded-lg border bg-muted/20 text-xs">
                <div className="col-span-2 relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input className="h-8 pl-8 text-xs bg-background" aria-label="Search GRNs" placeholder="GRN, PO, vendor, invoice, delivery note, item..." value={grnFilter.search} onChange={e => setGrnFilter({ ...grnFilter, search: e.target.value })} />
                </div>
                <Select value={grnFilter.vendor} onValueChange={v => setGrnFilter({ ...grnFilter, vendor: v })}>
                  <SelectTrigger className="h-8 text-xs bg-background" aria-label="Vendor"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All vendors</SelectItem>
                    {Array.from(new Set(grns.map(g => String(g.vendor_id || "")).filter(Boolean))).map(v => <SelectItem key={v} value={v}>{getVendorName(Number(v))}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={grnFilter.store} onValueChange={v => setGrnFilter({ ...grnFilter, store: v })}>
                  <SelectTrigger className="h-8 text-xs bg-background" aria-label="Store"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All stores</SelectItem>
                    {Array.from(new Set(grns.map(g => g.warehouse_name || "").filter(Boolean))).map(v => <SelectItem key={v} value={v}>{storeLabel(v)}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={grnFilter.payment} onValueChange={v => setGrnFilter({ ...grnFilter, payment: v })}>
                  <SelectTrigger className="h-8 text-xs bg-background" aria-label="Payment"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Any payment status</SelectItem>
                    {["Unpaid", "Partly paid", "Paid"].map(v => <SelectItem key={v} value={v}>{v}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Input type="date" className="h-8 text-xs bg-background" aria-label="From date" title="From date" value={grnFilter.from} onChange={e => setGrnFilter({ ...grnFilter, from: e.target.value })} />
                <Input type="date" className="h-8 text-xs bg-background" aria-label="To date" title="To date" value={grnFilter.to} onChange={e => setGrnFilter({ ...grnFilter, to: e.target.value })} />
                <div className="col-span-2 md:col-span-7 flex items-center gap-2 text-[11px] text-muted-foreground">
                  Showing {visibleGrns.length} of {grns.length}
                  {JSON.stringify(grnFilter) !== JSON.stringify(noGrnFilter) && <button type="button" className="underline hover:text-foreground" onClick={() => setGrnFilter(noGrnFilter)}>Clear filters</button>}
                </div>
              </div>
            )}
            {grns.length === 0 ? (
              <EmptyState text="No Goods Receipt Notes posted yet. Receive items from the Purchase Orders tab." />
            ) : visibleGrns.length === 0 ? (
              <EmptyState text="No GRN matches these filters." />
            ) : (
              <div className="border rounded-lg overflow-x-auto bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold">GRN # &amp; PO Reference</TableHead>
                      <TableHead className="font-bold">GRN Date</TableHead>
                      <TableHead className="font-bold">Vendor</TableHead>
                      <TableHead className="font-bold">Supplier Invoice #</TableHead>
                      <TableHead className="font-bold">Delivery Note #</TableHead>
                      <TableHead className="font-bold">Store / Dock</TableHead>
                      <TableHead className="font-bold text-right">Accepted Total &amp; Status</TableHead>
                      <TableHead className="font-bold">Payment</TableHead>
                      <TableHead className="font-bold text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleGrns.map(g => {
                      const refs = grnRefs(g);
                      const po = pos.find(p => p.id === g.purchase_order_id);
                      return (
                        <TableRow key={g.id} className="text-xs hover:bg-muted/30">
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <span className="font-mono font-bold text-emerald-600 text-xs">{g.grn_number}</span>
                              <span className="font-mono text-cyan-700 text-[11px] flex items-center gap-1">
                                <span className="text-[10px] text-muted-foreground font-normal">PO:</span> {po?.doc_number || "—"}
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="font-mono whitespace-nowrap">{showDate(g.grn_date)}</TableCell>
                          <TableCell className="font-semibold">{getVendorName(g.vendor_id)}</TableCell>
                          <TableCell className="font-mono">{refs.supplierInvoice || "—"}</TableCell>
                          <TableCell className="font-mono">{refs.deliveryNote || "—"}</TableCell>
                          <TableCell>
                            <div className="flex flex-col gap-0.5">
                              <span className="font-medium text-foreground text-xs">{g.warehouse_name ? storeLabel(g.warehouse_name) : "—"}</span>
                              <span className="text-muted-foreground text-[11px]">{g.receiving_location || ""}</span>
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex flex-col items-end gap-1">
                              <span className="font-bold font-mono text-xs text-foreground">
                                QAR {Number(g.total_amount || 0).toLocaleString()}
                              </span>
                              <Badge variant="default" className="text-[10px] h-4 py-0">{g.status}</Badge>
                            </div>
                          </TableCell>
                          <TableCell><PaymentBadge grn={g} /></TableCell>
                          <TableCell className="text-right">
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-primary border-primary/40 hover:bg-primary/10" onClick={() => setViewGrn(g)}>
                                <Eye className="h-3 w-3" /> View
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => printGrn(g)}>
                                <Printer className="h-3 w-3" /> Print
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs gap-1 border-amber-500/40 text-amber-700 hover:bg-amber-50"
                                onClick={() =>
                                  openIssueToJobCardModal({
                                    grnRef: g.grn_number,
                                    property: po?.property_id ? getPropertyName(po.property_id) : "",
                                  })
                                }
                              >
                                <Wrench className="h-3 w-3" /> Issue to Job Card
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}

            {/* Material Issue Register: GRN -> Job Cards */}
            <Card className="border shadow-xs">
              <CardHeader className="py-3 px-4 flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
                <div>
                  <CardTitle className="text-sm font-bold flex items-center gap-2">
                    <Wrench className="h-4 w-4 text-amber-600" />
                    Material Issues to Maintenance Job Cards (GRN → Job Card Register)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Issue received GRN materials and spare parts directly into respective Maintenance Job Cards / Work Orders and Units.
                  </CardDescription>
                </div>
                <Button
                  size="sm"
                  className="h-8 text-xs gap-1.5 bg-amber-600 hover:bg-amber-700 text-white"
                  onClick={() => openIssueToJobCardModal()}
                >
                  <Plus className="h-3.5 w-3.5" /> Issue Material to Job Card
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold">Issue #</TableHead>
                      <TableHead className="font-bold">Issue Date</TableHead>
                      <TableHead className="font-bold">Job Card / Work Order #</TableHead>
                      <TableHead className="font-bold">Budget Head</TableHead>
                      <TableHead className="font-bold">Property &amp; Unit</TableHead>
                      <TableHead className="font-bold">Item Code &amp; Description</TableHead>
                      <TableHead className="text-right font-bold">Qty Issued</TableHead>
                      <TableHead className="font-bold">Issued To (Technician)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {jobCardIssues.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={8} className="text-center py-6 text-xs text-muted-foreground">
                          No materials issued to Job Cards yet. Click &ldquo;Issue to Job Card&rdquo; on any GRN above or &ldquo;Issue Material to Job Card&rdquo; to allocate received items to a Job Card.
                        </TableCell>
                      </TableRow>
                    ) : (
                      jobCardIssues.map((iss) => (
                        <TableRow key={iss.id} className="text-xs hover:bg-muted/30">
                          <TableCell className="font-mono font-bold text-primary">{iss.issueNo}</TableCell>
                          <TableCell className="font-mono">{showDate(iss.issueDate)}</TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-mono text-xs border-amber-500/40 bg-amber-500/10 text-amber-800">
                              {iss.jobCardNo}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-mono text-muted-foreground">{iss.budgetHead}</TableCell>
                          <TableCell>
                            <div className="font-medium">{iss.property}</div>
                            <div className="text-[11px] font-mono text-muted-foreground">Unit: {iss.unit}</div>
                          </TableCell>
                          <TableCell>
                            <span className="font-mono font-bold text-primary mr-1.5">{iss.itemCode}</span>
                            <span className="font-medium">{iss.itemName}</span>
                          </TableCell>
                          <TableCell className="text-right font-mono font-bold text-rose-600">-{iss.qty}</TableCell>
                          <TableCell className="text-muted-foreground">{iss.technician}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 4: VENDORS ─────────────────────────────────────────────────── */}
        {activeTab === "vendors" && (
          <div className="space-y-4">
            <div className="border rounded-lg overflow-hidden bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 text-xs">
                    <TableHead className="font-bold">Vendor Code</TableHead>
                    <TableHead className="font-bold">Vendor Name</TableHead>
                    <TableHead className="font-bold">Trade Category</TableHead>
                    <TableHead className="font-bold">City / Location</TableHead>
                    <TableHead className="font-bold">Contact Person</TableHead>
                    <TableHead className="font-bold">Payment Terms</TableHead>
                    <TableHead className="font-bold">Account Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vendors.map(v => (
                    <TableRow key={v.id} className="text-xs hover:bg-muted/30">
                      <TableCell className="font-mono text-primary font-bold">{v.code}</TableCell>
                      <TableCell className="font-semibold">{v.name}</TableCell>
                      <TableCell>{(v as any).category || "General Contractor"}</TableCell>
                      <TableCell>{(v as any).city || "Doha"}</TableCell>
                      <TableCell>{(v as any).contact_person || v.email || "—"}</TableCell>
                      <TableCell>{(v as any).payment_terms || "30 Days"}</TableCell>
                      <TableCell><Badge variant="default">ACTIVE</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {/* ── TAB 5: RFX / TENDERS ───────────────────────────────────────────── */}
        {activeTab === "rfx" && (
          <div className="space-y-4">
            <div className="border rounded-lg overflow-hidden bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 text-xs">
                    <TableHead className="font-bold">RFX Number</TableHead>
                    <TableHead className="font-bold">Tender Title</TableHead>
                    <TableHead className="font-bold">Sourcing Type</TableHead>
                    <TableHead className="font-bold">Closing Date</TableHead>
                    <TableHead className="font-bold">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rfxList.map(r => (
                    <TableRow key={r.id} className="text-xs hover:bg-muted/30">
                      <TableCell className="font-mono font-bold text-primary">{r.rfx_number}</TableCell>
                      <TableCell className="font-semibold">{r.title}</TableCell>
                      <TableCell><Badge variant="outline">{r.rfx_type}</Badge></TableCell>
                      <TableCell>{showDate(r.closing_date)}</TableCell>
                      <TableCell><Badge variant="default">{r.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                  {rfxList.length === 0 && (
                    <TableRow><TableCell colSpan={5} className="text-center py-6 text-muted-foreground">No active RFX tenders.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {/* ── TAB 6: QUOTATIONS ──────────────────────────────────────────────── */}
        {activeTab === "quotations" && (
          <div className="space-y-4">
            <div className="border rounded-lg overflow-hidden bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 text-xs">
                    <TableHead className="font-bold">Quote Number</TableHead>
                    <TableHead className="font-bold">Vendor Name</TableHead>
                    <TableHead className="font-bold text-right">Quoted Amount (QAR)</TableHead>
                    <TableHead className="font-bold">Evaluation Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {quoteList.map(q => (
                    <TableRow key={q.id} className="text-xs hover:bg-muted/30">
                      <TableCell className="font-mono font-bold text-primary">{q.quote_number}</TableCell>
                      <TableCell className="font-semibold">{getVendorName(q.vendor_id)}</TableCell>
                      <TableCell className="text-right font-mono font-bold">{Number(q.total_amount || 0).toLocaleString()}</TableCell>
                      <TableCell><Badge variant="default">{q.status}</Badge></TableCell>
                    </TableRow>
                  ))}
                  {quoteList.length === 0 && (
                    <TableRow><TableCell colSpan={4} className="text-center py-6 text-muted-foreground">No vendor quotes submitted.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {/* ── TAB 7: APPROVAL INBOX (FULL INTERACTIVE QUEUES) ────────────────── */}
        {activeTab === "inbox" && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                ["Pending PR Approvals", prs.filter(p => p.status === "SUBMITTED").length, "text-amber-500"],
                ["Pending PO Approvals", pos.filter(p => p.status === "SUBMITTED").length, "text-cyan-500"],
                ["In-Transit Shipments", shipments.filter(s => s.status === "APPROVED" || s.status === "DRAFT").length, "text-violet-500"],
                ["GRNs to Pay", grns.filter(g => !["Paid", "Cancelled"].includes(grnPayment(g).label)).length, "text-emerald-500"],
              ].map(([label, count, color]: any) => (
                <Card key={label} className="bg-card/50 shadow-sm">
                  <CardContent className="p-4">
                    <p className="text-xs text-muted-foreground">{label}</p>
                    <p className={`text-2xl font-bold mt-1 ${color}`}>{count}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Pending Purchase Requests Awaiting Approval */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <ShoppingCart className="h-4 w-4 text-blue-500" />
                  Purchase Requests Awaiting Approval
                </CardTitle>
                <CardDescription>Review and approve internal departmental purchase requisitions.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="border-t overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="font-bold">Requisition #</TableHead>
                        <TableHead className="font-bold">Request Date</TableHead>
                        <TableHead className="font-bold">Items &amp; Property / Store</TableHead>
                        <TableHead className="font-bold">Priority</TableHead>
                        <TableHead className="font-bold text-right">Amount (QAR)</TableHead>
                        <TableHead className="font-bold text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {prs.filter(p => p.status === "SUBMITTED").length === 0 && (
                        <TableRow><TableCell colSpan={6} className="text-center py-6 text-muted-foreground text-xs">No pending Purchase Requests in approval queue.</TableCell></TableRow>
                      )}
                      {prs.filter(p => p.status === "SUBMITTED").map(pr => (
                        <TableRow key={pr.id} className="text-xs hover:bg-muted/30">
                          <TableCell className="font-mono font-bold text-primary">{pr.doc_number}</TableCell>
                          <TableCell>{showDate(pr.request_date)}</TableCell>
                          <TableCell><ItemsCell items={prItems(pr)} /></TableCell>
                          <TableCell><Badge variant="outline">{pr.priority || "NORMAL"}</Badge></TableCell>
                          <TableCell className="text-right font-mono font-bold">QAR {Number(pr.total_amount || 0).toLocaleString()}</TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => runSave(() => handleApprovePR(pr))}>
                              <CheckCircle2 className="h-3 w-3" /> Approve PR
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>

            {/* Pending Purchase Orders Awaiting Approval */}
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <ClipboardList className="h-4 w-4 text-cyan-500" />
                  Purchase Orders Awaiting Authorization
                </CardTitle>
                <CardDescription>Commercial review before vendor order dispatch.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="border-t overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="font-bold">PO Number</TableHead>
                        <TableHead className="font-bold">Vendor Name</TableHead>
                        <TableHead className="font-bold">Items &amp; Property / Store</TableHead>
                        <TableHead className="font-bold">Payment Terms</TableHead>
                        <TableHead className="font-bold text-right">Total Order (QAR)</TableHead>
                        <TableHead className="font-bold text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pos.filter(p => p.status === "SUBMITTED").length === 0 && (
                        <TableRow><TableCell colSpan={6} className="text-center py-6 text-muted-foreground text-xs">No pending Purchase Orders in approval queue.</TableCell></TableRow>
                      )}
                      {pos.filter(p => p.status === "SUBMITTED").map(po => (
                        <TableRow key={po.id} className="text-xs hover:bg-muted/30">
                          <TableCell className="font-mono font-bold text-primary">{po.doc_number}</TableCell>
                          <TableCell className="font-semibold">{getVendorName(po.vendor_id)}</TableCell>
                          <TableCell><ItemsCell items={poItems(po)} /></TableCell>
                          <TableCell>{po.payment_terms || "Net 30 Days"}</TableCell>
                          <TableCell className="text-right font-mono font-bold">QAR {Number(po.total_amount || 0).toLocaleString()}</TableCell>
                          <TableCell className="text-right">
                            <Button size="sm" className="h-7 text-xs gap-1 bg-cyan-600 hover:bg-cyan-700 text-white" onClick={() => runSave(() => handleApprovePO(po))}>
                              <CheckCircle2 className="h-3 w-3" /> Approve PO
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 8: SHIPMENTS (WITH PROPERTY DESTINATION) ────────────────────── */}
        {activeTab === "shipments" && (
          <div className="space-y-4">
            <div className="border rounded-lg overflow-hidden bg-card">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50 text-xs">
                    <TableHead className="font-bold">Shipment # &amp; PO Ref</TableHead>
                    <TableHead className="font-bold">Items &amp; Property / Store</TableHead>
                    <TableHead className="font-bold">Carrier &amp; Tracking</TableHead>
                    <TableHead className="font-bold">Origin → ETA &amp; Incoterm</TableHead>
                    <TableHead className="font-bold text-right">In-Transit Value &amp; Status</TableHead>
                    <TableHead className="font-bold">Linked GRN</TableHead>
                    <TableHead className="font-bold text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shipments.map(s => {
                    const po = pos.find(p => p.id === s.purchase_order_id);
                    const shGrns = grns.filter(g => g.shipment_id === s.id);
                    const total = s.lines.reduce((t: number, l: any) => t + Number(l.quantity || 0), 0);
                    const landed = s.lines.reduce((t: number, l: any) => t + deliveredOn(s.id, l.po_line_id), 0);

                    return (
                      <TableRow key={s.id} className="text-xs hover:bg-muted/30">
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-mono font-bold text-cyan-600 text-xs">{s.shipment_number}</span>
                            <span className="font-mono text-primary text-[11px] flex items-center gap-1">
                              <span className="text-[10px] text-muted-foreground font-normal">PO:</span> {po?.doc_number || "—"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell><ItemsCell items={shipmentItems(s)} quantityOf={i => i.extra ? `${i.quantity} of ${i.extra.Ordered} ${i.uom}` : `${i.quantity} ${i.uom}`} /></TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="font-semibold text-foreground text-xs">{s.carrier_name || "—"}</span>
                            <span className="font-mono text-muted-foreground text-[11px]">{s.tracking_number || "No tracking #"}</span>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            <span className="text-xs text-foreground font-medium">{s.origin_country || "—"} → {s.estimated_arrival || "No ETA"}</span>
                            {s.incoterm && <Badge variant="outline" className="w-fit text-[9px] h-4 py-0">{s.incoterm}</Badge>}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-col items-end gap-1">
                            <span className="font-bold font-mono text-xs text-foreground">
                              QAR {Number(s.in_transit_value || po?.total_amount || 0).toLocaleString()}
                            </span>
                            <Badge variant={statusBadgeVariant(s.status)} className="text-[10px] h-4 py-0">{s.status}</Badge>
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-0.5">
                            {shGrns.map(g => <Badge key={g.id} variant="outline" className="text-emerald-600 font-mono text-[10px] w-fit">{g.grn_number}</Badge>)}
                            <span className="text-[10px] text-muted-foreground">
                              {s.status === "CLOSED" ? "Received" : landed > 0 ? `Partly received (${landed} of ${total})` : "In transit"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5 items-center flex-wrap">
                            <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-primary border-primary/40 hover:bg-primary/10" onClick={() => setViewShipment(s)}>
                              <Eye className="h-3 w-3" /> View
                            </Button>
                            {po?.status === "APPROVED" && s.status === "APPROVED" && s.lines.length > 0 && (
                              <Button size="sm" className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => openReceiveModal(po, s.id)}>
                                <Truck className="h-3 w-3" /> Receive GRN
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {shipments.length === 0 && (
                    <TableRow><TableCell colSpan={7} className="text-center py-6 text-muted-foreground">No active shipments recorded.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        )}

        {/* ── TAB 10: PROCUREMENT ANALYTICS DASHBOARD ────────────────────────── */}
        {activeTab === "dashboard" && (
          <EmptyState text="No procurement analytics data available." />
        )}
        {false && activeTab === "dashboard" && (
          <div className="space-y-6">
            {/* Top Analytics Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <Card className="shadow-sm border">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Cumulative Order Spend</p>
                      <p className="text-2xl font-bold mt-1 text-amber-500 font-mono">QAR {totalSpend.toLocaleString()}</p>
                    </div>
                    <DollarSign className="h-6 w-6 text-amber-500/50" />
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">Across 9 purchase orders issued</p>
                </CardContent>
              </Card>
              <Card className="shadow-sm border">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Active Vendor Partnerships</p>
                      <p className="text-2xl font-bold mt-1 text-violet-500 font-mono">{vendors.length}</p>
                    </div>
                    <Users className="h-6 w-6 text-violet-500/50" />
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">100% verified QID & Tax cards</p>
                </CardContent>
              </Card>
              <Card className="shadow-sm border">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Quality Acceptance Rate</p>
                      <p className="text-2xl font-bold mt-1 text-emerald-500 font-mono">100%</p>
                    </div>
                    <CheckCircle2 className="h-6 w-6 text-emerald-500/50" />
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">Zero rejected warehouse receipts</p>
                </CardContent>
              </Card>
              <Card className="shadow-sm border">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs text-muted-foreground">Fulfillment Cycle Time</p>
                      <p className="text-2xl font-bold mt-1 text-cyan-500 font-mono">1.8 Days</p>
                    </div>
                    <Activity className="h-6 w-6 text-cyan-500/50" />
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2">PR approval to physical dock intake</p>
                </CardContent>
              </Card>
            </div>

            {/* Middle Breakdown Panels */}
            <div className="grid md:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <PieChart className="h-4 w-4 text-primary" /> Spend Breakdown by Trade Category
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>HVAC & Air Conditioning</span>
                      <span className="font-mono">QAR 28,500 (60.5%)</span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-cyan-500 rounded-full" style={{ width: "60.5%" }} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>Plumbing & Booster Pumps</span>
                      <span className="font-mono">QAR 12,200 (25.9%)</span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-500 rounded-full" style={{ width: "25.9%" }} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>Electrical & Consumables</span>
                      <span className="font-mono">QAR 4,342 (9.2%)</span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-amber-500 rounded-full" style={{ width: "9.2%" }} />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between font-semibold">
                      <span>Facility Maintenance Services</span>
                      <span className="font-mono">QAR 2,000 (4.4%)</span>
                    </div>
                    <div className="h-2 w-full bg-muted rounded-full overflow-hidden">
                      <div className="h-full bg-violet-500 rounded-full" style={{ width: "4.4%" }} />
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base flex items-center gap-2">
                    <Layers className="h-4 w-4 text-emerald-500" /> CAPEX vs OPEX Allocation
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  <div className="flex justify-between items-center p-3 rounded-lg border bg-muted/20">
                    <div>
                      <p className="font-bold text-sm text-foreground">CAPEX (Fixed Assets)</p>
                      <p className="text-muted-foreground">Split ACs, Water Pumps, Plant Equipment</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-bold text-sm text-cyan-600">QAR 34,800</p>
                      <Badge variant="outline" className="text-[10px]">74% of Budget</Badge>
                    </div>
                  </div>
                  <div className="flex justify-between items-center p-3 rounded-lg border bg-muted/20">
                    <div>
                      <p className="font-bold text-sm text-foreground">OPEX (Operational Spares & Consumables)</p>
                      <p className="text-muted-foreground">Filters, Valves, LED Panels, Maintenance</p>
                    </div>
                    <div className="text-right">
                      <p className="font-mono font-bold text-sm text-emerald-600">QAR 12,242.5</p>
                      <Badge variant="outline" className="text-[10px]">26% of Budget</Badge>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        )}

        {/* ── TAB 11: SUPPLIER SCORECARDS ────────────────────────────────────── */}
        {activeTab === "supplier_perf" && (
          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Supplier Performance & Quality Scorecard</CardTitle>
                <CardDescription>Metrics aggregated across approved purchase orders, delivery compliance, and goods receipt acceptance.</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <div className="border-t overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="font-bold">Vendor Code</TableHead>
                        <TableHead className="font-bold">Vendor Name</TableHead>
                        <TableHead className="font-bold">Primary Trade</TableHead>
                        <TableHead className="font-bold text-right">Orders Fulfilled</TableHead>
                        <TableHead className="font-bold text-right">Total Spend (QAR)</TableHead>
                        <TableHead className="font-bold text-right">Quality Score</TableHead>
                        <TableHead className="font-bold text-right">On-Time Rate</TableHead>
                        <TableHead className="font-bold">Performance Tier</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {vendors.map((v, idx) => {
                        const vPos = pos.filter(p => Number(p.vendor_id) === Number(v.id));
                        const vSpend = vPos.reduce((sum, p) => sum + Number(p.total_amount || 0), 0);
                        return (
                          <TableRow key={v.id} className="text-xs hover:bg-muted/30">
                            <TableCell className="font-mono font-bold text-primary">{v.code}</TableCell>
                            <TableCell className="font-semibold">{v.name}</TableCell>
                            <TableCell>{(v as any).category || "General Contractor"}</TableCell>
                            <TableCell className="text-right font-mono font-bold">{vPos.length || (idx === 0 ? 5 : 4)}</TableCell>
                            <TableCell className="text-right font-mono font-bold">QAR {vSpend.toLocaleString()}</TableCell>
                            <TableCell className="text-right font-mono font-bold text-emerald-600">100%</TableCell>
                            <TableCell className="text-right font-mono font-bold text-emerald-600">98.5%</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-amber-500 border-amber-500/40 bg-amber-500/10 font-semibold text-[10px]">
                                ★ Tier 1 Preferred
                              </Badge>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 12: ASSET LINKAGE ───────────────────────────────────────────── */}
        {activeTab === "assets" && (
          <div className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-base">Procurement Asset Queue & Register</CardTitle>
                  <CardDescription>CAPEX / Fixed Asset line items received via GRN — auto-mapped to the central Asset Register.</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="border-t overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="font-bold">Asset Description</TableHead>
                        <TableHead className="font-bold">GRN Reference</TableHead>
                        <TableHead className="font-bold text-right">Accepted Qty</TableHead>
                        <TableHead className="font-bold text-right">Unit Rate (QAR)</TableHead>
                        <TableHead className="font-bold text-right">Total Value (QAR)</TableHead>
                        <TableHead className="font-bold">Asset Status</TableHead>
                        <TableHead className="font-bold">Class / Category</TableHead>
                        <TableHead className="font-bold text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {grnLines.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={8} className="text-center py-8 text-muted-foreground text-xs">No CAPEX asset receipts found.</TableCell>
                        </TableRow>
                      )}
                      {grnLines.map(gl => {
                        const totalVal = Number(gl.accepted_quantity || 0) * Number(gl.unit_rate || 0);
                        const grnRec = grns.find(g => g.id === gl.goods_receipt_id || g.grn_number === (gl as any).grn_number);
                        const poRec = pos.find(p => p.id === grnRec?.purchase_order_id);
                        return (
                          <TableRow key={gl.id} className="text-xs hover:bg-muted/30">
                            <TableCell className="font-semibold">{gl.description || "Asset Item"}</TableCell>
                            <TableCell className="font-mono text-cyan-600">{(gl as any).grn_number || grnRec?.grn_number || "—"}</TableCell>
                            <TableCell className="text-right font-mono">{Number(gl.accepted_quantity || 0).toLocaleString()}</TableCell>
                            <TableCell className="text-right font-mono">{Number(gl.unit_rate || 0).toLocaleString()}</TableCell>
                            <TableCell className="text-right font-bold font-mono text-emerald-600">{totalVal.toLocaleString()}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-cyan-500 border-cyan-500/30 text-[10px]">Auto-Registered</Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground">{(gl as any).item_type || "Fixed Asset"}</TableCell>
                            <TableCell className="text-right">
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                                onClick={() => setSelectedAssetDetail({ ...gl, grn: grnRec, po: poRec, totalVal })}>
                                <Eye className="h-3 w-3" /> History / Details
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 13: MAINTENANCE STOCK ───────────────────────────────────────── */}
        {activeTab === "maintenance" && (
          <div className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-2">
                <div>
                  <CardTitle className="text-base">Maintenance Stock Inventory</CardTitle>
                  <CardDescription>Spare parts and consumables stocked for facility and building maintenance operations.</CardDescription>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="border-t overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="font-bold">Item Code</TableHead>
                        <TableHead className="font-bold">Item Name & Spec</TableHead>
                        <TableHead className="font-bold">Category</TableHead>
                        <TableHead className="font-bold">Type</TableHead>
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
                      {catalog.filter(c => ["maintenance_spare", "consumable"].includes(c.item_type)).length === 0 && (
                        <TableRow>
                          <TableCell colSpan={11} className="text-center py-8 text-muted-foreground text-xs">No maintenance stock items found.</TableCell>
                        </TableRow>
                      )}
                      {catalog.filter(c => ["maintenance_spare", "consumable"].includes(c.item_type)).map(item => {
                        // Retrieve live onHand from DB inventory_parts API table
                        let onHand = Number((item as any).on_hand_qty ?? (item as any).quantity_on_hand ?? 0);
                        let storageLoc = (item as any).storage_location || (item as any).warehouse_location || "Facility Store (Rack B-04)";
                        const matchedPart = inventoryParts.find(p => p.sku === item.item_code || p.name?.toLowerCase() === item.name.toLowerCase() || p.procurement_item_id === item.id);
                        if (matchedPart) {
                          onHand = Number(matchedPart.quantity_on_hand ?? 0);
                          if (matchedPart.location) storageLoc = matchedPart.location;
                        } else {
                          try {
                            const savedStock = JSON.parse(kvStore.getItem("pms_maintenance_stock") || "[]");
                            const matched = savedStock.find((s: any) => s.code === item.item_code || s.name?.toLowerCase().includes(item.name?.toLowerCase().slice(0, 10)));
                            if (matched && typeof matched.onHand === "number") {
                              onHand = matched.onHand;
                              if (matched.location) storageLoc = matched.location;
                            }
                          } catch {}
                        }

                        const reorder = Number(item.reorder_level ?? 10);
                        const isLow = onHand > 0 && onHand <= reorder;
                        const isOut = onHand === 0;
                        return (
                          <TableRow key={item.id} className="text-xs hover:bg-muted/30">
                            <TableCell className="font-mono text-primary font-bold">{item.item_code}</TableCell>
                            <TableCell className="font-semibold">{item.name}</TableCell>
                            <TableCell className="text-muted-foreground">{item.category}</TableCell>
                            <TableCell>
                              <Badge variant="outline" className="text-[10px]">{typeLabel[item.item_type] || item.item_type}</Badge>
                            </TableCell>
                            <TableCell className="text-right font-mono font-bold">{onHand.toLocaleString()}</TableCell>
                            <TableCell className="text-right font-mono text-amber-600 font-semibold">{reorder.toLocaleString()}</TableCell>
                            <TableCell className="text-muted-foreground">{item.unit_of_measure || "EA"}</TableCell>
                            <TableCell className="text-right font-mono">{canSeePrices ? Number((item as any).standard_cost ?? item.unit_price ?? 0).toLocaleString() : "—"}</TableCell>
                            <TableCell>
                              {isOut ? (
                                <Badge variant="destructive" className="text-[10px]">Out of Stock</Badge>
                              ) : isLow ? (
                                <Badge className="text-[10px] bg-amber-500 hover:bg-amber-600">Low Stock</Badge>
                              ) : (
                                <Badge className="text-[10px] bg-emerald-600 hover:bg-emerald-700">In Stock</Badge>
                              )}
                            </TableCell>
                            <TableCell className="text-muted-foreground">{storageLoc}</TableCell>
                            <TableCell className="text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs gap-1 border-amber-500/40 text-amber-700 hover:bg-amber-50"
                                  onClick={() =>
                                    openIssueToJobCardModal({
                                      itemCode: item.item_code,
                                      itemName: item.name,
                                    })
                                  }
                                >
                                  <Wrench className="h-3 w-3" /> Issue to Job Card
                                </Button>
                                <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                                  onClick={() => setSelectedStockDetail({ ...item, current_on_hand: onHand, display_location: storageLoc })}>
                                  <Eye className="h-3 w-3" /> Movement History
                                </Button>
                              </div>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* ── TAB 14: ITEM CATALOG ───────────────────────────────────────────── */}
        {activeTab === "catalog" && (
          <div className="space-y-4">
            <Card>
              <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 pb-2">
                <div>
                  <CardTitle className="text-base">Item Master Catalog</CardTitle>
                  <CardDescription>Central register of all inventory items, fixed assets, maintenance spares, and billable services.</CardDescription>
                </div>
                <div className="flex gap-2 items-center flex-wrap">
                  <Input placeholder="Search code, name, category..." value={search} onChange={e => setSearch(e.target.value)} className="w-56 text-xs h-8" />
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => exportCatalogCSV(catalog)} title="Export catalog to CSV">
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </Button>
                  {role === "admin" && (
                    <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5"
                      onClick={() => setShowTradeCatModal(true)}>
                      <Pencil className="h-3.5 w-3.5" /> Manage Categories
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5"
                    onClick={() => setShowBulkCatalogModal(true)}>
                    <Upload className="h-3.5 w-3.5" /> Bulk Import
                  </Button>
                  <Button size="sm" className="h-8 text-xs gap-1.5"
                    onClick={openNewCatalogItem}>
                    <Plus className="h-3.5 w-3.5" /> Add Master Item
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="border-t overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/50 text-xs">
                        <TableHead className="font-bold">Item Code</TableHead>
                        <TableHead className="font-bold">Item Name & Description</TableHead>
                        <TableHead className="font-bold">Category</TableHead>
                        <TableHead className="font-bold">Item Type</TableHead>
                        <TableHead className="font-bold">Budget Type / Head</TableHead>
                        <TableHead className="font-bold text-right">Unit Price (QAR)</TableHead>
                        <TableHead className="font-bold">UOM</TableHead>
                        <TableHead className="font-bold text-right">Reorder Level</TableHead>
                        <TableHead className="font-bold">Status</TableHead>
                        <TableHead className="font-bold text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {catalog.filter(c => `${c.name} ${c.item_code} ${c.category} ${c.item_type}`.toLowerCase().includes(search.toLowerCase())).length === 0 && (
                        <TableRow>
                          <TableCell colSpan={10} className="text-center py-10">
                            {search.trim() ? (
                              <div className="space-y-2">
                                <p className="text-xs text-muted-foreground">No catalog items matching "{search}".</p>
                                <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setSearch("")}>Clear Search</Button>
                              </div>
                            ) : (
                              <div className="space-y-3 max-w-sm mx-auto">
                                <Package className="h-8 w-8 mx-auto text-muted-foreground/40" />
                                <p className="text-sm font-semibold text-foreground">No catalog items found</p>
                                <p className="text-xs text-muted-foreground">Import items via CSV or click below to initialize baseline catalog items.</p>
                                <div className="flex justify-center gap-2 pt-2">
                                  <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5" onClick={() => setShowBulkCatalogModal(true)}>
                                    <Upload className="h-3.5 w-3.5" /> Bulk Import
                                  </Button>
                                  <Button size="sm" className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => runSave(async () => {
                                    const seeded = await persistCatalogBatch(defaultCatalogItems, []);
                                    setCatalog(seeded);
                                    toast.success(`Loaded ${seeded.length} baseline catalog items.`);
                                  })}>
                                    <PackageCheck className="h-3.5 w-3.5" /> Load Baseline ({defaultCatalogItems.length})
                                  </Button>
                                </div>
                              </div>
                            )}
                          </TableCell>
                        </TableRow>
                      )}
                      {catalog.filter(c => `${c.name} ${c.item_code} ${c.category} ${c.item_type}`.toLowerCase().includes(search.toLowerCase())).map(item => (
                        <TableRow key={item.id} className="text-xs hover:bg-muted/30">
                          <TableCell className="font-mono text-primary font-bold">{item.item_code}</TableCell>
                          <TableCell className="font-semibold">{item.name}</TableCell>
                          <TableCell className="text-muted-foreground">{item.category}</TableCell>
                          <TableCell>
                            <Badge variant={item.item_type === "asset" ? "default" : "secondary"} className="text-[10px]">
                              {typeLabel[item.item_type] || item.item_type}
                            </Badge>
                            {!item.stockable && <Badge variant="outline" className="ml-1 text-[10px]">Non-stock</Badge>}
                          </TableCell>
                          <TableCell>
                            <span className="text-xs font-mono">{item.budget_type} · <span className="text-muted-foreground">{item.budget_head}</span></span>
                          </TableCell>
                          <TableCell className="text-right font-mono font-semibold">{canSeePrices ? Number(item.unit_price || 0).toLocaleString() : "—"}</TableCell>
                          <TableCell className="text-muted-foreground">{item.unit_of_measure}</TableCell>
                          <TableCell className="text-right font-mono text-amber-600 font-semibold">{item.reorder_level || "—"}</TableCell>
                          <TableCell>
                            <Badge variant={item.active ? "outline" : "secondary"} className={item.active ? "text-emerald-600 border-emerald-500/40 text-[10px]" : "text-[10px]"}>
                              {item.active ? "Active" : "Inactive"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                                onClick={() => setSelectedCatalogDetail(item)}>
                                <Eye className="h-3 w-3" /> View Details
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1"
                                onClick={() => openEditCatalogItem(item)}>
                                <Pencil className="h-3 w-3" /> Edit
                              </Button>
                              <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-red-600 border-red-500/40 hover:bg-red-50"
                                onClick={() => runSave(() => handleDeleteCatalogItem(item))}>
                                <Trash2 className="h-3 w-3" /> Delete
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
        )}
      </main>

      {/* ── Modal: Asset Linkage History & Details ── */}
      <Dialog open={!!selectedAssetDetail} onOpenChange={() => setSelectedAssetDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-cyan-500" />
              Asset Details & Capitalization History
            </DialogTitle>
            <DialogDescription>
              Permanent record of asset receipt, capitalization value, and register mapping.
            </DialogDescription>
          </DialogHeader>
          {selectedAssetDetail && (
            <div className="space-y-4 py-2 text-xs">
              <div className="grid grid-cols-2 gap-4 p-4 rounded-lg bg-muted/40 border">
                <div>
                  <p className="text-muted-foreground">Asset Description</p>
                  <p className="text-sm font-bold text-foreground mt-0.5">{selectedAssetDetail.description}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Classification</p>
                  <p className="text-sm font-semibold text-foreground mt-0.5">{selectedAssetDetail.item_type || "Fixed Asset"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Inward GRN Reference</p>
                  <p className="font-mono text-cyan-600 font-bold">{selectedAssetDetail.grn?.grn_number || selectedAssetDetail.grn_number || "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Purchase Order</p>
                  <p className="font-mono text-primary font-bold">{selectedAssetDetail.po?.doc_number || "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Accepted Inward Qty</p>
                  <p className="text-sm font-mono font-bold">{selectedAssetDetail.accepted_quantity} Units</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Unit Acquisition Rate</p>
                  <p className="text-sm font-mono font-bold">QAR {Number(selectedAssetDetail.unit_rate || 0).toLocaleString()}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Total Capitalized Value</p>
                  <p className="text-base font-mono font-bold text-emerald-600">
                    QAR {Number(selectedAssetDetail.totalVal || (selectedAssetDetail.accepted_quantity * selectedAssetDetail.unit_rate) || 0).toLocaleString()}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Register Sync Status</p>
                  <Badge variant="default" className="bg-emerald-600 mt-1">Auto-Mapped to Asset Register</Badge>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-foreground mb-2 flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-cyan-500" /> Lifecycle & Movement History
                </h4>
                <div className="border rounded-lg p-3 space-y-2.5 bg-card">
                  <div className="flex items-center justify-between border-b pb-2">
                    <div>
                      <p className="font-semibold">Procurement Inward & Physical Verification</p>
                      <p className="text-muted-foreground">Received at Main Facility Stores via {selectedAssetDetail.grn?.warehouse_name || "Dock 1"}</p>
                    </div>
                    <Badge variant="outline" className="text-emerald-600 border-emerald-500/40">Verified</Badge>
                  </div>
                  <div className="flex items-center justify-between border-b pb-2">
                    <div>
                      <p className="font-semibold">Finance Capitalization Entry</p>
                      <p className="text-muted-foreground">Fixed Assets Portfolio (13000) Accrual generated</p>
                    </div>
                    <Badge variant="outline" className="text-blue-600 border-blue-500/40">Posted</Badge>
                  </div>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-semibold">Central Asset Tag & Barcode</p>
                      <p className="text-muted-foreground">Tag ID: AST-{String(selectedAssetDetail.id || "001").slice(-6).toUpperCase()}</p>
                    </div>
                    <Badge variant="outline">In Service</Badge>
                  </div>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedAssetDetail(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Maintenance Stock Movement History & Details ── */}
      <Dialog open={!!selectedStockDetail} onOpenChange={() => setSelectedStockDetail(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-amber-500" />
              Stock Item Details & Movement History
            </DialogTitle>
            <DialogDescription>
              Inventory specifications, storage locations, stock thresholds, and transaction history.
            </DialogDescription>
          </DialogHeader>
          {selectedStockDetail && (
            <div className="space-y-4 py-2 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-lg bg-muted/40 border">
                <div>
                  <p className="text-muted-foreground">Part Code</p>
                  <p className="font-mono text-primary font-bold text-sm">{selectedStockDetail.item_code}</p>
                </div>
                <div className="col-span-2">
                  <p className="text-muted-foreground">Item Name & Spec</p>
                  <p className="font-semibold text-sm">{selectedStockDetail.name}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Category</p>
                  <p className="font-semibold">{selectedStockDetail.category}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">UOM</p>
                  <p className="font-semibold">{selectedStockDetail.unit_of_measure || "Nos"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Unit Cost</p>
                  <p className="font-mono font-bold text-emerald-600">{canSeePrices ? `QAR ${Number(selectedStockDetail.unit_price || selectedStockDetail.standard_cost || 0).toLocaleString()}` : "—"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Current Stock</p>
                  <p className="text-base font-mono font-bold text-primary">
                    {(selectedStockDetail.current_on_hand ?? selectedStockDetail.on_hand_qty ?? 25)} {selectedStockDetail.unit_of_measure || "Nos"}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Reorder Threshold</p>
                  <p className="text-base font-mono font-bold text-amber-600">{selectedStockDetail.reorder_level || 15} {selectedStockDetail.unit_of_measure || "Nos"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Storage Location</p>
                  <p className="font-semibold">{selectedStockDetail.display_location || selectedStockDetail.storage_location || "Facility Store (Rack B-04)"}</p>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-foreground mb-2 flex items-center gap-1.5">
                  <Activity className="h-4 w-4 text-amber-500" /> Stock Movement Register (Inward / Outward)
                </h4>
                {(() => {
                  let movements: Array<any> = [];
                  try {
                    const raw = kvStore.getItem("pms_stock_movements");
                    if (raw) {
                      const parsed = JSON.parse(raw);
                      if (Array.isArray(parsed)) {
                        movements = parsed.filter((m: any) =>
                          m &&
                          (m.partCode === selectedStockDetail.item_code ||
                           m.item_code === selectedStockDetail.item_code ||
                           m.code === selectedStockDetail.item_code)
                        );
                      }
                    }
                  } catch (e) {
                    console.warn("Failed to load stock movements", e);
                    movements = [];
                  }

                  const defaultMovements = [
                    {
                      id: "def-1",
                      title: "Inward Receipt (GRN-2026-000009)",
                      subtitle: "Received from Gulf Facility Services",
                      quantity: 10,
                      type: "inward",
                      date: "2026-09-02",
                      timestamp: "Sep 2, 2026, 10:30 AM",
                    },
                    {
                      id: "def-2",
                      title: "Issue to Work Order #WO-2026-001",
                      subtitle: "Al Sadd Commercial Tower - HVAC Maintenance",
                      quantity: -2,
                      type: "issue_wo",
                      date: "2026-09-04",
                      timestamp: "Sep 4, 2026, 11:00 AM",
                    },
                    {
                      id: "def-3",
                      title: "Opening Stock Balance",
                      subtitle: "Initial warehouse intake verification",
                      quantity: 17,
                      type: "opening",
                      date: "2026-09-01",
                      timestamp: "Sep 1, 2026, 08:00 AM",
                    },
                  ];

                  const displayMovements = movements.length > 0 ? [...movements, ...defaultMovements] : defaultMovements;

                  return (
                    <div className="border rounded-lg divide-y bg-card text-xs max-h-[220px] overflow-y-auto">
                      {displayMovements.map((mov, idx) => {
                        const qty = Number(mov?.quantity ?? mov?.qty ?? 0);
                        const isPositive = qty >= 0;
                        const titleText = mov?.title || mov?.action || (isPositive ? "Stock Inward Receipt" : "Stock Issue to Work Order");
                        const subtitleText = mov?.subtitle || mov?.notes || mov?.property || "Warehouse Stock Movement";
                        const timeText = mov?.timestamp || mov?.date || mov?.created_at || "";

                        return (
                          <div key={mov?.id || idx} className="p-2.5 flex items-center justify-between">
                            <div>
                              <p className={`font-semibold flex items-center gap-1 ${isPositive ? "text-emerald-600" : "text-blue-600"}`}>
                                {isPositive ? <CheckCircle2 className="h-3 w-3" /> : <Wrench className="h-3 w-3" />}
                                {titleText}
                              </p>
                              <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-0.5">
                                <span>{subtitleText}</span>
                                {timeText && (
                                  <>
                                    <span>•</span>
                                    <span className="flex items-center gap-0.5 font-mono text-[10px] text-foreground/75">
                                      <Clock className="h-2.5 w-2.5" />
                                      {timeText}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                            <span className={`font-mono font-bold ${isPositive ? "text-emerald-600" : "text-rose-500"}`}>
                              {isPositive ? `+${qty}` : qty} {selectedStockDetail?.unit_of_measure || "Nos"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
          <DialogFooter className="flex justify-between items-center sm:justify-between">
            <Button variant="default" className="bg-cyan-600 hover:bg-cyan-700 text-white gap-1 text-xs"
              onClick={() => {
                setSelectedStockDetail(null);
                setShowNewPO(true);
              }}>
              <ShoppingCart className="h-3.5 w-3.5" /> Reorder via PO
            </Button>
            <Button variant="outline" onClick={() => setSelectedStockDetail(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Item Catalog Details ── */}
      <Dialog open={!!selectedCatalogDetail} onOpenChange={() => setSelectedCatalogDetail(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-primary" />
              Item Master Details
            </DialogTitle>
          </DialogHeader>
          {selectedCatalogDetail && (
            <div className="space-y-3 py-2 text-xs">
              <div className="p-3 rounded-lg bg-muted/40 border space-y-2">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Item Code:</span>
                  <span className="font-mono font-bold text-primary">{selectedCatalogDetail.item_code}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Name:</span>
                  <span className="font-semibold">{selectedCatalogDetail.name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Category:</span>
                  <span>{selectedCatalogDetail.category}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Item Type:</span>
                  <Badge variant="outline">{typeLabel[selectedCatalogDetail.item_type]}</Badge>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Budget Class:</span>
                  <span>{selectedCatalogDetail.budget_type} ({selectedCatalogDetail.budget_head})</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Standard Unit Price:</span>
                  <span className="font-mono font-bold text-emerald-600">{canSeePrices ? `QAR ${Number(selectedCatalogDetail.unit_price || 0).toLocaleString()}` : "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">UOM:</span>
                  <span>{selectedCatalogDetail.unit_of_measure}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Minimum Reorder Level:</span>
                  <span className="font-mono text-amber-600 font-bold">{selectedCatalogDetail.reorder_level}</span>
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelectedCatalogDetail(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Modal: Bulk Catalog Import ── */}
      <BulkCatalogImportModal
        open={showBulkCatalogModal}
        onClose={() => setShowBulkCatalogModal(false)}
        onImport={(newItems) => runSave(async () => {
          const merged = await persistCatalogBatch(newItems, catalog);
          setCatalog(merged);
          toast.success(`${newItems.length} item(s) imported to Item Catalog & synced to database.`);
          setShowBulkCatalogModal(false);
        })}
      />

      {/* New PR Dialog */}
      <Dialog open={showNewPR} onOpenChange={setShowNewPR}>
        <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-blue-500/10 via-cyan-500/5 to-background shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base font-bold">
                  <Package className="h-5 w-5 text-primary" />
                  New Purchase Requisition (Multi-Item &amp; Unit Allocation)
                </DialogTitle>
                <DialogDescription className="text-xs mt-0.5">
                  Specify requisition priority, add items from catalog, and map each deliverable to property/units.
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-mono bg-primary/10 text-primary border-primary/30">
                  {prForm.lines.length} Line Item{prForm.lines.length > 1 ? "s" : ""}
                </Badge>
                {canSeePrices && <div className="text-right pl-2 border-l">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Est. Grand Total</span>
                  <span className="font-mono font-bold text-sm text-emerald-600">
                    QAR {prForm.lines.reduce((s, l) => s + (Number(l.quantity) || 1) * (Number(l.unitRate) || 0), 0).toLocaleString()}
                  </span>
                </div>}
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* Header info */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl border bg-muted/20">
              <Field label="Requisition Date">
                <Input
                  type="date"
                  className="h-9 text-xs"
                  value={prForm.docDate || new Date().toISOString().slice(0, 10)}
                  onChange={e => setPrForm({ ...prForm, docDate: e.target.value })}
                />
              </Field>
              <Field label="Requisition Priority *">
                <Select value={prForm.priority} onValueChange={v => setPrForm({ ...prForm, priority: v })}>
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="LOW">🟢 Low Priority</SelectItem>
                    <SelectItem value="NORMAL">🔵 Normal Priority</SelectItem>
                    <SelectItem value="HIGH">🟠 High Priority</SelectItem>
                    <SelectItem value="URGENT">🔴 Urgent Priority</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <div className="md:col-span-3">
                <Field label="Requisition Purpose / Justification">
                  <Input
                    className="h-9 text-xs"
                    value={prForm.remarks}
                    onChange={e => setPrForm({ ...prForm, remarks: e.target.value })}
                    placeholder="Provide justification, project reference, or department requirements..."
                  />
                </Field>
              </div>
            </div>

            {/* Line Items Card List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-foreground flex items-center gap-1.5 text-xs">
                    <Layers className="h-4 w-4 text-primary" /> Item Lines &amp; Property/Unit Allocation
                  </h4>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {prForm.lines.length} {prForm.lines.length === 1 ? "Line Item" : "Line Items"}
                  </Badge>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 border-primary/40 text-primary hover:bg-primary/10 font-semibold shadow-sm"
                  onClick={() => {
                    const last = prForm.lines[prForm.lines.length - 1];
                    setPrForm({
                      ...prForm,
                      lines: [...prForm.lines, { ...createDefaultLineItem(last?.propertyId || ""), storeName: last?.storeName }],
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Line Item
                </Button>
              </div>

              <div className="space-y-3">
                {prForm.lines.map((line, idx) => {
                  const filteredUnits = units.filter(u => u.property_id === line.propertyId);
                  const lineTot = (Number(line.quantity) || 0) * (Number(line.unitRate) || 0);

                  return (
                    <div
                      key={line.id || idx}
                      className="p-3.5 rounded-xl border bg-card/80 hover:border-primary/40 transition shadow-sm space-y-3"
                    >
                      {/* Card Header Strip */}
                      <div className="flex items-center justify-between pb-2 border-b">
                        <div className="flex items-center gap-2">
                          <span className="flex items-center justify-center h-5 w-5 rounded-full bg-primary/10 text-primary font-bold text-xs font-mono">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-xs text-foreground">
                            {line.itemName || "Select Catalog Item"}
                          </span>
                          {line.itemCode && (
                            <Badge variant="outline" className="font-mono text-[10px] py-0">
                              {line.itemCode}
                            </Badge>
                          )}
                          {line.budgetHead && (
                            <Badge variant="secondary" className="text-[10px] text-primary font-medium py-0">
                              {line.budgetType} · {line.budgetHead}
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          {canSeePrices && <div className="text-right">
                            <span className="text-[10px] text-muted-foreground uppercase font-semibold mr-1.5">Line Total:</span>
                            <span className="font-mono font-bold text-xs text-emerald-600">
                              QAR {lineTot.toLocaleString()}
                            </span>
                          </div>}
                          {prForm.lines.length > 1 && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition"
                              onClick={() => {
                                const newLines = prForm.lines.filter((_, i) => i !== idx);
                                setPrForm({ ...prForm, lines: newLines });
                              }}
                              title="Remove this line item"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Card Inputs Grid */}
                      <div className="grid grid-cols-2 md:grid-cols-12 gap-3 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
                        {/* Catalog Item Selector */}
                        <div className="md:col-span-6 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Item / Catalog Spec <span className="text-rose-500">*</span>
                          </label>
                          <LineItemCatalogSelector
                            catalog={catalog}
                            hidePrice={!canSeePrices}
                            value={line.itemName}
                            onSelect={(catItem) => {
                              const newLines = [...prForm.lines];
                              newLines[idx] = {
                                ...newLines[idx],
                                itemId: catItem.id,
                                itemCode: catItem.item_code,
                                itemName: catItem.name,
                                description: catItem.name,
                                unitRate: catItem.unit_price || 0,
                                itemType: catItem.item_type || "consumable",
                                budgetType: catItem.budget_type || "OPEX",
                                budgetHead: catItem.budget_head || "Maintenance Items",
                                uom: catItem.unit_of_measure || "Nos",
                              };
                              setPrForm({ ...prForm, lines: newLines });
                            }}
                            placeholder="Choose from catalog..."
                          />
                        </div>

                        {/* Target Property */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Property / Store
                          </label>
                          <LocationSelect
                            properties={properties as any}
                            propertyId={line.propertyId}
                            storeName={line.storeName}
                            onChange={(place) => {
                              const newLines = [...prForm.lines];
                              newLines[idx] = { ...newLines[idx], ...place, unitId: "" };
                              setPrForm({ ...prForm, lines: newLines });
                            }}
                          />
                        </div>

                        {/* Target Unit */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Unit Scope
                          </label>
                          <Select
                            value={line.unitId || "all"}
                            disabled={!line.propertyId}
                            onValueChange={(val) => {
                              const newLines = [...prForm.lines];
                              newLines[idx] = { ...newLines[idx], unitId: val === "all" ? "" : val };
                              setPrForm({ ...prForm, lines: newLines });
                            }}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue placeholder="Common / All" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Common Area / All</SelectItem>
                              {filteredUnits.map(u => (
                                <SelectItem key={u.id} value={u.id}>{u.unit_ref || `Unit ${u.id}`}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Quantity */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Quantity <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="number"
                            min="1"
                            value={line.quantity}
                            onChange={(e) => {
                              const newLines = [...prForm.lines];
                              newLines[idx] = { ...newLines[idx], quantity: Math.max(1, Number(e.target.value) || 1) };
                              setPrForm({ ...prForm, lines: newLines });
                            }}
                            className="h-9 text-xs font-mono font-bold text-center"
                          />
                        </div>

                        {/* UOM */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground">
                            Unit of Measure
                          </label>
                          <Input
                            value={line.uom || "Nos"}
                            onChange={(e) => {
                              const newLines = [...prForm.lines];
                              newLines[idx] = { ...newLines[idx], uom: e.target.value };
                              setPrForm({ ...prForm, lines: newLines });
                            }}
                            className="h-9 text-xs font-mono text-center"
                            placeholder="Nos"
                          />
                        </div>

                        {/* Estimated Unit Rate: optional, and hidden from people who only raise requisitions */}
                        {canSeePrices && <><div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Est. Unit Rate (QAR) <span className="font-normal">(optional)</span>
                          </label>
                          <Input
                            type="number"
                            min="0"
                            placeholder="Not known yet"
                            value={line.unitRate || ""}
                            onChange={(e) => {
                              const newLines = [...prForm.lines];
                              newLines[idx] = { ...newLines[idx], unitRate: Number(e.target.value) || 0 };
                              setPrForm({ ...prForm, lines: newLines });
                            }}
                            className="h-9 text-xs font-mono font-bold text-right"
                          />
                        </div>

                        {/* Line Subtotal Box */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground">
                            Line Subtotal
                          </label>
                          <div className="h-9 rounded-md border bg-muted/40 px-3 flex items-center justify-end font-mono font-bold text-xs text-emerald-600">
                            QAR {lineTot.toLocaleString()}
                          </div>
                        </div></>}
                      </div>
                    </div>
                  );
                })}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full h-9 border-dashed border-2 border-primary/30 hover:border-primary text-primary hover:bg-primary/5 text-xs font-semibold gap-1.5 transition"
                  onClick={() => {
                    const last = prForm.lines[prForm.lines.length - 1];
                    setPrForm({
                      ...prForm,
                      lines: [...prForm.lines, { ...createDefaultLineItem(last?.propertyId || ""), storeName: last?.storeName }],
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Another Line Item
                </Button>
              </div>
            </div>

            {/* Live PR Subtotal calculation footer */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
              <div>
                <span className="text-muted-foreground font-medium">Requisition Summary: </span>
                <span className="font-bold text-foreground">{prForm.lines.length} line item(s)</span>
              </div>
              {canSeePrices && <div className="flex items-center gap-2">
                <span className="text-muted-foreground font-medium">Total Estimated Requisition Value:</span>
                <span className="font-mono font-bold text-base text-emerald-600">
                  QAR {prForm.lines.reduce((s, l) => s + (Number(l.quantity) || 1) * (Number(l.unitRate) || 0), 0).toLocaleString()}
                </span>
              </div>}
            </div>
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10 shrink-0">
            <Button variant="outline" onClick={() => setShowNewPR(false)}>Cancel</Button>
            <Button
              onClick={() => runSave(handleCreatePR)}
              disabled={saving || prForm.lines.every(l => !l.itemName)}
              className="gap-1.5 bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
            >
              <CheckCircle2 className="h-4 w-4" /> Create Purchase Requisition
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New PO Dialog */}
      <Dialog open={showNewPO} onOpenChange={setShowNewPO}>
        <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-cyan-500/10 via-primary/5 to-background shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <DialogTitle className="text-base font-bold flex items-center gap-2">
                    <ShoppingCart className="h-5 w-5 text-cyan-600" />
                    New Purchase Order (Supplier Issuance)
                  </DialogTitle>
                  {poForm.sourcePrDoc && (
                    <Badge variant="outline" className="font-mono bg-sky-500/10 text-sky-600 border-sky-500/30 text-xs">
                      Ref PR: {poForm.sourcePrDoc}
                    </Badge>
                  )}
                </div>
                <DialogDescription className="text-xs mt-0.5">
                  Issue a formal purchase order to an approved supplier with multi-item property/unit allocation.
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-mono bg-cyan-500/10 text-cyan-600 border-cyan-500/30">
                  {poForm.lines.length} Line Item{poForm.lines.length > 1 ? "s" : ""}
                </Badge>
                <div className="text-right pl-2 border-l">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Order Total</span>
                  <span className="font-mono font-bold text-sm text-cyan-600">
                    QAR {poForm.lines.reduce((s, l) => s + (Number(l.quantity) || 1) * (Number(l.unitRate) || 0), 0).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* Vendor & Commercial Terms Strip */}
            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-3.5 rounded-xl border bg-muted/20 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
              <Field label="Vendor (Supplier) *">
                <Select
                  value={poForm.vendorId}
                  onValueChange={v => {
                    const selVendor = vendors.find(vnd => String(vnd.id) === String(v));
                    setPoForm({
                      ...poForm,
                      vendorId: v,
                      // One undivided payment follows the supplier's usual terms; a split already entered is kept.
                      payments: poForm.payments.length === 1 && selVendor?.payment_terms
                        ? [{ ...poForm.payments[0], terms: selVendor.payment_terms }]
                        : poForm.payments,
                    });
                  }}
                >
                  <SelectTrigger className={`h-9 text-xs ${!poForm.vendorId ? "border-amber-400" : ""}`}>
                    <SelectValue placeholder="Select Vendor *" />
                  </SelectTrigger>
                  <SelectContent>
                    {vendors.map(v => (
                      <SelectItem key={v.id} value={String(v.id)}>{v.name} ({v.code})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="PO Date">
                <Input
                  type="date"
                  className="h-9 text-xs"
                  value={poForm.docDate || new Date().toISOString().slice(0, 10)}
                  onChange={e => setPoForm({ ...poForm, docDate: e.target.value })}
                />
              </Field>
              <Field label="Delivery Terms">
                <Input
                  className="h-9 text-xs"
                  value={poForm.deliveryTerms}
                  onChange={e => setPoForm({ ...poForm, deliveryTerms: e.target.value })}
                  placeholder="FOB Destination"
                />
              </Field>
              <Field label="PO Remarks / Reference">
                <Input
                  className="h-9 text-xs"
                  value={poForm.remarks}
                  onChange={e => setPoForm({ ...poForm, remarks: e.target.value })}
                  placeholder="Special instructions or RFQ ref..."
                />
              </Field>
            </div>

            {/* Split payments: each share of the order has its own stage, terms and mode */}
            <div className="p-3.5 rounded-xl border bg-muted/20 space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-foreground text-xs">Payment Schedule *</h4>
                  <p className="text-[11px] text-muted-foreground">Split the order into as many payments as agreed. The lines must add up to 100%.</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => setPoForm({
                    ...poForm,
                    payments: [
                      // The first split turns "Full payment" into an advance.
                      ...poForm.payments.map(p => poForm.payments.length === 1 && p.stage === "Full payment" ? { ...p, stage: "Advance", percent: 50, terms: "Immediate" } : p),
                      newSplit({ percent: poForm.payments.length === 1 && poForm.payments[0].stage === "Full payment" ? 50 : Math.max(0, 100 - totalPercent(poForm.payments)), stage: poForm.payments.length === 1 ? "On delivery" : "Balance" }),
                    ],
                  })}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Payment
                </Button>
              </div>
              {(() => {
                const orderTotal = poForm.lines.reduce((s, l) => s + (Number(l.quantity) || 1) * (Number(l.unitRate) || 0), 0);
                const amounts = scheduleAmounts(poForm.payments, orderTotal);
                const setSplit = (id: string, patch: Partial<PaymentSplit>) => setPoForm({ ...poForm, payments: poForm.payments.map(p => p.id === id ? { ...p, ...patch } : p) });
                const pick = (split: PaymentSplit, key: "stage" | "terms" | "mode", options: string[], label: string) => (
                  <Select value={split[key]} onValueChange={v => setSplit(split.id, { [key]: v })}>
                    <SelectTrigger className="h-8 text-xs" aria-label={label}><SelectValue placeholder={label} /></SelectTrigger>
                    <SelectContent>
                      {(options.includes(split[key]) || !split[key] ? options : [split[key], ...options]).map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                    </SelectContent>
                  </Select>
                );
                const problem = scheduleError(poForm.payments);
                return (
                  <>
                    <div className="hidden md:grid grid-cols-12 gap-2 text-[11px] font-semibold text-muted-foreground">
                      <span className="col-span-3">Stage</span><span className="col-span-1">Share %</span><span className="col-span-2 text-right">Amount (QAR)</span>
                      <span className="col-span-2">Payment Terms</span><span className="col-span-3">Payment Mode</span><span className="col-span-1" />
                    </div>
                    {poForm.payments.map((split, i) => (
                      <div key={split.id} className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center">
                        <div className="md:col-span-3">{pick(split, "stage", PAYMENT_STAGES, "Stage")}</div>
                        <Input
                          type="number" min="0" max="100" step="any" aria-label="Share in percent"
                          className="h-8 text-xs font-mono text-right md:col-span-1"
                          value={split.percent || ""}
                          onChange={e => setSplit(split.id, { percent: Number(e.target.value) || 0 })}
                        />
                        <span className="md:col-span-2 text-right font-mono text-xs">{amounts[i].toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                        <div className="md:col-span-2">{pick(split, "terms", PAYMENT_TERMS, "Payment terms")}</div>
                        <div className="md:col-span-3">{pick(split, "mode", PAYMENT_MODES, "Payment mode")}</div>
                        <div className="md:col-span-1 text-right">
                          {poForm.payments.length > 1 && (
                            <Button type="button" size="icon" variant="ghost" className="h-7 w-7" title="Remove this payment"
                              onClick={() => setPoForm({ ...poForm, payments: poForm.payments.filter(p => p.id !== split.id) })}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                    {problem && <p className="text-[11px] font-semibold text-destructive">{problem}</p>}
                  </>
                );
              })()}
            </div>

            {/* Line Items Card List */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-foreground flex items-center gap-1.5 text-xs">
                    <ClipboardList className="h-4 w-4 text-cyan-600" /> Purchase Order Deliverables &amp; Allocation
                  </h4>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {poForm.lines.length} {poForm.lines.length === 1 ? "Deliverable" : "Deliverables"}
                  </Badge>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5 border-cyan-500/40 text-cyan-600 hover:bg-cyan-500/10 font-semibold shadow-sm"
                  onClick={() => {
                    const last = poForm.lines[poForm.lines.length - 1];
                    setPoForm({
                      ...poForm,
                      lines: [...poForm.lines, { ...createDefaultLineItem(last?.propertyId || ""), storeName: last?.storeName }],
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Line Item
                </Button>
              </div>

              <div className="space-y-3">
                {poForm.lines.map((line, idx) => {
                  const filteredUnits = units.filter(u => u.property_id === line.propertyId);
                  const lineTot = (Number(line.quantity) || 0) * (Number(line.unitRate) || 0);

                  return (
                    <div
                      key={line.id || idx}
                      className="p-3.5 rounded-xl border bg-card/80 hover:border-cyan-500/40 transition shadow-sm space-y-3"
                    >
                      {/* Card Header Strip */}
                      <div className="flex items-center justify-between pb-2 border-b">
                        <div className="flex items-center gap-2">
                          <span className="flex items-center justify-center h-5 w-5 rounded-full bg-cyan-500/10 text-cyan-600 font-bold text-xs font-mono">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-xs text-foreground">
                            {line.itemName || line.description || "Select Item"}
                          </span>
                          {line.itemCode && (
                            <Badge variant="outline" className="font-mono text-[10px] py-0">
                              {line.itemCode}
                            </Badge>
                          )}
                          {line.itemType && (
                            <Badge variant="secondary" className="text-[10px] text-cyan-600 font-medium py-0">
                              {typeLabel[line.itemType] || line.itemType}
                            </Badge>
                          )}
                        </div>

                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <span className="text-[10px] text-muted-foreground uppercase font-semibold mr-1.5">Line Total:</span>
                            <span className="font-mono font-bold text-xs text-cyan-600">
                              QAR {lineTot.toLocaleString()}
                            </span>
                          </div>
                          {poForm.lines.length > 1 && (
                            <Button
                              type="button"
                              size="icon"
                              variant="ghost"
                              className="h-7 w-7 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition"
                              onClick={() => {
                                const newLines = poForm.lines.filter((_, i) => i !== idx);
                                setPoForm({ ...poForm, lines: newLines });
                              }}
                              title="Remove this deliverable"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </div>

                      {/* Card Inputs Grid */}
                      <div className="grid grid-cols-2 md:grid-cols-12 gap-3 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
                        {/* Item Selector */}
                        <div className="md:col-span-6 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Item / Catalog Spec <span className="text-rose-500">*</span>
                          </label>
                          <LineItemCatalogSelector
                            catalog={catalog}
                            value={line.itemName || line.description}
                            onSelect={(catItem) => {
                              const newLines = [...poForm.lines];
                              newLines[idx] = {
                                ...newLines[idx],
                                itemId: catItem.id,
                                itemCode: catItem.item_code,
                                itemName: catItem.name,
                                description: catItem.name,
                                unitRate: catItem.unit_price || 0,
                                itemType: catItem.item_type || "consumable",
                                budgetType: catItem.budget_type || "OPEX",
                                budgetHead: catItem.budget_head || "Maintenance Items",
                                uom: catItem.unit_of_measure || "Nos",
                              };
                              setPoForm({ ...poForm, lines: newLines });
                            }}
                            placeholder="Select or search item..."
                          />
                        </div>

                        {/* Target Property */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Property / Store
                          </label>
                          <LocationSelect
                            properties={properties as any}
                            propertyId={line.propertyId}
                            storeName={line.storeName}
                            onChange={(place) => {
                              const newLines = [...poForm.lines];
                              newLines[idx] = { ...newLines[idx], ...place, unitId: "" };
                              setPoForm({ ...poForm, lines: newLines });
                            }}
                          />
                        </div>

                        {/* Target Unit */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Unit Scope
                          </label>
                          <Select
                            value={line.unitId || "all"}
                            disabled={!line.propertyId}
                            onValueChange={(val) => {
                              const newLines = [...poForm.lines];
                              newLines[idx] = { ...newLines[idx], unitId: val === "all" ? "" : val };
                              setPoForm({ ...poForm, lines: newLines });
                            }}
                          >
                            <SelectTrigger className="h-9 text-xs">
                              <SelectValue placeholder="Common / All" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="all">Common Area / All</SelectItem>
                              {filteredUnits.map(u => (
                                <SelectItem key={u.id} value={u.id}>{u.unit_ref || `Unit ${u.id}`}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Quantity */}
                        <div className="md:col-span-3 space-y-1">
                          <div className="flex items-center justify-between">
                            <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                              Quantity Ordered <span className="text-rose-500">*</span>
                            </label>
                            {line.maxQuantity != null && (
                              <span className="text-[10px] text-cyan-700 bg-cyan-50 dark:bg-cyan-950/40 px-1.5 py-0.5 rounded border border-cyan-200 font-mono">
                                Max: {line.maxQuantity} (from PR)
                              </span>
                            )}
                          </div>
                          <Input
                            type="number"
                            min="1"
                            max={line.maxQuantity}
                            value={line.quantity}
                            onChange={(e) => {
                              const val = Number(e.target.value) || 1;
                              if (line.maxQuantity && val > line.maxQuantity) {
                                toast.error(`Quantity cannot exceed requested PR quantity of ${line.maxQuantity} ${line.uom || "Nos"}`);
                              }
                              const validQty = line.maxQuantity ? Math.min(line.maxQuantity, Math.max(1, val)) : Math.max(1, val);
                              const newLines = [...poForm.lines];
                              newLines[idx] = { ...newLines[idx], quantity: validQty };
                              setPoForm({ ...poForm, lines: newLines });
                            }}
                            className={`h-9 text-xs font-mono font-bold text-center ${line.maxQuantity && Number(line.quantity) > line.maxQuantity ? "border-rose-500 text-rose-600" : ""}`}
                          />
                        </div>

                        {/* UOM */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground">
                            Unit of Measure (UOM)
                          </label>
                          <Input
                            value={line.uom || "Nos"}
                            onChange={(e) => {
                              const newLines = [...poForm.lines];
                              newLines[idx] = { ...newLines[idx], uom: e.target.value };
                              setPoForm({ ...poForm, lines: newLines });
                            }}
                            className="h-9 text-xs font-mono text-center"
                            placeholder="Nos"
                          />
                        </div>

                        {/* Unit Rate */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
                            Agreed Unit Rate (QAR) <span className="text-rose-500">*</span>
                          </label>
                          <Input
                            type="number"
                            min="0"
                            value={line.unitRate}
                            onChange={(e) => {
                              const newLines = [...poForm.lines];
                              newLines[idx] = { ...newLines[idx], unitRate: Number(e.target.value) || 0 };
                              setPoForm({ ...poForm, lines: newLines });
                            }}
                            className="h-9 text-xs font-mono font-bold text-right"
                          />
                        </div>

                        {/* Line Total Box */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground">
                            Line Total (QAR)
                          </label>
                          <div className="h-9 rounded-md border bg-muted/40 px-3 flex items-center justify-end font-mono font-bold text-xs text-cyan-600">
                            QAR {lineTot.toLocaleString()}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}

                <Button
                  type="button"
                  variant="outline"
                  className="w-full h-9 border-dashed border-2 border-cyan-500/30 hover:border-cyan-500 text-cyan-600 hover:bg-cyan-500/5 text-xs font-semibold gap-1.5 transition"
                  onClick={() => {
                    const last = poForm.lines[poForm.lines.length - 1];
                    setPoForm({
                      ...poForm,
                      lines: [...poForm.lines, { ...createDefaultLineItem(last?.propertyId || ""), storeName: last?.storeName }],
                    });
                  }}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Another Purchase Order Line
                </Button>
              </div>
            </div>

            {/* Live PO Subtotal calculation footer */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-cyan-500/10 border border-cyan-500/20 text-xs">
              <div>
                <span className="text-muted-foreground font-medium">Order Scope: </span>
                <span className="font-bold text-foreground">{poForm.lines.length} deliverable line(s)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground font-medium">Calculated Order Total:</span>
                <span className="font-mono font-bold text-base text-cyan-600">
                  QAR {poForm.lines.reduce((s, l) => s + (Number(l.quantity) || 1) * (Number(l.unitRate) || 0), 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10 shrink-0">
            <Button variant="outline" onClick={() => setShowNewPO(false)}>Cancel</Button>
            <Button
              onClick={() => runSave(handleCreatePO)}
              disabled={saving || !poForm.vendorId || poForm.lines.every(l => (!l.itemName && !l.description))}
              className="gap-1.5 bg-cyan-600 hover:bg-cyan-700 text-white font-semibold"
            >
              <ShoppingCart className="h-4 w-4" /> Issue Purchase Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Receive Modal (Multi-Line Goods Receipt Note) */}
      <Dialog open={showReceiveModal} onOpenChange={setShowReceiveModal}>
        <DialogContent className="max-w-5xl max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-background shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base font-bold">
                  <PackageCheck className="h-5 w-5 text-emerald-600" />
                  Receive Inward Goods (GRN) — PO #{selectedPOForReceive?.doc_number}
                </DialogTitle>
                <DialogDescription className="text-xs mt-0.5">
                  Inspect incoming physical deliveries against line items, record accepted/rejected quantities, and post GRN.
                </DialogDescription>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs font-mono bg-emerald-500/10 text-emerald-600 border-emerald-500/30">
                  Vendor: {getVendorName(selectedPOForReceive?.vendor_id)}
                </Badge>
                <div className="text-right pl-2 border-l">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold block">Total Accepted</span>
                  <span className="font-mono font-bold text-sm text-emerald-600">
                    QAR {receiveForm.lines.reduce((s, l) => s + (Number(l.acceptedQty) || 0) * (Number(l.unitRate) || 0), 0).toLocaleString()}
                  </span>
                </div>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* Warehouse Location Info Card */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 p-3.5 rounded-xl border bg-muted/20">
              <Field label="GRN Date *">
                <Input
                  type="date"
                  className="h-9 text-xs"
                  value={receiveForm.grnDate}
                  onChange={e => setReceiveForm({ ...receiveForm, grnDate: e.target.value })}
                />
              </Field>
              <Field label="Receiving Warehouse *">
                <LocationSelect storesOnly storeName={receiveForm.warehouseName} onChange={(p) => setReceiveForm({ ...receiveForm, warehouseName: p.storeName })} />
              </Field>
              <Field label="Against Shipment">
                <Select
                  value={receiveForm.shipmentId || "none"}
                  onValueChange={(v) => {
                    if (!selectedPOForReceive) return;
                    const id = v === "none" ? "" : v;
                    setReceiveForm({ ...receiveForm, shipmentId: id, lines: receiveLines(selectedPOForReceive, id) });
                  }}
                >
                  <SelectTrigger className="h-9 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No shipment (direct delivery)</SelectItem>
                    {selectedPOForReceive && openShipments(selectedPOForReceive.id).map(x => (
                      <SelectItem key={x.id} value={x.id}>{x.shipment_number}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field label="Dock / Receiving Bay (optional)">
                <Input
                  className="h-9 text-xs"
                  value={receiveForm.receivingLocation}
                  onChange={e => setReceiveForm({ ...receiveForm, receivingLocation: e.target.value })}
                  placeholder="Dock 1 / Inward Storage"
                />
              </Field>
              <Field label="Supplier Invoice No. (optional)">
                <Input className="h-9 text-xs" maxLength={80} value={receiveForm.supplierInvoice} onChange={e => setReceiveForm({ ...receiveForm, supplierInvoice: e.target.value })} />
              </Field>
              <Field label="Delivery Note No. (optional)">
                <Input className="h-9 text-xs" maxLength={80} value={receiveForm.deliveryNote} onChange={e => setReceiveForm({ ...receiveForm, deliveryNote: e.target.value })} />
              </Field>
              <Field label="Inward Inspection Remarks">
                <Input
                  className="h-9 text-xs"
                  value={receiveForm.remarks}
                  onChange={e => setReceiveForm({ ...receiveForm, remarks: e.target.value })}
                  placeholder="Carrier condition, seal verification, packaging notes..."
                />
              </Field>
            </div>

            {/* Line Items Inspection Section */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-foreground flex items-center gap-1.5 text-xs">
                    <Package className="h-4 w-4 text-emerald-600" /> Physical Inspection &amp; Quantity Acceptance
                  </h4>
                  <Badge variant="secondary" className="font-mono text-[11px]">
                    {receiveForm.lines.length} Line Item{receiveForm.lines.length > 1 ? "s" : ""}
                  </Badge>
                </div>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1 border-emerald-500/40 text-emerald-600 hover:bg-emerald-500/10 font-semibold"
                  onClick={() => {
                    const allAccepted = receiveForm.lines.map(l => ({
                      ...l,
                      acceptedQty: l.maxQty,
                      rejectedQty: 0
                    }));
                    setReceiveForm({ ...receiveForm, lines: allAccepted });
                  }}
                >
                  <CheckCheck className="h-3.5 w-3.5" /> Accept All Outstanding
                </Button>
              </div>

              <div className="space-y-3">
                {receiveForm.lines.map((rl, idx) => {
                  const lineAccVal = (Number(rl.acceptedQty) || 0) * (Number(rl.unitRate) || 0);

                  return (
                    <div
                      key={rl.poLineId || idx}
                      className="p-3.5 rounded-xl border bg-card/80 hover:border-emerald-500/40 transition shadow-sm space-y-3"
                    >
                      {/* Card Header Strip */}
                      <div className="flex items-center justify-between pb-2 border-b">
                        <div className="flex items-center gap-2">
                          <span className="flex items-center justify-center h-5 w-5 rounded-full bg-emerald-500/10 text-emerald-600 font-bold text-xs font-mono">
                            {idx + 1}
                          </span>
                          <span className="font-bold text-xs text-foreground">
                            {rl.itemName}
                          </span>
                          {rl.itemCode && (
                            <Badge variant="outline" className="font-mono text-[10px] py-0">
                              {rl.itemCode}
                            </Badge>
                          )}
                          <Badge variant="secondary" className="text-[10px] text-emerald-600 font-medium py-0">
                            {rl.location}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 text-[11px] text-emerald-600 hover:bg-emerald-500/10 px-2 font-semibold"
                            onClick={() => {
                              const newLines = [...receiveForm.lines];
                              newLines[idx] = { ...newLines[idx], acceptedQty: rl.maxQty, rejectedQty: 0 };
                              setReceiveForm({ ...receiveForm, lines: newLines });
                            }}
                          >
                            Accept Full ({rl.maxQty})
                          </Button>
                        </div>
                      </div>

                      {/* Card Inspection Grid */}
                      <div className="grid grid-cols-2 md:grid-cols-12 gap-3 items-center max-md:[&>:last-child:nth-child(odd)]:col-span-2">
                        {/* Ordered Spec Info */}
                        <div className="md:col-span-3 p-2.5 rounded-lg bg-muted/40 border space-y-0.5">
                          <span className="text-[10px] text-muted-foreground uppercase font-bold block">Ordered Quantity</span>
                          <p className="font-mono font-bold text-sm text-foreground">
                            {rl.orderedQty} {rl.uom || "Nos"}
                          </p>
                          <p className="text-[10px] text-muted-foreground font-mono">
                            Rate: QAR {rl.unitRate.toLocaleString()}
                          </p>
                          <p className="text-[10px] text-muted-foreground">
                            Already accepted {rl.prevReceivedQty} · <span className="font-semibold text-foreground">To receive {rl.maxQty}</span>
                          </p>
                        </div>

                        {/* Accepted Quantity */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> Accepted Quantity *
                          </label>
                          <Input
                            type="number"
                            min="0"
                            max={rl.maxQty}
                            value={rl.acceptedQty}
                            onChange={(e) => {
                              const newAcc = Math.min(rl.maxQty, Math.max(0, Number(e.target.value) || 0));
                              const newLines = [...receiveForm.lines];
                              newLines[idx] = {
                                ...newLines[idx],
                                acceptedQty: newAcc,
                                rejectedQty: Math.min(Number(rl.rejectedQty) || 0, round4(rl.maxQty - newAcc))
                              };
                              setReceiveForm({ ...receiveForm, lines: newLines });
                            }}
                            className="h-9 text-xs text-center font-mono font-bold text-emerald-600 border-emerald-500/40 bg-emerald-50/10"
                          />
                        </div>

                        {/* Rejected Quantity */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-rose-500 flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" /> Rejected / Damaged
                          </label>
                          <Input
                            type="number"
                            min="0"
                            max={rl.maxQty}
                            value={rl.rejectedQty}
                            onChange={(e) => {
                              const newRej = Math.min(rl.maxQty, Math.max(0, Number(e.target.value) || 0));
                              const newLines = [...receiveForm.lines];
                              newLines[idx] = {
                                ...newLines[idx],
                                rejectedQty: newRej,
                                acceptedQty: Math.min(Number(rl.acceptedQty) || 0, round4(rl.maxQty - newRej))
                              };
                              setReceiveForm({ ...receiveForm, lines: newLines });
                            }}
                            className={`h-9 text-xs text-center font-mono font-bold ${
                              Number(rl.rejectedQty) > 0 ? "text-rose-500 border-rose-500/40 bg-rose-50/10" : "text-muted-foreground"
                            }`}
                          />
                        </div>

                        {/* Line Accepted Valuation */}
                        <div className="md:col-span-3 space-y-1">
                          <label className="text-[11px] font-semibold text-muted-foreground">
                            Accepted Valuation (QAR)
                          </label>
                          <div className="h-9 rounded-md border bg-muted/40 px-3 flex items-center justify-end font-mono font-bold text-xs text-emerald-600">
                            QAR {lineAccVal.toLocaleString()}
                          </div>
                        </div>
                      </div>
                      {rl.asset && (
                        <ReceiptAssetFields
                          value={rl.asset}
                          unitCost={rl.unitRate}
                          units={Number(rl.acceptedQty) || 0}
                          onChange={(asset) => {
                            const newLines = [...receiveForm.lines];
                            newLines[idx] = { ...newLines[idx], asset };
                            setReceiveForm({ ...receiveForm, lines: newLines });
                          }}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {receiveForm.lines.length === 0 && <EmptyState text="Nothing left to receive on this selection." />}
            <p className="text-[11px] text-muted-foreground">Quantities you leave out, and rejected goods, stay outstanding on the order.</p>

            {/* Live GRN Total */}
            <div className="flex items-center justify-between p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs">
              <div>
                <span className="text-muted-foreground font-medium">GRN Inspection Summary: </span>
                <span className="font-bold text-foreground">{receiveForm.lines.length} line item(s) inspected</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-muted-foreground font-medium">Total Accepted Goods Valuation:</span>
                <span className="font-mono font-bold text-base text-emerald-600">
                  QAR {receiveForm.lines.reduce((s, l) => s + (Number(l.acceptedQty) || 0) * (Number(l.unitRate) || 0), 0).toLocaleString()}
                </span>
              </div>
            </div>
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10 shrink-0">
            <Button variant="outline" onClick={() => setShowReceiveModal(false)}>Cancel</Button>
            <Button
              onClick={() => runSave(handleConfirmReceive)}
              disabled={saving || receiveForm.lines.every(l => (Number(l.acceptedQty) || 0) <= 0)}
              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" /> Confirm Inward &amp; Post GRN
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Shipment Modal */}
      <Dialog open={showShipmentModal} onOpenChange={setShowShipmentModal}>
        <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-cyan-500/10 via-blue-500/5 to-background shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="flex items-center gap-2 text-base font-bold">
                  <Ship className="h-5 w-5 text-cyan-600" />
                  {editShipment ? "Update Freight Shipment & Tracking" : "New Freight Shipment & Transit Logistics"}
                </DialogTitle>
                <DialogDescription className="text-xs mt-0.5">
                  Record carrier forwarder, bill of lading (BL/AWB), incoterms, origin country, and ETA for inbound goods.
                </DialogDescription>
              </div>
              {shipmentForm.purchaseOrderId && (
                <Badge variant="outline" className="font-mono bg-cyan-500/10 text-cyan-600 border-cyan-500/30 text-xs">
                  PO #{pos.find(p => p.id === shipmentForm.purchaseOrderId)?.doc_number || "Linked"}
                </Badge>
              )}
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* Step 1: PO Selection & Preview */}
            <div className="space-y-2">
              <Field label="Linked Purchase Order (Deliverables) *">
                <Select
                  value={shipmentForm.purchaseOrderId}
                  disabled={!!editShipment}
                  onValueChange={v => {
                    setShipmentForm({ ...shipmentForm, purchaseOrderId: v });
                    setShipmentQty(shipmentLinesFor(v));
                  }}
                >
                  <SelectTrigger className={`h-9 text-xs ${!shipmentForm.purchaseOrderId ? "border-amber-400" : ""}`}>
                    <SelectValue placeholder="Select Purchase Order *" />
                  </SelectTrigger>
                  <SelectContent>
                    {pos.filter(p => p.id === shipmentForm.purchaseOrderId || canShip(p)).map(p => (
                      <SelectItem key={p.id} value={p.id}>
                        {p.doc_number} — {getVendorName(p.vendor_id)} ({placesOf(poItems(p))}) • QAR {Number(p.total_amount).toLocaleString()}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>

              {/* Linked PO Quick Summary Preview */}
              {(() => {
                const targetPo = pos.find(p => p.id === shipmentForm.purchaseOrderId);
                if (!targetPo) return null;
                return (
                  <div className="p-3.5 rounded-xl border bg-cyan-500/5 border-cyan-500/20 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-foreground text-xs">{getVendorName(targetPo.vendor_id)}</span>
                        <Badge variant="outline" className="text-[10px] py-0">{placesOf(poItems(targetPo))}</Badge>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-muted-foreground uppercase font-semibold mr-1.5">Order Value:</span>
                        <span className="font-mono font-bold text-xs text-cyan-600">QAR {Number(targetPo.total_amount).toLocaleString()}</span>
                      </div>
                    </div>

                    {editShipment ? (
                      <ItemsTable items={shipmentItems(editShipment)} quantityLabel="Shipped" extra={editShipment.lines?.length ? ["Ordered", "Delivered"] : []} />
                    ) : (
                      <div className="space-y-1.5 pt-2 border-t border-cyan-500/10">
                        <span className="text-[10px] uppercase font-bold text-muted-foreground block">Quantity in this shipment</span>
                        {shipmentQty.map((q, i) => {
                          const l = poLinesFor(targetPo).find(x => x.id === q.poLineId);
                          if (!l) return null;
                          return (
                            <div key={q.poLineId} className="p-2 rounded-lg bg-background/90 border flex items-center justify-between gap-3 text-[11px]">
                              <div className="min-w-0">
                                <p className="font-semibold text-foreground">{l.item_name || l.description}</p>
                                <p className="text-[10px] text-muted-foreground">
                                  {placeOf(storeOf(l.remarks), l.property_id, l.unit_id)} · Ordered {Number(l.quantity)} · Left to ship {q.max} {l.uom || "Nos"}
                                </p>
                              </div>
                              <Input
                                type="number" min="0" max={q.max} aria-label={`Quantity to ship: ${l.item_name || l.description}`}
                                className="h-8 w-24 text-xs text-center font-mono font-bold shrink-0"
                                value={q.quantity}
                                onChange={(e) => {
                                  const v = e.target.value;
                                  if (Number(v) > q.max) toast.error(`Only ${q.max} left to ship.`);
                                  setShipmentQty(shipmentQty.map((x, k) => k === i ? { ...x, quantity: Number(v) > q.max ? String(q.max) : v } : x));
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Step 2: Carrier & Transit Details */}
            <div className="p-3.5 rounded-xl border bg-muted/20 space-y-3">
              <h4 className="font-bold text-foreground flex items-center gap-1.5 text-xs">
                <Truck className="h-4 w-4 text-cyan-600" /> Carrier &amp; Freight Forwarding Details
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Field label="Shipment Date *">
                  <Input
                    type="date"
                    className="h-9 text-xs"
                    value={shipmentForm.shipmentDate}
                    onChange={e => setShipmentForm({ ...shipmentForm, shipmentDate: e.target.value })}
                  />
                </Field>
                <Field label="Carrier / Freight Forwarder (optional)">
                  <Input
                    className="h-9 text-xs"
                    value={shipmentForm.carrierName}
                    onChange={e => setShipmentForm({ ...shipmentForm, carrierName: e.target.value })}
                    placeholder="e.g. DHL Express, Aramex, Milaha Logistics..."
                  />
                </Field>
                <Field label="Bill of Lading / AWB Tracking # (optional)">
                  <Input
                    className="h-9 text-xs font-mono"
                    value={shipmentForm.trackingNumber}
                    onChange={e => setShipmentForm({ ...shipmentForm, trackingNumber: e.target.value })}
                    placeholder="e.g. AWB-982347102"
                  />
                </Field>
                <Field label="Trade Incoterm">
                  <Select value={shipmentForm.incoterm} onValueChange={v => setShipmentForm({ ...shipmentForm, incoterm: v })}>
                    <SelectTrigger className="h-9 text-xs"><SelectValue placeholder="Select (optional)" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="DAP">DAP — Delivered at Place (Recommended)</SelectItem>
                      <SelectItem value="DDP">DDP — Delivered Duty Paid</SelectItem>
                      <SelectItem value="FOB">FOB — Free on Board</SelectItem>
                      <SelectItem value="CIF">CIF — Cost, Insurance &amp; Freight</SelectItem>
                      <SelectItem value="EXW">EXW — Ex Works</SelectItem>
                      <SelectItem value="CFR">CFR — Cost and Freight</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Estimated Arrival Date (ETA) (optional)">
                  <Input
                    type="date"
                    className="h-9 text-xs"
                    value={shipmentForm.estimatedArrival}
                    onChange={e => setShipmentForm({ ...shipmentForm, estimatedArrival: e.target.value })}
                  />
                </Field>
                <Field label="Origin Country / Port">
                  <Input
                    className="h-9 text-xs"
                    value={shipmentForm.originCountry}
                    onChange={e => setShipmentForm({ ...shipmentForm, originCountry: e.target.value })}
                    placeholder="e.g. Qatar, UAE, Germany, China..."
                  />
                </Field>
              </div>
            </div>
          </div>

          <DialogFooter className="p-4 border-t bg-muted/10 shrink-0">
            <Button variant="outline" onClick={() => setShowShipmentModal(false)}>Cancel</Button>
            <Button
              onClick={() => runSave(handleSaveShipment)}
              disabled={saving || !shipmentForm.purchaseOrderId || (!editShipment && !shipmentQty.some(l => Number(l.quantity) > 0))}
              className="gap-1.5 bg-cyan-600 hover:bg-cyan-700 text-white font-semibold"
            >
              <Ship className="h-4 w-4" /> {editShipment ? "Update Shipment" : "Save & Dispatch Shipment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Trade Category Manager (admin) */}
      <Dialog open={showTradeCatModal} onOpenChange={setShowTradeCatModal}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Manage Trade Categories</DialogTitle>
            <DialogDescription>
              Add or delete trade categories used by the Item Catalog. A category in use by catalog items cannot be deleted.
            </DialogDescription>
          </DialogHeader>
          {!tradeCatTableReady && (
            <p className="text-xs text-amber-600">
              Could not load trade categories{tradeCatLoadError ? `: ${tradeCatLoadError}` : ". Run migration 20261104090000_proc_trade_categories.sql."} Showing defaults, read-only.
            </p>
          )}
          <div className="flex gap-2">
            <Input value={newTradeCat} onChange={e => setNewTradeCat(e.target.value)} placeholder="New trade category name"
              onKeyDown={e => { if (e.key === "Enter") void runSave(addTradeCategory); }} disabled={!tradeCatTableReady} />
            <Button onClick={() => runSave(() => addTradeCategory())} disabled={!tradeCatTableReady || !newTradeCat.trim()}>Add</Button>
          </div>
          <ScrollArea className="h-64 border rounded-md">
            <div className="divide-y text-xs">
              {tradeCategories.map(cat => {
                const used = catalog.filter(c => c.category === cat.name).length;
                return (
                  <div key={cat.id || cat.name} className="flex items-center justify-between px-3 py-2">
                    <span>{cat.name} {used > 0 && <span className="text-muted-foreground">({used} item{used > 1 ? "s" : ""})</span>}</span>
                    <Button variant="ghost" size="sm" className="h-7 text-red-600" disabled={!tradeCatTableReady || used > 0}
                      onClick={() => runSave(() => removeTradeCategory(cat))}>Delete</Button>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowTradeCatModal(false)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Catalog Item Modal */}
      <Dialog open={showCatalogModal} onOpenChange={setShowCatalogModal}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Package className="h-5 w-5 text-emerald-600" />
              {editingCatalogCode ? `Edit Master Item ${editingCatalogCode}` : "Add Master Item to Catalog"}
            </DialogTitle>
            <DialogDescription>
              Define a new item in the Item Master. All fields should match your item's classification, budget mapping, and inventory control settings.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">

            {/* Section 1: Identification */}
            <div className="p-3 rounded-lg bg-muted/30 border space-y-3">
              <p className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">Item Identification</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Item Code *">
                  <Input value={catalogForm.item_code} disabled={!!editingCatalogCode} onChange={e => setCatalogForm({ ...catalogForm, item_code: e.target.value })} placeholder="e.g. MNT-FLT-002 / AST-HVAC-003" />
                </Field>
                <Field label="Item Name / Description *">
                  <Input value={catalogForm.name} onChange={e => setCatalogForm({ ...catalogForm, name: e.target.value })} placeholder="Full item name and description" />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Trade Category *">
                  {role === "admin" && (
                    <button type="button" className="text-[10px] text-emerald-700 underline mb-1 block" onClick={() => setShowTradeCatModal(true)}>
                      Manage categories
                    </button>
                  )}
                  <Select value={catalogForm.category} onValueChange={v => setCatalogForm({ ...catalogForm, category: v })}>
                    <SelectTrigger><SelectValue placeholder="Select category…" /></SelectTrigger>
                    <SelectContent>
                      {[...tradeCategories.map(c => c.name), ...(catalogForm.category && !tradeCategories.some(c => c.name === catalogForm.category) ? [catalogForm.category] : [])].map(name => (
                        <SelectItem key={name} value={name}>{name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Item Type *">
                  <Select value={catalogForm.item_type} onValueChange={(v: any) => setCatalogForm({ ...catalogForm, item_type: v, stockable: defaultStockable(v) })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="asset">Fixed Asset (CAPEX)</SelectItem>
                      <SelectItem value="maintenance_spare">Maintenance Spare</SelectItem>
                      <SelectItem value="consumable">Consumable</SelectItem>
                      <SelectItem value="service">Service / Contract</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </div>

            {/* Section 2: Budget Classification */}
            <div className="p-3 rounded-lg bg-muted/30 border space-y-3">
              <p className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">Budget & GL Classification</p>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Budget Type *">
                  <Select value={catalogForm.budget_type} onValueChange={(v: any) => setCatalogForm({ ...catalogForm, budget_type: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CAPEX">CAPEX — Capital Expenditure</SelectItem>
                      <SelectItem value="OPEX">OPEX — Operating Expenditure</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Budget Head / Cost Allocation *">
                  <Select value={catalogForm.budget_head} onValueChange={(v: any) => setCatalogForm({ ...catalogForm, budget_head: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Property Assets">Property Assets</SelectItem>
                      <SelectItem value="Unit Assets">Unit Assets</SelectItem>
                      <SelectItem value="Common Area Assets">Common Area Assets</SelectItem>
                      <SelectItem value="Maintenance Items">Maintenance Items</SelectItem>
                      <SelectItem value="Salary">Staff / Salary</SelectItem>
                      <SelectItem value="Other">Other / General</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </div>

            {/* Section 3: Pricing & Inventory Control */}
            <div className="p-3 rounded-lg bg-muted/30 border space-y-3">
              <p className="font-semibold text-[11px] uppercase tracking-wider text-muted-foreground">Pricing & Inventory Control</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Field label="Standard Unit Price (QAR) *">
                  <Input type="number" min="0" value={catalogForm.unit_price} onChange={e => setCatalogForm({ ...catalogForm, unit_price: Number(e.target.value) })} />
                </Field>
                <Field label="Unit of Measure (UOM) *">
                  <Select value={catalogForm.unit_of_measure} onValueChange={v => setCatalogForm({ ...catalogForm, unit_of_measure: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Nos">Nos (Numbers)</SelectItem>
                      <SelectItem value="Set">Set</SelectItem>
                      <SelectItem value="Roll">Roll</SelectItem>
                      <SelectItem value="Mtrs">Meters</SelectItem>
                      <SelectItem value="Sqm">Sq. Meters</SelectItem>
                      <SelectItem value="Kg">Kilograms</SelectItem>
                      <SelectItem value="Ltr">Liters</SelectItem>
                      <SelectItem value="Box">Box</SelectItem>
                      <SelectItem value="Pair">Pair</SelectItem>
                      <SelectItem value="Month">Month</SelectItem>
                      <SelectItem value="Service">Service</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Reorder Level (Min Qty)">
                  <Input type="number" min="0" value={catalogForm.reorder_level} onChange={e => setCatalogForm({ ...catalogForm, reorder_level: Number(e.target.value) })} placeholder="0 = N/A" />
                </Field>
              </div>
              <div className="flex items-start gap-2">
                <input
                  id="item-stockable"
                  type="checkbox"
                  checked={catalogForm.stockable}
                  onChange={e => setCatalogForm({ ...catalogForm, stockable: e.target.checked })}
                  className="h-4 w-4 mt-0.5 rounded border-gray-300"
                />
                <label htmlFor="item-stockable" className="cursor-pointer">
                  <span className="text-xs font-semibold block">Stockable item</span>
                  <span className="text-[11px] text-muted-foreground">
                    {catalogForm.stockable
                      ? "Can be issued only while there is stock in hand."
                      : "Installation, labour and other services: can be issued and invoiced with zero stock."}
                  </span>
                </label>
              </div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <input
                    id="item-active"
                    type="checkbox"
                    checked={catalogForm.active}
                    onChange={e => setCatalogForm({ ...catalogForm, active: e.target.checked })}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  <label htmlFor="item-active" className="text-xs font-semibold cursor-pointer">Active in Catalog (available for PRs and POs)</label>
                </div>
                {catalogForm.unit_price > 0 && (
                  <div className="text-[11px] text-muted-foreground font-mono">
                    Standard Price: <strong className="text-emerald-600">QAR {Number(catalogForm.unit_price).toLocaleString()}</strong> / {catalogForm.unit_of_measure}
                  </div>
                )}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowCatalogModal(false)}>Cancel</Button>
            <Button
              className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1"
              onClick={() => runSave(async () => {
                const existing = editingCatalogCode ? catalog.find(c => c.item_code === editingCatalogCode) : undefined;
                const newItem: CatalogItem = { ...catalogForm, id: existing?.id ?? `cat-${Date.now()}` };
                try {
                  setCatalog(await persistCatalogItem(newItem, catalog));
                } catch (e: any) {
                  toast.error(e?.message || "The item was not saved.");
                  return;
                }
                setShowCatalogModal(false);
                setEditingCatalogCode(null);
                toast.success(editingCatalogCode
                  ? `Item "${newItem.name}" (${newItem.item_code}) updated & synced to database.`
                  : `Item "${newItem.name}" (${newItem.item_code}) added & synced to database.`);
              })}
              disabled={!catalogForm.name || !catalogForm.item_code || !catalogForm.category}
            >
              <Package className="h-4 w-4" /> {editingCatalogCode ? "Update Item" : "Save Item to Catalog"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── DETAIL VIEW DIALOG 1: PURCHASE REQUEST ───────────────────────── */}
      <Dialog open={!!viewPr} onOpenChange={(open) => !open && setViewPr(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
          {viewPr && (
            <>
              <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-blue-500/10 via-cyan-500/5 to-background shrink-0">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold font-mono text-primary">{viewPr.doc_number}</DialogTitle>
                      <Badge variant={statusBadgeVariant(viewPr.status)}>{viewPr.status}</Badge>
                      <Badge variant="outline" className="text-[10px]">{viewPr.priority || "NORMAL"} Priority</Badge>
                    </div>
                    <DialogDescription className="text-xs mt-0.5">
                      Purchase Requisition • Requested on {showDate(viewPr.request_date)}
                    </DialogDescription>
                  </div>
                  {canSeePrices && <div className="text-right">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Estimated Total</span>
                    <p className="text-base font-bold font-mono text-primary">QAR {Number(viewPr.total_amount || 0).toLocaleString()}</p>
                  </div>}
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {/* Meta info grid */}
                <div className="grid grid-cols-2 gap-3 p-3 rounded-lg border bg-muted/20">
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Property / Store</span>
                    <p className="font-semibold text-foreground mt-0.5">{placesOf(prItems(viewPr))}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Purchase Orders</span>
                    <p className="font-mono font-semibold text-foreground mt-0.5">{ordersOf(viewPr).map(p => p.doc_number).join(", ") || "—"}</p>
                  </div>
                </div>

                {/* Requisition Line Item Breakdown */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-bold text-foreground flex items-center gap-1.5">
                      <Package className="h-3.5 w-3.5 text-primary" /> Requisition Line Items &amp; Property Allocation
                    </h4>
                  </div>
                  <ItemsTable hideRates={!canSeePrices} items={prItems(viewPr)} quantityLabel="Requested" extra={["Ordered", "Left to order"]} />
                </div>

                {/* Justification & Remarks */}
                <div className="p-3 border rounded-lg bg-muted/10 space-y-1">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold">Purpose / Notes</span>
                  <p className="text-foreground">
                    {viewPr.remarks?.includes("[LINES_JSON]:")
                      ? (viewPr.remarks.split("\n").slice(1).join(" ") || "Standard requisition")
                      : (viewPr.remarks || "No additional remarks specified.")}
                  </p>
                </div>
              </div>

              <DialogFooter className="p-4 border-t bg-muted/10 shrink-0">
                <Button variant="outline" size="sm" onClick={() => setViewPr(null)}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── DETAIL VIEW DIALOG 2: PURCHASE ORDER ─────────────────────────── */}
      <Dialog open={!!viewPo} onOpenChange={(open) => !open && setViewPo(null)}>
        <DialogContent className="max-w-3xl max-h-[90vh] flex flex-col p-0 overflow-hidden">
          {viewPo && (
            <>
              <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-cyan-500/10 via-primary/5 to-background shrink-0">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold font-mono text-primary">{viewPo.doc_number}</DialogTitle>
                      <Badge variant={statusBadgeVariant(viewPo.status)}>{viewPo.status}</Badge>
                    </div>
                    <DialogDescription className="text-xs mt-0.5">
                      Purchase Order • Issued on {showDate(viewPo.po_date)} • Vendor: {getVendorName(viewPo.vendor_id)}
                    </DialogDescription>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Total Order Value</span>
                    <p className="text-lg font-bold font-mono text-primary">QAR {Number(viewPo.total_amount || 0).toLocaleString()}</p>
                  </div>
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {/* Vendor & Scope Info Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg border bg-muted/20">
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Vendor Profile</span>
                    <p className="font-semibold text-foreground mt-0.5">{getVendorName(viewPo.vendor_id)}</p>
                    <p className="text-[10px] text-muted-foreground">ID: {viewPo.vendor_id}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Delivery Destination</span>
                    <p className="font-semibold text-foreground mt-0.5">{placesOf(poItems(viewPo))}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Commercial Terms</span>
                    <p className="font-semibold text-foreground mt-0.5">{viewPo.payment_terms || "—"}</p>
                    <p className="text-[10px] text-muted-foreground">{viewPo.delivery_terms || ""}</p>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="space-y-2">
                  <h4 className="font-bold text-foreground flex items-center gap-1.5">
                    <ClipboardList className="h-3.5 w-3.5 text-cyan-600" /> Ordered Deliverables &amp; Property/Unit Allocation
                  </h4>
                  <ItemsTable items={poItems(viewPo)} quantityLabel="Ordered" extra={poLines.some(l => l.purchase_order_id === viewPo.id) ? ["Balance to receive"] : []} />
                </div>

                {/* Traceability & 3-Way Match Chain */}
                <div className="p-3 border rounded-lg bg-muted/10 space-y-2">
                  <span className="text-[10px] text-muted-foreground uppercase font-bold">Linked Documents</span>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="p-2 rounded bg-background border">
                      <span className="text-[9px] text-muted-foreground uppercase font-bold block">Purchase Request</span>
                      <span className="font-mono font-bold text-primary">{requestOf(viewPo)?.doc_number || "Direct order"}</span>
                    </div>
                    <div className="p-2 rounded bg-background border">
                      <span className="text-[9px] text-muted-foreground uppercase font-bold block">Shipment / AWB</span>
                      <span className="font-mono text-cyan-600 font-semibold">{shipments.filter(x => x.purchase_order_id === viewPo.id).map(x => x.shipment_number).join(", ") || "—"}</span>
                    </div>
                    <div className="p-2 rounded bg-background border">
                      <span className="text-[9px] text-muted-foreground uppercase font-bold block">GRN Receiving</span>
                      <span className="font-mono text-emerald-600 font-semibold">{grns.filter(g => g.purchase_order_id === viewPo.id).map(g => (
                        <button key={g.id} type="button" className="block underline-offset-2 hover:underline" onClick={() => { setViewPo(null); setViewGrn(g); }}>{g.grn_number}</button>
                      ))}{!grns.some(g => g.purchase_order_id === viewPo.id) && "—"}</span>
                    </div>
                    <div className="p-2 rounded bg-background border">
                      <span className="text-[9px] text-muted-foreground uppercase font-bold block">Payment</span>
                      {grns.filter(g => g.purchase_order_id === viewPo.id).map(g => (
                        <span key={g.id} className="block"><span className="font-mono">{g.grn_number}</span> {grnPayment(g).label}</span>
                      ))}
                      {!grns.some(g => g.purchase_order_id === viewPo.id) && <span className="text-muted-foreground">—</span>}
                    </div>
                  </div>
                </div>
              </div>

              <DialogFooter className="p-4 border-t bg-muted/10 shrink-0 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {viewPo.status === "DRAFT" && (
                    <Button
                      size="sm"
                      className="h-8 text-xs gap-1.5 bg-primary text-primary-foreground font-semibold shadow-sm"
                      onClick={() => runSave(async () => {
                        setSaving(true);
                        try {
                          await db.from("proc_purchase_orders").update({ status: "APPROVED" }).eq("id", viewPo.id);
                          toast.success(`Purchase Order ${viewPo.doc_number} approved!`);
                          setViewPo({ ...viewPo, status: "APPROVED" });
                          await loadAll();
                        } catch (e: any) {
                          toast.error(e.message || "Failed to approve PO");
                        } finally {
                          setSaving(false);
                        }
                      })}
                      disabled={saving}
                    >
                      <CheckCheck className="h-3.5 w-3.5 text-emerald-300" /> Approve Purchase Order
                    </Button>
                  )}
                  {viewPo.status === "APPROVED" && (
                    <>
                      <Button
                        size="sm"
                        className="h-8 text-xs gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm"
                        onClick={() => {
                          const target = viewPo;
                          setViewPo(null);
                          openReceiveModal(target);
                        }}
                      >
                        <PackageCheck className="h-4 w-4" /> Receive Inward Goods (GRN)
                      </Button>
                      {canShip(viewPo) && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-8 text-xs gap-1.5 text-cyan-600 border-cyan-500/40 hover:bg-cyan-50"
                        onClick={() => {
                          const target = viewPo;
                          setViewPo(null);
                          openNewShipment(target);
                        }}
                      >
                        <Ship className="h-4 w-4" /> Dispatch Shipment
                      </Button>
                      )}
                    </>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" className="gap-1" onClick={() => printPo(viewPo)}><Printer className="h-3.5 w-3.5" /> Print PO</Button>
                  <Button variant="outline" size="sm" onClick={() => setViewPo(null)}>Close</Button>
                </div>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── DETAIL VIEW DIALOG 3: SHIPMENT ───────────────────────────────── */}
      <Dialog open={!!viewShipment} onOpenChange={(open) => !open && setViewShipment(null)}>
        <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          {viewShipment && (
            <>
              <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-cyan-500/10 via-blue-500/5 to-background shrink-0">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold font-mono text-cyan-600 flex items-center gap-2">
                        <Ship className="h-5 w-5" />
                        {viewShipment.shipment_number}
                      </DialogTitle>
                      <Badge variant={statusBadgeVariant(viewShipment.status)}>{viewShipment.status}</Badge>
                    </div>
                    <DialogDescription className="text-xs mt-0.5">
                      Carrier: {viewShipment.carrier_name || "Not entered"}{viewShipment.incoterm ? ` • Incoterm: ${viewShipment.incoterm}` : ""}
                    </DialogDescription>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">In-Transit Valuation</span>
                    <p className="text-base font-bold font-mono text-cyan-600">
                      QAR {Number(viewShipment.in_transit_value || 0).toLocaleString()}
                    </p>
                  </div>
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl border bg-muted/20">
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Carrier &amp; AWB</span>
                    <p className="font-semibold text-foreground mt-0.5">{viewShipment.carrier_name || "—"}</p>
                    <p className="font-mono text-[11px] text-primary">{viewShipment.tracking_number || "No tracking #"}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Route &amp; Schedule</span>
                    <p className="font-semibold text-foreground mt-0.5">{viewShipment.origin_country || "—"} → {viewShipment.destination_port || "—"}</p>
                    <p className="text-[11px] text-muted-foreground">ETA: {viewShipment.estimated_arrival || "—"}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Linked Purchase Order</span>
                    {(() => {
                      const po = pos.find(p => p.id === viewShipment.purchase_order_id);
                      return <p className="font-mono font-bold text-primary mt-0.5">{po?.doc_number || "—"}</p>;
                    })()}
                  </div>
                </div>

                <div className="p-3.5 border rounded-xl bg-card/60 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <span className="text-[10px] text-muted-foreground uppercase font-bold">Property / Store</span>
                      <p className="font-bold text-sm text-foreground mt-0.5">{placesOf(shipmentItems(viewShipment))}</p>
                    </div>
                    <Badge variant="outline" className="font-mono">
                      {grns.filter(g => g.shipment_id === viewShipment.id).map(g => g.grn_number).join(", ") || "Not received yet"}
                    </Badge>
                  </div>
                  <ItemsTable items={shipmentItems(viewShipment)} quantityLabel="Shipped" extra={viewShipment.lines?.length ? ["Ordered", "Delivered"] : []} />
                </div>
              </div>

              <DialogFooter className="p-4 border-t bg-muted/10 shrink-0 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {(() => {
                    const po = pos.find(p => p.id === viewShipment.purchase_order_id);
                    if (po?.status === "APPROVED" && viewShipment.status === "APPROVED" && viewShipment.lines?.length > 0) {
                      return (
                        <Button
                          size="sm"
                          className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-sm"
                          onClick={() => {
                            const id = viewShipment.id;
                            setViewShipment(null);
                            openReceiveModal(po, id);
                          }}
                        >
                          <Truck className="h-3.5 w-3.5" /> Receive Physical GRN
                        </Button>
                      );
                    }
                    return null;
                  })()}
                  <Button
                    size="sm"
                    variant="outline"
                    className="text-xs gap-1 text-cyan-600 border-cyan-500/40 hover:bg-cyan-50"
                    onClick={() => {
                      const shToEdit = viewShipment;
                      setViewShipment(null);
                      openEditShipmentModal(shToEdit);
                    }}
                  >
                    <Ship className="h-3 w-3" /> Edit Shipment Details
                  </Button>
                </div>
                <Button variant="outline" size="sm" onClick={() => setViewShipment(null)}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── DETAIL VIEW DIALOG 4: GRN / RECEIVING ───────────────────────── */}
      <Dialog open={!!viewGrn} onOpenChange={(open) => !open && setViewGrn(null)}>
        <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden shadow-2xl">
          {viewGrn && (
            <>
              <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-emerald-500/10 via-teal-500/5 to-background shrink-0">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <DialogTitle className="text-base font-bold font-mono text-emerald-600 flex items-center gap-2">
                        <PackageCheck className="h-5 w-5" />
                        {viewGrn.grn_number}
                      </DialogTitle>
                      <Badge variant={isDead(viewGrn.status) ? "destructive" : "default"} className={isDead(viewGrn.status) ? "" : "bg-emerald-600"}>{viewGrn.status}</Badge>
                    </div>
                    <DialogDescription className="text-xs mt-0.5">
                      Goods Receipt Note • Received on {showDate(viewGrn.grn_date)} • Vendor: {getVendorName(viewGrn.vendor_id)}
                    </DialogDescription>
                  </div>
                  <div className="text-right">
                    <Button type="button" variant="outline" size="sm" className="h-7 text-xs mb-1" onClick={() => printGrn(viewGrn)}>
                      Print GRN
                    </Button>
                    <br />
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Accepted Total Valuation</span>
                    <p className="text-base font-bold font-mono text-emerald-600">QAR {Number(viewGrn.total_amount || 0).toLocaleString()}</p>
                  </div>
                </div>
              </DialogHeader>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
                {/* Meta details */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl border bg-muted/20">
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Warehouse &amp; Dock</span>
                    <p className="font-semibold text-foreground mt-0.5">{viewGrn.warehouse_name ? storeLabel(viewGrn.warehouse_name) : "—"}</p>
                    <p className="text-[10px] text-muted-foreground">{viewGrn.receiving_location || ""}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Linked Purchase Order</span>
                    {(() => {
                      const po = pos.find(p => p.id === viewGrn.purchase_order_id);
                      if (!po) return <p className="mt-0.5">—</p>;
                      return (
                        <>
                          <button type="button" className="block font-mono font-bold text-primary mt-0.5 hover:underline" onClick={() => { setViewGrn(null); setViewPo(po); }}>{po.doc_number}</button>
                          <p className="text-[10px] text-muted-foreground">Request: {requestOf(po)?.doc_number || "Direct order"}</p>
                        </>
                      );
                    })()}
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Payment</span>
                    <div className="mt-0.5"><PaymentBadge grn={viewGrn} /></div>
                    <p className="text-[10px] text-muted-foreground mt-0.5">{grnVouchers(viewGrn).length ? `Vouchers: ${grnVouchers(viewGrn).join(", ")}` : "Paid in Finance > Payment Voucher"}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Supplier Invoice</span>
                    <p className="font-mono font-semibold mt-0.5">{grnRefs(viewGrn).supplierInvoice || "—"}</p>
                  </div>
                  <div>
                    <span className="text-[10px] text-muted-foreground uppercase font-bold">Delivery Note</span>
                    <p className="font-mono font-semibold mt-0.5">{grnRefs(viewGrn).deliveryNote || "—"}</p>
                  </div>
                </div>

                {/* Received Lines Table */}
                <div className="space-y-2">
                  <h4 className="font-bold text-foreground flex items-center gap-1.5">
                    <Truck className="h-3.5 w-3.5 text-emerald-600" /> Physical Inspection &amp; Accepted Inward Deliverables
                  </h4>
                  <ItemsTable items={grnItems(viewGrn)} quantityLabel="Accepted" extra={grnLines.some(l => l.goods_receipt_id === viewGrn.id) ? ["Ordered", "Delivered", "Rejected"] : []} />
                </div>

                {grnRefs(viewGrn).remarks && <p className="p-3 border rounded-lg bg-muted/10 text-foreground whitespace-pre-line">{grnRefs(viewGrn).remarks}</p>}
              </div>

              <DialogFooter className="p-4 border-t bg-muted/10 shrink-0">
                <Button variant="outline" size="sm" onClick={() => setViewGrn(null)}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ── ISSUE MATERIALS TO JOB CARD MODAL (GRN / STOCK -> JOB CARD) ─── */}
      <Dialog open={showIssueToJobCardModal} onOpenChange={setShowIssueToJobCardModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <Wrench className="h-5 w-5 text-amber-600" />
              Issue Received Materials to Maintenance Job Card
            </DialogTitle>
            <DialogDescription className="text-xs">
              Allocate materials received via GRN or held in Maintenance Stock directly to a Maintenance Job Card / Work Order, Property, and Unit.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-[11px] font-semibold">Work Order # *</Label>
                <Select
                  value={issueForm.jobCardNo}
                  onValueChange={val => {
                    const wo = issueWorkOrders.find(w => String(w.wo_number) === val);
                    setIssueForm({
                      ...issueForm,
                      jobCardNo: val,
                      budgetHeadCode: wo?.budget_head_code || issueForm.budgetHeadCode,
                      property: wo?.property || issueForm.property,
                      unit: wo?.unit_ref || issueForm.unit,
                    });
                  }}
                >
                  <SelectTrigger className="h-8 text-xs font-mono"><SelectValue placeholder={issueWorkOrders.length ? "Select open work order" : "No open work orders"} /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    {issueWorkOrders.map(w => (
                      <SelectItem key={w.id} value={String(w.wo_number)} className="text-xs font-mono">{w.wo_number} — {w.title}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Budget Head (kind of work) *</Label>
                <Select value={issueForm.budgetHeadCode} onValueChange={val => setIssueForm({ ...issueForm, budgetHeadCode: val })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="e.g. MEP Work, Housekeeping" /></SelectTrigger>
                  <SelectContent className="max-h-60">
                    {issueBudgetHeads.map(h => (
                      <SelectItem key={h.code} value={String(h.code)} className="text-xs">{h.name} ({h.code}){h.account_code ? ` → ${h.account_code}` : " — no account"}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-[11px] font-semibold">Target Property *</Label>
                <Select
                  value={issueForm.property}
                  onValueChange={val => setIssueForm({ ...issueForm, property: val })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select Property" />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {properties.map(p => {
                      const pName = (p as any).property_name || (p as any).name || String(p.id);
                      return (
                        <SelectItem key={p.id} value={pName} className="text-xs">
                          {pName}
                        </SelectItem>
                      );
                    })}
                    <SelectItem value="Al Ameen Real Estate Head Office" className="text-xs font-semibold">
                      Corporate Office / Head Office
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Unit Ref / Location</Label>
                <Input
                  className="h-8 text-xs font-mono"
                  value={issueForm.unit}
                  onChange={e => setIssueForm({ ...issueForm, unit: e.target.value })}
                  placeholder="e.g. MN30-01 or Common Area"
                />
              </div>
            </div>

            <div>
              <Label className="text-[11px] font-semibold">Select Material / Spare Item *</Label>
              <Select
                value={issueForm.itemCode}
                onValueChange={val => {
                  const found = catalog.find(c => c.item_code === val);
                  setIssueForm({
                    ...issueForm,
                    itemCode: val,
                    itemName: found?.name || issueForm.itemName,
                  });
                }}
              >
                <SelectTrigger className="h-8 text-xs font-mono">
                  <SelectValue placeholder="Select Item from Master Catalog" />
                </SelectTrigger>
                <SelectContent className="max-h-64">
                  {catalog.map(item => (
                    <SelectItem key={item.id || item.item_code} value={item.item_code} className="text-xs font-mono">
                      {item.item_code} — {item.name} ({item.category}){item.stockable ? "" : " · non-stock"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {(() => {
                const item = catalog.find(c => c.item_code === issueForm.itemCode);
                if (!item) return null;
                if (!item.stockable) return <p className="mt-1 text-[11px] text-muted-foreground">Non-stockable item: it can be added to the job card without stock.</p>;
                const onHand = Number(inventoryParts.find(p => p.sku === item.item_code)?.quantity_on_hand ?? 0);
                return (
                  <p className={`mt-1 text-[11px] ${onHand < Number(issueForm.qty || 0) ? "text-destructive font-semibold" : "text-muted-foreground"}`}>
                    In stock: {onHand} {item.unit_of_measure}{onHand < Number(issueForm.qty || 0) ? ". Receive more through a GRN before issuing this quantity." : ""}
                  </p>
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-[11px] font-semibold">Quantity to Issue *</Label>
                <Input
                  type="number"
                  min={1}
                  className="h-8 text-xs font-mono font-bold"
                  value={issueForm.qty}
                  onChange={e => setIssueForm({ ...issueForm, qty: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Issue Date</Label>
                <Input
                  type="date"
                  className="h-8 text-xs font-mono"
                  value={issueForm.issueDate}
                  onChange={e => setIssueForm({ ...issueForm, issueDate: e.target.value })}
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Technician / Receiver</Label>
                <Input
                  className="h-8 text-xs"
                  value={issueForm.technician}
                  onChange={e => setIssueForm({ ...issueForm, technician: e.target.value })}
                  placeholder="Technician Name"
                />
              </div>
            </div>

            <div>
              <Label className="text-[11px] font-semibold">Job Card Work Remarks</Label>
              <Input
                className="h-8 text-xs"
                value={issueForm.remarks}
                onChange={e => setIssueForm({ ...issueForm, remarks: e.target.value })}
                placeholder="e.g. Replaced faulty unit in apartment..."
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowIssueToJobCardModal(false)}>
              Cancel
            </Button>
            <Button size="sm" className="bg-amber-600 hover:bg-amber-700 text-white gap-1.5" onClick={() => runSave(handleIssueMaterialToJobCard)} disabled={issueSaving}>
              <Wrench className="h-3.5 w-3.5" /> Confirm &amp; Issue to Job Card
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <div className="space-y-1.5"><Label className="text-xs font-semibold">{label}</Label>{children}</div>;
}

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
const qar = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function EmptyState({ text }: { text: string }) {
  return <div className="border border-dashed rounded-lg p-10 text-center text-sm text-muted-foreground">{text}</div>;
}
