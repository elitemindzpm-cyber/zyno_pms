import { kvStore } from "@/lib/kv-store";
import { useEffect, useState, useCallback, useMemo } from "react";
import { useRouterState, useNavigate } from "@tanstack/react-router";
import { ExcelImportEmbedded } from "@/components/excel-import-embedded";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Loader2, Plus, Package, CheckCircle2, AlertTriangle, Trash2, Printer, ArrowRightLeft, FileDown, FileUp, Building2,
  Calendar, Layers, ShieldCheck, Tag, DollarSign, Upload, Percent, RefreshCw, FileText, Check, PlusCircle, TrendingUp, TrendingDown,
  Eye, Wrench, Clock, CheckCheck, XCircle, ArrowUpRight, ArrowDownLeft, Info, HelpCircle, User, MapPin, Hash, Sparkles,
  Pencil, Search, Shield, FileCheck, Paperclip, ChevronRight, ChevronLeft, Download, FileSpreadsheet
} from "lucide-react";
import { fetchAssets, createAsset, updateAsset, deleteAsset, fetchProperties, fetchUnits, type Asset, type Property, type Unit } from "@/lib/db";
import { 
  fetchAssetSubcategories, 
  fetchAssetCategories, 
  fetchAssetOwnershipTypes, 
  fetchAssetConditions, 
  fetchAssetStatuses,
  fetchDepartments,
  type AssetSubcategory, 
  type AssetCategory,
  type AssetOwnershipType,
  type AssetCondition,
  type AssetStatus,
  type Simplemaster
} from "@/lib/db-masters";
import { FinVendorsApi, type FinVendor } from "@/lib/db-finance";
import { useFinanceStore } from "@/lib/finance/finance-store";
import { formatDDMMMYYYY, getTodayIST } from "@/lib/date-utils";
import { DynamicMastersService } from "@/lib/dynamic-masters-service";
import { hrmsService } from "@/lib/hrmsService";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { toast } from "sonner";
import { AssetBarcodeDialog, nextAssetTag, type BarcodeLabel } from "@/components/asset-barcode-dialog";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { AssetBarcode } from "@/components/assets/asset-barcode";
import { AssetDepreciationDetails } from "@/components/assets/asset-depreciation-details";
import { depreciationAsOf, depreciationMethodOf, METHOD_LABEL, type DepreciationMethod } from "@/lib/asset-depreciation";
import { QRCodeSVG } from 'qrcode.react';
import { getDbState, setDbState } from "@/lib/database-state";

// ── Types for Sub-module Records ──────────────────────────────────────────
export interface AssetRevaluationRecord {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_code: string;
  prev_value: number;
  new_value: number;
  reason: string;
  date: string;
}

export interface AssetSaleRecord {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_code: string;
  book_value: number;
  sale_value: number;
  buyer: string;
  date: string;
  remarks: string;
}

export interface AssetWriteoffRecord {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_code: string;
  book_value: number;
  writeoff_reason: string;
  date: string;
  approved_by: string;
}

export interface AssetAllocationRecord {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_code: string;
  action_type: "ALLOCATION" | "DEALLOCATION" | "TRANSFER";
  allocation_type?: "PROPERTY_UNIT" | "OFFICIAL_STAFF";
  from_property?: string;
  from_unit?: string;
  from_employee?: string;
  to_property?: string;
  to_unit?: string;
  to_employee?: string;
  department?: string;
  date: string;
  remarks: string;
  condition?: string;
}

export interface AssetMaintenanceRecord {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_code: string;
  maintenance_type: "Preventive Maintenance" | "Breakdown Repair" | "Routine Inspection" | "Calibration / Testing";
  priority: "Low" | "Medium" | "High" | "Critical";
  service_vendor: string;
  technician_name?: string;
  scheduled_date: string;
  completed_date?: string;
  estimated_cost: number;
  actual_cost?: number;
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
  description: string;
  completion_notes?: string;
  invoice_ref?: string;
  created_at: string;
}

export interface AssetWarrantyDocument {
  id: string;
  name: string;
  file_name: string;
  upload_date: string;
  file_type?: string;
}

export interface AssetWarrantyRecord {
  id: string;
  asset_id: string;
  asset_name: string;
  asset_code: string;
  warranty_type: "Standard Manufacturer" | "Extended Warranty" | "Annual Maintenance Contract (AMC)" | "Comprehensive SLA";
  provider_name: string;
  policy_number?: string;
  support_email?: string;
  support_phone?: string;
  start_date: string;
  expiry_date: string;
  duration_months: number;
  coverage_scope: string;
  amc_cost?: number;
  status: "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "EXTENDED";
  documents: AssetWarrantyDocument[];
  created_at: string;
}

// ── Reusable Standard Pagination Footer ───────────────────────────────────
function TablePagination({
  currentPage,
  totalItems,
  pageSize = 15,
  onPageChange,
  onPageSizeChange,
}: {
  currentPage: number;
  totalItems: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, currentPage * pageSize);

  return (
    <div className="p-3 px-4 border-t flex flex-col sm:flex-row items-center justify-between gap-3 text-xs bg-muted/10">
      <div className="text-muted-foreground">
        Showing <span className="font-semibold text-foreground font-mono">{startItem}</span> to{" "}
        <span className="font-semibold text-foreground font-mono">{endItem}</span> of{" "}
        <span className="font-semibold text-foreground font-mono">{totalItems}</span> entries
      </div>

      <div className="flex items-center gap-2">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5 mr-2">
            <span className="text-muted-foreground text-[11px]">Show</span>
            <Select value={String(pageSize)} onValueChange={v => onPageSizeChange(Number(v))}>
              <SelectTrigger className="h-7 w-16 text-xs bg-background">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="15">15</SelectItem>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-muted-foreground text-[11px]">per page</span>
          </div>
        )}

        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-xs gap-1"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" /> Prev
        </Button>

        <span className="font-mono font-medium text-foreground px-1">
          {currentPage} / {totalPages}
        </span>

        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-xs gap-1"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
        >
          Next <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

export function AssetManager({ role }: { role: "admin" | "prop-mgr" }) {
  const routerSearch = useRouterState({ select: (s) => s.location.search }) as Record<string, any>;
  const navigate = useNavigate();
  const { addJournalEntry, addVoucher } = useFinanceStore();

  const [assets, setAssets] = useState<Asset[]>([]);
  const [properties, setProperties] = useState<Property[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [vendors, setVendors] = useState<FinVendor[]>([]);
  const [assetCategoriesList, setAssetCategoriesList] = useState<AssetCategory[]>([]);
  const [assetSubcategoriesList, setAssetSubcategoriesList] = useState<AssetSubcategory[]>([]);
  const [ownershipTypesList, setOwnershipTypesList] = useState<AssetOwnershipType[]>([]);
  const [conditionsList, setConditionsList] = useState<AssetCondition[]>([]);
  const [statusesList, setStatusesList] = useState<AssetStatus[]>([]);
  const [departmentsList, setDepartmentsList] = useState<Simplemaster[]>([]);
  const [brandsList, setBrandsList] = useState<string[]>([]);
  const [employeesList, setEmployeesList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNew, setShowNew] = useState(false);
  const [bulkAssetOpen, setBulkAssetOpen] = useState(false);
  const [bulkAssetData, setBulkAssetData] = useState("");
  const [bulkAssetLoading, setBulkAssetLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [activeRegistryFilter, setActiveRegistryFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [barcodeLabels, setBarcodeLabels] = useState<BarcodeLabel[]>([]);
  const labelOf = (a: any): BarcodeLabel => ({ code: String(a.asset_code || ""), name: a.asset_name || "", location: [a.assigned_property_code || a.properties?.title, a.assigned_unit_code].filter(Boolean).join(" · ") });

  // ── Pagination States for each module ──
  const [registryPage, setRegistryPage] = useState(1);
  const [registryPageSize, setRegistryPageSize] = useState(15);

  const [allocPage, setAllocPage] = useState(1);
  const [allocPageSize, setAllocPageSize] = useState(15);

  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(15);

  const [warrantyPage, setWarrantyPage] = useState(1);
  const [warrantyPageSize, setWarrantyPageSize] = useState(15);

  const [maintPage, setMaintPage] = useState(1);
  const [maintPageSize, setMaintPageSize] = useState(15);

  const [revalPage, setRevalPage] = useState(1);
  const [revalPageSize, setRevalPageSize] = useState(15);

  const [sellPage, setSellPage] = useState(1);
  const [sellPageSize, setSellPageSize] = useState(15);

  const [writeoffPage, setWriteoffPage] = useState(1);
  const [writeoffPageSize, setWriteoffPageSize] = useState(15);

  const [deprPage, setDeprPage] = useState(1);
  const [deprPageSize, setDeprPageSize] = useState(15);
  const [deprMethodFilter, setDeprMethodFilter] = useState("all");
  const [deprSearch, setDeprSearch] = useState("");

  // ── Selected Asset for Detail View Modal ──
  const [selectedAssetForDetail, setSelectedAssetForDetail] = useState<Asset | null>(null);
  const [detailTab, setDetailTab] = useState("overview");

  // ── Edit Asset Modal State ──
  const [editingAsset, setEditingAsset] = useState<Asset | null>(null);
  const [editForm, setEditForm] = useState({
    // Identity
    asset_name: "",
    category: "",
    subcategory: "",
    brand: "",
    model: "",
    serial_number: "",
    ownership_type: "",
    asset_code: "",
    // Purchase & Warranty
    purchase_date: "",
    supplier: "",
    purchase_cost: "",
    warranty_expiry_date: "",
    warranty_status: "",
    // Assignment
    department: "",
    assigned_property_code: "",
    assigned_unit_code: "",
    assigned_employee_id: "",
    assigned_employee_name: "",
    assignment_date: "",
    // Status
    asset_condition: "Good",
    asset_status: "",
    // Financials
    life_of_asset: "",
    depreciation_method: "",
    depreciation_rate: "",
    salvage_value: "",
    opening_cost: "",
    addition_during_year: "",
    total_asset_value: "",
    disposal_value: "",
    opening_accumulated_depreciation: "",
    current_year_depreciation: "",
    closing_accumulated_depreciation: "",
    net_book_value: "",
    // Service
    last_service_date: "",
    next_service_date: "",
    return_date: "",
    disposal_date: "",
    // Remarks
    description: "",
    remarks: "",
  });

  // ── Module-level sub-tabs (synced with URL ?tab=...) ──
  const initialModuleTab = typeof routerSearch?.tab === "string" ? routerSearch.tab : "registry";
  const [moduleTab, setModuleTabState] = useState(initialModuleTab);

  useEffect(() => {
    if (routerSearch?.tab && routerSearch.tab !== moduleTab) {
      setModuleTabState(routerSearch.tab);
    }
  }, [routerSearch?.tab]);

  // ── Persistent Sub-module Records (LocalStorage fallback) ──
  const [revaluations, setRevaluations] = useState<AssetRevaluationRecord[]>(() => {
    try {
      const saved = kvStore.getItem("asset_revaluation_records_v2");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [sells, setSells] = useState<AssetSaleRecord[]>(() => {
    try {
      const saved = kvStore.getItem("asset_sale_records_v2");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [writeoffs, setWriteoffs] = useState<AssetWriteoffRecord[]>(() => {
    try {
      const saved = kvStore.getItem("asset_writeoff_records_v2");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [allocations, setAllocations] = useState<AssetAllocationRecord[]>(() => {
    try {
      const saved = kvStore.getItem("asset_allocation_records_v2");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [maintenances, setMaintenances] = useState<AssetMaintenanceRecord[]>(() => {
    try {
      const saved = kvStore.getItem("asset_maintenance_records_v2");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  const [warranties, setWarranties] = useState<AssetWarrantyRecord[]>(() => {
    try {
      const saved = kvStore.getItem("asset_warranty_records_v2");
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  // Load persistent sub-module records from database REST API (pms_app_state)
  useEffect(() => {
    async function loadAssetSubRecords() {
      try {
        const [dbReval, dbSells, dbWriteoffs, dbAlloc, dbMaint, dbWarr] = await Promise.all([
          getDbState<AssetRevaluationRecord[]>("asset_revaluation_records_v2", []),
          getDbState<AssetSaleRecord[]>("asset_sale_records_v2", []),
          getDbState<AssetWriteoffRecord[]>("asset_writeoff_records_v2", []),
          getDbState<AssetAllocationRecord[]>("asset_allocation_records_v2", []),
          getDbState<AssetMaintenanceRecord[]>("asset_maintenance_records_v2", []),
          getDbState<AssetWarrantyRecord[]>("asset_warranty_records_v2", []),
        ]);
        if (dbReval && dbReval.length > 0) setRevaluations(dbReval);
        if (dbSells && dbSells.length > 0) setSells(dbSells);
        if (dbWriteoffs && dbWriteoffs.length > 0) setWriteoffs(dbWriteoffs);
        if (dbAlloc && dbAlloc.length > 0) setAllocations(dbAlloc);
        if (dbMaint && dbMaint.length > 0) setMaintenances(dbMaint);
        if (dbWarr && dbWarr.length > 0) setWarranties(dbWarr);
      } catch (e) {
        console.warn("Notice loading asset sub-records from database:", e);
      }
    }
    loadAssetSubRecords();
  }, []);

  // Sync state changes to Database REST API (pms_app_state)
  useEffect(() => {
    setDbState("asset_revaluation_records_v2", revaluations);
  }, [revaluations]);

  useEffect(() => {
    setDbState("asset_sale_records_v2", sells);
  }, [sells]);

  useEffect(() => {
    setDbState("asset_writeoff_records_v2", writeoffs);
  }, [writeoffs]);

  useEffect(() => {
    setDbState("asset_allocation_records_v2", allocations);
  }, [allocations]);

  useEffect(() => {
    setDbState("asset_maintenance_records_v2", maintenances);
  }, [maintenances]);

  useEffect(() => {
    setDbState("asset_warranty_records_v2", warranties);
  }, [warranties]);

  const [showDepreciationModal, setShowDepreciationModal] = useState(false);
  const [selectedAssetForDepr, setSelectedAssetForDepr] = useState<Asset | null>(null);
  const [depreciationForm, setDepreciationForm] = useState({
    posting_date: getTodayIST(),
    method: "SLM" as DepreciationMethod,
    charge_amount: "",
    remarks: "",
  });

  // ── Dialog States ──
  const [showRevaluation, setShowRevaluation] = useState(false);
  const [revalForm, setRevalForm] = useState({ asset_id: "", prev_value: "", new_value: "", reason: "", date: getTodayIST() });

  const [showSell, setShowSell] = useState(false);
  const [sellForm, setSellForm] = useState({ asset_id: "", book_value: "", sale_value: "", buyer: "", date: getTodayIST(), remarks: "" });

  const [showWriteoff, setShowWriteoff] = useState(false);
  const [writeoffForm, setWriteoffForm] = useState({ asset_id: "", book_value: "", writeoff_reason: "", date: getTodayIST(), approved_by: "" });

  // ── Warranty Dialogs ──
  const [showWarrantyModal, setShowWarrantyModal] = useState(false);
  const [warrantyModalMode, setWarrantyModalMode] = useState<"NEW" | "EXTEND">("NEW");
  const [selectedWarrantyToEdit, setSelectedWarrantyToEdit] = useState<AssetWarrantyRecord | null>(null);
  const [warrantyForm, setWarrantyForm] = useState({
    asset_id: "",
    warranty_type: "Standard Manufacturer" as AssetWarrantyRecord["warranty_type"],
    provider_name: "",
    policy_number: "",
    support_email: "",
    support_phone: "",
    start_date: getTodayIST(),
    duration_months: "12",
    expiry_date: "",
    coverage_scope: "Comprehensive Parts & Labor Coverage",
    amc_cost: "0",
    new_doc_name: "",
    new_doc_filename: "",
    documents: [] as AssetWarrantyDocument[],
  });

  // ── Allocation Action Dialog (Allocate / Deallocate / Transfer) ──
  const [showAllocationDialog, setShowAllocationDialog] = useState(false);
  const [allocationMode, setAllocationMode] = useState<"ALLOCATE" | "DEALLOCATE" | "TRANSFER">("ALLOCATE");
  const [allocationTargetAsset, setAllocationTargetAsset] = useState<Asset | null>(null);
  const [allocationForm, setAllocationForm] = useState({
    asset_id: "",
    allocation_type: "PROPERTY_UNIT" as "PROPERTY_UNIT" | "OFFICIAL_STAFF",
    to_property_id: "",
    to_unit_id: "",
    to_employee_name: "",
    department: "",
    condition: "Good / Operational",
    date: getTodayIST(),
    remarks: "",
  });

  // Allocation screen sub-tab and search
  const [allocSubTab, setAllocSubTab] = useState<"active" | "history">("active");
  const [allocSearch, setAllocSearch] = useState("");

  // Warranty screen sub-tab & search
  const [warrantyFilter, setWarrantyFilter] = useState("all");
  const [warrantySearch, setWarrantySearch] = useState("");

  // ── Maintenance Dialogs ──
  const [showNewMaintenance, setShowNewMaintenance] = useState(false);
  const [maintForm, setMaintForm] = useState({
    asset_id: "",
    maintenance_type: "Preventive Maintenance" as AssetMaintenanceRecord["maintenance_type"],
    priority: "Medium" as AssetMaintenanceRecord["priority"],
    service_vendor: "",
    technician_name: "",
    scheduled_date: getTodayIST(),
    estimated_cost: "0",
    description: "",
  });

  const [completeMaintModal, setCompleteMaintModal] = useState<AssetMaintenanceRecord | null>(null);
  const [completeMaintForm, setCompleteMaintForm] = useState({
    actual_cost: "",
    completed_date: getTodayIST(),
    completion_notes: "",
    invoice_ref: "",
  });

  // ── Canonical Multi-Step Direct Asset Creation Form ──
  const [stepperStep, setStepperStep] = useState<1 | 2 | 3 | 4>(1);
  const [form, setForm] = useState({
    asset_type: "Fixed Asset",
    category: "Furniture",
    subcategory: "",
    item_name: "",
    brand: "",
    model: "",
    ownership_type: "Company Owned",
    department: "",
    commission_date: getTodayIST(),
    put_to_use_date: getTodayIST(),
    asset_tag_id: "",
    serial_number: "",
    acquisition_amount: "",
    vendor_id: "",
    useful_life_years: "5",
    depreciation_rate: "20",
    depreciation_method: "Straight Line Method (SLM)",
    salvage_value: "",

    // Initial Assignment & Custody (Optional at registration)
    assigned_property_id: "",
    assigned_property_code: "",
    assigned_unit_id: "",
    assigned_unit_code: "",
    assigned_employee_id: "",
    assigned_employee_name: "",
    assignment_date: "",
    asset_condition: "New",
    asset_status: "Available",

    // Financial & Book Value Balances
    opening_cost: "",
    addition_during_year: "",
    total_asset_value: "",
    disposal_value: "",
    opening_accumulated_depreciation: "",
    current_year_depreciation: "",
    closing_accumulated_depreciation: "",
    net_book_value: "",

    // Service & Lifecycle Dates
    last_service_date: "",
    next_service_date: "",
    return_date: "",
    disposal_date: "",
    remarks: "",

    account_rows: [
      { id: "1", account_code: "", account_name: "Fixed Asset (Capital Cost / Asset A/C)", debit: "", credit: "" },
      { id: "2", account_code: "21000", account_name: "21000 - Trade Payables (Vendors / Supplier A/C)", debit: "", credit: "" }
    ],

    has_warranty: true,
    warranty_type: "Standard Manufacturer" as AssetWarrantyRecord["warranty_type"],
    warranty_provider: "",
    warranty_policy_no: "",
    warranty_start_date: getTodayIST(),
    warranty_duration_months: "12",
    warranty_expiry_date: "",
    warranty_support_email: "",
    warranty_support_phone: "",
    warranty_coverage: "Standard 1-Year Comprehensive Manufacturer Warranty (Parts & Labor)",
    amc_fee: "0",

    documents: [] as AssetWarrantyDocument[],
    doc_input_name: "Purchase Invoice",
    doc_input_file: "",

    specifications: [] as Array<{ id: string; spec_type: string; spec_details: string }>,
    spec_type_input: "",
    spec_details_input: "",
  });

  // Helper to calculate warranty expiry date
  useEffect(() => {
    if (form.warranty_start_date && form.warranty_duration_months) {
      try {
        const d = new Date(form.warranty_start_date);
        d.setMonth(d.getMonth() + Number(form.warranty_duration_months));
        setForm(f => ({ ...f, warranty_expiry_date: d.toISOString().split("T")[0] }));
      } catch {}
    }
  }, [form.warranty_start_date, form.warranty_duration_months]);

  useEffect(() => {
    if (warrantyForm.start_date && warrantyForm.duration_months) {
      try {
        const d = new Date(warrantyForm.start_date);
        d.setMonth(d.getMonth() + Number(warrantyForm.duration_months));
        setWarrantyForm(f => ({ ...f, expiry_date: d.toISOString().split("T")[0] }));
      } catch {}
    }
  }, [warrantyForm.start_date, warrantyForm.duration_months]);

  // ── Dynamic Status Derivation ──────────────────────────────────────────
  const getAssetStatus = useCallback((asset: Asset) => {
    if (sells.some(s => s.asset_id === asset.id) || asset.asset_status === "Sold / Discarded" || asset.asset_status === "Sold") {
      return {
        key: "sold",
        label: "Sold",
        badgeClass: "bg-zinc-500/15 text-zinc-700 dark:text-zinc-300 border-zinc-500/30",
        isAllocated: false,
        canBeActioned: false,
        description: "Asset disposed through sale",
      };
    }
    if (writeoffs.some(w => w.asset_id === asset.id) || asset.asset_status === "Disposed" || asset.asset_status === "Written Off") {
      return {
        key: "writeoff",
        label: "Written Off",
        badgeClass: "bg-red-500/15 text-red-700 dark:text-red-400 border-red-500/30",
        isAllocated: false,
        canBeActioned: false,
        description: "Asset decommissioned & written off",
      };
    }
    const hasActiveMaint = maintenances.some(m => m.asset_id === asset.id && ["SCHEDULED", "IN_PROGRESS"].includes(m.status));
    if (hasActiveMaint || asset.asset_status === "Maintenance" || asset.asset_status === "In Maintenance") {
      return {
        key: "maintenance",
        label: "Under Maintenance",
        badgeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
        isAllocated: false,
        canBeActioned: false,
        description: "Under active service or work order",
      };
    }
    const isAllocated = Boolean(
      asset.assigned_property_id ||
      asset.assigned_property_code ||
      asset.assigned_unit_id ||
      asset.assigned_unit_code ||
      asset.assigned_employee_name ||
      asset.properties?.title ||
      asset.units?.unit_code ||
      asset.asset_status === "Assigned" ||
      asset.asset_status === "In Use" ||
      asset.asset_status === "Allocated"
    );

    if (isAllocated) {
      return {
        key: "allocated",
        label: "Allocated",
        badgeClass: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
        isAllocated: true,
        canBeActioned: true,
        description: "Assigned to a property, unit, or occupant",
      };
    }

    return {
      key: "available",
      label: "Available",
      badgeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
      isAllocated: false,
      canBeActioned: true,
      description: "In central inventory, ready for allocation",
    };
  }, [sells, writeoffs, maintenances]);

  // ── Load Reference Data & Assets ──
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [allAssets, allProps, allUnits, allVendors, allAssetCats, allAssetSubcats, allOwnership, allConds, allStats, allDepts, allEmployees] = await Promise.all([
        fetchAssets(),
        fetchProperties(),
        fetchUnits(),
        FinVendorsApi.fetchAll().catch(() => []),
        fetchAssetCategories().catch(() => []),
        fetchAssetSubcategories().catch(() => []),
        fetchAssetOwnershipTypes().catch(() => []),
        fetchAssetConditions().catch(() => []),
        fetchAssetStatuses().catch(() => []),
        fetchDepartments().catch(() => []),
        hrmsService.getEmployees().catch(() => []),
      ]);
      setAssets(allAssets);
      setProperties(allProps);
      setUnits(allUnits);
      setVendors(allVendors);
      setAssetCategoriesList(allAssetCats);
      setAssetSubcategoriesList(allAssetSubcats);
      setOwnershipTypesList(allOwnership);
      setConditionsList(allConds);
      setStatusesList(allStats);
      setDepartmentsList(allDepts);
      setEmployeesList(allEmployees || []);

      const dynamicBrands = DynamicMastersService.getMasterStringOptions('asset_brand');
      setBrandsList(dynamicBrands.length > 0 ? dynamicBrands : [
        'Apple', 'Dell', 'HP', 'Lenovo', 'Samsung', 'LG Electronics', 'Daikin', 'Carrier',
        'Mitsubishi Electric', 'Gree', 'Panasonic', 'Sony', 'Cisco', 'Huawei', 'Otis Elevator',
        'KONE', 'Schindler', 'Schneider Electric', 'Siemens', 'Bosch', 'Hikvision', 'Dahua',
        'Toyota', 'Nissan', 'Ford', 'IKEA', 'Steelcase', 'Herman Miller', 'Other'
      ]);

      // Sync warranties strictly with real assets
      setWarranties(prev => {
        if (allAssets.length === 0) return [];
        // Keep only warranties belonging to existing assets
        return prev.filter(w => allAssets.some(a => a.id === w.asset_id || a.asset_code === w.asset_code));
      });
    } catch (err: any) {
      toast.error(`Failed to load assets: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // ── Unallocated (Available) Assets Memo ──
  const availableUnallocatedAssets = useMemo(() => {
    return assets.filter(a => {
      const st = getAssetStatus(a);
      return !st.isAllocated && st.key === "available";
    });
  }, [assets, getAssetStatus]);

  // ── Currently Allocated Assets Memo ──
  const allocatedAssetsList = useMemo(() => {
    return assets.filter(a => getAssetStatus(a).isAllocated);
  }, [assets, getAssetStatus]);

  // Filtered & Paged Allocated Assets for Allocation screen
  const filteredAllocatedAssets = useMemo(() => {
    if (!allocSearch.trim()) return allocatedAssetsList;
    const q = allocSearch.toLowerCase();
    return allocatedAssetsList.filter(a =>
      a.asset_name?.toLowerCase().includes(q) ||
      a.asset_code?.toLowerCase().includes(q) ||
      a.category?.toLowerCase().includes(q) ||
      a.assigned_property_code?.toLowerCase().includes(q) ||
      a.assigned_unit_code?.toLowerCase().includes(q) ||
      a.assigned_employee_name?.toLowerCase().includes(q) ||
      a.properties?.title?.toLowerCase().includes(q)
    );
  }, [allocatedAssetsList, allocSearch]);

  const pagedAllocatedAssets = useMemo(() => {
    const start = (allocPage - 1) * allocPageSize;
    return filteredAllocatedAssets.slice(start, start + allocPageSize);
  }, [filteredAllocatedAssets, allocPage, allocPageSize]);

  // Paged Allocation History
  const pagedAllocationHistory = useMemo(() => {
    const start = (historyPage - 1) * historyPageSize;
    return allocations.slice(start, start + historyPageSize);
  }, [allocations, historyPage, historyPageSize]);

  // ── Warranties Filtered & Paged List ──
  const effectiveWarranties = useMemo(() => {
    if (assets.length === 0) return [];
    return warranties.filter(w => assets.some(a => a.id === w.asset_id || a.asset_code === w.asset_code));
  }, [warranties, assets]);

  const filteredWarranties = useMemo(() => {
    return effectiveWarranties.filter(w => {
      if (warrantyFilter === "active" && w.status !== "ACTIVE" && w.status !== "EXTENDED") return false;
      if (warrantyFilter === "expiring" && w.status !== "EXPIRING_SOON") return false;
      if (warrantyFilter === "extended" && w.warranty_type !== "Extended Warranty" && w.warranty_type !== "Annual Maintenance Contract (AMC)") return false;
      if (warrantyFilter === "expired" && w.status !== "EXPIRED") return false;

      if (warrantySearch.trim()) {
        const q = warrantySearch.toLowerCase();
        return (
          w.asset_name?.toLowerCase().includes(q) ||
          w.asset_code?.toLowerCase().includes(q) ||
          w.provider_name?.toLowerCase().includes(q) ||
          w.policy_number?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [effectiveWarranties, warrantyFilter, warrantySearch]);

  const pagedWarranties = useMemo(() => {
    const start = (warrantyPage - 1) * warrantyPageSize;
    return filteredWarranties.slice(start, start + warrantyPageSize);
  }, [filteredWarranties, warrantyPage, warrantyPageSize]);

  // ── Warranty Metrics ──
  const warrantyCounts = useMemo(() => {
    let active = 0;
    let expiringSoon = 0;
    let expired = 0;
    let extended = 0;

    effectiveWarranties.forEach(w => {
      if (w.status === "ACTIVE") active++;
      if (w.status === "EXPIRING_SOON") expiringSoon++;
      if (w.status === "EXPIRED") expired++;
      if (w.warranty_type === "Extended Warranty" || w.warranty_type === "Annual Maintenance Contract (AMC)") extended++;
    });

    return { total: effectiveWarranties.length, active, expiringSoon, expired, extended };
  }, [effectiveWarranties]);

  // ── Status Counts ──
  const assetCounts = useMemo(() => {
    let available = 0;
    let allocated = 0;
    let maintenance = 0;
    let disposed = 0;

    assets.forEach(a => {
      const st = getAssetStatus(a);
      if (st.key === "available") available++;
      else if (st.key === "allocated") allocated++;
      else if (st.key === "maintenance") maintenance++;
      else if (st.key === "sold" || st.key === "writeoff") disposed++;
    });

    return { total: assets.length, available, allocated, maintenance, disposed };
  }, [assets, getAssetStatus]);

  // ── Filtered Assets for Registry Table ──
  const filteredAssets = useMemo(() => {
    return assets.filter(a => {
      const st = getAssetStatus(a);
      if (activeRegistryFilter === "available" && st.key !== "available") return false;
      if (activeRegistryFilter === "allocated" && st.key !== "allocated") return false;
      if (activeRegistryFilter === "maintenance" && st.key !== "maintenance") return false;
      if (activeRegistryFilter === "disposed" && st.key !== "sold" && st.key !== "writeoff") return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchName = a.asset_name?.toLowerCase().includes(q);
        const matchCode = a.asset_code?.toLowerCase().includes(q);
        const matchCat = a.category?.toLowerCase().includes(q);
        const matchSerial = a.serial_number?.toLowerCase().includes(q);
        const matchProp = a.assigned_property_code?.toLowerCase().includes(q) || a.properties?.title?.toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchCat && !matchSerial && !matchProp) return false;
      }
      return true;
    });
  }, [assets, activeRegistryFilter, searchQuery, getAssetStatus]);

  const pagedAssets = useMemo(() => {
    const start = (registryPage - 1) * registryPageSize;
    return filteredAssets.slice(start, start + registryPageSize);
  }, [filteredAssets, registryPage, registryPageSize]);

  // Paged lists for other submodules
  const pagedMaintenances = useMemo(() => {
    const start = (maintPage - 1) * maintPageSize;
    return maintenances.slice(start, start + maintPageSize);
  }, [maintenances, maintPage, maintPageSize]);

  const pagedRevaluations = useMemo(() => {
    const start = (revalPage - 1) * revalPageSize;
    return revaluations.slice(start, start + revalPageSize);
  }, [revaluations, revalPage, revalPageSize]);

  const pagedSells = useMemo(() => {
    const start = (sellPage - 1) * sellPageSize;
    return sells.slice(start, start + sellPageSize);
  }, [sells, sellPage, sellPageSize]);

  const pagedWriteoffs = useMemo(() => {
    const start = (writeoffPage - 1) * writeoffPageSize;
    return writeoffs.slice(start, start + writeoffPageSize);
  }, [writeoffs, writeoffPage, writeoffPageSize]);

  // ── Asset Depreciation Computed Calculations ──
  // Method, rate and life come from the asset record. Disposed and written-off assets are left out.
  const assetDepreciationList = useMemo(() => {
    const today = getTodayIST();
    return assets
      .filter(a => getAssetStatus(a).key !== "disposed")
      .map(a => ({ asset: a, ...depreciationAsOf(a, today) }));
  }, [assets, getAssetStatus]);

  const filteredDepreciationList = useMemo(() => {
    return assetDepreciationList.filter(item => {
      if (deprMethodFilter === "slm" && item.method !== "SLM") return false;
      if (deprMethodFilter === "wdv" && item.method !== "WDV") return false;
      if (deprSearch.trim()) {
        const q = deprSearch.toLowerCase();
        return (
          item.asset.asset_name?.toLowerCase().includes(q) ||
          item.asset.asset_code?.toLowerCase().includes(q) ||
          item.asset.category?.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [assetDepreciationList, deprMethodFilter, deprSearch]);

  const pagedDepreciationList = useMemo(() => {
    const start = (deprPage - 1) * deprPageSize;
    return filteredDepreciationList.slice(start, start + deprPageSize);
  }, [filteredDepreciationList, deprPage, deprPageSize]);

  const depreciationMetrics = useMemo(() => {
    let totalCost = 0;
    let totalAccum = 0;
    let totalNetBook = 0;
    assetDepreciationList.forEach(item => {
      totalCost += item.cost;
      totalAccum += item.accumulated;
      totalNetBook += item.bookValue;
    });
    return {
      totalAssets: assetDepreciationList.length,
      totalCost,
      totalAccum,
      totalNetBook,
    };
  }, [assetDepreciationList]);

  /** Assets with depreciation still to post on the given date. Used by the batch run. */
  const depreciationDue = (postingDate: string) => assetDepreciationList
    .map(item => ({ asset: item.asset, method: item.method, due: depreciationAsOf(item.asset, postingDate).due }))
    .filter(item => item.due > 0);

  // Open Post Depreciation Dialog for a single asset, or for every asset with an amount due
  function openDepreciationModal(targetAsset?: Asset) {
    const posting_date = getTodayIST();
    setSelectedAssetForDepr(targetAsset ?? null);
    setDepreciationForm({
      posting_date,
      method: depreciationMethodOf(targetAsset?.depreciation_method),
      charge_amount: targetAsset ? String(depreciationAsOf(targetAsset, posting_date).due) : "",
      remarks: targetAsset ? `Depreciation for ${targetAsset.asset_name} (${targetAsset.asset_code || "no code"})` : "",
    });
    setShowDepreciationModal(true);
  }

  // Changing the method or the date recalculates the amount due
  function changeDepreciationForm(change: { method?: DepreciationMethod; posting_date?: string }) {
    setDepreciationForm(f => {
      const next = { ...f, ...change };
      if (selectedAssetForDepr && next.posting_date) {
        next.charge_amount = String(depreciationAsOf({ ...selectedAssetForDepr, depreciation_method: METHOD_LABEL[next.method] }, next.posting_date).due);
      }
      return next;
    });
  }

  // Posts through the server, which writes the voucher and then updates the asset's balances
  async function handlePostDepreciation() {
    const { posting_date, method, charge_amount, remarks } = depreciationForm;
    if (!posting_date) {
      toast.error("Please choose a posting date.");
      return;
    }
    const jobs = selectedAssetForDepr
      ? [{ asset: selectedAssetForDepr, method, due: Number(charge_amount) || 0 }]
      : depreciationDue(posting_date);
    if (jobs.length === 0 || jobs.some(j => j.due <= 0)) {
      toast.error(selectedAssetForDepr ? "Please enter a depreciation charge above zero." : "No asset has depreciation due on this date.");
      return;
    }

    setSaving(true);
    let posted = 0;
    let total = 0;
    const failures: string[] = [];
    for (const job of jobs) {
      try {
        const res: any = await apiRequest(`/api/assets/${job.asset.id}/depreciate`, {
          method: "POST",
          body: JSON.stringify({ posting_date, amount: job.due, method: METHOD_LABEL[job.method], description: remarks || undefined }),
        });
        posted += 1;
        total += Number(res.amount) || 0;
      } catch (err: any) {
        failures.push(`${job.asset.asset_name}: ${err?.message || "not posted"}`);
      }
    }
    setSaving(false);

    if (posted > 0) {
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      toast.success(`Depreciation of QAR ${total.toLocaleString()} posted for ${posted} asset${posted === 1 ? "" : "s"}.`);
      await load();
    }
    if (failures.length > 0) {
      toast.error(`${failures.length} not posted. ${failures.slice(0, 3).join("; ")}`);
    } else {
      setShowDepreciationModal(false);
    }
  }

  // ── Open Edit Asset Modal ──
  function openEditAssetModal(a: Asset) {
    setEditingAsset(a);
    setEditForm({
      // Identity
      asset_name: a.asset_name || "",
      category: a.category || "",
      subcategory: a.subcategory || "",
      brand: a.brand || "",
      model: a.model || "",
      serial_number: a.serial_number || "",
      ownership_type: a.ownership_type || "",
      asset_code: a.asset_code || "",
      // Purchase & Warranty
      purchase_date: a.purchase_date || "",
      supplier: a.supplier || "",
      purchase_cost: a.purchase_cost ? String(a.purchase_cost) : "",
      warranty_expiry_date: a.warranty_expiry_date || "",
      warranty_status: a.warranty_status || "",
      // Assignment
      department: a.department || "",
      assigned_property_code: a.assigned_property_code || "",
      assigned_unit_code: a.assigned_unit_code || "",
      assigned_employee_id: a.assigned_employee_id || "",
      assigned_employee_name: a.assigned_employee_name || "",
      assignment_date: a.assignment_date || "",
      // Status
      asset_condition: a.asset_condition || "Good",
      asset_status: a.asset_status || "",
      // Financials
      life_of_asset: a.life_of_asset ? String(a.life_of_asset) : "",
      depreciation_method: a.depreciation_method ? METHOD_LABEL[depreciationMethodOf(a.depreciation_method)] : "",
      depreciation_rate: a.depreciation_rate ? String(a.depreciation_rate) : "",
      salvage_value: a.salvage_value ? String(a.salvage_value) : "",
      opening_cost: a.opening_cost ? String(a.opening_cost) : "",
      addition_during_year: a.addition_during_year ? String(a.addition_during_year) : "",
      total_asset_value: a.total_asset_value ? String(a.total_asset_value) : "",
      disposal_value: a.disposal_value ? String(a.disposal_value) : "",
      opening_accumulated_depreciation: a.opening_accumulated_depreciation ? String(a.opening_accumulated_depreciation) : "",
      current_year_depreciation: a.current_year_depreciation ? String(a.current_year_depreciation) : "",
      closing_accumulated_depreciation: a.closing_accumulated_depreciation ? String(a.closing_accumulated_depreciation) : "",
      net_book_value: a.net_book_value ? String(a.net_book_value) : "",
      // Service
      last_service_date: a.last_service_date || "",
      next_service_date: a.next_service_date || "",
      return_date: a.return_date || "",
      disposal_date: a.disposal_date || "",
      // Remarks
      description: a.description || "",
      remarks: a.remarks || "",
    });
  }

  // ── Submit Edit Asset Form ──
  async function handleEditAssetSubmit() {
    if (!editingAsset) return;
    if (!editForm.asset_name.trim()) {
      toast.error("Please enter an asset name.");
      return;
    }
    setSaving(true);
    try {
      const toNum = (v: string) => v ? Number(v) : undefined;
      const payload: Partial<Asset> = {
        // Identity
        asset_name: editForm.asset_name.trim(),
        category: editForm.category || undefined,
        subcategory: editForm.subcategory || undefined,
        brand: editForm.brand || undefined,
        model: editForm.model || undefined,
        serial_number: editForm.serial_number.trim() || undefined,
        ownership_type: editForm.ownership_type || undefined,
        asset_code: editForm.asset_code.trim() || editingAsset.asset_code,
        // Purchase & Warranty
        purchase_date: editForm.purchase_date || undefined,
        supplier: editForm.supplier || undefined,
        purchase_cost: editForm.purchase_cost ? Number(editForm.purchase_cost) : undefined,
        warranty_expiry_date: editForm.warranty_expiry_date || undefined,
        warranty_status: editForm.warranty_status || undefined,
        // Assignment
        department: editForm.department || undefined,
        assigned_property_code: editForm.assigned_property_code || undefined,
        assigned_unit_code: editForm.assigned_unit_code || undefined,
        assigned_employee_id: editForm.assigned_employee_id || undefined,
        assigned_employee_name: editForm.assigned_employee_name || undefined,
        assignment_date: editForm.assignment_date || undefined,
        // Status
        asset_condition: editForm.asset_condition || "Good",
        asset_status: editForm.asset_status || undefined,
        // Financials
        life_of_asset: toNum(editForm.life_of_asset),
        depreciation_method: editForm.depreciation_method || undefined,
        depreciation_rate: toNum(editForm.depreciation_rate),
        salvage_value: Number(editForm.salvage_value) || 0,
        opening_cost: toNum(editForm.opening_cost),
        addition_during_year: toNum(editForm.addition_during_year),
        total_asset_value: toNum(editForm.total_asset_value),
        disposal_value: toNum(editForm.disposal_value),
        opening_accumulated_depreciation: toNum(editForm.opening_accumulated_depreciation),
        current_year_depreciation: toNum(editForm.current_year_depreciation),
        closing_accumulated_depreciation: toNum(editForm.closing_accumulated_depreciation),
        net_book_value: toNum(editForm.net_book_value),
        // Service
        last_service_date: editForm.last_service_date || undefined,
        next_service_date: editForm.next_service_date || undefined,
        return_date: editForm.return_date || undefined,
        disposal_date: editForm.disposal_date || undefined,
        // Remarks
        description: editForm.description || undefined,
        remarks: editForm.remarks || undefined,
      };

      await updateAsset(editingAsset.id, payload);
      setAssets(prev => prev.map(a => a.id === editingAsset.id ? { ...a, ...payload } : a));
      if (selectedAssetForDetail?.id === editingAsset.id) {
        setSelectedAssetForDetail(prev => prev ? { ...prev, ...payload } : null);
      }
      toast.success(`Asset "${editForm.asset_name}" updated successfully.`);
      setEditingAsset(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to update asset.");
    } finally {
      setSaving(false);
    }
  }

  // ── Open Warranty Registration / Extension Modal ──
  function openWarrantyModal(asset?: Asset, existingWarranty?: AssetWarrantyRecord) {
    if (existingWarranty) {
      setWarrantyModalMode("EXTEND");
      setSelectedWarrantyToEdit(existingWarranty);
      setWarrantyForm({
        asset_id: existingWarranty.asset_id,
        warranty_type: existingWarranty.warranty_type,
        provider_name: existingWarranty.provider_name,
        policy_number: existingWarranty.policy_number || "",
        support_email: existingWarranty.support_email || "",
        support_phone: existingWarranty.support_phone || "",
        start_date: existingWarranty.start_date,
        duration_months: String(existingWarranty.duration_months || 12),
        expiry_date: existingWarranty.expiry_date,
        coverage_scope: existingWarranty.coverage_scope || "",
        amc_cost: String(existingWarranty.amc_cost || 0),
        new_doc_name: "Extended Warranty Agreement",
        new_doc_filename: "",
        documents: existingWarranty.documents || [],
      });
    } else {
      setWarrantyModalMode("NEW");
      setSelectedWarrantyToEdit(null);
      setWarrantyForm({
        asset_id: asset?.id || "",
        warranty_type: "Standard Manufacturer",
        provider_name: asset?.supplier || "",
        policy_number: `POL-${Date.now().toString().slice(-6)}`,
        support_email: "",
        support_phone: "",
        start_date: asset?.purchase_date || getTodayIST(),
        duration_months: "12",
        expiry_date: "",
        coverage_scope: "",
        amc_cost: "0",
        new_doc_name: "",
        new_doc_filename: "",
        documents: [],
      });
    }
    setShowWarrantyModal(true);
  }

  // ── Save Warranty Record (New or Extended) ──
  function handleSaveWarranty() {
    if (!warrantyForm.asset_id || !warrantyForm.provider_name) {
      toast.error("Please select an asset and specify the warranty provider.");
      return;
    }
    const asset = assets.find(a => a.id === warrantyForm.asset_id);
    if (!asset) return;

    const todayStr = getTodayIST();
    const isExpired = warrantyForm.expiry_date < todayStr;
    const daysLeft = Math.ceil((new Date(warrantyForm.expiry_date).getTime() - new Date(todayStr).getTime()) / (1000 * 3600 * 24));
    const isExpiringSoon = !isExpired && daysLeft <= 45;

    const status: AssetWarrantyRecord["status"] = isExpired ? "EXPIRED" : isExpiringSoon ? "EXPIRING_SOON" : warrantyForm.warranty_type === "Extended Warranty" ? "EXTENDED" : "ACTIVE";

    const record: AssetWarrantyRecord = {
      id: selectedWarrantyToEdit ? selectedWarrantyToEdit.id : `WAR-${asset.asset_code || Date.now().toString().slice(-6)}`,
      asset_id: asset.id,
      asset_name: asset.asset_name,
      asset_code: asset.asset_code || "",
      warranty_type: warrantyForm.warranty_type,
      provider_name: warrantyForm.provider_name,
      policy_number: warrantyForm.policy_number,
      support_email: warrantyForm.support_email,
      support_phone: warrantyForm.support_phone,
      start_date: warrantyForm.start_date,
      expiry_date: warrantyForm.expiry_date,
      duration_months: Number(warrantyForm.duration_months) || 12,
      coverage_scope: warrantyForm.coverage_scope,
      amc_cost: Number(warrantyForm.amc_cost) || 0,
      status,
      documents: warrantyForm.documents,
      created_at: selectedWarrantyToEdit ? selectedWarrantyToEdit.created_at : new Date().toISOString(),
    };

    setWarranties(prev => {
      const idx = prev.findIndex(w => w.asset_id === asset.id || (selectedWarrantyToEdit && w.id === selectedWarrantyToEdit.id));
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = record;
        return next;
      }
      return [record, ...prev];
    });

    toast.success(`Warranty terms updated for ${asset.asset_name}. Documents attached.`);
    setShowWarrantyModal(false);
  }

  // ── Contextual Open Allocation Dialog ──
  function openAllocationModalForAsset(asset: Asset, mode: "ALLOCATE" | "DEALLOCATE" | "TRANSFER") {
    setAllocationMode(mode);
    setAllocationTargetAsset(asset);
    
    // Check if currently assigned to Corporate Office / staff
    const isCorpStaff = asset.assigned_property_code === "Corporate Office" || (!asset.assigned_property_id && Boolean(asset.assigned_employee_name));

    setAllocationForm({
      asset_id: asset.id,
      allocation_type: isCorpStaff ? "OFFICIAL_STAFF" : "PROPERTY_UNIT",
      to_property_id: mode === "TRANSFER" ? (asset.assigned_property_id || "") : "",
      to_unit_id: mode === "TRANSFER" ? (asset.assigned_unit_code || asset.assigned_unit_id || "") : "",
      to_employee_name: asset.assigned_employee_name || "",
      department: isCorpStaff ? (asset.assigned_unit_code || "Administration & Executive") : "",
      condition: "Good / Operational",
      date: getTodayIST(),
      remarks: mode === "DEALLOCATE" ? "Returned to central inventory" : "",
    });
    setShowAllocationDialog(true);
  }

  // ── Allocation Dialog Submit Handler ──
  async function handleConfirmAllocation() {
    if (!allocationForm.asset_id) {
      toast.error("Please select an asset.");
      return;
    }
    const asset = assets.find(a => a.id === allocationForm.asset_id);
    if (!asset) return;

    const currentStatus = getAssetStatus(asset);

    if (allocationMode === "ALLOCATE") {
      if (currentStatus.isAllocated) {
        toast.error("This asset is already allocated. Use Transfer to relocate or Deallocate first.");
        return;
      }

      if (allocationForm.allocation_type === "OFFICIAL_STAFF") {
        if (!allocationForm.to_employee_name.trim()) {
          toast.error("Please enter or select the official staff member name.");
          return;
        }

        const corpProp = properties.find(p => 
          p.title?.toLowerCase().includes("corporate") || 
          p.title?.toLowerCase().includes("headquarter") || 
          p.title?.toLowerCase().includes("hq")
        );

        const locationDetails = allocationForm.department 
          ? `${allocationForm.department}${allocationForm.to_unit_id ? ` • ${allocationForm.to_unit_id}` : ""}`
          : (allocationForm.to_unit_id || "HQ Office Space");

        setSaving(true);
        try {
          await updateAsset(asset.id, {
            assigned_property_id: corpProp?.id || undefined,
            assigned_property_code: "Corporate Office",
            assigned_unit_id: undefined,
            assigned_unit_code: locationDetails,
            assigned_employee_name: allocationForm.to_employee_name.trim(),
            asset_status: "Assigned"
          });

          const newRec: AssetAllocationRecord = {
            id: String(Date.now()),
            asset_id: asset.id,
            asset_name: asset.asset_name,
            asset_code: asset.asset_code || "",
            action_type: "ALLOCATION",
            allocation_type: "OFFICIAL_STAFF",
            from_property: "Central Storage (Available)",
            to_property: "Corporate Office",
            to_unit: locationDetails,
            to_employee: allocationForm.to_employee_name.trim(),
            department: allocationForm.department || "Corporate Office",
            date: allocationForm.date,
            remarks: allocationForm.remarks || `Allocated to Official Staff: ${allocationForm.to_employee_name.trim()} (${allocationForm.department || "Corporate Office"})`,
            condition: allocationForm.condition
          };
          setAllocations(prev => [newRec, ...prev]);
          toast.success(`Asset "${asset.asset_name}" allocated to ${allocationForm.to_employee_name.trim()} at Corporate Office.`);
          setShowAllocationDialog(false);
          setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
          await load();
        } catch (err: any) {
          toast.error(`Allocation failed: ${err.message}`);
        } finally { setSaving(false); }

      } else {
        if (!allocationForm.to_property_id) {
          toast.error("Please select a target Property for allocation.");
          return;
        }
        const targetProp = properties.find(p => p.id === allocationForm.to_property_id);
        const targetUnit = units.find(u => u.id === allocationForm.to_unit_id);

        setSaving(true);
        try {
          await updateAsset(asset.id, {
            assigned_property_id: targetProp?.id,
            assigned_property_code: targetProp?.title,
            assigned_unit_id: targetUnit?.id || undefined,
            assigned_unit_code: targetUnit?.unit_ref || undefined,
            assigned_employee_name: allocationForm.to_employee_name.trim() || undefined,
            asset_status: "Assigned"
          });

          const newRec: AssetAllocationRecord = {
            id: String(Date.now()),
            asset_id: asset.id,
            asset_name: asset.asset_name,
            asset_code: asset.asset_code || "",
            action_type: "ALLOCATION",
            allocation_type: "PROPERTY_UNIT",
            from_property: "Central Storage (Available)",
            to_property: targetProp?.title || "Property",
            to_unit: targetUnit?.unit_ref,
            to_employee: allocationForm.to_employee_name.trim() || undefined,
            date: allocationForm.date,
            remarks: allocationForm.remarks || "Allocated to property/unit",
            condition: allocationForm.condition
          };
          setAllocations(prev => [newRec, ...prev]);
          toast.success(`Asset "${asset.asset_name}" allocated to ${targetProp?.title}${targetUnit ? ` (Unit ${targetUnit.unit_ref})` : ""}.`);
          setShowAllocationDialog(false);
          setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
          await load();
        } catch (err: any) {
          toast.error(`Allocation failed: ${err.message}`);
        } finally { setSaving(false); }
      }

    } else if (allocationMode === "DEALLOCATE") {
      setSaving(true);
      try {
        const fromPropName = asset.assigned_property_code || asset.properties?.title || "Allocated Site";
        const fromUnitRef = asset.assigned_unit_code || asset.units?.unit_code;

        await updateAsset(asset.id, {
          assigned_property_id: undefined,
          assigned_property_code: undefined,
          assigned_unit_id: undefined,
          assigned_unit_code: undefined,
          assigned_employee_id: undefined,
          assigned_employee_name: undefined,
          asset_status: "Available"
        });

        const newRec: AssetAllocationRecord = {
          id: String(Date.now()),
          asset_id: asset.id,
          asset_name: asset.asset_name,
          asset_code: asset.asset_code || "",
          action_type: "DEALLOCATION",
          from_property: fromPropName,
          from_unit: fromUnitRef,
          from_employee: asset.assigned_employee_name,
          to_property: "Central Storage (Available)",
          date: allocationForm.date,
          remarks: allocationForm.remarks || "Returned / Deallocated to inventory pool",
          condition: allocationForm.condition
        };
        setAllocations(prev => [newRec, ...prev]);
        toast.success(`Asset "${asset.asset_name}" deallocated and returned to inventory pool.`);
        setShowAllocationDialog(false);
        setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
        await load();
      } catch (err: any) {
        toast.error(`Deallocation failed: ${err.message}`);
      } finally { setSaving(false); }

    } else if (allocationMode === "TRANSFER") {
      const fromPropName = asset.assigned_property_code || asset.properties?.title || "General Pool";
      const fromUnitRef = asset.assigned_unit_code || asset.units?.unit_code;

      if (allocationForm.allocation_type === "OFFICIAL_STAFF") {
        if (!allocationForm.to_employee_name.trim()) {
          toast.error("Please enter or select the official staff member.");
          return;
        }

        const corpProp = properties.find(p => 
          p.title?.toLowerCase().includes("corporate") || 
          p.title?.toLowerCase().includes("headquarter") || 
          p.title?.toLowerCase().includes("hq")
        );

        const locationDetails = allocationForm.department 
          ? `${allocationForm.department}${allocationForm.to_unit_id ? ` • ${allocationForm.to_unit_id}` : ""}`
          : (allocationForm.to_unit_id || "HQ Office Space");

        setSaving(true);
        try {
          await updateAsset(asset.id, {
            assigned_property_id: corpProp?.id || undefined,
            assigned_property_code: "Corporate Office",
            assigned_unit_id: undefined,
            assigned_unit_code: locationDetails,
            assigned_employee_name: allocationForm.to_employee_name.trim(),
            asset_status: "Assigned"
          });

          const newRec: AssetAllocationRecord = {
            id: String(Date.now()),
            asset_id: asset.id,
            asset_name: asset.asset_name,
            asset_code: asset.asset_code || "",
            action_type: "TRANSFER",
            allocation_type: "OFFICIAL_STAFF",
            from_property: fromPropName,
            from_unit: fromUnitRef,
            from_employee: asset.assigned_employee_name,
            to_property: "Corporate Office",
            to_unit: locationDetails,
            to_employee: allocationForm.to_employee_name.trim(),
            department: allocationForm.department || "Corporate Office",
            date: allocationForm.date,
            remarks: allocationForm.remarks || `Transferred to Official Staff: ${allocationForm.to_employee_name.trim()} at Corporate Office`,
            condition: allocationForm.condition
          };
          setAllocations(prev => [newRec, ...prev]);
          toast.success(`Asset "${asset.asset_name}" transferred to ${allocationForm.to_employee_name.trim()} (Corporate Office).`);
          setShowAllocationDialog(false);
          setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
          await load();
        } catch (err: any) {
          toast.error(`Transfer failed: ${err.message}`);
        } finally { setSaving(false); }

      } else {
        if (!allocationForm.to_property_id) {
          toast.error("Please select a target Property for transfer.");
          return;
        }
        const targetProp = properties.find(p => p.id === allocationForm.to_property_id);
        const targetUnit = units.find(u => u.id === allocationForm.to_unit_id);

        setSaving(true);
        try {
          await updateAsset(asset.id, {
            assigned_property_id: targetProp?.id,
            assigned_property_code: targetProp?.title,
            assigned_unit_id: targetUnit?.id || undefined,
            assigned_unit_code: targetUnit?.unit_ref || undefined,
            assigned_employee_name: allocationForm.to_employee_name.trim() || asset.assigned_employee_name,
            asset_status: "Assigned"
          });

          const newRec: AssetAllocationRecord = {
            id: String(Date.now()),
            asset_id: asset.id,
            asset_name: asset.asset_name,
            asset_code: asset.asset_code || "",
            action_type: "TRANSFER",
            allocation_type: "PROPERTY_UNIT",
            from_property: fromPropName,
            from_unit: fromUnitRef,
            from_employee: asset.assigned_employee_name,
            to_property: targetProp?.title,
            to_unit: targetUnit?.unit_ref,
            to_employee: allocationForm.to_employee_name.trim() || asset.assigned_employee_name,
            date: allocationForm.date,
            remarks: allocationForm.remarks || `Transferred from ${fromPropName} to ${targetProp?.title}`,
            condition: allocationForm.condition
          };
          setAllocations(prev => [newRec, ...prev]);
          toast.success(`Asset "${asset.asset_name}" transferred to ${targetProp?.title}.`);
          setShowAllocationDialog(false);
          setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
          await load();
        } catch (err: any) {
          toast.error(`Transfer failed: ${err.message}`);
        } finally { setSaving(false); }
      }
    }
  }

  // ── Asset Maintenance Handlers ──
  async function handleCreateMaintenance() {
    if (!maintForm.asset_id) {
      toast.error("Please select an asset for maintenance.");
      return;
    }
    const asset = assets.find(a => a.id === maintForm.asset_id);
    if (!asset) return;

    const st = getAssetStatus(asset);
    if (st.isAllocated) {
      toast.error(`Cannot schedule maintenance. "${asset.asset_name}" is currently allocated. Please deallocate it first.`);
      return;
    }

    setSaving(true);
    try {
      const newMaint: AssetMaintenanceRecord = {
        id: `WO-MAINT-${Date.now().toString().slice(-6)}`,
        asset_id: asset.id,
        asset_name: asset.asset_name,
        asset_code: asset.asset_code || "",
        maintenance_type: maintForm.maintenance_type,
        priority: maintForm.priority,
        service_vendor: maintForm.service_vendor || "In-House Facility Team",
        technician_name: maintForm.technician_name,
        scheduled_date: maintForm.scheduled_date,
        estimated_cost: Number(maintForm.estimated_cost) || 0,
        status: "SCHEDULED",
        description: maintForm.description || "Routine preventive / corrective service work order",
        created_at: new Date().toISOString()
      };

      setMaintenances(prev => [newMaint, ...prev]);
      await updateAsset(asset.id, { asset_status: "Maintenance" }).catch(() => {});
      toast.success(`Maintenance Order ${newMaint.id} created for ${asset.asset_name}.`);
      setShowNewMaintenance(false);
      setMaintForm({
        asset_id: "",
        maintenance_type: "Preventive Maintenance",
        priority: "Medium",
        service_vendor: "",
        technician_name: "",
        scheduled_date: getTodayIST(),
        estimated_cost: "0",
        description: "",
      });
      await load();
    } catch (err: any) {
      toast.error(`Failed to create maintenance: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  async function handleStartMaintenance(maint: AssetMaintenanceRecord) {
    setMaintenances(prev => prev.map(m => m.id === maint.id ? { ...m, status: "IN_PROGRESS" } : m));
    toast.success(`Work order ${maint.id} marked In-Progress.`);
  }

  async function handleCompleteMaintenance() {
    if (!completeMaintModal) return;
    const actualCost = Number(completeMaintForm.actual_cost) || completeMaintModal.estimated_cost;

    setMaintenances(prev => prev.map(m => {
      if (m.id === completeMaintModal.id) {
        return {
          ...m,
          status: "COMPLETED",
          actual_cost: actualCost,
          completed_date: completeMaintForm.completed_date,
          completion_notes: completeMaintForm.completion_notes,
          invoice_ref: completeMaintForm.invoice_ref,
        };
      }
      return m;
    }));

    await updateAsset(completeMaintModal.asset_id, { asset_status: "Available" }).catch(() => {});
    toast.success(`Maintenance work order ${completeMaintModal.id} completed. Asset restored to Available inventory.`);
    setCompleteMaintModal(null);
    setCompleteMaintForm({ actual_cost: "", completed_date: getTodayIST(), completion_notes: "", invoice_ref: "" });
    await load();
  }

  async function handleCancelMaintenance(maint: AssetMaintenanceRecord) {
    if (!confirm(`Cancel maintenance work order ${maint.id}?`)) return;
    setMaintenances(prev => prev.map(m => m.id === maint.id ? { ...m, status: "CANCELLED" } : m));
    await updateAsset(maint.asset_id, { asset_status: "Available" }).catch(() => {});
    toast.info(`Maintenance Order ${maint.id} cancelled.`);
    await load();
  }

  // ── Multi-Step Direct Asset Creation Handler ──
  async function handleCreateAsset() {
    if (!form.item_name.trim()) {
      toast.error("Please enter an Asset / Item Name.");
      setStepperStep(1);
      return;
    }
    const acqAmount = Number(form.acquisition_amount) || 0;
    const usefulLifeMonths = Math.max(1, Math.round((Number(form.useful_life_years) || 5) * 12));
    const tagCode = form.asset_tag_id.trim() || nextAssetTag(assets.map(a => a.asset_code));
    // Two assets with one tag would share a barcode.
    if (assets.some(a => String(a.asset_code || "").toLowerCase() === tagCode.toLowerCase())) {
      toast.error(`Asset tag ${tagCode} is already used. Enter another one or leave it blank.`);
      return;
    }

    setSaving(true);
    try {
      // 1. Create the Asset record in Db / Local database
      const newAsset = await createAsset({
        asset_name: form.item_name.trim(),
        category: form.category,
        subcategory: form.subcategory.trim() || undefined,
        brand: form.brand.trim() || undefined,
        model: form.model.trim() || undefined,
        asset_code: tagCode,
        serial_number: form.serial_number.trim() || undefined,
        ownership_type: form.ownership_type.trim() || "Company Owned",
        department: form.department.trim() || undefined,
        purchase_cost: acqAmount,
        purchase_date: form.commission_date,
        life_of_asset: usefulLifeMonths,
        depreciation_method: form.depreciation_method,
        depreciation_rate: form.depreciation_method === "None" ? 0 : Number(form.depreciation_rate) || 0,
        salvage_value: Number(form.salvage_value) || 0,
        supplier: vendors.find(v => v.id === form.vendor_id)?.name || form.warranty_provider || undefined,
        
        // Initial Allocation & Location
        assigned_property_id: form.assigned_property_id || undefined,
        assigned_property_code: form.assigned_property_code.trim() || (properties.find(p => p.id === form.assigned_property_id)?.title) || undefined,
        assigned_unit_id: form.assigned_unit_id || undefined,
        assigned_unit_code: form.assigned_unit_code.trim() || (units.find(u => u.id === form.assigned_unit_id)?.unit_ref) || undefined,
        assigned_employee_id: form.assigned_employee_id.trim() || undefined,
        assigned_employee_name: form.assigned_employee_name.trim() || undefined,
        assignment_date: form.assignment_date || undefined,
        asset_condition: form.asset_condition || "New",
        asset_status: form.assigned_property_id || form.assigned_employee_name ? "Assigned" : form.asset_status || "Available",

        // Financial & Depreciation Balances
        opening_cost: form.opening_cost ? Number(form.opening_cost) : acqAmount,
        addition_during_year: form.addition_during_year ? Number(form.addition_during_year) : undefined,
        total_asset_value: form.total_asset_value ? Number(form.total_asset_value) : acqAmount,
        disposal_value: form.disposal_value ? Number(form.disposal_value) : undefined,
        opening_accumulated_depreciation: form.opening_accumulated_depreciation ? Number(form.opening_accumulated_depreciation) : undefined,
        current_year_depreciation: form.current_year_depreciation ? Number(form.current_year_depreciation) : undefined,
        closing_accumulated_depreciation: form.closing_accumulated_depreciation ? Number(form.closing_accumulated_depreciation) : undefined,
        net_book_value: form.net_book_value ? Number(form.net_book_value) : acqAmount,

        // Lifecycle & Service Dates
        last_service_date: form.last_service_date || undefined,
        next_service_date: form.next_service_date || undefined,
        return_date: form.return_date || undefined,
        disposal_date: form.disposal_date || undefined,
        remarks: form.remarks.trim() || undefined,

        warranty_expiry_date: form.has_warranty ? (form.warranty_expiry_date || undefined) : undefined,
        warranty_status: form.has_warranty ? (form.warranty_expiry_date < getTodayIST() ? "EXPIRED" : "ACTIVE") : "NONE",

        description: form.specifications.length > 0 ? form.specifications.map(s => `${s.spec_type}: ${s.spec_details}`).join(" | ") : undefined,
      });

      // 2. Post Journal Entry for Fixed Asset Capitalization if amount > 0
      if (acqAmount > 0) {
        try {
          await apiRequest("/api/accounting/asset-booking", {
            method: "POST",
            body: JSON.stringify({
              asset_id: newAsset.id,
              asset_code: tagCode,
              asset_name: form.item_name.trim(),
              category: form.category,
              date: form.commission_date,
              amount: acqAmount,
              vendor_name: vendors.find(v => v.id === form.vendor_id)?.name || "",
              property_id: form.assigned_property_id || null,
            }),
          });
          window.dispatchEvent(new Event("finance_vouchers_updated"));
        } catch (postErr: any) {
          // Registered but not in the ledger: undo it, so saving again does not make a second asset.
          await deleteAsset(newAsset.id).catch(() => {});
          throw postErr;
        }
      }

      // 3. Register Warranty & Documents if configured
      if (form.has_warranty && form.warranty_provider.trim()) {
        const todayStr = getTodayIST();
        const isExpired = form.warranty_expiry_date < todayStr;
        const daysLeft = Math.ceil((new Date(form.warranty_expiry_date).getTime() - new Date(todayStr).getTime()) / (1000 * 3600 * 24));
        const isExpiringSoon = !isExpired && daysLeft <= 45;

        const newWar: AssetWarrantyRecord = {
          id: `WAR-${tagCode}`,
          asset_id: newAsset.id,
          asset_name: form.item_name.trim(),
          asset_code: tagCode,
          warranty_type: form.warranty_type,
          provider_name: form.warranty_provider.trim(),
          policy_number: form.warranty_policy_no.trim() || `POL-${tagCode}`,
          support_email: form.warranty_support_email.trim(),
          support_phone: form.warranty_support_phone.trim(),
          start_date: form.warranty_start_date,
          expiry_date: form.warranty_expiry_date || form.warranty_start_date,
          duration_months: Number(form.warranty_duration_months) || 12,
          coverage_scope: form.warranty_coverage,
          amc_cost: Number(form.amc_fee) || 0,
          status: isExpired ? "EXPIRED" : isExpiringSoon ? "EXPIRING_SOON" : form.warranty_type === "Extended Warranty" ? "EXTENDED" : "ACTIVE",
          documents: form.documents,
          created_at: new Date().toISOString(),
        };
        setWarranties(prev => [newWar, ...prev]);
      }

      toast.success(`Asset "${form.item_name}" registered successfully with Tag ${tagCode}.`);
      setShowNew(false);
      // Reset form
      setForm({
        asset_type: "Fixed Asset",
        category: "Furniture",
        subcategory: "",
        item_name: "",
        brand: "",
        model: "",
        ownership_type: "Company Owned",
        department: "",
        commission_date: getTodayIST(),
        put_to_use_date: getTodayIST(),
        asset_tag_id: "",
        serial_number: "",
        acquisition_amount: "",
        vendor_id: "",
        useful_life_years: "5",
        depreciation_rate: "20",
        depreciation_method: "Straight Line Method (SLM)",
        salvage_value: "",

        assigned_property_id: "",
        assigned_property_code: "",
        assigned_unit_id: "",
        assigned_unit_code: "",
        assigned_employee_id: "",
        assigned_employee_name: "",
        assignment_date: "",
        asset_condition: "New",
        asset_status: "Available",

        opening_cost: "",
        addition_during_year: "",
        total_asset_value: "",
        disposal_value: "",
        opening_accumulated_depreciation: "",
        current_year_depreciation: "",
        closing_accumulated_depreciation: "",
        net_book_value: "",

        last_service_date: "",
        next_service_date: "",
        return_date: "",
        disposal_date: "",
        remarks: "",

        account_rows: [
          { id: "1", account_code: "", account_name: "Fixed Asset (Capital Cost / Asset A/C)", debit: "", credit: "" },
          { id: "2", account_code: "21000", account_name: "21000 - Trade Payables (Vendors / Supplier A/C)", debit: "", credit: "" }
        ],
        has_warranty: true,
        warranty_type: "Standard Manufacturer",
        warranty_provider: "",
        warranty_policy_no: "",
        warranty_start_date: getTodayIST(),
        warranty_duration_months: "12",
        warranty_expiry_date: "",
        warranty_support_email: "",
        warranty_support_phone: "",
        warranty_coverage: "Standard 1-Year Comprehensive Manufacturer Warranty (Parts & Labor)",
        amc_fee: "0",
        documents: [],
        doc_input_name: "Purchase Invoice",
        doc_input_file: "",
        specifications: [],
        spec_type_input: "",
        spec_details_input: "",
      });
      setStepperStep(1);
      await load();
    } catch (err: any) {
      toast.error(`Failed to create asset: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  const downloadAssetCsvTemplate = () => {
    const headers = ["AssetName", "Category", "AssetTag", "SerialNumber", "AcquisitionCost", "PurchaseDate", "UsefulLifeYears", "DepreciationMethod", "Supplier", "AssetCondition", "Description"];
    const rows = [
      ["Carrier 2.5 Ton Split AC", "HVAC", "AST-HVAC-001", "CR-8829102", "3800", "2026-01-15", "7", "Straight Line Method (SLM)", "Mannai Trading", "Brand New", "Master Bedroom High-Wall AC"],
      ["LG Double-Door Refrigerator 600L", "Appliances", "AST-APP-002", "LG-RF-7721", "4500", "2026-02-01", "5", "Straight Line Method (SLM)", "LG Electronics Qatar", "Good", "Kitchen Main Refrigerator"]
    ];
    const csvContent = [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.setAttribute("href", url);
    link.setAttribute("download", `asset_import_template_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    toast.success("Asset CSV template downloaded");
  };

  const handleBulkAssetImport = async () => {
    if (!bulkAssetData.trim()) {
      toast.error("Please provide CSV content to import");
      return;
    }
    setBulkAssetLoading(true);
    try {
      const lines = bulkAssetData.trim().split("\n").filter(l => l.trim().length > 0);
      if (lines.length <= 1) {
        toast.error("CSV contains no data rows");
        setBulkAssetLoading(false);
        return;
      }
      const dataRows = lines.slice(1);
      let successCount = 0;
      let failCount = 0;

      for (const line of dataRows) {
        const parts = line.split(",").map(p => p.trim());
        if (!parts[0] || !parts[4]) {
          failCount++;
          continue;
        }
        const [
          assetName, category, assetTag, serialNumber,
          acquisitionCost, purchaseDate, usefulLife, depMethod,
          supplier, condition, desc
        ] = parts;

        const code = assetTag || `AST-${String(assets.length + successCount + 1).padStart(4, "0")}`;
        const costNum = parseFloat(acquisitionCost) || 0;

        const payload: any = {
          asset_name: assetName,
          category: category || "Furniture",
          asset_code: code,
          serial_number: serialNumber || "",
          purchase_cost: costNum,
          purchase_date: purchaseDate || getTodayIST(),
          commission_date: purchaseDate || getTodayIST(),
          life_of_asset: Math.round(Number(usefulLife) * 12) || 60,
          depreciation_method: METHOD_LABEL[depreciationMethodOf(depMethod)],
          supplier: supplier || "",
          asset_condition: condition || "Good",
          description: desc || "",
          asset_status: "Available",
          current_value: costNum,
          created_at: new Date().toISOString()
        };

        const res = await createAsset(payload);
        if (res) {
          successCount++;
        } else {
          failCount++;
        }
      }

      toast.success(`Bulk Asset Ingestion Complete: ${successCount} created, ${failCount} failed.`);
      setBulkAssetOpen(false);
      setBulkAssetData("");
      await load();
    } catch (err: any) {
      toast.error("Bulk asset import failed: " + err.message);
    } finally {
      setBulkAssetLoading(false);
    }
  };

  // The ledger account that holds this asset's cost (one per category, under Fixed Assets Cost).
  async function assetAccountOf(asset: { category?: string | null }): Promise<{ code: string; name: string }> {
    const res: any = await apiRequest("/api/accounting/asset-account", { method: "POST", body: JSON.stringify({ category: asset.category || "" }) });
    return res.data;
  }

  // ── Asset Revaluation Handler ──
  async function handleCreateRevaluation() {
    if (!revalForm.asset_id || !revalForm.new_value) {
      toast.error("Please select an asset and enter the new fair value.");
      return;
    }
    const asset = assets.find(a => a.id === revalForm.asset_id);
    if (!asset) return;

    const st = getAssetStatus(asset);
    if (st.isAllocated) {
      toast.error(`Cannot revalue "${asset.asset_name}" while allocated. Please deallocate it first.`);
      return;
    }

    const prevVal = Number(revalForm.prev_value) || Number(asset.purchase_cost) || 0;
    const newVal = Number(revalForm.new_value) || 0;
    const diff = newVal - prevVal;

    setSaving(true);
    try {
      const rec: AssetRevaluationRecord = {
        id: `REV-${Date.now().toString().slice(-6)}`,
        asset_id: asset.id,
        asset_name: asset.asset_name,
        asset_code: asset.asset_code || "",
        prev_value: prevVal,
        new_value: newVal,
        reason: revalForm.reason || "Annual Fair Value Revaluation Assessment",
        date: revalForm.date || getTodayIST(),
      };

      setRevaluations(prev => [rec, ...prev]);
      await updateAsset(asset.id, { purchase_cost: newVal }).catch(() => {});

      const assetAccount = await assetAccountOf(asset);
      // Post Revaluation Journal Entry (Surplus or Impairment)
      if (diff > 0) {
        addJournalEntry({
          je_no: `JE-REVAL-UP-${Date.now().toString().slice(-6)}`,
          posting_date: revalForm.date,
          reference: rec.id,
          narration: `Asset Revaluation Surplus: ${asset.asset_name} (Tag: ${asset.asset_code})`,
          dr_account: assetAccount.name,
          dr_code: assetAccount.code,
          cr_account: "Revaluation Reserve / Surplus A/C",
          cr_code: "31000001",
          amount: diff,
        });
      } else if (diff < 0) {
        addJournalEntry({
          je_no: `JE-REVAL-DOWN-${Date.now().toString().slice(-6)}`,
          posting_date: revalForm.date,
          reference: rec.id,
          narration: `Asset Impairment Loss: ${asset.asset_name} (Tag: ${asset.asset_code})`,
          dr_account: "Impairment Loss on Fixed Assets",
          dr_code: "54200001",
          cr_account: assetAccount.name,
          cr_code: assetAccount.code,
          amount: Math.abs(diff),
        });
      }

      toast.success(`Revaluation recorded for ${asset.asset_name}. Book value adjusted to QAR ${newVal.toLocaleString()}.`);
      setShowRevaluation(false);
      setRevalForm({ asset_id: "", prev_value: "", new_value: "", reason: "", date: getTodayIST() });
      await load();
    } catch (err: any) {
      toast.error(`Revaluation failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  // ── Asset Sale Handler ──
  async function handleCreateSell() {
    if (!sellForm.asset_id || !sellForm.sale_value || !sellForm.buyer.trim()) {
      toast.error("Please select an asset, specify sale price, and enter the buyer name.");
      return;
    }
    const asset = assets.find(a => a.id === sellForm.asset_id);
    if (!asset) return;

    const st = getAssetStatus(asset);
    if (st.isAllocated) {
      toast.error(`Cannot sell "${asset.asset_name}" while allocated. Please deallocate it first.`);
      return;
    }

    const bookVal = Number(sellForm.book_value) || Number(asset.purchase_cost) || 0;
    const saleVal = Number(sellForm.sale_value) || 0;
    const gainLoss = saleVal - bookVal;

    setSaving(true);
    try {
      const rec: AssetSaleRecord = {
        id: `SALE-${Date.now().toString().slice(-6)}`,
        asset_id: asset.id,
        asset_name: asset.asset_name,
        asset_code: asset.asset_code || "",
        book_value: bookVal,
        sale_value: saleVal,
        buyer: sellForm.buyer.trim(),
        date: sellForm.date || getTodayIST(),
        remarks: sellForm.remarks || `Disposed via sale to ${sellForm.buyer.trim()}`,
      };

      setSells(prev => [rec, ...prev]);
      await updateAsset(asset.id, { asset_status: "Sold / Discarded" }).catch(() => {});

      const assetAccount = await assetAccountOf(asset);
      // 1. Post Receipt Voucher for Cash/Bank received
      addVoucher({
        voucher_no: `RV-SALE-${Date.now().toString().slice(-6)}`,
        voucher_type: "Receipt Voucher",
        date: sellForm.date || getTodayIST(),
        name: `Asset Disposal Proceeds — ${asset.asset_name} (${rec.buyer})`,
        debit: "Bank Operating Account (QNB/CBQ)",
        debit_code: "12000001",
        credit: "Sundry Asset Disposal Clearing",
        credit_code: "12399999",
        amount: saleVal,
        method: "Bank Transfer",
      });

      // 2. Post General Ledger Derecognition Journal Entry
      addJournalEntry({
        je_no: `JE-AST-SALE-${Date.now().toString().slice(-6)}`,
        posting_date: sellForm.date || getTodayIST(),
        reference: rec.id,
        narration: `Asset Sale Derecognition: ${asset.asset_name} (Buyer: ${rec.buyer}, Tag: ${asset.asset_code})`,
        dr_account: "Sundry Asset Disposal Clearing",
        dr_code: "12399999",
        cr_account: assetAccount.name,
        cr_code: assetAccount.code,
        amount: bookVal,
      });

      // 3. Post Gain or Loss on Disposal if any difference
      if (gainLoss > 0) {
        addJournalEntry({
          je_no: `JE-GAIN-DISP-${Date.now().toString().slice(-6)}`,
          posting_date: sellForm.date || getTodayIST(),
          reference: rec.id,
          narration: `Gain on Disposal of Fixed Asset: ${asset.asset_name}`,
          dr_account: "Sundry Asset Disposal Clearing",
          dr_code: "12399999",
          cr_account: "Gain on Sale of Fixed Assets",
          cr_code: "43200001",
          amount: gainLoss,
        });
      } else if (gainLoss < 0) {
        addJournalEntry({
          je_no: `JE-LOSS-DISP-${Date.now().toString().slice(-6)}`,
          posting_date: sellForm.date || getTodayIST(),
          reference: rec.id,
          narration: `Loss on Disposal of Fixed Asset: ${asset.asset_name}`,
          dr_account: "Loss on Sale of Fixed Assets",
          dr_code: "54200001",
          cr_account: "Sundry Asset Disposal Clearing",
          cr_code: "12399999",
          amount: Math.abs(gainLoss),
        });
      }

      toast.success(`Asset "${asset.asset_name}" marked as Sold. GL Derecognition & Receipt Voucher posted.`);
      setShowSell(false);
      setSellForm({ asset_id: "", book_value: "", sale_value: "", buyer: "", date: getTodayIST(), remarks: "" });
      await load();
    } catch (err: any) {
      toast.error(`Sale recording failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  // ── Asset Write-off Handler ──
  async function handleCreateWriteoff() {
    if (!writeoffForm.asset_id || !writeoffForm.writeoff_reason.trim()) {
      toast.error("Please select an asset and state the write-off reason.");
      return;
    }
    const asset = assets.find(a => a.id === writeoffForm.asset_id);
    if (!asset) return;

    const st = getAssetStatus(asset);
    if (st.isAllocated) {
      toast.error(`Cannot write off "${asset.asset_name}" while allocated. Please deallocate it first.`);
      return;
    }

    const bookVal = Number(writeoffForm.book_value) || Number(asset.purchase_cost) || 0;

    setSaving(true);
    try {
      const rec: AssetWriteoffRecord = {
        id: `WROFF-${Date.now().toString().slice(-6)}`,
        asset_id: asset.id,
        asset_name: asset.asset_name,
        asset_code: asset.asset_code || "",
        book_value: bookVal,
        writeoff_reason: writeoffForm.writeoff_reason.trim(),
        date: writeoffForm.date || getTodayIST(),
        approved_by: writeoffForm.approved_by.trim() || "Management Committee",
      };

      setWriteoffs(prev => [rec, ...prev]);
      await updateAsset(asset.id, { asset_status: "Written Off" }).catch(() => {});

      const assetAccount = await assetAccountOf(asset);
      // Post Journal Entry to record loss on write-off and derecognize fixed asset
      if (bookVal > 0) {
        addJournalEntry({
          je_no: `JE-AST-WROFF-${Date.now().toString().slice(-6)}`,
          posting_date: writeoffForm.date || getTodayIST(),
          reference: rec.id,
          narration: `Asset Derecognition & Write-Off: ${asset.asset_name} (Reason: ${rec.writeoff_reason}, Tag: ${asset.asset_code})`,
          dr_account: "Loss on Asset Write-off & Scrapping",
          dr_code: "54200001",
          cr_account: assetAccount.name,
          cr_code: assetAccount.code,
          amount: bookVal,
        });
      }

      toast.success(`Asset "${asset.asset_name}" written off. Loss recognized in General Ledger.`);
      setShowWriteoff(false);
      setWriteoffForm({ asset_id: "", book_value: "", writeoff_reason: "", date: getTodayIST(), approved_by: "" });
      await load();
    } catch (err: any) {
      toast.error(`Write-off failed: ${err.message}`);
    } finally {
      setSaving(false);
    }
  }

  // ── Asset History Lookup for Details Modal ──
  const assetDetailHistory = useMemo(() => {
    if (!selectedAssetForDetail) return null;
    const aid = selectedAssetForDetail.id;
    return {
      allocations: allocations.filter(a => a.asset_id === aid),
      maintenances: maintenances.filter(m => m.asset_id === aid),
      revaluations: revaluations.filter(r => r.asset_id === aid),
      warranty: warranties.find(w => w.asset_id === aid) || null,
      sale: sells.find(s => s.asset_id === aid) || null,
      writeoff: writeoffs.find(w => w.asset_id === aid) || null,
    };
  }, [selectedAssetForDetail, allocations, maintenances, revaluations, warranties, sells, writeoffs]);

  const pageHeaderInfo = useMemo(() => {
    switch (moduleTab) {
      case "depreciation":
        return {
          title: "Asset Depreciation & Book Valuation",
          desc: "Calculate and monitor depreciation schedules (SLM & WDV), accumulated depreciation, and post journal entries to GL.",
          badge: `${depreciationMetrics.totalAssets} Active Assets`,
        };
      case "allocation":
        return {
          title: "Asset Allocation & Movement",
          desc: "Manage asset deployments across properties, units, and custodians, with full audit trail.",
          badge: `${assetCounts.allocated} Active Deployments`,
        };
      case "warranty":
        return {
          title: "Asset Warranty & AMC Contracts",
          desc: "Track manufacturer warranties, extended coverage, SLA agreements, and attached contract documents.",
          badge: `${warrantyCounts.total} Tracked Policies`,
        };
      case "maintenance":
        return {
          title: "Asset Maintenance & Work Orders",
          desc: "Schedule and manage preventive servicing, repairs, and calibration for unallocated assets.",
          badge: `${assetCounts.maintenance} In Service`,
        };
      case "revaluation":
        return {
          title: "Asset Revaluation",
          desc: "Record fair value adjustments, revaluation surpluses, and asset impairment logs.",
          badge: `${revaluations.length} Records`,
        };
      case "sell":
        return {
          title: "Asset Sale & Derecognition",
          desc: "Record asset disposals to buyers with automatic General Ledger derecognition & receipt voucher posting.",
          badge: `${sells.length} Disposed`,
        };
      case "writeoff":
        return {
          title: "Asset Write-off & Disposal",
          desc: "Retire damaged or obsolete assets with automated write-off loss postings to General Ledger.",
          badge: `${writeoffs.length} Written Off`,
        };
      default:
        return {
          title: "Asset Registry",
          desc: "Master register of all fixed assets, serials, tag barcodes, valuations, and lifecycle states.",
          badge: `${assetCounts.total} Total Tracked`,
        };
    }
  }, [moduleTab, assetCounts, warrantyCounts.total, revaluations.length, sells.length, writeoffs.length, depreciationMetrics.totalAssets]);

  return (
    <div className="space-y-6">
      {/* ── Top Header Bar ── */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-2xl font-bold tracking-tight">{pageHeaderInfo.title}</h2>
            <Badge variant="outline" className="text-xs font-mono bg-amber-500/10 text-amber-600 border-amber-500/30">
              {pageHeaderInfo.badge}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {pageHeaderInfo.desc}
          </p>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <Button variant="outline" size="sm" onClick={load} disabled={loading} className="gap-1.5 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>

          {moduleTab === "registry" && (
            <>
              <Button variant="outline" size="sm" onClick={() => setBulkAssetOpen(true)} className="gap-1.5 text-xs">
                <FileSpreadsheet className="h-3.5 w-3.5 text-primary" /> Bulk Import
              </Button>
              <Button size="sm" onClick={() => { setStepperStep(1); setShowNew(true); }} className="gap-1.5 text-xs bg-primary hover:bg-primary/90 text-white shadow-sm">
                <Plus className="h-3.5 w-3.5" /> Add Asset
              </Button>
            </>
          )}

          {moduleTab === "depreciation" && (
            <Button size="sm" onClick={() => openDepreciationModal()} className="gap-1.5 text-xs bg-amber-600 hover:bg-amber-700 text-white shadow-sm">
              <Plus className="h-3.5 w-3.5" /> Run Depreciation Batch
            </Button>
          )}

          {moduleTab === "warranty" && (
            <Button size="sm" onClick={() => openWarrantyModal()} className="gap-1.5 text-xs bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm">
              <Plus className="h-3.5 w-3.5" /> Register / Extend Warranty
            </Button>
          )}

          {moduleTab === "maintenance" && (
            <Button size="sm" onClick={() => {
              setMaintForm({ asset_id: "", maintenance_type: "Preventive Maintenance", priority: "Medium", service_vendor: "", technician_name: "", scheduled_date: getTodayIST(), estimated_cost: "0", description: "" });
              setShowNewMaintenance(true);
            }} className="gap-1.5 text-xs bg-amber-600 hover:bg-amber-700 text-white shadow-sm">
              <Plus className="h-3.5 w-3.5" /> New Maintenance Order
            </Button>
          )}

          {moduleTab === "revaluation" && (
            <Button size="sm" onClick={() => setShowRevaluation(true)} className="gap-1.5 text-xs bg-purple-600 hover:bg-purple-700 text-white shadow-sm">
              <Plus className="h-3.5 w-3.5" /> New Revaluation
            </Button>
          )}

          {moduleTab === "sell" && (
            <Button size="sm" onClick={() => setShowSell(true)} className="gap-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm">
              <Plus className="h-3.5 w-3.5" /> Record Asset Sale
            </Button>
          )}

          {moduleTab === "writeoff" && (
            <Button size="sm" onClick={() => setShowWriteoff(true)} className="gap-1.5 text-xs bg-red-600 hover:bg-red-700 text-white shadow-sm">
              <Plus className="h-3.5 w-3.5" /> New Write-off
            </Button>
          )}
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 1: ASSET REGISTRY ───────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "registry" && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Total Assets</CardTitle>
                <Package className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-foreground font-mono">{assetCounts.total}</div>
                <p className="text-[10px] text-muted-foreground">Total tracked in registry</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Available (In Stock)</CardTitle>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-emerald-600 font-mono">{assetCounts.available}</div>
                <p className="text-[10px] text-muted-foreground">Ready for allocation / service</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Allocated</CardTitle>
                <Building2 className="h-4 w-4 text-blue-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-blue-600 font-mono">{assetCounts.allocated}</div>
                <p className="text-[10px] text-muted-foreground">Deployed to properties &amp; units</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">In Maintenance</CardTitle>
                <Wrench className="h-4 w-4 text-amber-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-amber-600 font-mono">{assetCounts.maintenance}</div>
                <p className="text-[10px] text-muted-foreground">Under active repair or service</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border">
            <Tabs defaultValue="all" value={activeRegistryFilter} onValueChange={v => { setActiveRegistryFilter(v); setRegistryPage(1); }}>
              <div className="p-4 flex flex-col md:flex-row items-center justify-between gap-4 border-b">
                <TabsList className="grid grid-cols-2 sm:grid-cols-5 h-9 w-full md:w-auto">
                  <TabsTrigger value="all" className="text-xs">All Assets ({assetCounts.total})</TabsTrigger>
                  <TabsTrigger value="available" className="text-xs">Available ({assetCounts.available})</TabsTrigger>
                  <TabsTrigger value="allocated" className="text-xs">Allocated ({assetCounts.allocated})</TabsTrigger>
                  <TabsTrigger value="maintenance" className="text-xs">Maintenance ({assetCounts.maintenance})</TabsTrigger>
                  <TabsTrigger value="disposed" className="text-xs">Disposed / Written Off ({assetCounts.disposed})</TabsTrigger>
                </TabsList>

                <Button size="sm" variant="outline" className="h-9 text-xs gap-1.5 shrink-0" disabled={!filteredAssets.some(a => a.asset_code)}
                  onClick={() => setBarcodeLabels(filteredAssets.filter(a => a.asset_code).map(labelOf))}>
                  <Printer className="h-3.5 w-3.5" /> Print Barcodes
                </Button>

                <div className="relative w-full md:w-80">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by code, name, category, serial, property..."
                    className="pl-8 h-9 text-xs"
                    value={searchQuery}
                    onChange={e => { setSearchQuery(e.target.value); setRegistryPage(1); }}
                  />
                </div>
              </div>

              <CardContent className="p-0">
                {loading ? (
                  <div className="flex justify-center items-center py-20 text-muted-foreground">
                    <Loader2 className="h-6 w-6 animate-spin mr-2" /> Loading asset register...
                  </div>
                ) : filteredAssets.length === 0 ? (
                  <div className="text-center py-14 text-muted-foreground">
                    <Package className="mx-auto h-10 w-10 mb-2 opacity-30" />
                    <p className="text-sm font-medium">No assets found</p>
                    <p className="text-xs text-muted-foreground mt-1">Try clearing filters or adding new assets.</p>
                  </div>
                ) : (
                  <div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b bg-muted/40 font-bold">
                            <th className="h-9 px-3 text-left">Asset Name &amp; Code</th>
                            <th className="h-9 px-2.5 text-left">Category</th>
                            <th className="h-9 px-2.5 text-left">Allocation / Location</th>
                            <th className="h-9 px-2 text-center whitespace-nowrap">Commission</th>
                            <th className="h-9 px-2.5 text-right whitespace-nowrap">Value (QAR)</th>
                            <th className="h-9 px-2 text-center whitespace-nowrap">Status</th>
                            <th className="h-9 px-3 text-right whitespace-nowrap">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagedAssets.map((asset) => {
                            const st = getAssetStatus(asset);
                            return (
                              <tr key={asset.id} className="border-b hover:bg-muted/30 transition-colors">
                                <td className="px-3 py-2.5 max-w-[220px]">
                                  <div className="font-semibold text-foreground leading-snug line-clamp-2">{asset.asset_name}</div>
                                  <div className="text-[10px] font-mono text-muted-foreground flex items-center gap-1.5 mt-0.5">
                                    <span>{asset.asset_code || "No Code"}</span>
                                  </div>
                                  {asset.asset_code && (
                                    <button
                                      type="button"
                                      onClick={() => setBarcodeLabels([labelOf(asset)])}
                                      className="mt-1 flex items-center gap-1.5 rounded hover:opacity-80"
                                      title="View and print barcode tag"
                                      aria-label={`View and print barcode tag for ${asset.asset_name}`}
                                    >
                                      <AssetBarcode code={asset.asset_code} height={22} width={1} showText={false} />
                                      <Printer className="h-3 w-3 shrink-0 text-muted-foreground" />
                                    </button>
                                  )}
                                </td>

                                <td className="px-2.5 py-2.5">
                                  <Badge variant="secondary" className="text-[10px] font-normal truncate max-w-[110px]">
                                    {asset.category || "Fixed Asset"}
                                  </Badge>
                                </td>

                                <td className="px-2.5 py-2.5 max-w-[200px]">
                                  {st.isAllocated ? (
                                    <div className="space-y-0.5">
                                      <div className="font-medium text-foreground flex items-center gap-1 truncate" title={asset.assigned_property_code || asset.properties?.title || "Assigned Property"}>
                                        <Building2 className="h-3 w-3 text-blue-500 shrink-0" />
                                        <span className="truncate">{asset.assigned_property_code || asset.properties?.title || "Assigned Property"}</span>
                                      </div>
                                      {asset.assigned_unit_code && (
                                        <div className="text-[10px] text-muted-foreground ml-4 truncate">
                                          Unit: {asset.assigned_unit_code}
                                        </div>
                                      )}
                                      {asset.assigned_employee_name && (
                                        <div className="text-[10px] text-muted-foreground ml-4 flex items-center gap-0.5 truncate">
                                          <User className="h-2.5 w-2.5 shrink-0" /> <span className="truncate">{asset.assigned_employee_name}</span>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground italic flex items-center gap-1 text-[11px]">
                                      <MapPin className="h-3 w-3 opacity-40 shrink-0" /> Central Stock (Available)
                                    </span>
                                  )}
                                </td>

                                <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">
                                  {formatDDMMMYYYY(asset.purchase_date)}
                                </td>

                                <td className="px-2.5 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                                  QAR {asset.purchase_cost ? Number(asset.purchase_cost).toLocaleString() : "0"}
                                </td>

                                <td className="px-2 py-2.5 text-center whitespace-nowrap">
                                  <Badge variant="outline" className={`text-[10px] font-medium ${st.badgeClass}`} title={st.description}>
                                    {st.label}
                                  </Badge>
                                </td>

                                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                  <div className="flex justify-end gap-1 items-center">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-[11px] gap-1 border-primary/40 text-primary hover:bg-primary/10 font-medium"
                                      onClick={() => setSelectedAssetForDetail(asset)}
                                      title="View Asset Details & Complete History"
                                    >
                                      <Eye className="h-3 w-3" /> Details
                                    </Button>

                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-[11px] gap-1 border-border text-foreground hover:bg-muted"
                                      onClick={() => openEditAssetModal(asset)}
                                      title="Edit Asset Details"
                                    >
                                      <Pencil className="h-3 w-3" /> Edit
                                    </Button>

                                    {/* CONTEXTUAL ALLOCATE CTA FOR AVAILABLE ASSETS */}
                                    {st.key === "available" && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        className="h-7 px-2 text-[11px] gap-1 text-blue-600 bg-blue-500/10 hover:bg-blue-500/20 font-medium"
                                        onClick={() => openAllocationModalForAsset(asset, "ALLOCATE")}
                                        title="Allocate Asset to Property / Unit"
                                      >
                                        <ArrowRightLeft className="h-3 w-3" /> Allocate
                                      </Button>
                                    )}

                                    {/* CONTEXTUAL DEALLOCATE CTA FOR ALLOCATED ASSETS */}
                                    {st.key === "allocated" && (
                                      <Button
                                        size="sm"
                                        variant="secondary"
                                        className="h-7 px-2 text-[11px] gap-1 text-amber-600 bg-amber-500/10 hover:bg-amber-500/20 font-medium"
                                        onClick={() => openAllocationModalForAsset(asset, "DEALLOCATE")}
                                        title="Deallocate / Return Asset to Stock"
                                      >
                                        <ArrowDownLeft className="h-3 w-3" /> Deallocate
                                      </Button>
                                    )}

                                    {role === "admin" && (
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        className="h-7 w-7 text-destructive hover:bg-destructive/10"
                                        title="Delete Asset"
                                        onClick={async () => {
                                          if (!confirm(`Are you sure you want to delete asset "${asset.asset_name}"?`)) return;
                                          await deleteAsset(asset.id);
                                          toast.success("Asset deleted.");
                                          load();
                                        }}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {/* Pagination for Registry */}
                    <TablePagination
                      currentPage={registryPage}
                      totalItems={filteredAssets.length}
                      pageSize={registryPageSize}
                      onPageChange={setRegistryPage}
                      onPageSizeChange={(sz) => { setRegistryPageSize(sz); setRegistryPage(1); }}
                    />
                  </div>
                )}
              </CardContent>
            </Tabs>
          </Card>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE: ASSET DEPRECIATION & VALUATION ─────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "depreciation" && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Total Acquisition Cost</CardTitle>
                <DollarSign className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-foreground font-mono">QAR {depreciationMetrics.totalCost.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                <p className="text-[10px] text-muted-foreground">Gross historical asset value</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Accumulated Depreciation</CardTitle>
                <TrendingDown className="h-4 w-4 text-amber-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-amber-600 font-mono">QAR {depreciationMetrics.totalAccum.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                <p className="text-[10px] text-muted-foreground">Calculated to date from each asset's method</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Net Carrying (Book) Value</CardTitle>
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-emerald-600 font-mono">QAR {depreciationMetrics.totalNetBook.toLocaleString(undefined, { maximumFractionDigits: 2 })}</div>
                <p className="text-[10px] text-muted-foreground">Current balance sheet asset value</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Depreciated Portfolio</CardTitle>
                <Package className="h-4 w-4 text-blue-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-blue-600 font-mono">{depreciationMetrics.totalAssets} Units</div>
                <p className="text-[10px] text-muted-foreground">SLM &amp; WDV amortization models</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border">
            <Tabs defaultValue="all" value={deprMethodFilter} onValueChange={v => { setDeprMethodFilter(v); setDeprPage(1); }}>
              <div className="p-4 flex flex-col md:flex-row items-center justify-between gap-4 border-b">
                <TabsList className="grid grid-cols-1 sm:grid-cols-3 h-9 w-full md:w-auto">
                  <TabsTrigger value="all" className="text-xs">All Methods ({assetDepreciationList.length})</TabsTrigger>
                  <TabsTrigger value="slm" className="text-xs">Straight Line (SLM)</TabsTrigger>
                  <TabsTrigger value="wdv" className="text-xs">Written Down Value (WDV)</TabsTrigger>
                </TabsList>

                <div className="relative w-full md:w-80">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search asset, tag, category..."
                    className="pl-8 h-9 text-xs"
                    value={deprSearch}
                    onChange={e => { setDeprSearch(e.target.value); setDeprPage(1); }}
                  />
                </div>
              </div>

              <CardContent className="p-0">
                {filteredDepreciationList.length === 0 ? (
                  <div className="text-center py-14 text-muted-foreground">
                    <TrendingDown className="mx-auto h-10 w-10 mb-2 opacity-30" />
                    <p className="text-sm font-medium">No depreciation records found</p>
                    <p className="text-xs text-muted-foreground mt-1">Try clearing filters or checking asset acquisition dates.</p>
                  </div>
                ) : (
                  <div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b bg-muted/40 font-bold">
                            <th className="h-9 px-3 text-left">Asset Details</th>
                            <th className="h-9 px-2.5 text-left">Category</th>
                            <th className="h-9 px-2 text-center whitespace-nowrap">Acquisition</th>
                            <th className="h-9 px-2.5 text-center">Method &amp; Rate</th>
                            <th className="h-9 px-3 text-right">Cost (QAR)</th>
                            <th className="h-9 px-3 text-right whitespace-nowrap">Depr. This Year (QAR)</th>
                            <th className="h-9 px-3 text-right">Accum. Depr (QAR)</th>
                            <th className="h-9 px-3 text-right">Net Book Value (QAR)</th>
                            <th className="h-9 px-3 text-center">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {pagedDepreciationList.map(item => {
                            return (
                              <tr key={item.asset.id} className="hover:bg-muted/30 transition-colors">
                                <td className="p-3">
                                  <div className="font-semibold text-foreground">{item.asset.asset_name}</div>
                                  <div className="text-[11px] font-mono text-muted-foreground">{item.asset.asset_code || "No Code"}</div>
                                </td>
                                <td className="p-2.5">
                                  <Badge variant="outline" className="text-[10px] font-medium">{item.asset.category || "General Asset"}</Badge>
                                </td>
                                <td className="p-2 text-center whitespace-nowrap font-mono text-muted-foreground">
                                  {formatDDMMMYYYY(item.asset.purchase_date)}
                                </td>
                                <td className="p-2.5 text-center">
                                  <Badge variant="outline" className={`text-[10px] font-mono ${item.method === "SLM" ? "bg-blue-500/10 text-blue-600 border-blue-500/30" : item.method === "WDV" ? "bg-purple-500/10 text-purple-600 border-purple-500/30" : ""}`}>
                                    {item.ratePct > 0 ? `${item.method} (${item.ratePct}% / ${+(item.lifeMonths / 12).toFixed(1)}y)` : METHOD_LABEL[item.method]}
                                  </Badge>
                                </td>
                                <td className="p-3 text-right font-mono font-medium">
                                  {item.cost.toLocaleString()}
                                </td>
                                <td className="p-3 text-right font-mono">
                                  {item.annualCharge.toLocaleString()}
                                  <div className="text-[10px] text-muted-foreground">{item.monthlyCharge.toLocaleString()} / month</div>
                                </td>
                                <td className="p-3 text-right font-mono text-amber-600 font-semibold">
                                  {item.accumulated.toLocaleString()}
                                  <div className="text-[10px] font-normal text-muted-foreground">{item.posted.toLocaleString()} posted</div>
                                </td>
                                <td className="p-3 text-right font-mono text-emerald-600 font-bold">
                                  {item.bookValue.toLocaleString()}
                                </td>
                                <td className="p-3 text-center whitespace-nowrap">
                                  <Button size="sm" variant="outline" className="h-7 text-xs gap-1 mr-1" onClick={() => { setDetailTab("financials"); setSelectedAssetForDetail(item.asset); }}>
                                    <Eye className="h-3 w-3" /> Schedule
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs gap-1 border-amber-500/40 text-amber-700 dark:text-amber-400 hover:bg-amber-500/10"
                                    disabled={item.due <= 0}
                                    title={item.due > 0 ? `QAR ${item.due.toLocaleString()} due` : "Nothing due to post"}
                                    onClick={() => openDepreciationModal(item.asset)}
                                  >
                                    <TrendingUp className="h-3 w-3" /> Post GL Run
                                  </Button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <TablePagination
                      currentPage={deprPage}
                      totalItems={filteredDepreciationList.length}
                      pageSize={deprPageSize}
                      onPageChange={setDeprPage}
                      onPageSizeChange={sz => { setDeprPageSize(sz); setDeprPage(1); }}
                    />
                  </div>
                )}
              </CardContent>
            </Tabs>
          </Card>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 2: ASSET ALLOCATION (ACTIVE ALLOCATIONS & MOVEMENTS) ─────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "allocation" && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Currently Allocated</CardTitle>
                <Building2 className="h-4 w-4 text-blue-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-blue-600 font-mono">{assetCounts.allocated}</div>
                <p className="text-[10px] text-muted-foreground">Active in properties &amp; units</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Available for Allocation</CardTitle>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-emerald-600 font-mono">{assetCounts.available}</div>
                <p className="text-[10px] text-muted-foreground">In stock ready to deploy</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Recorded Movement Logs</CardTitle>
                <ArrowRightLeft className="h-4 w-4 text-purple-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-foreground font-mono">{allocations.length}</div>
                <p className="text-[10px] text-muted-foreground">Historical transfers &amp; returns</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Quick Actions</CardTitle>
                <Sparkles className="h-4 w-4 text-purple-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0 flex gap-2">
                <Button size="sm" variant="outline" className="h-7 text-xs flex-1 gap-1 border-blue-500/30 text-blue-600 hover:bg-blue-500/10" onClick={() => {
                  setAllocationMode("ALLOCATE");
                  setAllocationTargetAsset(null);
                  setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
                  setShowAllocationDialog(true);
                }}>
                  <ArrowUpRight className="h-3 w-3" /> Allocate
                </Button>
                <Button size="sm" variant="outline" className="h-7 text-xs flex-1 gap-1 border-amber-500/30 text-amber-600 hover:bg-amber-500/10" onClick={() => {
                  setAllocationMode("DEALLOCATE");
                  setAllocationTargetAsset(null);
                  setAllocationForm({ asset_id: "", allocation_type: "PROPERTY_UNIT", to_property_id: "", to_unit_id: "", to_employee_name: "", department: "", condition: "Good / Operational", date: getTodayIST(), remarks: "" });
                  setShowAllocationDialog(true);
                }}>
                  <ArrowDownLeft className="h-3 w-3" /> Return
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border">
            <Tabs defaultValue="active" value={allocSubTab} onValueChange={(v: any) => setAllocSubTab(v)}>
              <div className="p-4 flex flex-col md:flex-row items-center justify-between gap-4 border-b">
                <TabsList className="grid grid-cols-2 h-9 w-full md:w-auto">
                  <TabsTrigger value="active" className="text-xs gap-1.5">
                    <Building2 className="h-3.5 w-3.5 text-blue-500" /> Active Allocations ({assetCounts.allocated})
                  </TabsTrigger>
                  <TabsTrigger value="history" className="text-xs gap-1.5">
                    <ArrowRightLeft className="h-3.5 w-3.5 text-purple-500" /> Movement Audit Trail ({allocations.length})
                  </TabsTrigger>
                </TabsList>

                {allocSubTab === "active" && (
                  <div className="relative w-full md:w-80">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search allocated asset, property, unit, staff..."
                      className="pl-8 h-9 text-xs"
                      value={allocSearch}
                      onChange={e => { setAllocSearch(e.target.value); setAllocPage(1); }}
                    />
                  </div>
                )}
              </div>

              {/* TAB 1: ACTIVE ALLOCATIONS LIST */}
              {allocSubTab === "active" && (
                <CardContent className="p-0">
                  {filteredAllocatedAssets.length === 0 ? (
                    <div className="text-center py-12 text-muted-foreground">
                      <Building2 className="mx-auto h-10 w-10 mb-2 opacity-30" />
                      <p className="text-sm font-medium">No allocated assets found</p>
                      <p className="text-xs text-muted-foreground mt-1">Use Quick Actions &gt; Allocate to deploy stock assets to properties, units, or corporate office staff.</p>
                    </div>
                  ) : (
                    <div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b bg-muted/40 font-bold">
                              <th className="h-9 px-3 text-left">Asset Name &amp; Tag</th>
                              <th className="h-9 px-2.5 text-left">Category</th>
                              <th className="h-9 px-2.5 text-left">Assigned Property</th>
                              <th className="h-9 px-2.5 text-left">Unit / Staff Custodian</th>
                              <th className="h-9 px-2 text-center whitespace-nowrap">Commission</th>
                              <th className="h-9 px-2.5 text-right whitespace-nowrap">Value (QAR)</th>
                              <th className="h-9 px-2 text-center whitespace-nowrap">Status</th>
                              <th className="h-9 px-3 text-right whitespace-nowrap">Allocation Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedAllocatedAssets.map(asset => {
                              const isCorpStaff = asset.assigned_property_code === "Corporate Office" || (!asset.assigned_property_id && Boolean(asset.assigned_employee_name));
                              return (
                                <tr key={asset.id} className="border-b hover:bg-muted/30">
                                  <td className="px-3 py-2.5 max-w-[220px]">
                                    <div className="font-semibold text-foreground leading-snug line-clamp-2">{asset.asset_name}</div>
                                    <div className="text-[10px] font-mono text-muted-foreground">{asset.asset_code || "No Code"}</div>
                                  </td>
                                  <td className="px-2.5 py-2.5">
                                    <Badge variant="secondary" className="text-[10px] truncate max-w-[100px]">{asset.category || "Fixed Asset"}</Badge>
                                  </td>
                                  <td className="px-2.5 py-2.5 max-w-[190px]">
                                    {isCorpStaff ? (
                                      <div className="flex items-center gap-1.5 truncate">
                                        <Badge variant="outline" className="text-[10px] bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30 gap-1 font-semibold truncate">
                                          <Building2 className="h-3 w-3 text-indigo-600 shrink-0" />
                                          <span className="truncate">Corporate Office</span>
                                        </Badge>
                                      </div>
                                    ) : (
                                      <div className="font-medium text-foreground flex items-center gap-1 truncate" title={asset.assigned_property_code || asset.properties?.title || "Assigned Property"}>
                                        <Building2 className="h-3 w-3 text-blue-500 shrink-0" />
                                        <span className="truncate">{asset.assigned_property_code || asset.properties?.title || "Assigned Property"}</span>
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2.5 py-2.5 max-w-[160px]">
                                    {isCorpStaff ? (
                                      <div className="space-y-0.5">
                                        <div className="font-semibold text-foreground text-xs flex items-center gap-1 truncate" title={asset.assigned_employee_name}>
                                          <User className="h-3 w-3 text-indigo-600 shrink-0" />
                                          <span className="truncate">{asset.assigned_employee_name || "Official Staff"}</span>
                                        </div>
                                        <div className="text-[10px] text-muted-foreground truncate" title={asset.assigned_unit_code || "HQ Space"}>
                                          {asset.assigned_unit_code || "HQ Office Workspace"}
                                        </div>
                                      </div>
                                    ) : (
                                      <div>
                                        <div className="truncate">{asset.assigned_unit_code ? `Unit ${asset.assigned_unit_code}` : "—"}</div>
                                        {asset.assigned_employee_name && (
                                          <div className="text-[10px] text-muted-foreground flex items-center gap-0.5 truncate">
                                            <User className="h-2.5 w-2.5 shrink-0" /> <span className="truncate">{asset.assigned_employee_name}</span>
                                          </div>
                                        )}
                                      </div>
                                    )}
                                  </td>
                                  <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(asset.purchase_date)}</td>
                                  <td className="px-2.5 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                                    QAR {Number(asset.purchase_cost || 0).toLocaleString()}
                                  </td>
                                  <td className="px-2 py-2.5 text-center whitespace-nowrap">
                                    <Badge variant="outline" className={`text-[10px] ${isCorpStaff ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-400 border-indigo-500/30" : "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30"}`}>
                                      {isCorpStaff ? "Staff Custody" : "Allocated"}
                                    </Badge>
                                  </td>
                                  <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                    <div className="flex justify-end gap-1 items-center">
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 px-2 text-[11px] gap-1 border-purple-500/30 text-purple-600 hover:bg-purple-500/10"
                                        onClick={() => openAllocationModalForAsset(asset, "TRANSFER")}
                                        title="Transfer Asset to another property/unit/staff"
                                      >
                                        <ArrowRightLeft className="h-3 w-3" /> Transfer
                                      </Button>

                                      <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-7 px-2 text-[11px] gap-1 border-amber-500/30 text-amber-600 hover:bg-amber-500/10"
                                        onClick={() => openAllocationModalForAsset(asset, "DEALLOCATE")}
                                        title="Return / Deallocate Asset to Stock"
                                      >
                                        <ArrowDownLeft className="h-3 w-3" /> Return
                                      </Button>

                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 px-1.5 text-xs text-primary hover:bg-primary/10"
                                        onClick={() => setSelectedAssetForDetail(asset)}
                                        title="View Details"
                                      >
                                        <Eye className="h-3 w-3" />
                                      </Button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <TablePagination
                        currentPage={allocPage}
                        totalItems={filteredAllocatedAssets.length}
                        pageSize={allocPageSize}
                        onPageChange={setAllocPage}
                        onPageSizeChange={(sz) => { setAllocPageSize(sz); setAllocPage(1); }}
                      />
                    </div>
                  )}
                </CardContent>
              )}

              {/* TAB 2: HISTORICAL MOVEMENT AUDIT TRAIL */}
              {allocSubTab === "history" && (
                <CardContent className="p-0">
                  {allocations.length === 0 ? (
                    <div className="text-center py-12 text-muted-foreground">
                      <ArrowRightLeft className="mx-auto h-8 w-8 mb-2 opacity-30" />
                      <p className="text-xs">No movement history logs recorded yet.</p>
                    </div>
                  ) : (
                    <div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead>
                            <tr className="border-b bg-muted/40 font-bold">
                              <th className="h-9 px-3 text-left">Asset</th>
                              <th className="h-9 px-2.5 text-left whitespace-nowrap">Action</th>
                              <th className="h-9 px-2 text-center whitespace-nowrap">Date</th>
                              <th className="h-9 px-2.5 text-left">From</th>
                              <th className="h-9 px-2.5 text-left">To Destination</th>
                              <th className="h-9 px-2.5 text-left">Condition</th>
                              <th className="h-9 px-3 text-left">Remarks</th>
                            </tr>
                          </thead>
                          <tbody>
                            {pagedAllocationHistory.map(al => {
                              const isStaffHist = al.allocation_type === "OFFICIAL_STAFF" || al.to_property === "Corporate Office" || al.from_property === "Corporate Office";
                              return (
                                <tr key={al.id} className="border-b hover:bg-muted/30">
                                  <td className="px-3 py-2.5 max-w-[200px]">
                                    <div className="font-semibold text-foreground truncate">{al.asset_name}</div>
                                    <div className="text-[10px] font-mono text-muted-foreground">{al.asset_code}</div>
                                  </td>
                                  <td className="px-2.5 py-2.5 whitespace-nowrap">
                                    <div className="flex items-center gap-1">
                                      <Badge 
                                        variant="outline" 
                                        className={`text-[10px] font-mono ${
                                          al.action_type === "ALLOCATION" ? "bg-blue-500/10 text-blue-600 border-blue-500/30" :
                                          al.action_type === "DEALLOCATION" ? "bg-amber-500/10 text-amber-600 border-amber-500/30" :
                                          "bg-purple-500/10 text-purple-600 border-purple-500/30"
                                        }`}
                                      >
                                        {al.action_type}
                                      </Badge>
                                      {isStaffHist && (
                                        <Badge variant="outline" className="text-[9px] bg-indigo-500/10 text-indigo-600 border-indigo-500/30 font-mono">
                                          Staff
                                        </Badge>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(al.date)}</td>
                                  <td className="px-2.5 py-2.5 text-muted-foreground max-w-[160px]">
                                    <div className="truncate">{al.from_property || "Central Inventory"}</div>
                                    {al.from_unit && <div className="text-[10px] truncate">Space: {al.from_unit}</div>}
                                    {al.from_employee && <div className="text-[10px] text-muted-foreground truncate">From: {al.from_employee}</div>}
                                  </td>
                                  <td className="px-2.5 py-2.5 font-medium text-foreground max-w-[180px]">
                                    <div className="truncate">{al.to_property || "Central Inventory"}</div>
                                    {al.to_unit && <div className="text-[10px] text-primary truncate">Space: {al.to_unit}</div>}
                                    {al.to_employee && <div className="text-[10px] text-muted-foreground truncate">Recipient: {al.to_employee}</div>}
                                  </td>
                                  <td className="px-2.5 py-2.5 text-muted-foreground text-[11px] whitespace-nowrap">{al.condition || "Operational"}</td>
                                  <td className="px-3 py-2.5 text-muted-foreground text-[11px] max-w-[200px] truncate">{al.remarks || "—"}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <TablePagination
                        currentPage={historyPage}
                        totalItems={allocations.length}
                        pageSize={historyPageSize}
                        onPageChange={setHistoryPage}
                        onPageSizeChange={(sz) => { setHistoryPageSize(sz); setHistoryPage(1); }}
                      />
                    </div>
                  )}
                </CardContent>
              )}
            </Tabs>
          </Card>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 3: ASSET WARRANTY & AMC CONTRACTS ───────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "warranty" && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Active Warranties</CardTitle>
                <ShieldCheck className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-emerald-600 font-mono">{warrantyCounts.active}</div>
                <p className="text-[10px] text-muted-foreground">Fully covered under active terms</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Expiring Soon</CardTitle>
                <Clock className="h-4 w-4 text-amber-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-amber-600 font-mono">{warrantyCounts.expiringSoon}</div>
                <p className="text-[10px] text-muted-foreground">Expiring within 45 days</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Extended / AMC</CardTitle>
                <Shield className="h-4 w-4 text-indigo-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-indigo-600 font-mono">{warrantyCounts.extended}</div>
                <p className="text-[10px] text-muted-foreground">Annual AMC &amp; extended policies</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Expired Warranties</CardTitle>
                <AlertTriangle className="h-4 w-4 text-red-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-red-600 font-mono">{warrantyCounts.expired}</div>
                <p className="text-[10px] text-muted-foreground">Eligible for renewal or AMC</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border">
            <Tabs defaultValue="all" value={warrantyFilter} onValueChange={(v) => { setWarrantyFilter(v); setWarrantyPage(1); }}>
              <div className="p-4 flex flex-col md:flex-row items-center justify-between gap-4 border-b">
                <TabsList className="grid grid-cols-2 sm:grid-cols-5 h-9 w-full md:w-auto">
                  <TabsTrigger value="all" className="text-xs">All ({warrantyCounts.total})</TabsTrigger>
                  <TabsTrigger value="active" className="text-xs">Active ({warrantyCounts.active})</TabsTrigger>
                  <TabsTrigger value="expiring" className="text-xs">Expiring Soon ({warrantyCounts.expiringSoon})</TabsTrigger>
                  <TabsTrigger value="extended" className="text-xs">Extended / AMC ({warrantyCounts.extended})</TabsTrigger>
                  <TabsTrigger value="expired" className="text-xs">Expired ({warrantyCounts.expired})</TabsTrigger>
                </TabsList>

                <div className="relative w-full md:w-80">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search asset, provider, policy #..."
                    className="pl-8 h-9 text-xs"
                    value={warrantySearch}
                    onChange={e => { setWarrantySearch(e.target.value); setWarrantyPage(1); }}
                  />
                </div>
              </div>

              <CardContent className="p-0">
                {filteredWarranties.length === 0 ? (
                  <div className="text-center py-14 text-muted-foreground">
                    <ShieldCheck className="mx-auto h-10 w-10 mb-2 opacity-30" />
                    <p className="text-sm font-medium">No warranty records found</p>
                    <p className="text-xs text-muted-foreground mt-1">Click "Register / Extend Warranty" to add coverage with documents.</p>
                  </div>
                ) : (
                  <div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead>
                          <tr className="border-b bg-muted/40 font-bold">
                            <th className="h-9 px-3 text-left">Asset Name &amp; Tag</th>
                            <th className="h-9 px-2.5 text-left">Warranty &amp; Policy #</th>
                            <th className="h-9 px-2.5 text-left">Provider &amp; Support</th>
                            <th className="h-9 px-2 text-center whitespace-nowrap">Start</th>
                            <th className="h-9 px-2 text-center whitespace-nowrap">Expiry</th>
                            <th className="h-9 px-2 text-center whitespace-nowrap">Status</th>
                            <th className="h-9 px-2.5 text-left">Attached Documents</th>
                            <th className="h-9 px-3 text-right whitespace-nowrap">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pagedWarranties.map(w => {
                            const todayStr = getTodayIST();
                            const isExpired = w.expiry_date < todayStr;
                            const daysLeft = Math.ceil((new Date(w.expiry_date).getTime() - new Date(todayStr).getTime()) / (1000 * 3600 * 24));

                            return (
                              <tr key={w.id} className="border-b hover:bg-muted/30">
                                <td className="px-3 py-2.5 max-w-[200px]">
                                  <div className="font-semibold text-foreground leading-snug truncate">{w.asset_name}</div>
                                  <div className="text-[10px] font-mono text-muted-foreground">{w.asset_code}</div>
                                </td>
                                <td className="px-2.5 py-2.5 max-w-[170px]">
                                  <Badge variant="outline" className={`text-[10px] truncate max-w-[160px] ${
                                    w.warranty_type === "Extended Warranty" ? "bg-indigo-500/10 text-indigo-600 border-indigo-500/30" :
                                    w.warranty_type === "Annual Maintenance Contract (AMC)" ? "bg-purple-500/10 text-purple-600 border-purple-500/30" :
                                    "bg-emerald-500/10 text-emerald-600 border-emerald-500/30"
                                  }`}>
                                    {w.warranty_type}
                                  </Badge>
                                  {w.policy_number && (
                                    <div className="text-[10px] font-mono text-muted-foreground mt-0.5 truncate">#{w.policy_number}</div>
                                  )}
                                </td>
                                <td className="px-2.5 py-2.5 max-w-[150px]">
                                  <div className="font-medium text-foreground truncate">{w.provider_name}</div>
                                  <div className="text-[10px] text-muted-foreground truncate">{w.support_phone || w.support_email || "Contact on file"}</div>
                                </td>
                                <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(w.start_date)}</td>
                                <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">
                                  <div className="font-bold text-foreground">{formatDDMMMYYYY(w.expiry_date)}</div>
                                  <div className={`text-[10px] font-semibold ${
                                    isExpired ? "text-red-500" :
                                    daysLeft <= 45 ? "text-amber-500" :
                                    "text-emerald-600"
                                  }`}>
                                    {isExpired ? "Expired" : `${daysLeft}d left`}
                                  </div>
                                </td>
                                <td className="px-2 py-2.5 text-center whitespace-nowrap">
                                  <Badge variant="outline" className={`text-[10px] font-mono ${
                                    w.status === "ACTIVE" ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" :
                                    w.status === "EXPIRING_SOON" ? "bg-amber-500/10 text-amber-600 border-amber-500/30 animate-pulse" :
                                    w.status === "EXTENDED" ? "bg-indigo-500/10 text-indigo-600 border-indigo-500/30" :
                                    "bg-red-500/10 text-red-600 border-red-500/30"
                                  }`}>
                                    {w.status.replace("_", " ")}
                                  </Badge>
                                </td>
                                <td className="px-2.5 py-2.5 max-w-[160px]">
                                  {w.documents && w.documents.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {w.documents.map(d => (
                                        <Badge 
                                          key={d.id} 
                                          variant="secondary" 
                                          className="text-[9px] gap-1 cursor-pointer hover:bg-muted/80 max-w-[130px] truncate"
                                          onClick={() => toast.info(`Viewing document: ${d.name} (${d.file_name})`)}
                                        >
                                          <Paperclip className="h-2.5 w-2.5 shrink-0" /> <span className="truncate">{d.name}</span>
                                        </Badge>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground text-[10px] italic">No files attached</span>
                                  )}
                                </td>
                                <td className="px-3 py-2.5 text-right whitespace-nowrap">
                                  <div className="flex justify-end gap-1 items-center">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      className="h-7 px-2 text-[11px] gap-1 border-indigo-500/30 text-indigo-600 hover:bg-indigo-500/10 font-medium"
                                      onClick={() => openWarrantyModal(undefined, w)}
                                      title="Extend or Update Warranty Terms"
                                    >
                                      <ShieldCheck className="h-3 w-3" /> Extend
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      className="h-7 px-1.5 text-xs text-primary hover:bg-primary/10"
                                      onClick={() => {
                                        const matchingAsset = assets.find(a => a.id === w.asset_id);
                                        if (matchingAsset) setSelectedAssetForDetail(matchingAsset);
                                      }}
                                    >
                                      <Eye className="h-3 w-3" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <TablePagination
                      currentPage={warrantyPage}
                      totalItems={filteredWarranties.length}
                      pageSize={warrantyPageSize}
                      onPageChange={setWarrantyPage}
                      onPageSizeChange={(sz) => { setWarrantyPageSize(sz); setWarrantyPage(1); }}
                    />
                  </div>
                )}
              </CardContent>
            </Tabs>
          </Card>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 4: ASSET MAINTENANCE ────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "maintenance" && (
        <div className="space-y-4">
          <div className="grid gap-3 grid-cols-2 md:grid-cols-4">
            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Active Work Orders</CardTitle>
                <Wrench className="h-4 w-4 text-amber-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-amber-600 font-mono">
                  {maintenances.filter(m => ["SCHEDULED", "IN_PROGRESS"].includes(m.status)).length}
                </div>
                <p className="text-[10px] text-muted-foreground">Scheduled or In-Progress</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Completed Services</CardTitle>
                <CheckCheck className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-emerald-600 font-mono">
                  {maintenances.filter(m => m.status === "COMPLETED").length}
                </div>
                <p className="text-[10px] text-muted-foreground">Restored to available pool</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Total Maint. Spend</CardTitle>
                <DollarSign className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-foreground font-mono">
                  QAR {maintenances.reduce((acc, m) => acc + (m.actual_cost || m.estimated_cost || 0), 0).toLocaleString()}
                </div>
                <p className="text-[10px] text-muted-foreground">Actual incurred service costs</p>
              </CardContent>
            </Card>

            <Card className="bg-card/50">
              <CardHeader className="flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between pb-1 p-4">
                <CardTitle className="text-xs font-semibold text-muted-foreground">Eligible Assets</CardTitle>
                <Package className="h-4 w-4 text-emerald-500" />
              </CardHeader>
              <CardContent className="p-4 pt-0">
                <div className="text-xl font-bold text-emerald-600 font-mono">{availableUnallocatedAssets.length}</div>
                <p className="text-[10px] text-muted-foreground">Unallocated pool ready for service</p>
              </CardContent>
            </Card>
          </div>

          <Card className="border-border">
            <CardHeader className="border-b bg-muted/20 pb-3 flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
              <div>
                <CardTitle className="text-sm font-bold flex items-center gap-2">
                  <span className="inline-block w-2 h-2 rounded-full bg-amber-500" /> Asset Maintenance &amp; Service Work Orders
                </CardTitle>
                <CardDescription className="text-xs">
                  Log and track maintenance requests, technician assignments, costs, and return assets to available inventory upon service completion.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {maintenances.length === 0 ? (
                <div className="text-center py-12 text-muted-foreground">
                  <Wrench className="mx-auto h-8 w-8 mb-2 opacity-30" />
                  <p className="text-xs">No maintenance work orders logged yet.</p>
                </div>
              ) : (
                <div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead>
                        <tr className="border-b bg-muted/40 font-bold">
                          <th className="h-9 px-3 text-left">Order #</th>
                          <th className="h-9 px-3 text-left">Asset</th>
                          <th className="h-9 px-2.5 text-left">Type</th>
                          <th className="h-9 px-2.5 text-left">Vendor &amp; Tech</th>
                          <th className="h-9 px-2 text-center whitespace-nowrap">Scheduled Date</th>
                          <th className="h-9 px-2.5 text-right whitespace-nowrap">Cost (QAR)</th>
                          <th className="h-9 px-2 text-center whitespace-nowrap">Status</th>
                          <th className="h-9 px-3 text-right whitespace-nowrap">Workflow Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pagedMaintenances.map(m => (
                          <tr key={m.id} className="border-b hover:bg-muted/30">
                            <td className="px-3 py-2.5 font-mono font-semibold text-foreground whitespace-nowrap">{m.id}</td>
                            <td className="px-3 py-2.5 max-w-[200px]">
                              <div className="font-semibold text-foreground truncate">{m.asset_name}</div>
                              <div className="text-[10px] font-mono text-muted-foreground">{m.asset_code}</div>
                            </td>
                            <td className="px-2.5 py-2.5">
                              <Badge variant="outline" className="text-[10px]">{m.maintenance_type}</Badge>
                            </td>
                            <td className="px-2.5 py-2.5 text-muted-foreground max-w-[150px]">
                              <div className="font-medium text-foreground truncate">{m.service_vendor}</div>
                              {m.technician_name && <div className="text-[10px] truncate">Tech: {m.technician_name}</div>}
                            </td>
                            <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(m.scheduled_date)}</td>
                            <td className="px-2.5 py-2.5 text-right font-mono font-bold whitespace-nowrap">
                              {m.actual_cost ? `QAR ${m.actual_cost.toLocaleString()}` : `Est: QAR ${m.estimated_cost.toLocaleString()}`}
                            </td>
                            <td className="px-2 py-2.5 text-center whitespace-nowrap">
                              <Badge 
                                variant="outline"
                                className={`text-[10px] font-mono ${
                                  m.status === "SCHEDULED" ? "bg-blue-500/10 text-blue-600 border-blue-500/30" :
                                  m.status === "IN_PROGRESS" ? "bg-amber-500/10 text-amber-600 border-amber-500/30 animate-pulse" :
                                  m.status === "COMPLETED" ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30" :
                                  "bg-zinc-500/10 text-zinc-600 border-zinc-500/30"
                                }`}
                              >
                                {m.status}
                              </Badge>
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap">
                              <div className="flex justify-end gap-1.5 items-center">
                                {m.status === "SCHEDULED" && (
                                  <Button 
                                    size="sm" 
                                    variant="outline" 
                                    className="h-6 px-2 text-[11px] gap-1 text-amber-600 border-amber-500/30 hover:bg-amber-500/10"
                                    onClick={() => handleStartMaintenance(m)}
                                  >
                                    Start Work
                                  </Button>
                                )}

                                {m.status === "IN_PROGRESS" && (
                                  <Button 
                                    size="sm" 
                                    className="h-6 px-2 text-[11px] gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                                    onClick={() => {
                                      setCompleteMaintModal(m);
                                      setCompleteMaintForm({
                                        actual_cost: String(m.estimated_cost || ""),
                                        completed_date: getTodayIST(),
                                        completion_notes: "",
                                        invoice_ref: "",
                                      });
                                    }}
                                  >
                                    <Check className="h-3 w-3" /> Complete
                                  </Button>
                                )}

                                {["SCHEDULED", "IN_PROGRESS"].includes(m.status) && (
                                  <Button 
                                    size="icon" 
                                    variant="ghost" 
                                    className="h-6 w-6 text-destructive hover:bg-destructive/10"
                                    onClick={() => handleCancelMaintenance(m)}
                                    title="Cancel Work Order"
                                  >
                                    <XCircle className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <TablePagination
                    currentPage={maintPage}
                    totalItems={maintenances.length}
                    pageSize={maintPageSize}
                    onPageChange={setMaintPage}
                    onPageSizeChange={(sz) => { setMaintPageSize(sz); setMaintPage(1); }}
                  />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 5: ASSET REVALUATION ────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "revaluation" && (
        <Card className="border-border">
          <CardHeader className="border-b bg-muted/20 pb-3 flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-purple-500" /> Asset Revaluation Register
              </CardTitle>
              <CardDescription className="text-xs">Fair value adjustments and revaluation reserve logs.</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {revaluations.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground">
                <TrendingUp className="mx-auto h-8 w-8 mb-2 opacity-30" />
                <p className="text-xs">No revaluation entries recorded yet. Click "New Revaluation" to add.</p>
              </div>
            ) : (
              <div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b bg-muted/40 font-bold">
                        <th className="h-9 px-3 text-left">Asset</th>
                        <th className="h-9 px-2 text-center whitespace-nowrap">Date</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">Previous Value (QAR)</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">New Value (QAR)</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">Gain / Loss (QAR)</th>
                        <th className="h-9 px-3 text-left">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedRevaluations.map(r => {
                        const diff = r.new_value - r.prev_value;
                        return (
                          <tr key={r.id} className="border-b hover:bg-muted/30">
                            <td className="px-3 py-2.5 font-medium text-foreground max-w-[200px]">
                              <div className="truncate">{r.asset_name}</div>
                              <div className="text-[10px] font-mono text-muted-foreground">{r.asset_code}</div>
                            </td>
                            <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(r.date)}</td>
                            <td className="px-2.5 py-2.5 text-right font-mono text-muted-foreground whitespace-nowrap">QAR {r.prev_value.toLocaleString()}</td>
                            <td className="px-2.5 py-2.5 text-right font-mono font-bold text-primary whitespace-nowrap">QAR {r.new_value.toLocaleString()}</td>
                            <td className={`px-2.5 py-2.5 text-right font-mono font-bold whitespace-nowrap ${diff >= 0 ? "text-emerald-600" : "text-destructive"}`}>
                              {diff >= 0 ? `+QAR ${diff.toLocaleString()}` : `-QAR ${Math.abs(diff).toLocaleString()}`}
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground max-w-[220px] truncate">{r.reason}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <TablePagination
                  currentPage={revalPage}
                  totalItems={revaluations.length}
                  pageSize={revalPageSize}
                  onPageChange={setRevalPage}
                  onPageSizeChange={(sz) => { setRevalPageSize(sz); setRevalPage(1); }}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 6: ASSET SALE & DERECOGNITION (WITH GL POSTING) ─────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "sell" && (
        <Card className="border-border">
          <CardHeader className="border-b bg-muted/20 pb-3 flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" /> Asset Sale Register &amp; General Ledger Postings
              </CardTitle>
              <CardDescription className="text-xs">
                Disposal of fixed assets to third parties with automated Receipt Voucher generation and General Ledger derecognition.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {sells.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground">
                <DollarSign className="mx-auto h-8 w-8 mb-2 opacity-30" />
                <p className="text-xs">No asset sales recorded yet. Click "Record Asset Sale" to begin.</p>
              </div>
            ) : (
              <div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b bg-muted/40 font-bold">
                        <th className="h-9 px-3 text-left">Asset</th>
                        <th className="h-9 px-2 text-center whitespace-nowrap">Sale Date</th>
                        <th className="h-9 px-2.5 text-left">Buyer</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">Book Value (QAR)</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">Sale Price (QAR)</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">GL Gain / Loss</th>
                        <th className="h-9 px-3 text-left">Remarks &amp; Posting</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedSells.map(s => {
                        const gainLoss = s.sale_value - s.book_value;
                        return (
                          <tr key={s.id} className="border-b hover:bg-muted/30">
                            <td className="px-3 py-2.5 font-medium text-foreground max-w-[190px]">
                              <div className="truncate">{s.asset_name}</div>
                              <div className="text-[10px] font-mono text-muted-foreground">{s.asset_code}</div>
                            </td>
                            <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(s.date)}</td>
                            <td className="px-2.5 py-2.5 font-medium max-w-[140px] truncate">{s.buyer}</td>
                            <td className="px-2.5 py-2.5 text-right font-mono text-muted-foreground whitespace-nowrap">QAR {s.book_value.toLocaleString()}</td>
                            <td className="px-2.5 py-2.5 text-right font-mono font-bold text-emerald-600 whitespace-nowrap">QAR {s.sale_value.toLocaleString()}</td>
                            <td className={`px-2.5 py-2.5 text-right font-mono font-bold whitespace-nowrap ${gainLoss >= 0 ? "text-emerald-600" : "text-destructive"}`}>
                              {gainLoss >= 0 ? `+QAR ${gainLoss.toLocaleString()}` : `-QAR ${Math.abs(gainLoss).toLocaleString()}`}
                            </td>
                            <td className="px-3 py-2.5 text-muted-foreground max-w-[180px]">
                              <div className="truncate">{s.remarks || "Sold to buyer"}</div>
                              <Badge variant="outline" className="text-[9px] bg-emerald-500/10 text-emerald-600 border-emerald-500/20 font-mono mt-0.5 whitespace-nowrap">
                                GL Posted
                              </Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <TablePagination
                  currentPage={sellPage}
                  totalItems={sells.length}
                  pageSize={sellPageSize}
                  onPageChange={setSellPage}
                  onPageSizeChange={(sz) => { setSellPageSize(sz); setSellPage(1); }}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── SUB-MODULE 7: ASSET WRITE-OFF (WITH GL LOSS POSTINGS) ──────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {moduleTab === "writeoff" && (
        <Card className="border-border">
          <CardHeader className="border-b bg-muted/20 pb-3 flex flex-col items-start gap-3 sm:flex-row sm:items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <span className="inline-block w-2 h-2 rounded-full bg-red-500" /> Asset Write-off Register &amp; GL Loss Logs
              </CardTitle>
              <CardDescription className="text-xs">
                Scrapped or decommissioned unallocated assets with automated General Ledger write-off loss journal vouchers.
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {writeoffs.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground">
                <AlertTriangle className="mx-auto h-8 w-8 mb-2 opacity-30" />
                <p className="text-xs">No write-offs recorded yet. Click "New Write-off" to add.</p>
              </div>
            ) : (
              <div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead>
                      <tr className="border-b bg-muted/40 font-bold">
                        <th className="h-9 px-3 text-left">Asset</th>
                        <th className="h-9 px-2 text-center whitespace-nowrap">Write-off Date</th>
                        <th className="h-9 px-2.5 text-right whitespace-nowrap">Written-off Value (QAR)</th>
                        <th className="h-9 px-3 text-left">Reason</th>
                        <th className="h-9 px-2.5 text-left">Approved By</th>
                        <th className="h-9 px-2 text-center whitespace-nowrap">GL Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagedWriteoffs.map(w => (
                        <tr key={w.id} className="border-b hover:bg-muted/30">
                          <td className="px-3 py-2.5 font-medium text-foreground max-w-[200px]">
                            <div className="truncate">{w.asset_name}</div>
                            <div className="text-[10px] font-mono text-muted-foreground">{w.asset_code}</div>
                          </td>
                          <td className="px-2 py-2.5 text-center font-mono text-[11px] whitespace-nowrap">{formatDDMMMYYYY(w.date)}</td>
                          <td className="px-2.5 py-2.5 text-right font-mono font-bold text-destructive whitespace-nowrap">QAR {w.book_value.toLocaleString()}</td>
                          <td className="px-3 py-2.5 text-muted-foreground max-w-[200px] truncate">{w.writeoff_reason}</td>
                          <td className="px-2.5 py-2.5 max-w-[140px] truncate">{w.approved_by || "—"}</td>
                          <td className="px-2 py-2.5 text-center whitespace-nowrap">
                            <Badge variant="outline" className="text-[9px] bg-red-500/10 text-red-600 border-red-500/20 font-mono">
                              Loss Posted
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <TablePagination
                  currentPage={writeoffPage}
                  totalItems={writeoffs.length}
                  pageSize={writeoffPageSize}
                  onPageChange={setWriteoffPage}
                  onPageSizeChange={(sz) => { setWriteoffPageSize(sz); setWriteoffPage(1); }}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: CONTEXTUAL ALLOCATION / DEALLOCATION / TRANSFER ─────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showAllocationDialog} onOpenChange={setShowAllocationDialog}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-blue-500" />
              {allocationMode === "ALLOCATE" ? "Allocate Asset to Property / Unit / Office Staff" :
               allocationMode === "DEALLOCATE" ? "Deallocate Asset (Return to Central Stock)" :
               "Transfer Asset between Properties / Units / Staff"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              {allocationMode === "ALLOCATE" ? "Assign an available stock asset to a Property/Unit or directly to Corporate Office Staff." :
               allocationMode === "DEALLOCATE" ? "Return an allocated asset back to available central stock with condition verification." :
               "Relocate an allocated asset directly to another Property/Unit or Corporate Office Staff member."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2 text-xs">
            {/* CONTEXTUAL MODE SWITCHER:
                - If allocating an available item: show ONLY Allocate (no switcher)
                - If item is allocated: show ONLY Deallocate / Return and Transfer (2 buttons, no Allocate)
            */}
            {allocationMode !== "ALLOCATE" && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-muted/40 border">
                {(["DEALLOCATE", "TRANSFER"] as const).map(m => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setAllocationMode(m);
                    }}
                    className={`py-1.5 text-xs font-semibold rounded transition-all ${
                      allocationMode === m ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {m === "DEALLOCATE" ? "Deallocate / Return" : "Transfer / Relocate"}
                  </button>
                ))}
              </div>
            )}

            {/* Asset Selector */}
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Selected Asset *</Label>
              <Select 
                value={allocationForm.asset_id} 
                onValueChange={v => {
                  const a = assets.find(x => x.id === v);
                  setAllocationTargetAsset(a || null);
                  setAllocationForm(f => ({ ...f, asset_id: v }));
                }}
                disabled={Boolean(allocationTargetAsset)}
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Choose asset..." />
                </SelectTrigger>
                <SelectContent>
                  {allocationMode === "ALLOCATE" ? (
                    availableUnallocatedAssets.length === 0 ? (
                      <div className="p-3 text-center text-xs text-muted-foreground">No available unallocated assets in stock.</div>
                    ) : (
                      availableUnallocatedAssets.map(a => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.asset_name} ({a.asset_code || "No Code"}) — Available in Stock (QAR {Number(a.purchase_cost || 0).toLocaleString()})
                        </SelectItem>
                      ))
                    )
                  ) : (
                    allocatedAssetsList.length === 0 ? (
                      <div className="p-3 text-center text-xs text-muted-foreground">No currently allocated assets found.</div>
                    ) : (
                      allocatedAssetsList.map(a => (
                        <SelectItem key={a.id} value={a.id}>
                          {a.asset_name} ({a.asset_code || "No Code"}) — At: {a.assigned_property_code || a.properties?.title || "Property"} {a.assigned_unit_code ? `(${a.assigned_unit_code})` : ""} {a.assigned_employee_name ? `• ${a.assigned_employee_name}` : ""}
                        </SelectItem>
                      ))
                    )
                  )}
                </SelectContent>
              </Select>
            </div>

            {/* Allocation Target Type: Property & Unit vs Official Staff (Corporate Office) */}
            {(allocationMode === "ALLOCATE" || allocationMode === "TRANSFER") && (
              <div className="space-y-1.5 pt-1">
                <Label className="text-xs font-semibold">Allocation Target Type *</Label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAllocationForm(f => ({ 
                      ...f, 
                      allocation_type: "PROPERTY_UNIT",
                      to_employee_name: "",
                      department: ""
                    }))}
                    className={`p-2.5 rounded-lg border text-left flex items-start gap-2.5 transition-all ${
                      allocationForm.allocation_type === "PROPERTY_UNIT"
                        ? "border-blue-500 bg-blue-500/10 text-foreground ring-1 ring-blue-500"
                        : "border-border bg-card/60 text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <Building2 className={`h-4 w-4 mt-0.5 shrink-0 ${allocationForm.allocation_type === "PROPERTY_UNIT" ? "text-blue-500" : "text-muted-foreground"}`} />
                    <div>
                      <div className="font-semibold text-xs text-foreground">Property &amp; Unit</div>
                      <div className="text-[10px] text-muted-foreground">Deploy to site, building, tenant or unit</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setAllocationForm(f => ({ 
                      ...f, 
                      allocation_type: "OFFICIAL_STAFF",
                      to_property_id: "",
                      to_unit_id: "",
                      department: f.department || "Administration & Executive"
                    }))}
                    className={`p-2.5 rounded-lg border text-left flex items-start gap-2.5 transition-all ${
                      allocationForm.allocation_type === "OFFICIAL_STAFF"
                        ? "border-indigo-500 bg-indigo-500/10 text-foreground ring-1 ring-indigo-500"
                        : "border-border bg-card/60 text-muted-foreground hover:bg-muted/40"
                    }`}
                  >
                    <User className={`h-4 w-4 mt-0.5 shrink-0 ${allocationForm.allocation_type === "OFFICIAL_STAFF" ? "text-indigo-600" : "text-muted-foreground"}`} />
                    <div>
                      <div className="font-semibold text-xs text-foreground">Office Staff</div>
                      <div className="text-[10px] text-muted-foreground">Fixed to Corporate Office HQ &amp; staff</div>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* FLOW A: OFFICIAL STAFF ALLOCATION (PROPERTY FIXED TO CORPORATE OFFICE) */}
            {(allocationMode === "ALLOCATE" || allocationMode === "TRANSFER") && allocationForm.allocation_type === "OFFICIAL_STAFF" && (
              <div className="p-3 rounded-lg border border-indigo-500/30 bg-indigo-500/5 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold flex items-center justify-between">
                      <span>Assigned Property</span>
                      <Badge variant="outline" className="text-[9px] bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 font-semibold">
                        Auto-Fixed for Staff
                      </Badge>
                    </Label>
                    <div className="h-8 px-3 rounded-md border bg-muted/70 flex items-center gap-2 text-xs font-semibold text-foreground">
                      <Building2 className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                      <span>Corporate Office (HQ)</span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Department / Business Unit *</Label>
                    <SearchableSelect
                      options={[
                        { label: "— All Departments —", value: "" },
                        ...departmentsList.map(d => ({ label: d.name, value: d.name }))
                      ]}
                      value={allocationForm.department}
                      onValueChange={v => setAllocationForm(f => ({ ...f, department: v, to_employee_name: "" }))}
                      placeholder="Select Department..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Official Staff / Employee Name *</Label>
                    {(() => {
                      const filteredEmployeesForAllocation = employeesList.filter(emp => {
                        if (!allocationForm.department) return true;
                        const deptName = emp.departments?.name || emp.department || "";
                        const deptId = emp.department_id || "";
                        return deptName.toLowerCase() === allocationForm.department.toLowerCase() ||
                               departmentsList.some(d => d.name.toLowerCase() === allocationForm.department.toLowerCase() && (d.id === deptId || d.name === deptName));
                      });

                      return (
                        <SearchableSelect
                          options={[
                            { label: "— Select Staff Member —", value: "" },
                            ...filteredEmployeesForAllocation.map(emp => ({
                              label: `${emp.first_name || ""} ${emp.last_name || ""} (${emp.employee_id_code || emp.id || "No Code"})${emp.departments?.name ? ` — ${emp.departments.name}` : ""}`.trim(),
                              value: `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
                            }))
                          ]}
                          value={allocationForm.to_employee_name}
                          onValueChange={v => {
                            const matchedEmp = filteredEmployeesForAllocation.find(emp => `${emp.first_name || ""} ${emp.last_name || ""}`.trim() === v) ||
                                               employeesList.find(emp => `${emp.first_name || ""} ${emp.last_name || ""}`.trim() === v);
                            setAllocationForm(f => ({
                              ...f,
                              to_employee_name: v,
                              department: (!f.department && matchedEmp?.departments?.name) ? matchedEmp.departments.name : f.department,
                            }));
                          }}
                          placeholder={allocationForm.department ? `Select employee in ${allocationForm.department}...` : "Select employee..."}
                        />
                      );
                    })()}
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Workspace / Desk / Room (Optional)</Label>
                    <Input
                      className="h-8 text-xs bg-background"
                      placeholder="e.g. HQ 2nd Floor - Desk #12 / Office 204"
                      value={allocationForm.to_unit_id}
                      onChange={e => setAllocationForm(f => ({ ...f, to_unit_id: e.target.value }))}
                    />
                  </div>
                </div>
              </div>
            )}

            {/* FLOW B: PROPERTY / UNIT ALLOCATION */}
            {(allocationMode === "ALLOCATE" || allocationMode === "TRANSFER") && allocationForm.allocation_type === "PROPERTY_UNIT" && (
              <div className="p-3 rounded-lg border bg-muted/20 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Target Property *</Label>
                    <Select value={allocationForm.to_property_id} onValueChange={v => setAllocationForm(f => ({ ...f, to_property_id: v, to_unit_id: "" }))}>
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Select Property" /></SelectTrigger>
                      <SelectContent>
                        {properties.map(p => (
                          <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Target Unit (Optional)</Label>
                    <Select 
                      value={allocationForm.to_unit_id} 
                      onValueChange={v => setAllocationForm(f => ({ ...f, to_unit_id: v }))}
                      disabled={!allocationForm.to_property_id}
                    >
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Select Unit" /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="">— Entire Property —</SelectItem>
                        {units.filter(u => u.property_id === allocationForm.to_property_id).map(u => (
                          <SelectItem key={u.id} value={u.id}>{u.unit_ref || `Unit ${u.id}`}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Unit Tenant / Property Custodian Name (Optional)</Label>
                  <Input
                    className="h-8 text-xs bg-background"
                    placeholder="e.g. Unit Tenant / Site Caretaker"
                    value={allocationForm.to_employee_name}
                    onChange={e => setAllocationForm(f => ({ ...f, to_employee_name: e.target.value }))}
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Effective Movement Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs bg-background"
                  value={allocationForm.date}
                  onChange={e => setAllocationForm(f => ({ ...f, date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Asset Condition Check</Label>
                <Select value={allocationForm.condition} onValueChange={v => setAllocationForm(f => ({ ...f, condition: v }))}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["New", "Good / Operational", "Minor Wear", "Requires Maintenance"].map(c => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Movement Remarks &amp; Handover Notes</Label>
              <Input
                className="h-8 text-xs bg-background"
                placeholder="e.g. Issued for official staff workstation / Routine unit handover"
                value={allocationForm.remarks}
                onChange={e => setAllocationForm(f => ({ ...f, remarks: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowAllocationDialog(false)}>Cancel</Button>
            <Button 
              size="sm" 
              disabled={saving}
              className="bg-blue-600 hover:bg-blue-700 text-white min-w-[120px]" 
              onClick={handleConfirmAllocation}
            >
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
              {allocationMode === "ALLOCATE" ? "Confirm Allocation" : allocationMode === "DEALLOCATE" ? "Confirm Deallocation" : "Confirm Transfer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: REGISTER / EXTEND WARRANTY (WITH DOCUMENT UPLOAD) ───────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showWarrantyModal} onOpenChange={setShowWarrantyModal}>
        <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-indigo-600" />
              {warrantyModalMode === "EXTEND" ? "Extend / Update Asset Warranty Terms" : "Register New Asset Warranty Policy"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Configure manufacturer warranty, extended warranty, or comprehensive AMC SLA with attached contract documents.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Select Asset *</Label>
              <Select 
                value={warrantyForm.asset_id} 
                onValueChange={v => setWarrantyForm(f => ({ ...f, asset_id: v }))}
                disabled={warrantyModalMode === "EXTEND"}
              >
                <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Choose asset..." /></SelectTrigger>
                <SelectContent>
                  {assets.map(a => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.asset_name} ({a.asset_code || "No Tag"})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Warranty / Coverage Type *</Label>
                <Select 
                  value={warrantyForm.warranty_type} 
                  onValueChange={(v: any) => setWarrantyForm(f => ({ ...f, warranty_type: v }))}
                >
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Standard Manufacturer">Standard Manufacturer Warranty</SelectItem>
                    <SelectItem value="Extended Warranty">Extended Warranty (Add-on)</SelectItem>
                    <SelectItem value="Annual Maintenance Contract (AMC)">Annual Maintenance Contract (AMC)</SelectItem>
                    <SelectItem value="Comprehensive SLA">Comprehensive SLA / 24x7 Support</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Warranty Provider / Vendor *</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. Al-Futtaim Engineering / Carrier Qatar"
                  value={warrantyForm.provider_name}
                  onChange={e => setWarrantyForm(f => ({ ...f, provider_name: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Policy / Certificate #</Label>
                <Input
                  className="h-8 text-xs font-mono"
                  placeholder="POL-2026-XXXX"
                  value={warrantyForm.policy_number}
                  onChange={e => setWarrantyForm(f => ({ ...f, policy_number: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Start Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={warrantyForm.start_date}
                  onChange={e => setWarrantyForm(f => ({ ...f, start_date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Duration (Months)</Label>
                <Select value={warrantyForm.duration_months} onValueChange={v => setWarrantyForm(f => ({ ...f, duration_months: v }))}>
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="6">6 Months</SelectItem>
                    <SelectItem value="12">12 Months (1 Year)</SelectItem>
                    <SelectItem value="24">24 Months (2 Years)</SelectItem>
                    <SelectItem value="36">36 Months (3 Years)</SelectItem>
                    <SelectItem value="60">60 Months (5 Years)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Support Contact Email</Label>
                <Input
                  type="email"
                  className="h-8 text-xs"
                  placeholder="service@vendor.qa"
                  value={warrantyForm.support_email}
                  onChange={e => setWarrantyForm(f => ({ ...f, support_email: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Support Helpline Phone</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="+974 4400 0000"
                  value={warrantyForm.support_phone}
                  onChange={e => setWarrantyForm(f => ({ ...f, support_phone: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Coverage Terms &amp; Inclusions</Label>
              <Textarea
                className="text-xs"
                rows={2}
                placeholder="Details of covered components (e.g. Compressor, motor, free labor, emergency response within 4 hours)..."
                value={warrantyForm.coverage_scope}
                onChange={e => setWarrantyForm(f => ({ ...f, coverage_scope: e.target.value }))}
              />
            </div>

            {/* Document Upload Section */}
            <div className="p-3 rounded-lg border bg-muted/20 space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5 text-primary" /> Upload Warranty Certificates &amp; Invoices
                </Label>
                <span className="text-[10px] text-muted-foreground">PDF / Images</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <Input
                  className="h-8 text-xs col-span-1"
                  placeholder="Doc Name (e.g. Warranty Certificate)"
                  value={warrantyForm.new_doc_name}
                  onChange={e => setWarrantyForm(f => ({ ...f, new_doc_name: e.target.value }))}
                />
                <Input
                  type="file"
                  className="h-8 text-xs col-span-1 bg-background"
                  onChange={e => {
                    const f = e.target.files?.[0];
                    if (f) setWarrantyForm(prev => ({ ...prev, new_doc_filename: f.name }));
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1 border-primary/30 text-primary hover:bg-primary/10"
                  onClick={() => {
                    if (!warrantyForm.new_doc_name.trim()) return toast.error("Please enter a document name.");
                    const docName = warrantyForm.new_doc_name.trim();
                    const fileName = warrantyForm.new_doc_filename || `${docName.replace(/\s+/g, "_")}.pdf`;
                    setWarrantyForm(prev => ({
                      ...prev,
                      documents: [
                        ...prev.documents,
                        { id: `doc-${Date.now()}`, name: docName, file_name: fileName, upload_date: getTodayIST() }
                      ],
                      new_doc_filename: ""
                    }));
                    toast.success(`Document "${docName}" attached.`);
                  }}
                >
                  <Upload className="h-3 w-3" /> Attach File
                </Button>
              </div>

              {warrantyForm.documents.length > 0 && (
                <div className="space-y-1.5 mt-2">
                  {warrantyForm.documents.map((doc, idx) => (
                    <div key={doc.id} className="flex items-center justify-between p-2 rounded bg-card border text-xs">
                      <div className="flex items-center gap-2">
                        <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="font-semibold text-foreground">{doc.name}</span>
                        <span className="text-[10px] font-mono text-muted-foreground">({doc.file_name})</span>
                      </div>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="h-5 w-5 text-destructive hover:bg-destructive/10"
                        onClick={() => setWarrantyForm(prev => ({
                          ...prev,
                          documents: prev.documents.filter((_, i) => i !== idx)
                        }))}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowWarrantyModal(false)}>Cancel</Button>
            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white" onClick={handleSaveWarranty}>
              Save Warranty Record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: EDIT ASSET DETAILS ──────────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={!!editingAsset} onOpenChange={open => !open && setEditingAsset(null)}>
        <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Pencil className="h-4 w-4 text-primary" /> Edit Asset — {editingAsset?.asset_name}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Update all asset specifications, valuation, assignment, and service details.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-2 text-xs">

            {/* ── Section: Identity ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Identity & Classification</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1 col-span-2">
                  <Label className="text-xs font-semibold">Asset Name *</Label>
                  <Input className="h-8 text-xs" value={editForm.asset_name} onChange={e => setEditForm(f => ({ ...f, asset_name: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Category</Label>
                  <SearchableSelect
                    options={Array.from(new Set([
                      ...assetCategoriesList.map(c => c.name),
                      "Furniture", "Appliances", "Electronics", "Plant & Machinery", "Vehicles", "Office Equipment", "Fixtures & Fittings", "Building Improvement", "Other"
                    ])).map(c => ({ label: c, value: c }))}
                    value={editForm.category}
                    onValueChange={v => setEditForm(f => ({ ...f, category: v, subcategory: "" }))}
                    placeholder="Select category..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">SubCategory</Label>
                  {(() => {
                    const matchedCat = assetCategoriesList.find(c => c.name.toLowerCase() === editForm.category.toLowerCase());
                    const filteredSubs = matchedCat ? assetSubcategoriesList.filter(sc => sc.category_id === matchedCat.id) : assetSubcategoriesList;
                    const subOpts = filteredSubs.length > 0
                      ? filteredSubs.map(sc => ({ label: sc.name, value: sc.name }))
                      : [
                          { label: "General / Standard", value: "General / Standard" },
                          { label: "Split AC", value: "Split AC" },
                          { label: "Office Table", value: "Office Table" },
                        ];
                    return (
                      <SearchableSelect
                        options={subOpts}
                        value={editForm.subcategory}
                        onValueChange={v => setEditForm(f => ({ ...f, subcategory: v }))}
                        placeholder="Select subcategory..."
                      />
                    );
                  })()}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Brand</Label>
                  <SearchableSelect
                    options={Array.from(new Set([
                      ...brandsList,
                      "Apple", "Dell", "HP", "Lenovo", "Samsung", "LG Electronics", "Daikin", "Carrier",
                      "Mitsubishi Electric", "Gree", "Panasonic", "Sony", "Cisco", "Huawei", "Otis Elevator",
                      "KONE", "Schindler", "Schneider Electric", "Siemens", "Bosch", "Hikvision", "Dahua",
                      "Toyota", "Nissan", "Ford", "IKEA", "Steelcase", "Herman Miller", "Other"
                    ])).map(b => ({ label: b, value: b }))}
                    value={editForm.brand}
                    onValueChange={v => setEditForm(f => ({ ...f, brand: v }))}
                    placeholder="Select brand..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Model</Label>
                  <Input className="h-8 text-xs" placeholder="e.g. FTKM50 / Latitude 5420" value={editForm.model} onChange={e => setEditForm(f => ({ ...f, model: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Serial / IMEI No.</Label>
                  <Input className="h-8 text-xs font-mono" placeholder="e.g. SN-98234" value={editForm.serial_number} onChange={e => setEditForm(f => ({ ...f, serial_number: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Ownership Type</Label>
                  <SearchableSelect
                    options={Array.from(new Set([
                      ...ownershipTypesList.map(o => o.name),
                      "Company Owned", "Leased", "Rented", "Freehold", "Third-Party Custody", "Client Owned"
                    ])).map(ot => ({ label: ot, value: ot }))}
                    value={editForm.ownership_type}
                    onValueChange={v => setEditForm(f => ({ ...f, ownership_type: v }))}
                    placeholder="Select ownership type..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Asset ID / Tag</Label>
                  <Input className="h-8 text-xs font-mono" value={editForm.asset_code} onChange={e => setEditForm(f => ({ ...f, asset_code: e.target.value }))} />
                </div>
              </div>
            </div>

            {/* ── Section: Purchase & Warranty ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Purchase & Warranty</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Purchase Date</Label>
                  <Input type="date" className="h-8 text-xs" value={editForm.purchase_date} onChange={e => setEditForm(f => ({ ...f, purchase_date: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Purchase Cost (QAR)</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.purchase_cost}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, purchase_cost: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Supplier / Vendor</Label>
                  <SearchableSelect
                    options={vendors.map(v => ({ label: v.name, value: v.name }))}
                    value={editForm.supplier}
                    onValueChange={v => setEditForm(f => ({ ...f, supplier: v }))}
                    placeholder="Select supplier..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Warranty Expiry Date</Label>
                  <Input type="date" className="h-8 text-xs" value={editForm.warranty_expiry_date} onChange={e => setEditForm(f => ({ ...f, warranty_expiry_date: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Warranty Status</Label>
                  <SearchableSelect
                    options={[
                      { label: "Under Warranty", value: "Under Warranty" },
                      { label: "Expired", value: "Expired" },
                      { label: "Extended", value: "Extended" },
                      { label: "No Warranty", value: "No Warranty" },
                    ]}
                    value={editForm.warranty_status}
                    onValueChange={v => setEditForm(f => ({ ...f, warranty_status: v }))}
                    placeholder="Select status..."
                  />
                </div>
              </div>
            </div>

            {/* ── Section: Assignment ── */}
            {(() => {
              const selectedEditProp = properties.find(p => (p.property_code && p.property_code === editForm.assigned_property_code) || p.id === editForm.assigned_property_code || p.title === editForm.assigned_property_code);
              const isEditCorp = editForm.assigned_property_code === "Corporate Office" || editForm.assigned_property_code === "corporate" || Boolean(
                selectedEditProp && (
                  (selectedEditProp.property_type && selectedEditProp.property_type.toLowerCase().includes("corporate")) ||
                  (selectedEditProp.property_category && selectedEditProp.property_category.toLowerCase().includes("corporate")) ||
                  (selectedEditProp.title && selectedEditProp.title.toLowerCase().includes("corporate")) ||
                  (selectedEditProp.cost_center_name && selectedEditProp.cost_center_name.toLowerCase().includes("corporate"))
                )
              );

              const filteredEditEmployees = employeesList.filter(emp => {
                if (!editForm.department) return true;
                const deptName = emp.departments?.name || emp.department || "";
                const deptId = emp.department_id || "";
                return deptName.toLowerCase() === editForm.department.toLowerCase() ||
                       departmentsList.some(d => d.name.toLowerCase() === editForm.department.toLowerCase() && (d.id === deptId || d.name === deptName));
              });

              return (
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Assignment & Location</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Assigned Property</Label>
                      <SearchableSelect
                        options={[
                          { label: "— None / Unassigned —", value: "" },
                          { label: "🏢 Corporate Office (HQ & Staff)", value: "Corporate Office" },
                          ...properties.map(p => ({
                            label: `${p.property_code || p.id} – ${p.title}${p.property_type?.toLowerCase().includes("corporate") || p.title.toLowerCase().includes("corporate") ? " [Corporate]" : ""}`,
                            value: p.property_code || p.id,
                          }))
                        ]}
                        value={editForm.assigned_property_code}
                        onValueChange={v => {
                          if (v === "Corporate Office") {
                            setEditForm(f => ({
                              ...f,
                              assigned_property_code: "Corporate Office",
                              assigned_unit_code: "",
                            }));
                            return;
                          }
                          const p = properties.find(prop => (prop.property_code && prop.property_code === v) || prop.id === v || prop.title === v);
                          const willBeCorp = Boolean(
                            p && (
                              (p.property_type && p.property_type.toLowerCase().includes("corporate")) ||
                              (p.property_category && p.property_category.toLowerCase().includes("corporate")) ||
                              (p.title && p.title.toLowerCase().includes("corporate")) ||
                              (p.cost_center_name && p.cost_center_name.toLowerCase().includes("corporate"))
                            )
                          );
                          setEditForm(f => ({
                            ...f,
                            assigned_property_code: v,
                            ...(willBeCorp ? { assigned_unit_code: "" } : { department: "", assigned_employee_name: "", assigned_employee_id: "" })
                          }));
                        }}
                        placeholder="Select property..."
                      />
                    </div>

                    {!isEditCorp && (
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Assigned Unit Code</Label>
                        <SearchableSelect
                          options={[
                            { label: "— None / Common Area —", value: "" },
                            ...units.map(u => ({
                              label: `${u.unit_code || u.unit_ref || u.id} ${u.unit_name ? `(${u.unit_name})` : ""}`.trim(),
                              value: u.unit_code || u.unit_ref || u.id,
                            }))
                          ]}
                          value={editForm.assigned_unit_code}
                          onValueChange={v => setEditForm(f => ({ ...f, assigned_unit_code: v }))}
                          placeholder="Select unit..."
                        />
                      </div>
                    )}

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Assignment Date</Label>
                      <Input type="date" className="h-8 text-xs" value={editForm.assignment_date} onChange={e => setEditForm(f => ({ ...f, assignment_date: e.target.value }))} />
                    </div>
                  </div>

                  {isEditCorp && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 mt-3 border-t border-border/60">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Department</Label>
                        <SearchableSelect
                          options={[
                            { label: "— All Departments —", value: "" },
                            ...departmentsList.map(d => ({ label: d.name, value: d.name }))
                          ]}
                          value={editForm.department}
                          onValueChange={v => setEditForm(f => ({ ...f, department: v, assigned_employee_name: "", assigned_employee_id: "" }))}
                          placeholder="Select department..."
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Assigned Employee Name</Label>
                        <SearchableSelect
                          options={[
                            { label: "— Unassigned —", value: "" },
                            ...filteredEditEmployees.map(emp => ({
                              label: `${emp.first_name || ""} ${emp.last_name || ""} (${emp.employee_id_code || emp.id || "No Code"})${emp.departments?.name ? ` — ${emp.departments.name}` : ""}`.trim(),
                              value: `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
                            }))
                          ]}
                          value={editForm.assigned_employee_name}
                          onValueChange={v => {
                            const matchedEmp = filteredEditEmployees.find(emp => `${emp.first_name || ""} ${emp.last_name || ""}`.trim() === v) ||
                                               employeesList.find(emp => `${emp.first_name || ""} ${emp.last_name || ""}`.trim() === v);
                            setEditForm(f => ({
                              ...f,
                              assigned_employee_name: v,
                              assigned_employee_id: matchedEmp?.employee_id_code || (v ? f.assigned_employee_id : ""),
                              department: (!f.department && matchedEmp?.departments?.name) ? matchedEmp.departments.name : f.department,
                            }));
                          }}
                          placeholder={editForm.department ? `Search in ${editForm.department}...` : "Search employee in HRMS..."}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Assigned Employee ID</Label>
                        <Input
                          className="h-8 text-xs font-mono bg-muted text-muted-foreground cursor-not-allowed"
                          placeholder="Auto-populated from employee"
                          value={editForm.assigned_employee_id}
                          readOnly
                          disabled
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* ── Section: Condition & Status ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Condition & Status</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Asset Condition</Label>
                  <SearchableSelect
                    options={Array.from(new Set([...conditionsList.map(c => c.name), "New", "Good", "Fair", "Poor", "Under Repair", "Damaged", "Disposed"])).map(c => ({ label: c, value: c }))}
                    value={editForm.asset_condition}
                    onValueChange={v => setEditForm(f => ({ ...f, asset_condition: v }))}
                    placeholder="Select condition..."
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Asset Status</Label>
                  <SearchableSelect
                    options={Array.from(new Set([...statusesList.map(s => s.name), "Active", "Inactive", "Under Maintenance", "Disposed", "Lost"])).map(s => ({ label: s, value: s }))}
                    value={editForm.asset_status}
                    onValueChange={v => setEditForm(f => ({ ...f, asset_status: v }))}
                    placeholder="Select status..."
                  />
                </div>
              </div>
            </div>

            {/* ── Section: Depreciation & Financials ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Depreciation & Financials</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Life of Asset (Months)</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs"
                    value={editForm.life_of_asset}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({
                        ...f,
                        life_of_asset: val,
                        // Under SLM the rate follows the life
                        depreciation_rate: depreciationMethodOf(f.depreciation_method) === "SLM" && Number(val) > 0 ? String(+(1200 / Number(val)).toFixed(2)) : f.depreciation_rate,
                      }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Depreciation Method</Label>
                  <Select value={editForm.depreciation_method} onValueChange={v => setEditForm(f => ({ ...f, depreciation_method: v }))}>
                    <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Method..." /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Straight Line Method (SLM)">Straight Line Method (SLM)</SelectItem>
                      <SelectItem value="Written Down Value (WDV)">Written Down Value (WDV)</SelectItem>
                      <SelectItem value="Units of Production">Units of Production</SelectItem>
                      <SelectItem value="None">None / No Depreciation</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Depreciation Rate (%)</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.depreciation_rate}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({
                        ...f,
                        depreciation_rate: val,
                        life_of_asset: depreciationMethodOf(f.depreciation_method) === "SLM" && Number(val) > 0 ? String(Math.max(1, Math.round(1200 / Number(val)))) : f.life_of_asset,
                      }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Salvage Value (QAR)</Label>
                  <Input type="number" min={0} className="h-8 text-xs font-mono" value={editForm.salvage_value} onChange={e => setEditForm(f => ({ ...f, salvage_value: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Opening Cost</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.opening_cost}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, opening_cost: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Addition During Year</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.addition_during_year}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, addition_during_year: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Total Asset Value</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.total_asset_value}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, total_asset_value: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Disposal Value</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.disposal_value}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, disposal_value: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Opening Acc. Depreciation</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.opening_accumulated_depreciation}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, opening_accumulated_depreciation: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Current Year Depreciation</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.current_year_depreciation}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, current_year_depreciation: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Closing Acc. Depreciation</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.closing_accumulated_depreciation}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, closing_accumulated_depreciation: val }));
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Net Book Value</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono"
                    value={editForm.net_book_value}
                    onChange={e => {
                      const val = e.target.value;
                      if (val === "" || Number(val) >= 0) setEditForm(f => ({ ...f, net_book_value: val }));
                    }}
                  />
                </div>
              </div>
            </div>

            {/* ── Section: Service Dates ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Service & Disposal Dates</p>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Last Service Date</Label>
                  <Input type="date" className="h-8 text-xs" value={editForm.last_service_date} onChange={e => setEditForm(f => ({ ...f, last_service_date: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Next Service Date</Label>
                  <Input type="date" className="h-8 text-xs" value={editForm.next_service_date} onChange={e => setEditForm(f => ({ ...f, next_service_date: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Return Date</Label>
                  <Input type="date" className="h-8 text-xs" value={editForm.return_date} onChange={e => setEditForm(f => ({ ...f, return_date: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Disposal Date</Label>
                  <Input type="date" className="h-8 text-xs" value={editForm.disposal_date} onChange={e => setEditForm(f => ({ ...f, disposal_date: e.target.value }))} />
                </div>
              </div>
            </div>

            {/* ── Section: Remarks ── */}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground mb-2 pb-1 border-b border-border">Notes & Remarks</p>
              <div className="grid grid-cols-1 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Description / Notes</Label>
                  <Textarea className="text-xs" rows={2} value={editForm.description} onChange={e => setEditForm(f => ({ ...f, description: e.target.value }))} />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Remarks</Label>
                  <Textarea className="text-xs" rows={2} value={editForm.remarks} onChange={e => setEditForm(f => ({ ...f, remarks: e.target.value }))} />
                </div>
              </div>
            </div>

          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setEditingAsset(null)}>Cancel</Button>
            <Button size="sm" disabled={saving} className="bg-primary hover:bg-primary/90 text-white" onClick={handleEditAssetSubmit}>
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null}
              Save Changes
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: ASSET DETAILS & COMPLETE LIFECYCLE AUDIT (VIEW ASSET) ───────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={!!selectedAssetForDetail} onOpenChange={open => { if (!open) { setSelectedAssetForDetail(null); setDetailTab("overview"); } }}>
        <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
          {selectedAssetForDetail && (
            <>
              <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-muted/60 via-background to-muted/40 shrink-0">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <DialogTitle className="text-lg font-bold flex items-center gap-2">
                      <Package className="h-5 w-5 text-primary" /> {selectedAssetForDetail.asset_name}
                    </DialogTitle>
                    <DialogDescription className="text-xs flex items-center gap-2 font-mono">
                      <span>Tag: {selectedAssetForDetail.asset_code || "No Code"}</span>
                      <span>•</span>
                      <span>Category: {selectedAssetForDetail.category || "Fixed Asset"}</span>
                      {selectedAssetForDetail.serial_number && (
                        <>
                          <span>•</span>
                          <span>S/N: {selectedAssetForDetail.serial_number}</span>
                        </>
                      )}
                    </DialogDescription>
                  </div>
                  <Badge variant="outline" className={`text-xs px-2.5 py-0.5 font-medium ${getAssetStatus(selectedAssetForDetail).badgeClass}`}>
                    {getAssetStatus(selectedAssetForDetail).label}
                  </Badge>
                </div>
              </DialogHeader>

              <div className="p-5 overflow-y-auto space-y-4 flex-1">
                {/* 4 Summary Highlight KPI Badges */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-lg border bg-card/60">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Purchase Cost</span>
                    <p className="text-sm font-bold font-mono text-emerald-600 mt-0.5">
                      QAR {Number(selectedAssetForDetail.purchase_cost || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border bg-card/60">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Net Book Value</span>
                    <p className="text-sm font-bold font-mono text-primary mt-0.5">
                      QAR {Number(selectedAssetForDetail.net_book_value || selectedAssetForDetail.purchase_cost || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border bg-card/60">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Ownership / Dept</span>
                    <p className="text-sm font-semibold mt-0.5 truncate text-foreground">
                      {selectedAssetForDetail.ownership_type || "Company Owned"}
                      {selectedAssetForDetail.department ? ` • ${selectedAssetForDetail.department}` : ""}
                    </p>
                  </div>
                  <div className="p-3 rounded-lg border bg-card/60">
                    <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">Assigned Location</span>
                    <p className="text-sm font-semibold text-foreground mt-0.5 truncate">
                      {selectedAssetForDetail.assigned_property_code || selectedAssetForDetail.properties?.title || "Central Stock"}
                      {selectedAssetForDetail.assigned_unit_code ? ` (Unit ${selectedAssetForDetail.assigned_unit_code})` : ""}
                    </p>
                  </div>
                </div>

                <Tabs value={detailTab} onValueChange={setDetailTab} className="w-full">
                  <TabsList className="grid grid-cols-2 sm:grid-cols-6 h-9">
                    <TabsTrigger value="overview" className="text-xs gap-1">
                      <Layers className="h-3 w-3" /> Master Info
                    </TabsTrigger>
                    <TabsTrigger value="financials" className="text-xs gap-1">
                      <DollarSign className="h-3 w-3" /> Financials &amp; Depr.
                    </TabsTrigger>
                    <TabsTrigger value="history" className="text-xs gap-1">
                      <ArrowRightLeft className="h-3 w-3" /> Custody &amp; Move
                    </TabsTrigger>
                    <TabsTrigger value="warranty" className="text-xs gap-1">
                      <ShieldCheck className="h-3 w-3" /> Warranty &amp; AMC
                    </TabsTrigger>
                    <TabsTrigger value="maintenance" className="text-xs gap-1">
                      <Wrench className="h-3 w-3" /> Maintenance
                    </TabsTrigger>
                    <TabsTrigger value="lifecycle" className="text-xs gap-1">
                      <Clock className="h-3 w-3" /> Service &amp; Remarks
                    </TabsTrigger>
                  </TabsList>

                  {/* ── TAB 1: MASTER INFO & SPECIFICATIONS ── */}
                  <TabsContent value="overview" className="space-y-4 pt-3 text-xs">
                    <div className="p-4 rounded-lg border bg-muted/20 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Tag className="h-3.5 w-3.5 text-primary" /> Asset Identification &amp; Master Classification
                      </h4>
                      <div className="flex flex-wrap items-center justify-between gap-3 bg-card p-3 rounded-lg border">
                        <AssetBarcode code={selectedAssetForDetail.asset_code} />
                        {selectedAssetForDetail.asset_code && (
                          <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => setBarcodeLabels([labelOf(selectedAssetForDetail)])}>
                            <Printer className="h-3 w-3" /> Print tag
                          </Button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-card p-3 rounded-lg border">
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Asset ID / Code</span>
                          <p className="font-mono font-bold text-foreground text-xs">{selectedAssetForDetail.asset_code || selectedAssetForDetail.id}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Asset Name</span>
                          <p className="font-bold text-foreground text-xs">{selectedAssetForDetail.asset_name}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Asset Category</span>
                          <p className="text-foreground text-xs">{selectedAssetForDetail.category || "Fixed Asset"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Asset Subcategory</span>
                          <p className="text-foreground text-xs">{selectedAssetForDetail.subcategory || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Brand</span>
                          <p className="text-foreground text-xs font-semibold">{selectedAssetForDetail.brand || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Model</span>
                          <p className="text-foreground text-xs font-semibold">{selectedAssetForDetail.model || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Serial / IMEI No.</span>
                          <p className="font-mono text-foreground text-xs">{selectedAssetForDetail.serial_number || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Ownership Type</span>
                          <p className="text-foreground text-xs font-medium">{selectedAssetForDetail.ownership_type || "Company Owned"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Department</span>
                          <p className="text-foreground text-xs font-medium">{selectedAssetForDetail.department || selectedAssetForDetail.departments?.name || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Supplier / Vendor</span>
                          <p className="text-foreground text-xs">{selectedAssetForDetail.supplier || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Asset Condition</span>
                          <Badge variant="outline" className="text-[10px] mt-0.5 bg-background">
                            {selectedAssetForDetail.asset_condition || "New / Good"}
                          </Badge>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Asset Status</span>
                          <Badge variant="outline" className={`text-[10px] mt-0.5 ${getAssetStatus(selectedAssetForDetail).badgeClass}`}>
                            {selectedAssetForDetail.asset_status || getAssetStatus(selectedAssetForDetail).label}
                          </Badge>
                        </div>
                      </div>
                    </div>

                    {/* Technical Specs & Description */}
                    <div className="p-4 rounded-lg border bg-muted/20 space-y-2">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Layers className="h-3.5 w-3.5 text-blue-500" /> Technical Data &amp; Description
                      </h4>
                      <p className="p-3 rounded bg-card border text-foreground leading-relaxed text-xs">
                        {selectedAssetForDetail.description || "Standard fixed asset unit with complete technical documentation."}
                      </p>
                    </div>
                  </TabsContent>

                  {/* ── TAB 2: EXTENDED FINANCIALS & DEPRECIATION (ALL 13 FINANCIAL FIELDS) ── */}
                  <TabsContent value="financials" className="space-y-4 pt-3 text-xs">
                    <div className="rounded-lg border p-4 bg-muted/20 space-y-4">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <DollarSign className="h-3.5 w-3.5 text-emerald-500" /> Acquisition, Valuation &amp; General Ledger Balances
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Purchase Cost</span>
                          <p className="font-mono font-bold text-foreground text-sm mt-0.5">QAR {Number(selectedAssetForDetail.purchase_cost || 0).toLocaleString()}</p>
                        </div>
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Opening Cost</span>
                          <p className="font-mono font-bold text-foreground text-sm mt-0.5">QAR {Number(selectedAssetForDetail.opening_cost ?? selectedAssetForDetail.purchase_cost ?? 0).toLocaleString()}</p>
                        </div>
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Addition during Year</span>
                          <p className="font-mono font-bold text-foreground text-sm mt-0.5">QAR {Number(selectedAssetForDetail.addition_during_year || 0).toLocaleString()}</p>
                        </div>
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Total Asset Value</span>
                          <p className="font-mono font-bold text-foreground text-sm mt-0.5">QAR {Number(selectedAssetForDetail.total_asset_value ?? selectedAssetForDetail.purchase_cost ?? 0).toLocaleString()}</p>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Disposal Value</span>
                          <p className="font-mono font-bold text-amber-600 text-sm mt-0.5">QAR {Number(selectedAssetForDetail.disposal_value || 0).toLocaleString()}</p>
                        </div>
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Life of Asset</span>
                          <p className="font-semibold text-foreground text-sm mt-0.5">
                            {selectedAssetForDetail.life_of_asset ? `${(selectedAssetForDetail.life_of_asset / 12).toFixed(1)} Years (${selectedAssetForDetail.life_of_asset} Mos)` : "5.0 Years (60 Mos)"}
                          </p>
                        </div>
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Depreciation Method</span>
                          <p className="font-medium text-foreground text-sm mt-0.5">{METHOD_LABEL[depreciationMethodOf(selectedAssetForDetail.depreciation_method)]}</p>
                        </div>
                        <div className="p-3 rounded bg-card border">
                          <span className="text-[10px] text-muted-foreground font-semibold">Depreciation Rate</span>
                          <p className="font-mono font-bold text-foreground text-sm mt-0.5">{depreciationAsOf(selectedAssetForDetail, getTodayIST()).ratePct}%</p>
                        </div>
                      </div>

                      <AssetDepreciationDetails key={selectedAssetForDetail.id} asset={selectedAssetForDetail} />

                      <div className="p-3.5 rounded-lg border bg-card space-y-2.5">
                        <h5 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Balances recorded on the asset (posted)</h5>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <div className="p-2.5 rounded bg-muted/40 border">
                            <span className="text-[10px] text-muted-foreground">Opening Acc. Depreciation</span>
                            <p className="font-mono font-bold text-destructive text-xs mt-0.5">QAR {Number(selectedAssetForDetail.opening_accumulated_depreciation || 0).toLocaleString()}</p>
                          </div>
                          <div className="p-2.5 rounded bg-muted/40 border">
                            <span className="text-[10px] text-muted-foreground">Current Year Depreciation</span>
                            <p className="font-mono font-bold text-destructive text-xs mt-0.5">QAR {Number(selectedAssetForDetail.current_year_depreciation || 0).toLocaleString()}</p>
                          </div>
                          <div className="p-2.5 rounded bg-muted/40 border">
                            <span className="text-[10px] text-muted-foreground">Closing Acc. Depreciation</span>
                            <p className="font-mono font-bold text-destructive text-xs mt-0.5">QAR {Number(selectedAssetForDetail.closing_accumulated_depreciation || 0).toLocaleString()}</p>
                          </div>
                          <div className="p-2.5 rounded bg-emerald-500/10 border border-emerald-500/30">
                            <span className="text-[10px] text-emerald-700 dark:text-emerald-300 font-bold">Net Book Value (Current)</span>
                            <p className="font-mono font-bold text-emerald-600 text-sm mt-0.5">QAR {Number(selectedAssetForDetail.net_book_value ?? selectedAssetForDetail.purchase_cost ?? 0).toLocaleString()}</p>
                          </div>
                        </div>
                      </div>

                      {assetDetailHistory?.revaluations && assetDetailHistory.revaluations.length > 0 && (
                        <div className="mt-3">
                          <h5 className="text-[11px] font-bold text-foreground mb-1.5">Revaluation History</h5>
                          {assetDetailHistory.revaluations.map(r => (
                            <div key={r.id} className="p-2 rounded bg-card border flex justify-between text-xs font-mono">
                              <span>{formatDDMMMYYYY(r.date)}: QAR {r.prev_value.toLocaleString()} → QAR {r.new_value.toLocaleString()}</span>
                              <span className="text-muted-foreground">({r.reason})</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </TabsContent>

                  {/* ── TAB 3: CUSTODY, ALLOCATION & TRANSFERS ── */}
                  <TabsContent value="history" className="space-y-3 pt-3">
                    <div className="rounded-lg border p-4 bg-muted/20 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-indigo-500" /> Current Deployment &amp; Custody
                        </h4>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 text-xs gap-1 border-primary/30 text-primary hover:bg-primary/10"
                          onClick={() => openAllocationModalForAsset(selectedAssetForDetail, "ALLOCATE")}
                        >
                          <ArrowRightLeft className="h-3 w-3" /> Transfer / Reallocate
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-card p-3 rounded-lg border text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Assigned Property</span>
                          <p className="font-semibold text-foreground mt-0.5">{selectedAssetForDetail.assigned_property_code || selectedAssetForDetail.properties?.title || "Central Stock (Unallocated)"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Assigned Unit Code</span>
                          <p className="font-mono text-foreground mt-0.5">{selectedAssetForDetail.assigned_unit_code || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Assigned Employee ID</span>
                          <p className="font-mono text-foreground mt-0.5">{selectedAssetForDetail.assigned_employee_id || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Assigned Employee Name</span>
                          <p className="font-semibold text-foreground mt-0.5">{selectedAssetForDetail.assigned_employee_name || "—"}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Assignment Date</span>
                          <p className="font-mono text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.assignment_date)}</p>
                        </div>
                      </div>

                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mt-4 mb-2 flex items-center gap-1.5">
                        <ArrowRightLeft className="h-3.5 w-3.5 text-primary" /> Movement History Trail
                      </h4>
                      {assetDetailHistory?.allocations.length === 0 ? (
                        <div className="text-center py-6 text-muted-foreground bg-card rounded border">
                          <ArrowRightLeft className="mx-auto h-5 w-5 mb-1 opacity-40" />
                          <p className="text-xs">No transfer movements recorded yet.</p>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          {assetDetailHistory?.allocations.map(al => (
                            <div key={al.id} className="flex items-start gap-3 p-2.5 rounded border bg-card text-xs">
                              <div className="p-1.5 rounded bg-primary/10 text-primary font-mono text-[10px] font-bold shrink-0">
                                {al.action_type}
                              </div>
                              <div className="flex-1 space-y-0.5">
                                <div className="flex justify-between items-center">
                                  <span className="font-semibold text-foreground">
                                    {al.action_type === "ALLOCATION" ? `Allocated to ${al.to_property}` :
                                     al.action_type === "DEALLOCATION" ? `Deallocated back to inventory` :
                                     `Transferred: ${al.from_property} → ${al.to_property}`}
                                  </span>
                                  <span className="text-[11px] font-mono text-muted-foreground">{formatDDMMMYYYY(al.date)}</span>
                                </div>
                                <p className="text-muted-foreground text-[11px]">
                                  {al.to_unit && `Unit: ${al.to_unit} • `}
                                  {al.to_employee && `Recipient: ${al.to_employee} • `}
                                  Condition: {al.condition || "Good"}
                                </p>
                                {al.remarks && <p className="text-xs italic text-muted-foreground mt-1">"{al.remarks}"</p>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </TabsContent>

                  {/* ── TAB 4: WARRANTY & AMC ── */}
                  <TabsContent value="warranty" className="space-y-3 pt-3">
                    <div className="rounded-lg border p-4 bg-muted/20 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                          <ShieldCheck className="h-3.5 w-3.5 text-indigo-500" /> Active Warranty Policy &amp; Terms
                        </h4>
                        <Button 
                          size="sm" 
                          variant="outline" 
                          className="h-7 text-xs gap-1 border-indigo-500/30 text-indigo-600 hover:bg-indigo-500/10"
                          onClick={() => openWarrantyModal(selectedAssetForDetail, assetDetailHistory?.warranty || undefined)}
                        >
                          <ShieldCheck className="h-3 w-3" /> Update Warranty
                        </Button>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-card p-3 rounded-lg border text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Warranty Expiry Date</span>
                          <p className="font-mono font-bold text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.warranty_expiry_date || assetDetailHistory?.warranty?.expiry_date)}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Warranty Status</span>
                          <Badge variant="outline" className="text-[10px] mt-1 bg-emerald-500/10 text-emerald-600 border-emerald-500/30 font-mono">
                            {selectedAssetForDetail.warranty_status || assetDetailHistory?.warranty?.status || "ACTIVE"}
                          </Badge>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Policy Provider</span>
                          <p className="font-semibold text-foreground mt-0.5">{assetDetailHistory?.warranty?.provider_name || selectedAssetForDetail.supplier || "Manufacturer"}</p>
                        </div>
                      </div>

                      {assetDetailHistory?.warranty?.coverage_scope && (
                        <div className="p-3 rounded bg-card border text-xs">
                          <span className="text-[10px] text-muted-foreground font-bold uppercase">Coverage Scope &amp; Terms:</span>
                          <p className="text-foreground mt-1">{assetDetailHistory.warranty.coverage_scope}</p>
                        </div>
                      )}
                    </div>
                  </TabsContent>

                  {/* ── TAB 5: MAINTENANCE WORK ORDERS ── */}
                  <TabsContent value="maintenance" className="space-y-3 pt-3">
                    <div className="rounded-lg border p-4 bg-muted/20">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground mb-3 flex items-center gap-1.5">
                        <Wrench className="h-3.5 w-3.5 text-amber-500" /> Maintenance &amp; Repair Work Orders
                      </h4>
                      {assetDetailHistory?.maintenances.length === 0 ? (
                        <div className="text-center py-8 text-muted-foreground">
                          <Wrench className="mx-auto h-6 w-6 mb-1 opacity-40" />
                          <p className="text-xs">No maintenance work orders logged for this asset.</p>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {assetDetailHistory?.maintenances.map(m => (
                            <div key={m.id} className="p-3 rounded border bg-card flex items-center justify-between gap-3 text-xs">
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="font-mono font-bold text-foreground">{m.id}</span>
                                  <Badge variant="outline" className="text-[10px]">{m.maintenance_type}</Badge>
                                  <Badge variant="outline" className="text-[10px] font-mono text-amber-600 bg-amber-500/10 border-amber-500/30">
                                    {m.status}
                                  </Badge>
                                </div>
                                <p className="text-[11px] text-muted-foreground mt-1">
                                  Vendor: {m.service_vendor} {m.technician_name && `• Tech: ${m.technician_name}`} • Scheduled: {formatDDMMMYYYY(m.scheduled_date)}
                                </p>
                              </div>
                              <div className="text-right font-mono font-bold">
                                QAR {(m.actual_cost || m.estimated_cost || 0).toLocaleString()}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </TabsContent>

                  {/* ── TAB 6: SERVICE DATES, LIFECYCLE & REMARKS (ALL REMAINING FIELDS) ── */}
                  <TabsContent value="lifecycle" className="space-y-4 pt-3 text-xs">
                    <div className="rounded-lg border p-4 bg-muted/20 space-y-3">
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-blue-500" /> Service Dates &amp; Complete Lifecycle Timeline
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 bg-card p-3 rounded-lg border text-xs">
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Purchase Date</span>
                          <p className="font-mono text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.purchase_date)}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Last Service Date</span>
                          <p className="font-mono text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.last_service_date)}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Next Service Date</span>
                          <p className="font-mono text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.next_service_date)}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Return Date</span>
                          <p className="font-mono text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.return_date)}</p>
                        </div>
                        <div>
                          <span className="text-[10px] text-muted-foreground font-semibold">Disposal Date</span>
                          <p className="font-mono text-foreground mt-0.5">{formatDDMMMYYYY(selectedAssetForDetail.disposal_date)}</p>
                        </div>
                      </div>

                      {/* Remarks & Notes */}
                      <div className="p-3.5 rounded-lg border bg-card space-y-1.5">
                        <span className="text-[10px] text-muted-foreground font-bold uppercase tracking-wider">Remarks &amp; Lifecycle Notes:</span>
                        <p className="text-foreground text-xs leading-relaxed">
                          {selectedAssetForDetail.remarks || "No additional remarks recorded for this asset."}
                        </p>
                      </div>
                    </div>
                  </TabsContent>
                </Tabs>
              </div>

              <DialogFooter className="p-3 border-t bg-muted/20 shrink-0">
                <Button size="sm" variant="outline" onClick={() => { setSelectedAssetForDetail(null); setDetailTab("overview"); }}>Close</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: 4-STEP CANONICAL ASSET CREATION (ADD ASSET) ────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showNew} onOpenChange={setShowNew}>
        <DialogContent className="max-w-3xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
          <DialogHeader className="p-5 pb-3 border-b bg-gradient-to-r from-muted/60 via-background to-muted/40 shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <DialogTitle className="text-lg font-bold flex items-center gap-2">
                  <Package className="h-5 w-5 text-primary" /> Register New Fixed Asset
                </DialogTitle>
                <DialogDescription className="text-xs mt-0.5">
                  Complete asset details, finance general ledger setup, warranty terms, and document attachments.
                </DialogDescription>
              </div>
              <Badge variant="outline" className="text-xs font-mono bg-primary/10 text-primary border-primary/20">
                Step {stepperStep} of 4
              </Badge>
            </div>

            {/* Stepper Navigation */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-3">
              {[
                { step: 1, label: "Asset & Finance GL", icon: DollarSign },
                { step: 2, label: "Warranty & SLA", icon: ShieldCheck },
                { step: 3, label: "Documents & Invoices", icon: Paperclip },
                { step: 4, label: "Specifications & Review", icon: Layers },
              ].map((s) => {
                const Icon = s.icon;
                const isActive = stepperStep === s.step;
                const isDone = stepperStep > s.step;
                return (
                  <button
                    key={s.step}
                    type="button"
                    onClick={() => setStepperStep(s.step as any)}
                    className={`flex items-center gap-2 p-2 rounded-lg text-left text-xs transition-all border ${
                      isActive
                        ? "bg-primary text-white border-primary shadow-sm font-semibold"
                        : isDone
                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                        : "bg-muted/40 text-muted-foreground border-transparent hover:bg-muted"
                    }`}
                  >
                    <div className={`h-5 w-5 rounded-full flex items-center justify-center text-[10px] shrink-0 font-bold ${
                      isActive ? "bg-white text-primary" : isDone ? "bg-emerald-600 text-white" : "bg-muted text-muted-foreground"
                    }`}>
                      {isDone ? <Check className="h-3 w-3" /> : s.step}
                    </div>
                    <span className="truncate text-[11px]">{s.label}</span>
                  </button>
                );
              })}
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
            {/* ── STEP 1: ASSET DETAILS & FINANCE GENERAL LEDGER ── */}
            {stepperStep === 1 && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Asset / Item Name *</Label>
                    <Input
                      className="h-8 text-xs"
                      placeholder="e.g. Executive Wooden Conference Table"
                      value={form.item_name}
                      onChange={e => setForm(f => ({ ...f, item_name: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Category *</Label>
                    <SearchableSelect
                      options={Array.from(new Set([
                        ...assetCategoriesList.map(c => c.name),
                        "Furniture", "Appliances", "Electronics", "Plant & Machinery", "Vehicles", "Office Equipment", "Fixtures & Fittings", "Building Improvement", "Other"
                      ])).map(c => ({ label: c, value: c }))}
                      value={form.category}
                      onValueChange={v => setForm(f => ({ ...f, category: v, subcategory: "" }))}
                      placeholder="Select category..."
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">SubCategory</Label>
                    {(() => {
                      const matchedCat = assetCategoriesList.find(c => c.name.toLowerCase() === form.category.toLowerCase());
                      const filteredSubcategories = matchedCat
                        ? assetSubcategoriesList.filter(sc => sc.category_id === matchedCat.id)
                        : assetSubcategoriesList;

                      const subOptions = filteredSubcategories.length > 0
                        ? filteredSubcategories.map(sc => ({ label: sc.name, value: sc.name }))
                        : [
                            { label: "General / Standard", value: "General / Standard" },
                            { label: "Split AC", value: "Split AC" },
                            { label: "Office Table", value: "Office Table" },
                            { label: "Executive Chair", value: "Executive Chair" },
                            { label: "Refrigerator", value: "Refrigerator" },
                            { label: "Water Heater", value: "Water Heater" },
                          ];

                      return (
                        <SearchableSelect
                          options={subOptions}
                          value={form.subcategory}
                          onValueChange={v => setForm(f => ({ ...f, subcategory: v }))}
                          placeholder="Select subcategory..."
                        />
                      );
                    })()}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Brand</Label>
                    <SearchableSelect
                      options={Array.from(new Set([
                        ...brandsList,
                        "Apple", "Dell", "HP", "Lenovo", "Samsung", "LG Electronics", "Daikin", "Carrier",
                        "Mitsubishi Electric", "Gree", "Panasonic", "Sony", "Cisco", "Huawei", "Otis Elevator",
                        "KONE", "Schindler", "Schneider Electric", "Siemens", "Bosch", "Hikvision", "Dahua",
                        "Toyota", "Nissan", "Ford", "IKEA", "Steelcase", "Herman Miller", "Other"
                      ])).map(b => ({ label: b, value: b }))}
                      value={form.brand}
                      onValueChange={v => setForm(f => ({ ...f, brand: v }))}
                      placeholder="Select brand..."
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Model</Label>
                    <Input
                      className="h-8 text-xs"
                      placeholder="e.g. FTKM50 / Latitude 5420"
                      value={form.model}
                      onChange={e => setForm(f => ({ ...f, model: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Ownership Type</Label>
                    <SearchableSelect
                      options={Array.from(new Set([
                        ...ownershipTypesList.map(o => o.name),
                        "Company Owned", "Leased", "Rented", "Freehold", "Third-Party Custody", "Client Owned"
                      ])).map(ot => ({ label: ot, value: ot }))}
                      value={form.ownership_type}
                      onValueChange={v => setForm(f => ({ ...f, ownership_type: v }))}
                      placeholder="Select ownership type..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Asset ID / Barcode Code *</Label>
                    <Input
                      className="h-8 text-xs font-mono"
                      placeholder="e.g. AST-0820 (Auto if blank)"
                      value={form.asset_tag_id}
                      onChange={e => setForm(f => ({ ...f, asset_tag_id: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Serial / IMEI No.</Label>
                    <Input
                      className="h-8 text-xs font-mono"
                      placeholder="e.g. SN-98234-LG / IMEI-8612..."
                      value={form.serial_number}
                      onChange={e => setForm(f => ({ ...f, serial_number: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Supplier / Vendor</Label>
                    <SearchableSelect
                      options={vendors.map(v => ({ label: v.name, value: v.id }))}
                      value={form.vendor_id}
                      onValueChange={v => setForm(f => ({ ...f, vendor_id: v }))}
                      placeholder="Select supplier..."
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Acquisition / Purchase Cost (QAR) *</Label>
                    <Input
                      type="number"
                      min={0}
                      className="h-8 text-xs font-mono"
                      placeholder="0.00"
                      value={form.acquisition_amount}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, acquisition_amount: val }));
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Depreciation Method</Label>
                    <Select
                      value={form.depreciation_method}
                      onValueChange={v => {
                        setForm(f => ({
                          ...f,
                          depreciation_method: v,
                          depreciation_rate: v === "None" ? "0" : f.depreciation_rate === "0" ? "20" : f.depreciation_rate,
                        }));
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Straight Line Method (SLM)">Straight Line (SLM)</SelectItem>
                        <SelectItem value="Written Down Value (WDV)">Written Down Value (WDV)</SelectItem>
                        <SelectItem value="None">None / No Depreciation</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Depreciation Rate (%)</Label>
                    <Input
                      type="number"
                      min={0}
                      className={`h-8 text-xs font-mono ${form.depreciation_method === "None" ? "bg-muted text-muted-foreground opacity-60 cursor-not-allowed" : ""}`}
                      placeholder="e.g. 20"
                      disabled={form.depreciation_method === "None"}
                      value={form.depreciation_method === "None" ? "0" : form.depreciation_rate}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === "" || Number(val) >= 0) setForm(f => ({
                          ...f,
                          depreciation_rate: val,
                          // Under SLM the rate and the life are the same choice
                          useful_life_years: depreciationMethodOf(f.depreciation_method) === "SLM" && Number(val) > 0 ? String(+(100 / Number(val)).toFixed(2)) : f.useful_life_years,
                        }));
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Useful Life (Years)</Label>
                    <Input
                      type="number"
                      min={0}
                      className={`h-8 text-xs font-mono ${form.depreciation_method === "None" ? "bg-muted text-muted-foreground opacity-60 cursor-not-allowed" : ""}`}
                      disabled={form.depreciation_method === "None"}
                      value={form.useful_life_years}
                      onChange={e => {
                        const val = e.target.value;
                        if (val === "" || Number(val) >= 0) setForm(f => ({
                          ...f,
                          useful_life_years: val,
                          depreciation_rate: depreciationMethodOf(f.depreciation_method) === "SLM" && Number(val) > 0 ? String(+(100 / Number(val)).toFixed(2)) : f.depreciation_rate,
                        }));
                      }}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Salvage Value (QAR)</Label>
                    <Input type="number" min={0} placeholder="0.00" className="h-8 text-xs font-mono" disabled={form.depreciation_method === "None"} value={form.salvage_value} onChange={e => setForm(f => ({ ...f, salvage_value: e.target.value }))} />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Commission / Purchase Date</Label>
                    <Input
                      type="date"
                      className="h-8 text-xs"
                      value={form.commission_date}
                      onChange={e => setForm(f => ({ ...f, commission_date: e.target.value }))}
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Put To Use Date</Label>
                    <Input
                      type="date"
                      className="h-8 text-xs"
                      value={form.put_to_use_date}
                      onChange={e => setForm(f => ({ ...f, put_to_use_date: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Finance GL Account Mapping Box */}
                <div className="p-3.5 rounded-lg border bg-muted/20 space-y-2">
                  <div className="flex items-center justify-between">
                    <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                      <DollarSign className="h-3.5 w-3.5 text-emerald-600" /> General Ledger Accounting Postings (Automated)
                    </Label>
                    <Badge variant="outline" className="text-[10px] font-mono text-emerald-600 border-emerald-500/30">
                      Balance: QAR {Number(form.acquisition_amount || 0).toLocaleString()}
                    </Badge>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between p-2 rounded bg-card border text-xs">
                      <span className="font-mono text-muted-foreground">Dr: Fixed Assets Cost - {form.category || "Other Fixed Assets"}</span>
                      <span className="font-mono font-bold text-emerald-600">QAR {Number(form.acquisition_amount || 0).toLocaleString()}</span>
                    </div>
                    <div className="flex items-center justify-between p-2 rounded bg-card border text-xs">
                      <span className="font-mono text-muted-foreground">Cr: {vendors.find(v => v.id === form.vendor_id)?.name || "Trade Payables (no vendor selected)"}</span>
                      <span className="font-mono font-bold text-emerald-600">QAR {Number(form.acquisition_amount || 0).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ── STEP 2: WARRANTY & SLA ── */}
            {stepperStep === 2 && (
              <div className="space-y-4">
                <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/20">
                  <div>
                    <p className="font-bold text-foreground text-xs">Register Warranty &amp; Maintenance Terms</p>
                    <p className="text-[11px] text-muted-foreground">Enable to track manufacturer warranty, SLA coverage, and renewal dates.</p>
                  </div>
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-gray-300 text-primary focus:ring-primary cursor-pointer"
                    checked={form.has_warranty}
                    onChange={e => setForm(f => ({ ...f, has_warranty: e.target.checked }))}
                  />
                </div>

                {form.has_warranty && (
                  <div className="space-y-3 p-3.5 rounded-lg border bg-card">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Warranty Policy Type *</Label>
                        <Select
                          value={form.warranty_type}
                          onValueChange={v => setForm(f => ({ ...f, warranty_type: v as any }))}
                        >
                          <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="Standard Manufacturer">Standard Manufacturer Warranty</SelectItem>
                            <SelectItem value="Extended Warranty">Extended Warranty</SelectItem>
                            <SelectItem value="Annual Maintenance Contract (AMC)">Annual Maintenance Contract (AMC)</SelectItem>
                            <SelectItem value="Comprehensive SLA">Comprehensive SLA</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Warranty / Service Provider *</Label>
                        <SearchableSelect
                          options={Array.from(new Set([
                            ...vendors.map(vnd => vnd.name),
                            "Al-Futtaim Technologies",
                            "LG Electronics Gulf",
                            "Daikin Air Conditioning",
                            "Otis Elevator Company",
                            "Schneider Electric QA"
                          ])).map(name => ({ label: name, value: name }))}
                          value={form.warranty_provider}
                          onValueChange={v => {
                            const selectedVendor = vendors.find(vnd => vnd.name === v || vnd.id === v);
                            setForm(f => ({
                              ...f,
                              warranty_provider: selectedVendor ? selectedVendor.name : v,
                              warranty_support_email: selectedVendor?.email || f.warranty_support_email,
                              warranty_support_phone: selectedVendor?.phone || f.warranty_support_phone,
                            }));
                          }}
                          placeholder="Select warranty / service vendor..."
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Policy / Contract No.</Label>
                        <Input
                          className="h-8 text-xs font-mono"
                          placeholder="e.g. POL-QA-2026-9021"
                          value={form.warranty_policy_no}
                          onChange={e => setForm(f => ({ ...f, warranty_policy_no: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Warranty Start Date</Label>
                        <Input
                          type="date"
                          className="h-8 text-xs"
                          value={form.warranty_start_date}
                          onChange={e => setForm(f => ({ ...f, warranty_start_date: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Duration (Months)</Label>
                        <Input
                          type="number"
                          className="h-8 text-xs font-mono"
                          value={form.warranty_duration_months}
                          onChange={e => setForm(f => ({ ...f, warranty_duration_months: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Support Contact Email</Label>
                        <Input
                          type="email"
                          className="h-8 text-xs"
                          placeholder="service@provider.qa"
                          value={form.warranty_support_email}
                          onChange={e => setForm(f => ({ ...f, warranty_support_email: e.target.value }))}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs font-semibold">Support Helpline Phone</Label>
                        <Input
                          className="h-8 text-xs"
                          placeholder="+974 4400 0000"
                          value={form.warranty_support_phone}
                          onChange={e => setForm(f => ({ ...f, warranty_support_phone: e.target.value }))}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Coverage Terms &amp; Inclusions</Label>
                      <Textarea
                        className="text-xs"
                        rows={2}
                        value={form.warranty_coverage}
                        onChange={e => setForm(f => ({ ...f, warranty_coverage: e.target.value }))}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── STEP 3: DOCUMENT UPLOADS ── */}
            {stepperStep === 3 && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg border bg-muted/20 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="font-bold text-foreground text-xs flex items-center gap-1.5">
                        <Paperclip className="h-4 w-4 text-primary" /> Attach Invoices, Warranty Cards &amp; Manuals
                      </h4>
                      <p className="text-[11px] text-muted-foreground mt-0.5">Upload supporting documentation for compliance and warranty claims.</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Input
                      className="h-8 text-xs col-span-1"
                      placeholder="Doc Name (e.g. Invoice / Warranty Card)"
                      value={form.doc_input_name}
                      onChange={e => setForm(f => ({ ...f, doc_input_name: e.target.value }))}
                    />
                    <Input
                      type="file"
                      className="h-8 text-xs col-span-1 bg-background"
                      onChange={e => {
                        const f = e.target.files?.[0];
                        if (f) {
                          setForm(prev => ({
                            ...prev,
                            doc_input_file: f.name,
                            doc_input_name: prev.doc_input_name || f.name.replace(/\.[^/.]+$/, "")
                          }));
                        }
                      }}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={!form.doc_input_file}
                      className={`h-8 text-xs gap-1 border-primary/30 ${!form.doc_input_file ? 'opacity-50 cursor-not-allowed' : 'text-primary hover:bg-primary/10'}`}
                      onClick={() => {
                        if (!form.doc_input_file) {
                          return toast.error("Please select a file to attach.");
                        }
                        if (!form.doc_input_name.trim()) return toast.error("Please enter a document title.");
                        const docName = form.doc_input_name.trim();
                        const fileName = form.doc_input_file;
                        setForm(prev => ({
                          ...prev,
                          documents: [
                            ...prev.documents,
                            { id: `doc-${Date.now()}`, name: docName, file_name: fileName, upload_date: getTodayIST() }
                          ],
                          doc_input_name: "",
                          doc_input_file: ""
                        }));
                        toast.success(`Document "${docName}" attached.`);
                      }}
                    >
                      <Upload className="h-3 w-3" /> Attach File
                    </Button>
                  </div>

                  {form.documents.length > 0 ? (
                    <div className="space-y-1.5 pt-2">
                      {form.documents.map((doc, idx) => (
                        <div key={doc.id} className="flex items-center justify-between p-2 rounded bg-card border text-xs">
                          <div className="flex items-center gap-2">
                            <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
                            <span className="font-semibold text-foreground">{doc.name}</span>
                            <span className="text-[10px] font-mono text-muted-foreground">({doc.file_name})</span>
                          </div>
                          <Button
                            type="button"
                            size="icon"
                            variant="ghost"
                            className="h-5 w-5 text-destructive hover:bg-destructive/10"
                            onClick={() => setForm(prev => ({
                              ...prev,
                              documents: prev.documents.filter((_, i) => i !== idx)
                            }))}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-6 text-muted-foreground border border-dashed rounded-lg">
                      <Paperclip className="mx-auto h-5 w-5 mb-1 opacity-40" />
                      <p className="text-xs">No documents attached yet.</p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ── STEP 4: SPECIFICATIONS & REVIEW ── */}
            {stepperStep === 4 && (
              <div className="space-y-4">
                <div className="p-3.5 rounded-lg border bg-muted/20 space-y-3">
                  <h4 className="font-bold text-foreground text-xs flex items-center gap-1.5">
                    <Layers className="h-3.5 w-3.5 text-primary" /> Technical Specifications
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <Input
                      className="h-8 text-xs"
                      placeholder="Property (e.g. Dimensions)"
                      value={form.spec_type_input}
                      onChange={e => setForm(f => ({ ...f, spec_type_input: e.target.value }))}
                    />
                    <Input
                      className="h-8 text-xs"
                      placeholder="Value (e.g. 200cm x 100cm)"
                      value={form.spec_details_input}
                      onChange={e => setForm(f => ({ ...f, spec_details_input: e.target.value }))}
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-8 text-xs gap-1"
                      onClick={() => {
                        if (!form.spec_type_input.trim() || !form.spec_details_input.trim()) {
                          return toast.error("Enter specification key and value.");
                        }
                        setForm(f => ({
                          ...f,
                          specifications: [...f.specifications, { id: String(Date.now()), spec_type: f.spec_type_input.trim(), spec_details: f.spec_details_input.trim() }],
                          spec_type_input: "",
                          spec_details_input: "",
                        }));
                      }}
                    >
                      <Plus className="h-3 w-3" /> Add Spec
                    </Button>
                  </div>

                  {form.specifications.length > 0 && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      {form.specifications.map((s, idx) => (
                        <div key={s.id} className="flex items-center justify-between p-2 rounded bg-card border text-xs">
                          <div>
                            <span className="font-semibold text-foreground">{s.spec_type}:</span> {s.spec_details}
                          </div>
                          <button
                            type="button"
                            onClick={() => setForm(f => ({ ...f, specifications: f.specifications.filter((_, i) => i !== idx) }))}
                            className="text-destructive hover:opacity-75"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Section A: Deployment, Custody & Condition */}
                {(() => {
                  const selectedProp = properties.find(p => p.id === form.assigned_property_id);
                  const isCorporate = form.assigned_property_id === "corporate" || Boolean(
                    selectedProp && (
                      (selectedProp.property_type && selectedProp.property_type.toLowerCase().includes("corporate")) ||
                      (selectedProp.property_category && selectedProp.property_category.toLowerCase().includes("corporate")) ||
                      (selectedProp.title && selectedProp.title.toLowerCase().includes("corporate")) ||
                      (selectedProp.cost_center_name && selectedProp.cost_center_name.toLowerCase().includes("corporate"))
                    )
                  );

                  // Filter employees by selected department if department is set
                  const filteredEmployees = employeesList.filter(emp => {
                    if (!form.department) return true;
                    const deptName = emp.departments?.name || emp.department || "";
                    const deptId = emp.department_id || "";
                    return deptName.toLowerCase() === form.department.toLowerCase() ||
                           departmentsList.some(d => d.name.toLowerCase() === form.department.toLowerCase() && (d.id === deptId || d.name === deptName));
                  });

                  return (
                    <div className="p-3.5 rounded-lg border bg-muted/20 space-y-3">
                      <h4 className="font-bold text-foreground text-xs flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-indigo-500" /> Custody, Location &amp; Physical Condition
                      </h4>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <Label className="text-xs font-semibold">Assigned Property</Label>
                          <SearchableSelect
                            options={[
                              { label: "— Unassigned (Central Storage) —", value: "none" },
                              { label: "🏢 Corporate Office (HQ & Staff)", value: "corporate" },
                              ...properties.map(p => ({
                                label: `${p.title} (${p.property_code || "No Code"})${p.property_type?.toLowerCase().includes("corporate") || p.title.toLowerCase().includes("corporate") ? " [Corporate]" : ""}`,
                                value: p.id,
                              }))
                            ]}
                            value={form.assigned_property_id || "none"}
                            onValueChange={v => {
                              if (v === "corporate") {
                                setForm(f => ({
                                  ...f,
                                  assigned_property_id: "corporate",
                                  assigned_property_code: "Corporate Office",
                                  assigned_unit_id: "",
                                  assigned_unit_code: "",
                                }));
                                return;
                              }
                              const p = properties.find(prop => prop.id === v);
                              const willBeCorp = Boolean(
                                p && (
                                  (p.property_type && p.property_type.toLowerCase().includes("corporate")) ||
                                  (p.property_category && p.property_category.toLowerCase().includes("corporate")) ||
                                  (p.title && p.title.toLowerCase().includes("corporate")) ||
                                  (p.cost_center_name && p.cost_center_name.toLowerCase().includes("corporate"))
                                )
                              );
                              setForm(f => ({
                                ...f,
                                assigned_property_id: v === "none" ? "" : v,
                                assigned_property_code: p?.title || "",
                                // If not corporate, clear employee & department assignment
                                ...(willBeCorp ? { assigned_unit_id: "", assigned_unit_code: "" } : { department: "", assigned_employee_name: "", assigned_employee_id: "" })
                              }));
                            }}
                            placeholder="Select property..."
                          />
                        </div>

                        {!isCorporate && (
                          <div className="space-y-1">
                            <Label className="text-xs font-semibold">Assigned Unit Code</Label>
                            <SearchableSelect
                              options={[
                                { label: "— None / Common Area —", value: "none" },
                                ...units
                                  .filter(u => !form.assigned_property_id || form.assigned_property_id === "none" || u.property_id === form.assigned_property_id)
                                  .map(u => ({
                                    label: `Unit ${u.unit_code || u.unit_name || u.unit_ref || u.id}`,
                                    value: u.id,
                                  }))
                              ]}
                              value={form.assigned_unit_id || "none"}
                              onValueChange={v => {
                                const u = units.find(unit => unit.id === v);
                                setForm(f => ({ ...f, assigned_unit_id: v === "none" ? "" : v, assigned_unit_code: u?.unit_code || u?.unit_ref || "" }));
                              }}
                              placeholder="Select unit..."
                            />
                          </div>
                        )}

                        <div className="space-y-1">
                          <Label className="text-xs font-semibold">Assignment Date</Label>
                          <Input
                            type="date"
                            className="h-8 text-xs"
                            value={form.assignment_date}
                            onChange={e => setForm(f => ({ ...f, assignment_date: e.target.value }))}
                          />
                        </div>
                      </div>

                      {/* Corporate-only fields: Department, Assigned Employee Name, Assigned Employee ID */}
                      {isCorporate && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-border/60">
                          <div className="space-y-1">
                            <Label className="text-xs font-semibold">Department</Label>
                            <SearchableSelect
                              options={Array.from(new Set([
                                ...departmentsList.map(d => d.name),
                                "Administration", "Operations", "Finance", "HR", "Facility Management", "IT & Security", "Executive Office"
                              ])).map(dept => ({ label: dept, value: dept }))}
                              value={form.department}
                              onValueChange={v => setForm(f => ({ ...f, department: v, assigned_employee_name: "", assigned_employee_id: "" }))}
                              placeholder="Select department..."
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs font-semibold">Assigned Employee Name</Label>
                            <SearchableSelect
                              options={[
                                { label: "— Unassigned —", value: "" },
                                ...filteredEmployees.map(emp => ({
                                  label: `${emp.first_name || ""} ${emp.last_name || ""} (${emp.employee_id_code || emp.id || "No Code"})${emp.departments?.name ? ` — ${emp.departments.name}` : ""}`.trim(),
                                  value: `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
                                }))
                              ]}
                              value={form.assigned_employee_name}
                              onValueChange={v => {
                                const matchedEmp = filteredEmployees.find(emp => `${emp.first_name || ""} ${emp.last_name || ""}`.trim() === v) ||
                                                   employeesList.find(emp => `${emp.first_name || ""} ${emp.last_name || ""}`.trim() === v);
                                setForm(f => ({
                                  ...f,
                                  assigned_employee_name: v,
                                  assigned_employee_id: matchedEmp?.employee_id_code || (v ? f.assigned_employee_id : ""),
                                  // Auto-fill department if not already selected
                                  department: (!f.department && matchedEmp?.departments?.name) ? matchedEmp.departments.name : f.department,
                                }));
                              }}
                              placeholder={form.department ? `Search in ${form.department}...` : "Search employee in HRMS..."}
                            />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs font-semibold">Assigned Employee ID</Label>
                            <Input
                              className="h-8 text-xs font-mono bg-muted text-muted-foreground cursor-not-allowed"
                              placeholder="Auto-populated from employee"
                              value={form.assigned_employee_id}
                              readOnly
                              disabled
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-3 pt-1 border-t border-border/60">
                        <div className="space-y-1">
                          <Label className="text-xs font-semibold">Asset Condition</Label>
                          <SearchableSelect
                            options={Array.from(new Set([...conditionsList.map(c => c.name), "New", "Good / Operational", "Minor Wear", "Needs Maintenance", "Fair", "Damaged"])).map(c => ({ label: c, value: c }))}
                            value={form.asset_condition}
                            onValueChange={v => setForm(f => ({ ...f, asset_condition: v }))}
                            placeholder="Select condition..."
                          />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs font-semibold">Asset Status</Label>
                          <SearchableSelect
                            options={Array.from(new Set([...statusesList.map(s => s.name), "Available", "Assigned", "Under Maintenance", "In Repair", "Decommissioned", "Disposed"])).map(st => ({ label: st, value: st }))}
                            value={form.asset_status}
                            onValueChange={v => setForm(f => ({ ...f, asset_status: v }))}
                            placeholder="Select status..."
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {/* Section B: Financial & Depreciation Balances */}
                <div className="p-3.5 rounded-lg border bg-muted/20 space-y-3">
                  <h4 className="font-bold text-foreground text-xs flex items-center gap-1.5">
                    <DollarSign className="h-3.5 w-3.5 text-emerald-500" /> Depreciation &amp; Asset Valuation Balances (QAR)
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Opening Cost (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder={form.acquisition_amount || "0.00"}
                        value={form.opening_cost}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, opening_cost: val }));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Addition during Year (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder="0.00"
                        value={form.addition_during_year}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, addition_during_year: val }));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Total Asset Value (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder={form.acquisition_amount || "0.00"}
                        value={form.total_asset_value}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, total_asset_value: val }));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Disposal Value (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder="0.00"
                        value={form.disposal_value}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, disposal_value: val }));
                        }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Opening Acc. Depr. (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder="0.00"
                        value={form.opening_accumulated_depreciation}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, opening_accumulated_depreciation: val }));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Current Year Depr. (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder="0.00"
                        value={form.current_year_depreciation}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, current_year_depreciation: val }));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Closing Acc. Depr. (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder="0.00"
                        value={form.closing_accumulated_depreciation}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, closing_accumulated_depreciation: val }));
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Net Book Value (QAR)</Label>
                      <Input
                        type="number"
                        min={0}
                        className="h-8 text-xs font-mono"
                        placeholder={form.acquisition_amount || "0.00"}
                        value={form.net_book_value}
                        onChange={e => {
                          const val = e.target.value;
                          if (val === "" || Number(val) >= 0) setForm(f => ({ ...f, net_book_value: val }));
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Section C: Lifecycle Dates & Remarks */}
                <div className="p-3.5 rounded-lg border bg-muted/20 space-y-3">
                  <h4 className="font-bold text-foreground text-xs flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-amber-500" /> Service Dates, Lifecycle &amp; Remarks
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Last Service Date</Label>
                      <Input
                        type="date"
                        className="h-8 text-xs"
                        value={form.last_service_date}
                        onChange={e => setForm(f => ({ ...f, last_service_date: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Next Service Date</Label>
                      <Input
                        type="date"
                        className="h-8 text-xs"
                        value={form.next_service_date}
                        onChange={e => setForm(f => ({ ...f, next_service_date: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Return Date</Label>
                      <Input
                        type="date"
                        className="h-8 text-xs"
                        value={form.return_date}
                        onChange={e => setForm(f => ({ ...f, return_date: e.target.value }))}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs font-semibold">Disposal Date</Label>
                      <Input
                        type="date"
                        className="h-8 text-xs"
                        value={form.disposal_date}
                        onChange={e => setForm(f => ({ ...f, disposal_date: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-xs font-semibold">Remarks &amp; Lifecycle Notes</Label>
                    <Textarea
                      rows={2}
                      className="text-xs"
                      placeholder="Enter asset remarks, procurement notes, warranty caveats..."
                      value={form.remarks}
                      onChange={e => setForm(f => ({ ...f, remarks: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Summary Review Card */}
                <div className="p-3.5 rounded-lg border bg-card space-y-2.5">
                  <h4 className="font-bold text-foreground text-xs uppercase tracking-wider text-muted-foreground">
                    Registration Summary
                  </h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div className="p-2 rounded bg-muted/40">
                      <span className="text-[10px] text-muted-foreground">Asset Name</span>
                      <p className="font-semibold truncate">{form.item_name || "—"}</p>
                    </div>
                    <div className="p-2 rounded bg-muted/40">
                      <span className="text-[10px] text-muted-foreground">Brand / Model</span>
                      <p className="font-semibold truncate">{form.brand ? `${form.brand} ${form.model}` : "—"}</p>
                    </div>
                    <div className="p-2 rounded bg-muted/40">
                      <span className="text-[10px] text-muted-foreground">Category</span>
                      <p className="font-semibold">{form.category}</p>
                    </div>
                    <div className="p-2 rounded bg-muted/40">
                      <span className="text-[10px] text-muted-foreground">Acquisition Cost</span>
                      <p className="font-mono font-bold text-emerald-600">QAR {Number(form.acquisition_amount || 0).toLocaleString()}</p>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          <DialogFooter className="p-4 border-t bg-muted/20 shrink-0 flex items-center justify-between">
            <Button
              variant="outline"
              size="sm"
              disabled={stepperStep === 1}
              onClick={() => setStepperStep(s => Math.max(1, s - 1) as any)}
            >
              Previous
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setShowNew(false)}>
                Cancel
              </Button>
              {stepperStep < 4 ? (
                <Button
                  size="sm"
                  className="bg-primary text-white"
                  onClick={() => {
                    if (stepperStep === 1 && !form.item_name.trim()) {
                      return toast.error("Please enter Asset Name.");
                    }
                    setStepperStep(s => Math.min(4, s + 1) as any);
                  }}
                >
                  Next Step
                </Button>
              ) : (
                <Button
                  size="sm"
                  disabled={saving}
                  onClick={() => void runSave(handleCreateAsset)}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white min-w-[120px]"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null} Complete &amp; Capitalize
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: NEW MAINTENANCE WORK ORDER ──────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showNewMaintenance} onOpenChange={setShowNewMaintenance}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-amber-500" /> New Maintenance Work Order
            </DialogTitle>
            <DialogDescription className="text-xs">
              Log preventive maintenance, service ticket, or repair for unallocated available stock items.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Select Available Asset *</Label>
              <Select value={maintForm.asset_id} onValueChange={v => setMaintForm(f => ({ ...f, asset_id: v }))}>
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Select available unallocated asset..." />
                </SelectTrigger>
                <SelectContent>
                  {availableUnallocatedAssets.length === 0 ? (
                    <div className="p-3 text-center text-xs text-muted-foreground">No available unallocated assets found.</div>
                  ) : (
                    availableUnallocatedAssets.map(a => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.asset_name} ({a.asset_code || "No Code"}) — Available in Stock
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Maintenance Type *</Label>
                <Select
                  value={maintForm.maintenance_type}
                  onValueChange={v => setMaintForm(f => ({ ...f, maintenance_type: v as any }))}
                >
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["Preventive Maintenance", "Corrective Repair", "Calibration / Testing", "Inspection / Audit", "Major Overhaul"].map(t => (
                      <SelectItem key={t} value={t}>{t}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Priority *</Label>
                <Select
                  value={maintForm.priority}
                  onValueChange={v => setMaintForm(f => ({ ...f, priority: v as any }))}
                >
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {["Low", "Medium", "High", "Critical"].map(p => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Service Vendor / Contractor</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. In-House Facility Team / Al-Mana MEP"
                  value={maintForm.service_vendor}
                  onChange={e => setMaintForm(f => ({ ...f, service_vendor: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Technician Name</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. Tariq Mahmoud"
                  value={maintForm.technician_name}
                  onChange={e => setMaintForm(f => ({ ...f, technician_name: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Scheduled Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={maintForm.scheduled_date}
                  onChange={e => setMaintForm(f => ({ ...f, scheduled_date: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Estimated Cost (QAR)</Label>
                <Input
                  type="number"
                  className="h-8 text-xs font-mono"
                  value={maintForm.estimated_cost}
                  onChange={e => setMaintForm(f => ({ ...f, estimated_cost: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Work Order Description</Label>
              <Textarea
                className="text-xs"
                rows={2}
                placeholder="Scope of service, fault reported, parts to inspect..."
                value={maintForm.description}
                onChange={e => setMaintForm(f => ({ ...f, description: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowNewMaintenance(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={handleCreateMaintenance} className="bg-amber-600 hover:bg-amber-700 text-white min-w-[120px]">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null} Create Work Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: COMPLETE MAINTENANCE WORK ORDER ─────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={!!completeMaintModal} onOpenChange={open => !open && setCompleteMaintModal(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" /> Complete Work Order {completeMaintModal?.id}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Record completion details and restore {completeMaintModal?.asset_name} to Available inventory.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Actual Incurred Cost (QAR) *</Label>
                <Input
                  type="number"
                  className="h-8 text-xs font-mono"
                  placeholder={String(completeMaintModal?.estimated_cost || 0)}
                  value={completeMaintForm.actual_cost}
                  onChange={e => setCompleteMaintForm(f => ({ ...f, actual_cost: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Completion Date</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={completeMaintForm.completed_date}
                  onChange={e => setCompleteMaintForm(f => ({ ...f, completed_date: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Vendor Invoice / Reference No.</Label>
              <Input
                className="h-8 text-xs font-mono"
                placeholder="e.g. INV-SVC-9921"
                value={completeMaintForm.invoice_ref}
                onChange={e => setCompleteMaintForm(f => ({ ...f, invoice_ref: e.target.value }))}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Completion Notes / Work Carried Out</Label>
              <Textarea
                className="text-xs"
                rows={2}
                placeholder="Summary of repair actions, filters replaced, oil changed..."
                value={completeMaintForm.completion_notes}
                onChange={e => setCompleteMaintForm(f => ({ ...f, completion_notes: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setCompleteMaintModal(null)}>Cancel</Button>
            <Button size="sm" onClick={handleCompleteMaintenance} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              Complete &amp; Restore Asset
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: NEW ASSET REVALUATION ───────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showRevaluation} onOpenChange={setShowRevaluation}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-purple-500" /> Record Asset Revaluation
            </DialogTitle>
            <DialogDescription className="text-xs">
              Adjust carrying fair market value for unallocated assets. Surplus or impairment is posted to GL.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Select Available Asset *</Label>
              <Select
                value={revalForm.asset_id}
                onValueChange={v => {
                  const a = assets.find(x => x.id === v);
                  setRevalForm(f => ({
                    ...f,
                    asset_id: v,
                    prev_value: a ? String(a.purchase_cost || 0) : "",
                  }));
                }}
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Choose unallocated asset..." />
                </SelectTrigger>
                <SelectContent>
                  {availableUnallocatedAssets.length === 0 ? (
                    <div className="p-3 text-center text-xs text-muted-foreground">No available unallocated assets.</div>
                  ) : (
                    availableUnallocatedAssets.map(a => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.asset_name} ({a.asset_code || "No Code"}) — Book Val: QAR {Number(a.purchase_cost || 0).toLocaleString()}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Previous Book Value (QAR)</Label>
                <Input
                  className="h-8 text-xs font-mono bg-muted"
                  disabled
                  value={revalForm.prev_value}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">New Fair Value (QAR) *</Label>
                <Input
                  type="number"
                  className="h-8 text-xs font-mono font-bold text-purple-600"
                  placeholder="0.00"
                  value={revalForm.new_value}
                  onChange={e => setRevalForm(f => ({ ...f, new_value: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Revaluation Date *</Label>
              <Input
                type="date"
                className="h-8 text-xs"
                value={revalForm.date}
                onChange={e => setRevalForm(f => ({ ...f, date: e.target.value }))}
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Reason for Adjustment</Label>
              <Input
                className="h-8 text-xs"
                placeholder="e.g. Annual market valuation, expert appraisal, tech obsolescence"
                value={revalForm.reason}
                onChange={e => setRevalForm(f => ({ ...f, reason: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowRevaluation(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={() => void runSave(handleCreateRevaluation)} className="bg-purple-600 hover:bg-purple-700 text-white min-w-[120px]">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null} Post Revaluation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: RECORD ASSET SALE ───────────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showSell} onOpenChange={setShowSell}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <DollarSign className="h-4 w-4 text-emerald-500" /> Record Asset Sale &amp; Disposal
            </DialogTitle>
            <DialogDescription className="text-xs">
              Dispose of unallocated assets with automated Receipt Voucher generation and GL derecognition.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Select Available Asset *</Label>
              <Select
                value={sellForm.asset_id}
                onValueChange={v => {
                  const a = assets.find(x => x.id === v);
                  setSellForm(f => ({
                    ...f,
                    asset_id: v,
                    book_value: a ? String(a.purchase_cost || 0) : "",
                  }));
                }}
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Choose unallocated asset..." />
                </SelectTrigger>
                <SelectContent>
                  {availableUnallocatedAssets.length === 0 ? (
                    <div className="p-3 text-center text-xs text-muted-foreground">No available unallocated assets.</div>
                  ) : (
                    availableUnallocatedAssets.map(a => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.asset_name} ({a.asset_code || "No Code"}) — Book Val: QAR {Number(a.purchase_cost || 0).toLocaleString()}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Book Value (QAR)</Label>
                <Input
                  className="h-8 text-xs font-mono bg-muted"
                  disabled
                  value={sellForm.book_value}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Agreed Sale Price (QAR) *</Label>
                <Input
                  type="number"
                  className="h-8 text-xs font-mono font-bold text-emerald-600"
                  placeholder="0.00"
                  value={sellForm.sale_value}
                  onChange={e => setSellForm(f => ({ ...f, sale_value: e.target.value }))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Buyer Name / Entity *</Label>
                <Input
                  className="h-8 text-xs"
                  placeholder="e.g. Al-Diyar Trading LLC"
                  value={sellForm.buyer}
                  onChange={e => setSellForm(f => ({ ...f, buyer: e.target.value }))}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Disposal Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={sellForm.date}
                  onChange={e => setSellForm(f => ({ ...f, date: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Remarks / Sales Invoice Ref</Label>
              <Input
                className="h-8 text-xs"
                placeholder="e.g. Salvage disposal invoice #SINV-8021"
                value={sellForm.remarks}
                onChange={e => setSellForm(f => ({ ...f, remarks: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowSell(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={() => void runSave(handleCreateSell)} className="bg-emerald-600 hover:bg-emerald-700 text-white min-w-[120px]">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null} Record Sale &amp; Post GL
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: RECORD ASSET WRITE-OFF ──────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showWriteoff} onOpenChange={setShowWriteoff}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-red-500" /> New Asset Write-Off &amp; Scrapping
            </DialogTitle>
            <DialogDescription className="text-xs">
              Decommission damaged or unserviceable assets. Derecognizes asset and posts write-off loss to GL.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Select Available Asset *</Label>
              <Select
                value={writeoffForm.asset_id}
                onValueChange={v => {
                  const a = assets.find(x => x.id === v);
                  setWriteoffForm(f => ({
                    ...f,
                    asset_id: v,
                    book_value: a ? String(a.purchase_cost || 0) : "",
                  }));
                }}
              >
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Choose unallocated asset..." />
                </SelectTrigger>
                <SelectContent>
                  {availableUnallocatedAssets.length === 0 ? (
                    <div className="p-3 text-center text-xs text-muted-foreground">No available unallocated assets.</div>
                  ) : (
                    availableUnallocatedAssets.map(a => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.asset_name} ({a.asset_code || "No Code"}) — Book Val: QAR {Number(a.purchase_cost || 0).toLocaleString()}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Carrying Value (QAR)</Label>
                <Input
                  className="h-8 text-xs font-mono bg-muted"
                  disabled
                  value={writeoffForm.book_value}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Write-off Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={writeoffForm.date}
                  onChange={e => setWriteoffForm(f => ({ ...f, date: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Write-off Reason *</Label>
              <Select
                value={writeoffForm.writeoff_reason}
                onValueChange={v => setWriteoffForm(f => ({ ...f, writeoff_reason: v }))}
              >
                <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Select reason..." /></SelectTrigger>
                <SelectContent>
                  {["Severe Water Damage", "Irreparable Hardware Failure", "Technical Obsolescence", "Lost / Stolen", "Scrapped after Lifespan Expiry", "Health & Safety Hazard"].map(r => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Approved By (Authority)</Label>
              <Input
                className="h-8 text-xs"
                placeholder="e.g. Asset Committee / GM"
                value={writeoffForm.approved_by}
                onChange={e => setWriteoffForm(f => ({ ...f, approved_by: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowWriteoff(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={() => void runSave(handleCreateWriteoff)} className="bg-red-600 hover:bg-red-700 text-white min-w-[120px]">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null} Approve &amp; Write Off
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: BULK ASSET IMPORT ─────────────────────────────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={bulkAssetOpen} onOpenChange={setBulkAssetOpen}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto bg-card p-6">
          <ExcelImportEmbedded
            module="asset"
            title="Fixed Assets: Excel Bulk Import & Management"
            description="Production-grade Excel CREATE, UPDATE, and DELETE engine for HVAC, equipment, machinery, and fixtures."
            onCompleted={() => {
              load();
            }}
          />
        </DialogContent>
      </Dialog>
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      {/* ── MODAL: POST ASSET DEPRECIATION TO GENERAL LEDGER ─────────────────── */}
      {/* ══════════════════════════════════════════════════════════════════════════ */}
      <Dialog open={showDepreciationModal} onOpenChange={setShowDepreciationModal}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5 text-amber-500" />
              {selectedAssetForDepr ? `Post Depreciation: ${selectedAssetForDepr.asset_name}` : "Portfolio Periodic Depreciation Run"}
            </DialogTitle>
            <DialogDescription>
              {selectedAssetForDepr
                ? "The charge is everything due up to the posting date and not yet posted. It debits Depreciation (51106) and credits Fixed Assets (11000)."
                : "Posts one voucher per asset for everything due up to the posting date, using each asset's own method."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-3">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">GL Posting Date *</Label>
              <Input
                type="date"
                className="h-8 text-xs"
                value={depreciationForm.posting_date}
                onChange={e => changeDepreciationForm({ posting_date: e.target.value })}
              />
            </div>

            {selectedAssetForDepr ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Depreciation Method</Label>
                  <Select value={depreciationForm.method} onValueChange={(v: any) => changeDepreciationForm({ method: v })}>
                    <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="SLM">{METHOD_LABEL.SLM}</SelectItem>
                      <SelectItem value="WDV">{METHOD_LABEL.WDV}</SelectItem>
                    </SelectContent>
                  </Select>
                  {depreciationForm.method !== depreciationMethodOf(selectedAssetForDepr.depreciation_method) && (
                    <p className="text-[10px] text-amber-700 dark:text-amber-400">Posting saves this method on the asset.</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label className="text-xs font-semibold">Depreciation Charge (QAR) *</Label>
                  <Input
                    type="number"
                    min={0}
                    className="h-8 text-xs font-mono font-bold text-amber-600"
                    placeholder="0.00"
                    value={depreciationForm.charge_amount}
                    onChange={e => setDepreciationForm(f => ({ ...f, charge_amount: e.target.value }))}
                  />
                </div>
              </div>
            ) : showDepreciationModal && depreciationForm.posting_date ? (() => {
              const due = depreciationDue(depreciationForm.posting_date);
              return (
                <div className="rounded-lg border text-xs">
                  <div className="max-h-48 overflow-y-auto divide-y">
                    {due.map(d => (
                      <div key={d.asset.id} className="flex justify-between gap-3 p-2">
                        <span className="truncate">{d.asset.asset_name} <span className="text-muted-foreground">({d.method})</span></span>
                        <span className="font-mono">{d.due.toLocaleString()}</span>
                      </div>
                    ))}
                    {due.length === 0 && <p className="p-3 text-muted-foreground">No asset has depreciation due on this date.</p>}
                  </div>
                  <div className="flex justify-between border-t p-2 font-bold">
                    <span>{due.length} asset{due.length === 1 ? "" : "s"}</span>
                    <span className="font-mono">QAR {due.reduce((t, d) => t + d.due, 0).toLocaleString(undefined, { maximumFractionDigits: 2 })}</span>
                  </div>
                </div>
              );
            })() : null}

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Journal Narration / Audit Memo</Label>
              <Textarea
                className="text-xs h-18"
                placeholder="Narration for General Ledger journal entry..."
                value={depreciationForm.remarks}
                onChange={e => setDepreciationForm(f => ({ ...f, remarks: e.target.value }))}
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setShowDepreciationModal(false)}>Cancel</Button>
            <Button size="sm" disabled={saving} onClick={handlePostDepreciation} className="bg-amber-600 hover:bg-amber-700 text-white min-w-[130px]">
              {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" /> : null} Post GL Journal Entry
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AssetBarcodeDialog labels={barcodeLabels} onClose={() => setBarcodeLabels([])} />
    </div>
  );
}
