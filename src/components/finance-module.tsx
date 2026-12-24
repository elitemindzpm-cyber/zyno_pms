import { showDate } from "@/lib/date-utils";
import { kvStore } from "@/lib/kv-store";
import { getDocumentBranding } from "@/lib/document-branding";
import { COMMON_GL_ACCOUNTS, BANK_GL_ACCOUNTS, PARTY_VENDORS, PARTY_CUSTOMERS, EXPENSE_GL_OPTIONS, REVENUE_GL_OPTIONS, useGlAccountOptions } from "@/lib/finance/gl-account-options";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useSearch, useNavigate } from "@tanstack/react-router";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { EmployeeExpenseReportSubModule } from "@/components/finance/employee-expense-report";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Settings, Calendar, MapPin, Users, UserCheck, Layers, LayoutDashboard,
  Clock, BookOpen, FileText, PlusCircle, MinusCircle, ArrowDownLeft, ArrowUpRight, Receipt as ReceiptIcon,
  Building, Building2, CreditCard, FileCheck, FileSpreadsheet, PieChart, Landmark, Scale,
  DollarSign, Activity, FileCode, CheckCircle, Search, Plus, Trash2, Pencil,
  ChevronRight, ChevronDown, Loader2, Filter, Download, FilePlus, ArrowRight, CheckCircle2, XCircle,
  AlertTriangle, RefreshCw, Eye, Printer, ShieldCheck, TrendingUp, ArrowUpDown,
  Home as HomeIcon, User as UserIcon, FolderTree, Folder, FolderOpen, Network
} from "lucide-react";
import {
  db,
  fetchJournalEntries, fetchARLedgers, fetchGLAccounts,
  createJournalEntry, createAREntry, settleAREntry, createGLAccount, createCoaAccount, renameCoaAccount,
  fetchERPChartOfAccounts, fetchUnitCOAs, fetchCoaHierarchyTree, fetchPropertyCoaMappings, fetchCoaSLByGL,
  fetchPropertyOptions, savePropertyCoaMapping,
  type JournalEntry, type ARLedger, type GLAccount, type ERPChartOfAccount, type UnitCOA,
  type CoaType, type CoaGroup, type CoaClass, type CoaGL, type CoaSL, type PropertyCoaMapping, type UnitCoaMapping
} from "@/lib/db";
import {
  FinFinancialYearsApi, FinRegionsApi, FinVendorsApi, FinCustomersApi, FinCostCentersApi,
  FinBanksApi, FinBankAccountsApi, FinBankReconciliationsApi, FinContractsApi,
  type FinFinancialYear, type FinRegion, type FinVendor, type FinCustomer, type FinCostCenter,
  type FinBank, type FinBankAccount, type FinBankReconciliation, type FinContract
} from "@/lib/db-finance";
import { toast } from "sonner";
import { saveCompanyBankAccount } from "@/lib/finance/bankAccounts";
import {
  resolveBankTrialBalanceMatch,
  isManualJournalVoucher,
  isPaymentRegisterVoucher,
  isReceiptRegisterVoucher,
  type VoucherFilterCandidate,
  resolvePropertyUuid,
} from "@/lib/finance/finance-reconciliation";
import { request as apiRequest, runSave } from "@/lib/api-client";
import { ReceiptModal as VoucherReceiptModal, type TenantReceiptDetails as VoucherReceiptDetails } from "@/components/receipt-modal";
import { EntryVoucherDialog, EntryStateBadge, useEntryStates, setEntryState, printEntry } from "@/components/finance/entry-voucher-dialog";
import { ExcelImportEmbedded } from "@/components/excel-import-embedded";
import { useAppData } from "@/lib/app-data-context";
import { PdcManagement } from "./finance/pdc-management";
import { DepositsGuarantees } from "./finance/deposits-guarantees";
import { ReceivablesLegal } from "./finance/receivables";
import { PayrollSync } from "./finance/payroll-sync";
import { formatDDMMMYYYY, formatDateDDMMYYYY } from "@/lib/date-utils";
import { postVoucher } from "@/lib/finance/posting-engine";
import { checkPostingPeriodClosed } from "@/lib/finance/posting-periods-cache";
import { PostingPeriodSubModule } from "@/components/finance/posting-periods-submodule";
import { useFinanceStore, resolvePdcBankGl, resolveCanonicalPropertyName, type ReceivableInvoice } from "@/lib/finance/finance-store";
import { ApInvoicesApi, type ProcApInvoice, type PaymentReceipt } from "@/lib/proc-invoices-api";
import { PaymentReceiptDialog } from "@/components/payment-receipt-dialog";
import {
  generatePortfolioRevenueBatch,
  calculateLeaseRevenueSchedule,
  type ProrationMethod,
  type RevenuePeriodSchedule,
  type RevenueGenerationBatchSummary,
  type RevenueStatus,
  type RevenueReasonCode
} from "@/lib/finance/revenue-engine";
import { ProformaInvoiceDialog } from "@/components/proforma-invoice-dialog";
import { BulkInvoiceDialog } from "@/components/finance/bulk-invoice-dialog";
import { CustomerStatementSubModule } from "@/components/finance/customer-statement-submodule";
import { RevenueRecognitionModal } from "@/components/leasing/revenue-recognition-modal";
import { InvoiceViewDialog } from "@/components/finance/invoice-view-dialog";
import { PropertyWiseProfitAndLossSubModule, PropertyWiseDetailedPnlSubModule } from "@/components/finance/property-wise-pnl";
import { UnbilledUnitsReportSubModule } from "@/components/finance/unbilled-units-report";
import { ArApAgingReportSubModule } from "@/components/finance/ar-ap-aging-report";
import { VendorStatementSubModule } from "@/components/finance/vendor-statement-submodule";
import { EmployeeCashCollectionStatement } from "@/components/finance/employee-cash-collection-statement";
import { PdcMaturityForecastReportSubModule } from "@/components/finance/pdc-maturity-report";
import { LeaseExpiryVacancyReportSubModule } from "@/components/finance/lease-expiry-vacancy-report";
import { UtilityRechargeRecoverySubModule } from "@/components/finance/utility-recharge-report";
import { SecurityDepositReconciliationSubModule } from "@/components/finance/security-deposit-reconciliation-report";
import { AccrualSetupSubModule } from "@/components/finance/accrual-setup";
import { BusyOverlay } from "@/components/busy-overlay";

export function isDateInClosedPostingPeriod(dateStr?: string): { closed: boolean; periodName?: string } {
  return checkPostingPeriodClosed(dateStr);
}
export interface FinanceModuleProps {
  role: "admin" | "prop-mgr" | "finance" | "cashier";
  collectionContext?: {
    tenantName: string;
    property: string;
    unit: string;
  } | null;
}

const FINANCE_ROUTE_BY_ROLE = {
  admin: "/admin/finance",
  "prop-mgr": "/prop-mgr/finance",
  finance: "/finance/",
  cashier: "/cashier/",
} as const;

const FINANCE_NAV = [
  {
    group: "Setup",
    icon: Settings,
    color: "text-blue-500",
    bg: "bg-blue-500/10",
    activeBg: "bg-blue-500",
    items: [
      { key: "financial_year", label: "Financial Year", icon: Calendar },
      { key: "region", label: "Region", icon: MapPin },
      { key: "vendor_list", label: "Vendor List", icon: Users },
      { key: "customer_list", label: "Customer List", icon: UserCheck },
      { key: "cost_center", label: "Cost Center", icon: Layers },
      { key: "budget_head", label: "Budget Head & Type", icon: PieChart },
    ],
  },
  {
    group: "Finance",
    icon: DollarSign,
    color: "text-emerald-500",
    bg: "bg-emerald-500/10",
    activeBg: "bg-emerald-500",
    items: [
      { key: "finance_dashboard", label: "Finance Dashboard", icon: LayoutDashboard },
      { key: "posting_period", label: "Posting Period", icon: Clock },
      { key: "chart_of_accounts", label: "Chart Of Account", icon: BookOpen },
      { key: "journal_ledger", label: "Journal Ledger", icon: FileText },
      { key: "credit_debit_builder", label: "Credit Debit Builder", icon: PlusCircle },
    ],
  },
  {
    group: "Payment",
    icon: CreditCard,
    color: "text-purple-500",
    bg: "bg-purple-500/10",
    activeBg: "bg-purple-500",
    items: [
      { key: "grn_cost_mapping", label: "GRN Cost Mapping", icon: Layers },
      { key: "payable_invoice", label: "Payable Invoice", icon: ArrowUpRight },
      { key: "journal_voucher", label: "Journal Voucher", icon: FileText },
      { key: "payment_voucher", label: "Payment Voucher", icon: CreditCard },
      { key: "receivable_invoice", label: "Receivable Invoices & Bulk Billing", icon: ArrowDownLeft },
      { key: "receipt_voucher", label: "Receipt Voucher", icon: ReceiptIcon },
      { key: "debit_note", label: "Debit Note", icon: MinusCircle },
      { key: "credit_note", label: "Credit Note", icon: PlusCircle },
      { key: "accrual_setup", label: "Accrual Setup", icon: Calendar },
    ],
  },
  {
    group: "Receivables",
    icon: Activity,
    color: "text-orange-500",
    bg: "bg-orange-500/10",
    activeBg: "bg-orange-500",
    items: [
      { key: "pdc_management", label: "PDC Management", icon: FileCheck },
      { key: "deposits_guarantees", label: "Deposits & Guarantees", icon: Landmark },
      { key: "legal_receivables", label: "Legal Receivables", icon: Scale },
      { key: "payroll_sync", label: "Payroll Sync Engine", icon: Users },
    ],
  },
  {
    group: "Banking",
    icon: Landmark,
    color: "text-amber-500",
    bg: "bg-amber-500/10",
    activeBg: "bg-amber-500",
    items: [
      { key: "bank", label: "Bank", icon: Building },
      { key: "bank_account", label: "Bank Account", icon: CreditCard },
      { key: "bank_clearance", label: "Bank Clearance", icon: FileCheck },
      { key: "bank_reconciliation", label: "Bank Reconciliation", icon: Scale },
      { key: "bank_reconciliation_statement_list", label: "Reconciliation Statements", icon: FileSpreadsheet },
    ],
  },
  {
    group: "Finance Reports",
    icon: PieChart,
    color: "text-rose-500",
    bg: "bg-rose-500/10",
    activeBg: "bg-rose-500",
    items: [
      { key: "unbilled_units_report", label: "Unbilled Units Report", icon: AlertTriangle },
      { key: "ar_ap_aging", label: "AR & AP Aging Report", icon: Clock },
      { key: "customer_statement", label: "Customer Statement of Account", icon: FileText },
      { key: "vendor_statement", label: "Vendor Statement of Account", icon: Users },
      { key: "employee_cash_statement", label: "Employee Cash Collection Statement", icon: Users },
      { key: "pdc_maturity_report", label: "PDC Maturity & Bounce Forecast", icon: FileCheck },
      // Hidden for the management presentation (vacancy loss needs per-unit base rent; utility recharge and deposit/snagging figures were misleading). Re-add the three entries to show them again.
      { key: "property_pnl", label: "Property wise Profit and Loss", icon: Building2 },
      { key: "property_pnl_detailed", label: "Property Wise P&L (Detailed)", icon: Building2 },
      { key: "vehicle_expense_report", label: "Vehicle-Wise Expense Report", icon: Layers },
      { key: "employee_expense_report", label: "Employee-Wise Expense Report", icon: Users },
      { key: "revenue_generation", label: "Revenue Generation", icon: TrendingUp },
      { key: "trial_balance_simple", label: "Trial Balance (Simple)", icon: Scale },
      { key: "trial_balance", label: "Trial Balance", icon: Scale },
      { key: "profit_and_loss", label: "Profit & Loss", icon: Activity },
      { key: "balance_sheet", label: "Balance Sheet", icon: Landmark },
      { key: "general_ledger", label: "General Ledger", icon: BookOpen },
      { key: "cash_flow_statement", label: "Cash Flow Statement", icon: DollarSign },
      { key: "cash_book", label: "Cash Book", icon: BookOpen },
      { key: "petty_cash_book", label: "Petty Cash Book", icon: BookOpen },
      { key: "cash_on_hand", label: "Cash On Hand", icon: DollarSign },
    ],
  },
];

export function FinanceModule({ role, collectionContext }: FinanceModuleProps) {
  const navigate = useNavigate({ from: FINANCE_ROUTE_BY_ROLE[role] });
  const searchParams = useSearch({ strict: false }) as Record<string, any>;
  const activeKey = searchParams.tab || "finance_dashboard";

  const { isSyncing, refreshFinanceData } = useFinanceStore();

  const activeGroup = FINANCE_NAV.find(g => g.items.some(i => i.key === activeKey));
  const activeItem = activeGroup?.items.find(i => i.key === activeKey);

  return (
    <div className="flex flex-col h-[calc(100vh-80px)] overflow-hidden">
      <BusyOverlay syncing={isSyncing} />
      {/* ── Main Content Area ─────────────────────────────────── */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Breadcrumb / topbar */}
        <div className="flex flex-wrap items-center justify-between gap-y-2 px-4 sm:px-6 py-3 border-b border-border bg-card shrink-0">
          <div className="flex items-center gap-3">
            {activeGroup && (
              <div className={`p-1.5 rounded-md ${activeGroup.bg}`}>
                <activeGroup.icon className={`h-4 w-4 ${activeGroup.color}`} />
              </div>
            )}
            <div className="flex items-center gap-1.5 text-sm">
              <span className="text-muted-foreground font-medium">{activeGroup?.group || "Finance"}</span>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/50" />
              <span className="font-semibold text-foreground">{activeItem?.label || "Overview"}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={refreshFinanceData}
              disabled={isSyncing}
              className="gap-2 h-8 text-xs font-medium border-primary/20 hover:bg-primary/5 shadow-xs"
              title="Refresh all GL entries and financial reports without whole page reload"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : "text-muted-foreground"}`} />
              {isSyncing ? "Syncing DB..." : "Refresh Financial Data"}
            </Button>
          </div>
        </div>

        {/* Content */}
        {/* The scroll area lays its content out as a table, which let one wide report stretch the whole page. */}
        <ScrollArea className="flex-1 [&>[data-radix-scroll-area-viewport]>div]:!block">
          <div className="p-6">
            <FinanceSubModuleRouter subKey={activeKey} role={role} />
          </div>
        </ScrollArea>
      </div>
    </div>
  );
}

// ── Sub-Module Router ─────────────────────────────────────────────────────────

function FinanceSubModuleRouter({ subKey, role }: { subKey: string; role: FinanceModuleProps["role"] }) {
  switch (subKey) {
    // Setup
    case "financial_year": return <FinancialYearSubModule />;
    case "region": return <RegionSubModule />;
    case "vendor_list": return <VendorListSubModule />;
    case "customer_list": return <CustomerListSubModule />;
    case "cost_center": return <CostCenterSubModule />;
    case "budget_head": return <BudgetHeadSubModule />;

    // Finance
    case "finance_dashboard": return <FinanceDashboardSubModule />;
    case "posting_period": return <PostingPeriodSubModule />;
    case "chart_of_accounts": return <ChartOfAccountsSubModule />;
    case "journal_ledger": return <JournalLedgerSubModule />;
    case "credit_debit_builder": return <CreditDebitBuilderSubModule />;

    // Payment
    case "grn_cost_mapping": return <GrnCostMappingSubModule />;
    case "payable_invoice": return <PayableInvoiceSubModule />;
    case "journal_voucher": return <VoucherManagerSubModule type="Journal Voucher" />;
    case "payment_voucher": return <VoucherManagerSubModule type="Payment Voucher" />;
    case "receivable_invoice": return <ReceivableInvoiceSubModule role={role} />;
    case "receipt_voucher": return <VoucherManagerSubModule type="Receipt Voucher" />;
    case "accrual_setup": return <AccrualSetupSubModule role={role} />;

    // Receivables & Operations
    case "pdc_management": return <PdcManagement />;
    case "deposits_guarantees": return <DepositsGuarantees />;
    case "legal_receivables": return <ReceivablesLegal />;
    case "payroll_sync": return <PayrollSync />;

    // Bank Accounting
    case "bank": return <BankSubModule />;
    case "bank_account": return <BankAccountSubModule />;
    case "bank_clearance": return <BankClearanceSubModule />;
    case "bank_reconciliation": return <BankReconciliationSubModule />;
    case "bank_reconciliation_statement_list": return <BankReconciliationStatementListSubModule />;

    // Reports
    case "unbilled_units_report": return <UnbilledUnitsReportSubModule />;
    case "ar_ap_aging": return <ArApAgingReportSubModule />;
    case "customer_statement": return <CustomerStatementSubModule />;
    case "vendor_statement": return <VendorStatementSubModule />;
    case "employee_cash_statement": return <EmployeeCashCollectionStatement />;
    case "pdc_maturity_report": return <PdcMaturityForecastReportSubModule />;
    case "lease_expiry_report": return <LeaseExpiryVacancyReportSubModule />;
    case "utility_recharge_report": return <UtilityRechargeRecoverySubModule />;
    case "deposit_reconciliation_report": return <SecurityDepositReconciliationSubModule />;
    case "revenue_generation": return <RevenueGenerationSubModule />;
    case "trial_balance_simple": return <TrialBalanceSimpleSubModule />;
    case "trial_balance": return <TrialBalanceFullSubModule />;
    case "profit_and_loss": return <ProfitAndLossSubModule />;
    case "property_pnl": return <PropertyWiseProfitAndLossSubModule />;
    case "property_pnl_detailed": return <PropertyWiseDetailedPnlSubModule />;
    case "vehicle_expense_report": return <VehicleExpenseReportSubModule />;
    case "employee_expense_report": return <EmployeeExpenseReportSubModule />;
    case "balance_sheet": return <BalanceSheetSubModule />;
    case "general_ledger": return <GeneralLedgerReportSubModule />;
    case "cash_flow_statement": return <CashFlowSubModule />;
    case "cash_book": return <CashBookSubModule />;
    case "petty_cash_book": return <PettyCashBookSubModule />;
    case "cash_on_hand": return <CashOnHandSubModule />;

    // Credit / Debit Notes
    case "debit_note": return <DebitNoteSubModule />;
    case "credit_note": return <CreditNoteSubModule />;

    default: return <div className="text-center py-10 text-muted-foreground">Select a module</div>;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. SETUP CONFIGURATION SUB-MODULES
// ─────────────────────────────────────────────────────────────────────────────

function FinancialYearSubModule() {
  const [data, setData] = useState<FinFinancialYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: "FY 2026-2027", start_date: "2026-01-01", end_date: "2026-12-31", status: "Active" as const });

  useEffect(() => { load(); }, []);
  async function load() {
    setLoading(true);
    try {
      const res = await FinFinancialYearsApi.fetchAll();
      setData(res || []);
    } catch {
      setData([]);
    } finally { setLoading(false); }
  }
  async function handleAdd() {
    try {
      await FinFinancialYearsApi.create(form);
    } catch { }
    setData(prev => [{ id: String(Date.now()), ...form }, ...prev]);
    toast.success("Financial Year added");
    setOpen(false);
  }
  async function handleDelete(id: string) {
    if (!confirm("Delete this FY?")) return;
    try { await FinFinancialYearsApi.delete(id as any); } catch { }
    setData(prev => prev.filter(d => d.id !== id));
    toast.success("Financial year removed");
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Financial Years Register</h3>
          <p className="text-xs text-muted-foreground">Manage accounting periods and posting year control.</p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Add Financial Year</Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader><TableRow className="bg-muted/50 text-xs"><TableHead className="font-bold">Year Name</TableHead><TableHead className="font-bold">Start Date</TableHead><TableHead className="font-bold">End Date</TableHead><TableHead className="font-bold">Status</TableHead><TableHead className="w-16"></TableHead></TableRow></TableHeader>
          <TableBody>
            {data.map((row) => (
              <TableRow key={row.id} className="hover:bg-muted/30 text-xs">
                <TableCell className="font-semibold">{row.name}</TableCell>
                <TableCell>{showDate(row.start_date)}</TableCell>
                <TableCell>{showDate(row.end_date)}</TableCell>
                <TableCell><Badge variant={row.status === "Active" ? "default" : "secondary"}>{row.status}</Badge></TableCell>
                <TableCell><Button variant="ghost" size="icon" onClick={() => void runSave(() => handleDelete(String(row.id)))}><Trash2 className="h-4 w-4 text-destructive" /></Button></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Add Financial Year</DialogTitle>
            <p className="text-xs text-muted-foreground">Set the accounting period boundaries.</p>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div><Label>Year Name</Label><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Start Date</Label><Input type="date" value={form.start_date} onChange={e => setForm({ ...form, start_date: e.target.value })} /></div>
              <div><Label>End Date</Label><Input type="date" value={form.end_date} onChange={e => setForm({ ...form, end_date: e.target.value })} /></div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)}>Save Financial Year</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RegionSubModule() {
  const [data, setData] = useState<FinRegion[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Omit<FinRegion, "id">>({ code: "REG-DOH", name: "Doha Central & West Bay", country: "Qatar", currency: "QAR", status: "Active" });

  useEffect(() => { load(); }, []);
  async function load() {
    try {
      const res = await FinRegionsApi.fetchAll();
      setData(res || []);
    } catch {
      setData([]);
    }
  }
  async function handleAdd() {
    try { await FinRegionsApi.create(form); } catch { }
    setData(prev => [{ id: String(Date.now()), ...form }, ...prev]);
    toast.success("Region added");
    setOpen(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Geographical & Tax Regions</h3>
          <p className="text-xs text-muted-foreground">Regional segmentation for property portfolios and multi-branch tax filing.</p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Add Region</Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader><TableRow className="bg-muted/50 text-xs"><TableHead className="font-bold">Code</TableHead><TableHead className="font-bold">Region Name</TableHead><TableHead className="font-bold">Country</TableHead><TableHead className="font-bold">Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.map((row) => (
              <TableRow key={row.id} className="hover:bg-muted/30 text-xs">
                <TableCell className="font-mono font-bold text-primary">{row.code}</TableCell>
                <TableCell className="font-semibold">{row.name}</TableCell>
                <TableCell>{row.country}</TableCell>
                <TableCell><Badge variant="outline">{row.status}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add Geographical Region</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div><Label>Region Code</Label><Input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></div>
            <div><Label>Region Name</Label><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
            <div><Label>Country</Label><Input value={form.country} onChange={e => setForm({ ...form, country: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)}>Save Region</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function VendorListSubModule() {
  const [data, setData] = useState<FinVendor[]>([]);
  const [ledgerMap, setLedgerMap] = useState<Record<string, { ledger_code: string | null; ledger_balance: number }>>({});

  useEffect(() => { load(); }, []);
  async function load() {
    try {
      const [res, ledgersRes] = await Promise.all([
        FinVendorsApi.fetchAll(),
        apiRequest<{ data: Array<{ vendor_id: number; vendor_name: string; ledger_code: string | null; ledger_balance: number }> }>("/api/accounting/vendors/ledgers").catch(() => ({ data: [] })),
      ]);
      setData(res || []);
      const map: Record<string, { ledger_code: string | null; ledger_balance: number }> = {};
      (ledgersRes?.data || []).forEach((r) => {
        map[String(r.vendor_id)] = { ledger_code: r.ledger_code, ledger_balance: r.ledger_balance };
      });
      setLedgerMap(map);
    } catch {
      setData([]);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Vendor Master Register</h3>
          <p className="text-xs text-muted-foreground">Supplier and service provider accounts linked to AP sub-ledgers (21000101+).</p>
        </div>
        <div className="rounded-md border border-cyan-200 bg-cyan-50 dark:bg-cyan-950/20 dark:border-cyan-900 px-3 py-1.5 text-xs text-cyan-900 dark:text-cyan-300">
          Managed under <strong>Procurement → Vendors</strong>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader><TableRow className="bg-muted/50 text-xs"><TableHead className="font-bold">Code</TableHead><TableHead className="font-bold">Ledger Code</TableHead><TableHead className="font-bold">Vendor Name</TableHead><TableHead className="font-bold">Contact Person</TableHead><TableHead className="font-bold">Phone / Email</TableHead><TableHead className="font-bold">Payable Balance</TableHead><TableHead className="font-bold">Status</TableHead></TableRow></TableHeader>
          <TableBody>
            {data.map((row) => {
              const info = ledgerMap[String(row.id)];
              return (
                <TableRow key={row.id} className="hover:bg-muted/30 text-xs">
                  <TableCell className="font-mono text-xs font-bold text-primary">{row.code}</TableCell>
                  <TableCell className="font-mono text-xs font-semibold text-amber-700">{info?.ledger_code || "Pending"}</TableCell>
                  <TableCell className="font-semibold text-xs">{row.name}</TableCell>
                  <TableCell className="text-xs">{row.contact_person || "—"}</TableCell>
                  <TableCell className="text-xs">{[row.phone, row.email].filter(Boolean).join(" • ") || "—"}</TableCell>
                  <TableCell className="text-xs font-mono font-semibold">QAR {Number(info?.ledger_balance || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</TableCell>
                  <TableCell className="text-xs"><Badge variant={row.status === "Active" ? "default" : "secondary"}>{row.status || "Active"}</Badge></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function CustomerListSubModule() {
  const { customers: sharedCustomers, leases } = useAppData();
  const [dbCustomers, setDbCustomers] = useState<FinCustomer[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCustomerForSOA, setSelectedCustomerForSOA] = useState<{ id: string; name: string } | null>(null);
  const [customerForInvoice, setCustomerForInvoice] = useState<string | null>(null);

  useEffect(() => {
    async function load() { try { setDbCustomers(await FinCustomersApi.fetchAll()); } catch { } }
    load();
  }, []);

  const allCustomers = [
    ...dbCustomers.map(c => ({ id: String(c.id), code: c.code, name: c.name, type: c.type, phone: '—', email: '—', property: '—' })),
    ...(sharedCustomers || []).filter(t => !dbCustomers.some(c => c.name === t.name)).map((t, idx) => {
      const lease = leases?.find(l => l.customerId === t.id);
      return {
        id: `ctx-ten-${idx}`,
        rawId: t.id || t.customerId,
        code: `CUST-${String(t.customerId || t.id || idx).slice(-4).toUpperCase()}`,
        name: t.name,
        type: t.type === 'company' ? 'Corporate Tenant' : 'Individual Tenant',
        phone: t.mobile || '—',
        email: t.email || '—',
        property: lease ? `${lease.property} (${lease.unit})` : '—',
      };
    })
  ];

  const filteredCustomers = allCustomers.filter(c => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      c.name.toLowerCase().includes(term) ||
      c.code.toLowerCase().includes(term) ||
      c.phone.toLowerCase().includes(term) ||
      c.property.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-foreground">Customer &amp; Tenant Accounts</h3>
          <p className="text-xs text-muted-foreground">Customers linked with accounts receivable sub-ledgers and leasing contracts.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="text-xs font-mono">{filteredCustomers.length} Customers</Badge>
        </div>
      </div>

      {/* Search Input */}
      <div className="flex items-center gap-2 max-w-sm">
        <div className="relative w-full">
          <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
          <Input
            className="h-8 pl-8 text-xs bg-background"
            placeholder="Search customers by name, code, phone, property..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Code</TableHead>
              <TableHead className="font-bold">Customer Name</TableHead>
              <TableHead className="font-bold">Account Type</TableHead>
              <TableHead className="font-bold">Assigned Property</TableHead>
              <TableHead className="font-bold">Contact Phone</TableHead>
              <TableHead className="text-center font-bold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredCustomers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-6 text-xs text-muted-foreground">
                  No customers found matching search.
                </TableCell>
              </TableRow>
            ) : (
              filteredCustomers.map((row) => (
                <TableRow key={row.id} className="hover:bg-muted/30 text-xs">
                  <TableCell className="font-mono font-bold text-primary">{row.code}</TableCell>
                  <TableCell className="font-semibold">{row.name}</TableCell>
                  <TableCell><Badge variant="outline" className="text-[10px]">{row.type}</Badge></TableCell>
                  <TableCell className="text-muted-foreground">{row.property}</TableCell>
                  <TableCell className="text-xs font-mono">{row.phone}</TableCell>
                  <TableCell className="text-center">
                    <div className="flex items-center justify-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setSelectedCustomerForSOA({ id: (row as any).rawId || row.name, name: row.name })}
                        className="h-7 text-[11px] gap-1 px-2 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                      >
                        <FileText className="h-3 w-3 text-emerald-600" />
                        Statement
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setCustomerForInvoice((row as any).rawId || row.name)}
                        className="h-7 text-[11px] gap-1 px-2 border-blue-500/30 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                      >
                        <Plus className="h-3 w-3 text-blue-600" />
                        Bill
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Statement of Account Modal for Selected Customer */}
      {selectedCustomerForSOA && (
        <Dialog open={Boolean(selectedCustomerForSOA)} onOpenChange={() => setSelectedCustomerForSOA(null)}>
          <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto p-4 rounded-xl">
            <CustomerStatementSubModule
              initialCustomerId={selectedCustomerForSOA.id}
              isDialogMode={true}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Invoice Generator Modal for Selected Customer */}
      {customerForInvoice && (
        <BulkInvoiceDialog
          open={Boolean(customerForInvoice)}
          onOpenChange={() => setCustomerForInvoice(null)}
          defaultMode="customer"
          initialCustomerId={customerForInvoice}
        />
      )}
    </div>
  );
}

export interface CompanyVehicleCostCenter {
  sno: number;
  vehicleNo: string;
  code: string;
  vehicleName: string;
  model: string;
  brandName: string;
  name: string;
  type: "Vehicle";
  manager: string;
}

export const COMPANY_VEHICLE_COST_CENTERS: CompanyVehicleCostCenter[] = [];

function CostCenterSubModule() {
  const { units: sharedUnits } = useAppData();
  const [data, setData] = useState<FinCostCenter[]>([]);
  const [filterType, setFilterType] = useState<"ALL" | "Vehicle" | "Property">("ALL");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ code: "230064", name: "230064 - Pickup (2012 Nissan)", manager: "Fleet & Transport", property_id: "", unit_id: "", type: "Vehicle", vehicleName: "", model: "", brandName: "" });

  const sharedProperties = Array.from(new Set((sharedUnits || []).map(u => String((u as any).propertyName || (u as any).property || (u as any).buildingName || ""))))
    .filter(p => Boolean(p && p.trim())).map((p, i) => ({ id: String(i), title: String(p) }));

  useEffect(() => { load(); }, [sharedUnits]);
  async function load() {
    try {
      const dbData = await FinCostCentersApi.fetchAll();
      setData(dbData || []);
    } catch {
      setData([]);
    }
  }
  async function handleAdd() {
    try { await FinCostCentersApi.create(form); } catch { }
    setData(prev => [{ id: String(Date.now()), ...form }, ...prev]);
    toast.success("Cost center added");
    setOpen(false);
  }

  const filteredData = data.filter((row: any) => {
    if (filterType === "ALL") return true;
    const rowType = row.type || (row.manager === "Fleet & Transport" || COMPANY_VEHICLE_COST_CENTERS.some(v => v.code === String(row.code)) ? "Vehicle" : "Property");
    return rowType === filterType;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <div>
          <h3 className="text-sm font-semibold">Cost Center Matrix (Properties & Company Vehicles)</h3>
          <p className="text-xs text-muted-foreground">Allocate expenses directly to specific Company Vehicles (by Vehicle No) or Property Cost Centers.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-md border bg-muted/30 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilterType("ALL")}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${filterType === "ALL" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              All ({data.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType("Vehicle")}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${filterType === "Vehicle" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              Company Vehicles ({COMPANY_VEHICLE_COST_CENTERS.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterType("Property")}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors ${filterType === "Property" ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              Properties
            </button>
          </div>
          <Button size="sm" onClick={() => setOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Add Cost Center</Button>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Cost Center / Vehicle No</TableHead>
              <TableHead className="font-bold">Name / Vehicle Description</TableHead>
              <TableHead className="font-bold">Vehicle Name</TableHead>
              <TableHead className="font-bold">Model</TableHead>
              <TableHead className="font-bold">Brand Name</TableHead>
              <TableHead className="font-bold">Type</TableHead>
              <TableHead className="font-bold">Department / Manager</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredData.map((row: any) => {
              const veh = COMPANY_VEHICLE_COST_CENTERS.find(v => v.code === String(row.code));
              const isVehicle = row.type === "Vehicle" || Boolean(veh);
              return (
                <TableRow key={row.id} className="hover:bg-muted/30 text-xs">
                  <TableCell className="font-mono font-bold text-primary">{row.code}</TableCell>
                  <TableCell className="font-medium">{row.name}</TableCell>
                  <TableCell>{row.vehicleName || veh?.vehicleName || "—"}</TableCell>
                  <TableCell>{row.model || veh?.model || "—"}</TableCell>
                  <TableCell>{row.brandName || veh?.brandName || "—"}</TableCell>
                  <TableCell>
                    <Badge variant={isVehicle ? "default" : "outline"} className="text-[10px]">
                      {isVehicle ? "Company Vehicle" : (row.type || "Property")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs">{row.manager || (isVehicle ? "Fleet & Transport" : "Site Manager")}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add Cost Center</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label>Cost Center Type</Label>
              <Select value={form.type} onValueChange={v => setForm({ ...form, type: v })}>
                <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Vehicle">Company Vehicle (by Vehicle No)</SelectItem>
                  <SelectItem value="Property">Property / Building</SelectItem>
                  <SelectItem value="Department">Department</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div><Label>{form.type === "Vehicle" ? "Vehicle No (Cost Center Code)" : "Code"}</Label><Input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} /></div>
            <div><Label>Cost Center Name</Label><Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
            {form.type === "Vehicle" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div><Label>Vehicle Name</Label><Input placeholder="e.g. Pickup" value={form.vehicleName} onChange={e => setForm({ ...form, vehicleName: e.target.value })} /></div>
                <div><Label>Model</Label><Input placeholder="e.g. 2024" value={form.model} onChange={e => setForm({ ...form, model: e.target.value })} /></div>
                <div><Label>Brand Name</Label><Input placeholder="e.g. Nissan" value={form.brandName} onChange={e => setForm({ ...form, brandName: e.target.value })} /></div>
              </div>
            )}
            <div><Label>Manager / Department</Label><Input value={form.manager} onChange={e => setForm({ ...form, manager: e.target.value })} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)}>Save Cost Center</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 1.1 BUDGET HEAD & TYPE SUB-MODULE (Linked with Cost Centers & GL Accounts)
// ─────────────────────────────────────────────────────────────────────────────

interface BudgetHeadItem {
  id: string;
  code: string;
  name: string;
  budget_type: "CAPEX" | "OPEX";
  cost_center_code: string;
  cost_center_name: string;
  account_code: string;
  account_name: string;
  allocated_budget: number;
  financial_year: string;
  status: "Active" | "Inactive";
  date?: string;
  description?: string;
}

const DEFAULT_BUDGET_HEADS: BudgetHeadItem[] = [
  {
    id: "bh-1",
    code: "BH-MNT-PROP01",
    name: "Maintenance & Repairs",
    budget_type: "OPEX",
    cost_center_code: "CC-PROP-SALATA",
    cost_center_name: "Old Salata Residence 23",
    account_code: "51004001",
    account_name: "Repairs & Maintenance Expenses",
    allocated_budget: 150000,
    financial_year: "FY 2026-2027",
    status: "Active",
    description: "Scheduled and breakdown facility maintenance, HVAC spares, electrical and plumbing replacements"
  },
  {
    id: "bh-2",
    code: "BH-AST-PROP01",
    name: "Property Assets (Capital Additions)",
    budget_type: "CAPEX",
    cost_center_code: "CC-PROP-SALATA",
    cost_center_name: "Old Salata Residence 23",
    account_code: "13000",
    account_name: "Fixed Assets Portfolio",
    allocated_budget: 350000,
    financial_year: "FY 2026-2027",
    status: "Active",
    description: "Capital expenditure for central chillers, heavy water booster pumps, and plant assets"
  },
  {
    id: "bh-3",
    code: "BH-AST-UNIT01",
    name: "Unit Assets & Furnishings",
    budget_type: "CAPEX",
    cost_center_code: "CC-PROP-SALATA",
    cost_center_name: "Old Salata Residence 23",
    account_code: "13000",
    account_name: "Fixed Assets Portfolio",
    allocated_budget: 120000,
    financial_year: "FY 2026-2027",
    status: "Active",
    description: "Furnished apartment upgrades, split ACs, high-end white goods and furniture replacements"
  },
  {
    id: "bh-4",
    code: "BH-SAL-OPS01",
    name: "Staff Salaries & Site Payroll",
    budget_type: "OPEX",
    cost_center_code: "CC-DEPT-OPERATIONS",
    cost_center_name: "Property Operations & Facilities",
    account_code: "50100",
    account_name: "Staff Salaries & Payroll",
    allocated_budget: 280000,
    financial_year: "FY 2026-2027",
    status: "Active",
    description: "Site facility managers, on-site security guards, and cleaning crew payroll"
  },
  {
    id: "bh-5",
    code: "BH-CLN-PROP01",
    name: "Cleaning & Sanitation Services",
    budget_type: "OPEX",
    cost_center_code: "CC-PROP-SALATA",
    cost_center_name: "Old Salata Residence 23",
    account_code: "50300",
    account_name: "Cleaning & Sanitation Services",
    allocated_budget: 75000,
    financial_year: "FY 2026-2027",
    status: "Active",
    description: "Deep checkout cleaning, facade washing, and general pest control treatments"
  },
  {
    id: "bh-6",
    code: "BH-UTL-PROP01",
    name: "Electricity & Water (Kahramaa)",
    budget_type: "OPEX",
    cost_center_code: "CC-PROP-SALATA",
    cost_center_name: "Old Salata Residence 23",
    account_code: "50500",
    account_name: "Electricity & Water (Kahramaa)",
    allocated_budget: 180000,
    financial_year: "FY 2026-2027",
    status: "Active",
    description: "Common area utilities, district cooling (Qatar Cool), and main building Kahramaa accounts"
  }
];

function BudgetHeadSubModule() {
  const { allLedgerTransactions } = useFinanceStore();
  const { units: sharedUnits } = useAppData();

  const [budgetHeads, setBudgetHeads] = useState<BudgetHeadItem[]>([]);
  const [loadingBudgets, setLoadingBudgets] = useState(true);


  const [costCenters, setCostCenters] = useState<FinCostCenter[]>([]);
  const [selectedCostCenter, setSelectedCostCenter] = useState<string>("all");
  const [selectedType, setSelectedType] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<BudgetHeadItem | null>(null);

  const [form, setForm] = useState<{
    code: string;
    name: string;
    budget_type: "CAPEX" | "OPEX";
    cost_center_code: string;
    account_code: string;
    allocated_budget: string;
    financial_year: string;
    status: "Active" | "Inactive";
    description: string;
  }>({
    code: "",
    name: "",
    budget_type: "OPEX",
    cost_center_code: "CC-PROP-SALATA",
    account_code: "51004001",
    allocated_budget: "100000",
    financial_year: "FY 2026-2027",
    status: "Active",
    description: ""
  });

  // Load Budget Heads from /api/accounting/budget-heads
  useEffect(() => {
    let active = true;
    async function loadBudgets() {
      setLoadingBudgets(true);
      try {
        const res = await apiRequest<{ data: any[] }>("/api/accounting/budget-heads");
        if (!active) return;
        const mapped: BudgetHeadItem[] = (res?.data || []).map((r: any) => ({
          id: String(r.id),
          code: String(r.code),
          name: String(r.name),
          budget_type: r.budget_type === "CAPEX" ? "CAPEX" : "OPEX",
          cost_center_code: r.cost_center_code || "CC-PROP-SALATA",
          cost_center_name: r.cost_center_name || "Operations",
          account_code: r.account_code || "51004001",
          account_name: r.account_name || "Mapped Account",
          allocated_budget: Number(r.allocated_amount ?? r.annual_limit ?? 0),
          financial_year: r.fiscal_year ? `FY ${r.fiscal_year}` : "FY 2026-2027",
          status: r.is_active === false ? "Inactive" : "Active",
          description: r.description || "",
        }));
        setBudgetHeads(mapped);
      } catch {
        if (active) setBudgetHeads([]);
      } finally {
        if (active) setLoadingBudgets(false);
      }
    }
    loadBudgets();
    return () => { active = false; };
  }, []);

  // Load Cost Centers
  useEffect(() => {
    async function loadCC() {
      try {
        const dbData = await FinCostCentersApi.fetchAll();
        setCostCenters(dbData || []);
      } catch {
        setCostCenters([]);
      }
    }
    loadCC();
  }, []);

  // Standard COA dictionary for Mapping
  const COA_EXPENSE_ASSET_OPTIONS = [
    { code: "50100", name: "Staff Salaries & Payroll", type: "OPEX" },
    { code: "51004001", name: "Repairs & Maintenance Expenses", type: "OPEX" },
    { code: "50300", name: "Cleaning & Sanitation Services", type: "OPEX" },
    { code: "50500", name: "Electricity & Water (Kahramaa)", type: "OPEX" },
    { code: "50900", name: "Depreciation Expense", type: "OPEX" },
    { code: "13000", name: "Fixed Assets Portfolio", type: "CAPEX" },
    { code: "15000", name: "Capital Work-in-Progress (CWIP)", type: "CAPEX" },
  ];

  // Calculate actual live spending from General Ledger per Account / Cost Center
  const actualsMap = useMemo(() => {
    const map: Record<string, number> = {};
    (allLedgerTransactions || []).forEach(tx => {
      const code = tx.account_code || "";
      const net = (tx.debit || 0) - (tx.credit || 0);
      if (net > 0) {
        map[code] = (map[code] || 0) + net;
      }
    });
    return map;
  }, [allLedgerTransactions]);

  function handleOpenCreate() {
    setEditingItem(null);
    setForm({
      code: `BH-${Date.now().toString().slice(-4)}`,
      name: "",
      budget_type: "OPEX",
      cost_center_code: costCenters[0]?.code || "CC-PROP-SALATA",
      account_code: "51004001",
      allocated_budget: "100000",
      financial_year: "FY 2026-2027",
      status: "Active",
      description: ""
    });
    setDialogOpen(true);
  }

  function handleOpenEdit(item: BudgetHeadItem) {
    setEditingItem(item);
    setForm({
      code: item.code,
      name: item.name,
      budget_type: item.budget_type,
      cost_center_code: item.cost_center_code,
      account_code: item.account_code,
      allocated_budget: String(item.allocated_budget),
      financial_year: item.financial_year,
      status: item.status,
      description: item.description || ""
    });
    setDialogOpen(true);
  }

  async function handleSave() {
    if (!form.name.trim() || !form.code.trim()) {
      toast.error("Please provide both Budget Head Code and Name.");
      return;
    }

    const cc = costCenters.find(c => c.code === form.cost_center_code);
    const coa = COA_EXPENSE_ASSET_OPTIONS.find(a => a.code === form.account_code);
    const allocated = parseFloat(form.allocated_budget) || 0;
    const fyYear = parseInt(form.financial_year.replace(/\D/g, "").slice(0, 4), 10) || 2026;

    try {
      const saved = await apiRequest<{ data: any }>("/api/accounting/budget-heads", {
        method: "POST",
        body: JSON.stringify({
          code: form.code,
          name: form.name,
          budget_type: form.budget_type,
          allocated_amount: allocated,
          annual_limit: allocated,
          fiscal_year: fyYear,
          account_code: form.account_code,
        }),
      });
      const dbId = saved?.data?.id ? String(saved.data.id) : editingItem?.id || `bh-${Date.now()}`;
      const nextItem: BudgetHeadItem = {
        id: dbId,
        code: form.code,
        name: form.name,
        budget_type: form.budget_type,
        cost_center_code: form.cost_center_code,
        cost_center_name: cc?.name || form.cost_center_code,
        account_code: form.account_code,
        account_name: coa?.name || "Mapped Account",
        allocated_budget: allocated,
        financial_year: form.financial_year,
        status: form.status,
        description: form.description
      };
      if (editingItem) {
        setBudgetHeads(prev => prev.map(bh => bh.id === editingItem.id ? nextItem : bh));
        toast.success(`Budget Head ${form.code} updated successfully.`);
      } else {
        setBudgetHeads(prev => [nextItem, ...prev.filter(bh => bh.code !== form.code)]);
        toast.success(`New Budget Head ${form.code} created.`);
      }
      setDialogOpen(false);
    } catch (e: any) {
      toast.error(e.message || "Failed to save Budget Head.");
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Are you sure you want to remove this Budget Head?")) return;
    try {
      await apiRequest(`/api/accounting/budget-heads/${id}`, { method: "DELETE" });
      setBudgetHeads(prev => prev.filter(bh => bh.id !== id));
      toast.success("Budget Head removed.");
    } catch (e: any) {
      toast.error(e.message || "Failed to remove Budget Head.");
    }
  }

  // Filtered Budget Heads
  const filteredList = useMemo(() => {
    return budgetHeads.filter(bh => {
      if (selectedCostCenter !== "all" && bh.cost_center_code !== selectedCostCenter) return false;
      if (selectedType !== "all" && bh.budget_type !== selectedType) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (!(
          bh.code.toLowerCase().includes(q) ||
          bh.name.toLowerCase().includes(q) ||
          bh.cost_center_name.toLowerCase().includes(q) ||
          bh.account_name.toLowerCase().includes(q) ||
          bh.account_code.includes(q)
        )) return false;
      }
      return true;
    });
  }, [budgetHeads, selectedCostCenter, selectedType, search]);

  // Aggregate Metrics
  const totalAllocated = useMemo(() => budgetHeads.reduce((s, b) => s + (b.allocated_budget || 0), 0), [budgetHeads]);
  const totalCapex = useMemo(() => budgetHeads.filter(b => b.budget_type === "CAPEX").reduce((s, b) => s + (b.allocated_budget || 0), 0), [budgetHeads]);
  const totalOpex = useMemo(() => budgetHeads.filter(b => b.budget_type === "OPEX").reduce((s, b) => s + (b.allocated_budget || 0), 0), [budgetHeads]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            <PieChart className="h-4 w-4 text-primary" /> Budget Head &amp; Budget Type Matrix
          </h3>
          <p className="text-xs text-muted-foreground">
            Configure CAPEX &amp; OPEX budget heads mapped to Cost Centers and Chart of Accounts for automated procurement control &amp; live financial reporting.
          </p>
        </div>
        <Button size="sm" onClick={handleOpenCreate} className="gap-2 bg-primary hover:bg-primary/90">
          <Plus className="h-4 w-4" /> Create Budget Head
        </Button>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-3.5 bg-card/60 backdrop-blur-sm border shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-medium">Total Allocated Budget</span>
            <Badge variant="outline" className="text-[10px] font-mono bg-blue-500/10 text-blue-600 border-blue-200">
              {budgetHeads.length} Heads
            </Badge>
          </div>
          <p className="text-lg font-bold font-mono text-primary mt-1">QAR {totalAllocated.toLocaleString()}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Annual fiscal limit across all cost centers</p>
        </Card>

        <Card className="p-3.5 bg-card/60 backdrop-blur-sm border shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-medium">CAPEX (Capital Expenditure)</span>
            <Badge variant="outline" className="text-[10px] font-mono bg-purple-500/10 text-purple-600 border-purple-200">
              Assets &amp; Plant
            </Badge>
          </div>
          <p className="text-lg font-bold font-mono text-purple-600 mt-1">QAR {totalCapex.toLocaleString()}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Fixed assets, structural upgrades &amp; CWIP</p>
        </Card>

        <Card className="p-3.5 bg-card/60 backdrop-blur-sm border shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground font-medium">OPEX (Operational Expenditure)</span>
            <Badge variant="outline" className="text-[10px] font-mono bg-emerald-500/10 text-emerald-600 border-emerald-200">
              Operations &amp; Maintenance
            </Badge>
          </div>
          <p className="text-lg font-bold font-mono text-emerald-600 mt-1">QAR {totalOpex.toLocaleString()}</p>
          <p className="text-[10px] text-muted-foreground mt-0.5">Repairs, salaries, sanitation &amp; utilities</p>
        </Card>
      </div>

      {/* Filter Toolbar */}
      <div className="p-3 rounded-lg border bg-muted/20 flex flex-col md:flex-row items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 w-full md:w-auto flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="Search code, name, GL account..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="pl-8 h-8 text-xs bg-background"
            />
          </div>

          <Select value={selectedCostCenter} onValueChange={setSelectedCostCenter}>
            <SelectTrigger className="h-8 text-xs w-[180px] bg-background">
              <SelectValue placeholder="All Cost Centers" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Cost Centers</SelectItem>
              {costCenters.map(cc => (
                <SelectItem key={cc.code} value={cc.code}>{cc.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={selectedType} onValueChange={setSelectedType}>
            <SelectTrigger className="h-8 text-xs w-[130px] bg-background">
              <SelectValue placeholder="All Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Types</SelectItem>
              <SelectItem value="CAPEX">CAPEX Only</SelectItem>
              <SelectItem value="OPEX">OPEX Only</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          <Badge variant="outline" className="text-xs font-mono">{filteredList.length} Records</Badge>
          <Button
            size="sm"
            variant="ghost"
            className="h-8 text-xs"
            onClick={() => { setSearch(""); setSelectedCostCenter("all"); setSelectedType("all"); }}
          >
            Reset
          </Button>
        </div>
      </div>

      {/* Data Table */}
      <div className="border rounded-lg overflow-hidden bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Code</TableHead>
              <TableHead className="font-bold">Budget Head Name</TableHead>
              <TableHead className="font-bold">Type</TableHead>
              <TableHead className="font-bold">Assigned Cost Center</TableHead>
              <TableHead className="font-bold">Mapped GL Account</TableHead>
              <TableHead className="font-bold text-right">Allocated Budget</TableHead>
              <TableHead className="font-bold text-right">GL Actual Spend</TableHead>
              <TableHead className="font-bold text-center">Utilization</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="w-20 text-center">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredList.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-8 text-muted-foreground text-xs">
                  No Budget Heads found matching your filter criteria.
                </TableCell>
              </TableRow>
            ) : (
              filteredList.map((row) => {
                const actual = actualsMap[row.account_code] || 0;
                const utilPercent = row.allocated_budget > 0 ? Math.min(100, Math.round((actual / row.allocated_budget) * 100)) : 0;
                const isOver = actual > row.allocated_budget;

                return (
                  <TableRow key={row.id} className="hover:bg-muted/30 text-xs transition-colors">
                    <TableCell className="font-mono font-bold text-primary">{row.code}</TableCell>
                    <TableCell>
                      <div className="font-semibold text-foreground">{row.name}</div>
                      {row.description && <div className="text-[10px] text-muted-foreground line-clamp-1">{row.description}</div>}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-semibold ${row.budget_type === 'CAPEX' ? 'bg-purple-50 text-purple-700 border-purple-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}
                      >
                        {row.budget_type}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="font-medium text-foreground">{row.cost_center_name}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">{row.cost_center_code}</div>
                    </TableCell>
                    <TableCell>
                      <div className="font-mono font-bold text-primary">{row.account_code}</div>
                      <div className="text-[10px] text-muted-foreground">{row.account_name}</div>
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold">
                      QAR {row.allocated_budget.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-right font-mono text-muted-foreground">
                      QAR {actual.toLocaleString()}
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <div className="w-12 bg-muted rounded-full h-1.5 overflow-hidden">
                          <div
                            className={`h-full ${isOver ? 'bg-rose-500' : utilPercent > 80 ? 'bg-amber-500' : 'bg-emerald-500'}`}
                            style={{ width: `${utilPercent}%` }}
                          />
                        </div>
                        <span className={`text-[10px] font-mono font-semibold ${isOver ? 'text-rose-600' : 'text-muted-foreground'}`}>
                          {utilPercent}%
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={row.status === "Active" ? "default" : "secondary"} className="text-[10px]">
                        {row.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center">
                      <div className="flex items-center justify-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-primary"
                          onClick={() => handleOpenEdit(row)}
                          title="Edit Budget Head"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                          onClick={() => void runSave(() => handleDelete(row.id))}
                          title="Delete Budget Head"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {/* Modal Dialog Create / Edit */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base flex items-center gap-2">
              <PieChart className="h-4 w-4 text-primary" />
              {editingItem ? `Edit Budget Head (${editingItem.code})` : "Create New Budget Head"}
            </DialogTitle>
          </DialogHeader>

          <div className="grid gap-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Budget Head Code *</Label>
                <Input
                  className="h-8 text-xs font-mono"
                  placeholder="e.g. BH-MNT-PROP01"
                  value={form.code}
                  onChange={e => setForm({ ...form, code: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Budget Type *</Label>
                <Select
                  value={form.budget_type}
                  onValueChange={(v: "CAPEX" | "OPEX") => setForm({
                    ...form,
                    budget_type: v,
                    account_code: v === "CAPEX" ? "13000" : "51004001"
                  })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="OPEX">OPEX (Operational Expenditure)</SelectItem>
                    <SelectItem value="CAPEX">CAPEX (Capital Expenditure)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Budget Head Name *</Label>
              <Input
                className="h-8 text-xs"
                placeholder="e.g. Building Maintenance & Repairs"
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Assigned Cost Center *</Label>
                <Select
                  value={form.cost_center_code}
                  onValueChange={v => setForm({ ...form, cost_center_code: v })}
                >
                  <SelectTrigger className="h-8 text-xs">
                    <SelectValue placeholder="Select Cost Center" />
                  </SelectTrigger>
                  <SelectContent>
                    {costCenters.map(cc => (
                      <SelectItem key={cc.code} value={cc.code}>
                        {cc.name} ({cc.code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Mapped General Ledger Account *</Label>
                <Select
                  value={form.account_code}
                  onValueChange={v => setForm({ ...form, account_code: v })}
                >
                  <SelectTrigger className="h-8 text-xs font-mono">
                    <SelectValue placeholder="Select Account Code" />
                  </SelectTrigger>
                  <SelectContent>
                    {COA_EXPENSE_ASSET_OPTIONS
                      .filter(a => a.type === form.budget_type)
                      .map(a => (
                        <SelectItem key={a.code} value={a.code}>
                          {a.code} - {a.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Allocated Fiscal Budget (QAR) *</Label>
                <Input
                  type="number"
                  className="h-8 text-xs font-mono"
                  placeholder="0.00"
                  value={form.allocated_budget}
                  onChange={e => setForm({ ...form, allocated_budget: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Financial Year</Label>
                <Input
                  className="h-8 text-xs"
                  value={form.financial_year}
                  onChange={e => setForm({ ...form, financial_year: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Operational Description &amp; Scope</Label>
              <Textarea
                rows={2}
                className="text-xs"
                placeholder="Details of allowable expenses or procurement items under this head..."
                value={form.description}
                onChange={e => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>

          <DialogFooter className="gap-2 border-t pt-2 mt-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleSave)} className="bg-primary hover:bg-primary/90">
              {editingItem ? "Update Budget Head" : "Create Budget Head"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. FINANCE SUB-MODULES
// ─────────────────────────────────────────────────────────────────────────────

function FinanceDashboardSubModule() {
  const { vouchers: sharedVouchers, leases } = useAppData();
  const [revenueRecognitionOpen, setRevenueRecognitionOpen] = useState(false);

  const activeLeases = (leases || []).filter((lease) => !["closed", "renewed"].includes(lease.status));
  const totalRentals = activeLeases.reduce((sum, lease) => {
    const todayDate = new Date();
    todayDate.setHours(0, 0, 0, 0);
    const effectiveEnd = new Date(lease.actualVacateDate || lease.plannedVacateDate || lease.endDate);
    effectiveEnd.setHours(0, 0, 0, 0);
    if (effectiveEnd < todayDate) return sum;

    const monthsRemaining =
      Math.max(
        1,
        (effectiveEnd.getFullYear() - todayDate.getFullYear()) * 12 +
          (effectiveEnd.getMonth() - todayDate.getMonth()) +
          (effectiveEnd.getDate() >= todayDate.getDate() ? 1 : 0),
      );
    return sum + ((lease.monthlyRent || 0) * monthsRemaining);
  }, 0);
  // Live figures from the database (these cards used to be fixed placeholders).
  const [live, setLive] = useState<{
    pdcCount: number; pdcTotal: number; depositTotal: number; voucherCount: number; voucherTotal: number;
    debit: number; credit: number; recent: Array<{ no: string; date: string; desc: string; amount: number }>;
  } | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const num = (v: any) => Number(v) || 0;
        const [pdcRes, depRes, vchRes, lineRes] = await Promise.all([
          db.from("fin_pdc_register").select("amount, status").neq("status", "SCHEDULED"),
          db.from("fin_deposits").select("amount, status"),
          db.from("fin_vouchers").select("voucher_number, voucher_date, description, total_amount, created_at").order("created_at", { ascending: false }),
          db.from("fin_voucher_lines").select("debit_amount, credit_amount"),
        ]);
        const pdcs = (pdcRes.data || []).filter((p: any) => String(p.status || "").toLowerCase().replace(/\s+/g, "") === "inhand");
        const deps = (depRes.data || []).filter((d: any) => !["refunded", "cancelled"].includes(String(d.status || "").toLowerCase()));
        const vchs = vchRes.data || [];
        const lines = lineRes.data || [];
        if (cancelled) return;
        setLive({
          pdcCount: pdcs.length,
          pdcTotal: pdcs.reduce((a: number, p: any) => a + num(p.amount), 0),
          depositTotal: deps.reduce((a: number, d: any) => a + num(d.amount), 0),
          voucherCount: vchs.length,
          voucherTotal: vchs.reduce((a: number, v: any) => a + num(v.total_amount), 0),
          debit: lines.reduce((a: number, l: any) => a + num(l.debit_amount), 0),
          credit: lines.reduce((a: number, l: any) => a + num(l.credit_amount), 0),
          recent: vchs.slice(0, 6).map((v: any) => ({ no: v.voucher_number, date: String(v.voucher_date || "").slice(0, 10), desc: v.description || "", amount: num(v.total_amount) })),
        });
      } catch { /* keep placeholders if the database is unreachable */ }
    })();
    return () => { cancelled = true; };
  }, []);
  const totalPdcs = live?.pdcTotal ?? 0;
  const totalVouchers = live ? live.voucherTotal : (sharedVouchers || []).reduce((s, v) => s + (Number(v.amount) || 0), 0);
  const ledgerBalanced = !live || Math.abs(live.debit - live.credit) < 0.01;

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        <Button size="sm" variant="outline" onClick={() => setRevenueRecognitionOpen(true)}>
          Run Month-End Revenue Recognition
        </Button>
      </div>
      <RevenueRecognitionModal
        isOpen={revenueRecognitionOpen}
        onClose={() => setRevenueRecognitionOpen(false)}
        onSuccess={() => setRevenueRecognitionOpen(false)}
      />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
        <Card className="bg-primary/5 border-primary/20 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Active Contract Assets</p>
            <h3 className="text-xl font-bold mt-1 text-primary font-mono">QR {totalRentals.toLocaleString()}</h3>
            <p className="text-[10px] text-muted-foreground mt-1">{activeLeases.length || 0} Active / Checkout Tenancies</p>
          </CardContent>
        </Card>
        <Card className="bg-emerald-500/5 border-emerald-500/20 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">PDCs Under Custody</p>
            <h3 className="text-xl font-bold mt-1 text-emerald-600 font-mono">QR {totalPdcs.toLocaleString()}</h3>
            <p className="text-[10px] text-muted-foreground mt-1">{live?.pdcCount ?? 0} Cheques In Hand</p>
          </CardContent>
        </Card>
        <Card className="bg-blue-500/5 border-blue-500/20 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Posted Vouchers</p>
            <h3 className="text-xl font-bold mt-1 text-blue-600 font-mono">QR {totalVouchers.toLocaleString()}</h3>
            <p className="text-[10px] text-muted-foreground mt-1">{live ? live.voucherCount : sharedVouchers?.length || 0} Ledger Transactions</p>
          </CardContent>
        </Card>
        <Card className="bg-amber-500/5 border-amber-500/20 shadow-sm">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Security Deposits Held</p>
            <h3 className="text-xl font-bold mt-1 text-amber-600 font-mono">QR {(live?.depositTotal ?? 0).toLocaleString()}</h3>
            <p className="text-[10px] text-muted-foreground mt-1">GL Account 21500</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm">Recent Financial Transactions</CardTitle></CardHeader>
          <CardContent className="text-xs">
            {live && live.recent.length > 0 ? (
              <div className="divide-y">
                {live.recent.map((r) => (
                  <div key={r.no} className="flex items-center justify-between py-2 gap-3">
                    <div className="min-w-0">
                      <p className="font-mono font-semibold truncate">{r.no}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{showDate(r.date)}{r.desc ? ` · ${r.desc}` : ""}</p>
                    </div>
                    <span className="font-mono font-bold">QR {r.amount.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground py-8 text-center">No recent financial transactions found.</p>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-sm">
          <CardHeader className="pb-2"><CardTitle className="text-sm">System Financial Status & Verification</CardTitle></CardHeader>
          <CardContent className="text-xs space-y-3">
            <div className="flex items-center justify-between p-2.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span className="font-semibold">{ledgerBalanced ? "General Ledger In Balance" : "General Ledger Out of Balance"}</span>
              </div>
              <span className="font-mono text-xs font-bold">{live ? `Dr ${live.debit.toLocaleString()} / Cr ${live.credit.toLocaleString()}` : "Dr = Cr (OK)"}</span>
            </div>
            <div className="flex items-center justify-between p-2.5 rounded-lg bg-blue-50 text-blue-800 border border-blue-200">
              <div className="flex items-center gap-2">
                <Landmark className="h-4 w-4 text-blue-600" />
                <span className="font-semibold">PDC Register Linkage</span>
              </div>
              <span className="font-mono text-xs font-bold">{live?.pdcCount ?? 0} Cheques In Hand · QR {(live?.pdcTotal ?? 0).toLocaleString()}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function ChartOfAccountsSubModule() {
  const [erpAccounts, setErpAccounts] = useState<ERPChartOfAccount[]>([]);
  const [unitCoas, setUnitCoas] = useState<UnitCOA[]>([]);
  const [propertyMappings, setPropertyMappings] = useState<PropertyCoaMapping[]>([]);
  const [hierarchyData, setHierarchyData] = useState<{
    types: CoaType[];
    groups: CoaGroup[];
    classes: CoaClass[];
    gls: CoaGL[];
  }>({ types: [], groups: [], classes: [], gls: [] });

  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'tree' | 'master' | 'units' | 'properties'>('tree');
  const [bulkCoaOpen, setBulkCoaOpen] = useState(false);
  const [propRuleOpen, setPropRuleOpen] = useState(false);
  const [propRuleSaving, setPropRuleSaving] = useState(false);
  const [propOptions, setPropOptions] = useState<{ id: string; title: string; property_code: string | null }[]>([]);
  const emptyPropRule = { property_id: "", rental_revenue_gl_code: "", property_management_fee_gl_code: "", other_income_gl_code: "", gain_loss_disposal_gl_code: "" };
  const [propRuleForm, setPropRuleForm] = useState(emptyPropRule);

  const openPropRule = async (existing?: PropertyCoaMapping) => {
    const opts = await fetchPropertyOptions().catch(() => []);
    setPropOptions(opts);
    setPropRuleForm(existing ? {
      property_id: existing.property_id,
      rental_revenue_gl_code: existing.rental_revenue_gl_code || "",
      property_management_fee_gl_code: existing.property_management_fee_gl_code || "",
      other_income_gl_code: existing.other_income_gl_code || "",
      gain_loss_disposal_gl_code: existing.gain_loss_disposal_gl_code || "",
    } : emptyPropRule);
    setPropRuleOpen(true);
  };

  const savePropRule = async () => {
    const f = propRuleForm;
    const codes = [f.rental_revenue_gl_code, f.property_management_fee_gl_code, f.other_income_gl_code, f.gain_loss_disposal_gl_code].map(c => c.trim());
    if (!f.property_id) { toast.error("Select a property."); return; }
    if (codes.some(c => !c)) { toast.error("Enter all four GL codes."); return; }
    const unknown = codes.filter(c => !erpAccounts.some(a => a.code === c));
    if (unknown.length) { toast.error(`Not in the Chart of Accounts: ${unknown.join(", ")}`); return; }
    const prop = propOptions.find(p => p.id === f.property_id);
    setPropRuleSaving(true);
    try {
      await savePropertyCoaMapping({
        property_id: f.property_id,
        property_code: prop?.property_code || null,
        property_name: prop?.title || "",
        rental_revenue_gl_code: codes[0],
        property_management_fee_gl_code: codes[1],
        other_income_gl_code: codes[2],
        gain_loss_disposal_gl_code: codes[3],
      });
      setPropertyMappings(await fetchPropertyCoaMappings());
      setPropRuleOpen(false);
      toast.success("Property rules saved.");
    } catch (e: any) {
      toast.error("Failed to save property rules: " + e.message);
    } finally {
      setPropRuleSaving(false);
    }
  };
  const [bulkUnitLedgerOpen, setBulkUnitLedgerOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [page, setPage] = useState(1);
  const pageSize = 25;

  // Tree expansion state
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({
    'type-1': true,
    'type-2': true,
    'type-3': true,
    'type-4': true,
    'type-5': true,
  });
  const [glSLs, setGlSLs] = useState<Record<string, CoaSL[]>>({});
  const [loadingSLs, setLoadingSLs] = useState<Record<string, boolean>>({});

  const emptyCoaForm = {
    type_code: "",
    type_name: "",
    group_code: "",
    group_name: "",
    class_code: "",
    class_name: "",
    gl_code: "",
    gl_name: "",
    sl_code: "",
    sl_name: "",
  };

  const [open, setOpen] = useState(false);
  const [savingCoa, setSavingCoa] = useState(false);
  const [form, setForm] = useState(emptyCoaForm);
  const [renameTarget, setRenameTarget] = useState<{ code: string; name: string; level: 'GL' | 'SL'; glCode?: string } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [savingRename, setSavingRename] = useState(false);

  async function handleRenameSubmit() {
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      toast.error("Ledger name cannot be empty.");
      return;
    }
    setSavingRename(true);
    try {
      await renameCoaAccount({ code: renameTarget.code, name: trimmed, level: renameTarget.level });
      window.dispatchEvent(new Event("fin_custom_coa_updated"));
      toast.success(`Renamed ${renameTarget.code} to "${trimmed}"`);
      const refreshGl = renameTarget.glCode || (renameTarget.level === 'GL' ? renameTarget.code : undefined);
      setRenameTarget(null);
      await loadData();
      if (refreshGl) {
        try {
          const freshSls = await fetchCoaSLByGL(refreshGl);
          setGlSLs(prev => ({ ...prev, [refreshGl]: freshSls }));
        } catch {}
      }
    } catch (e: any) {
      toast.error(e.message || "Failed to rename ledger account");
    } finally {
      setSavingRename(false);
    }
  }

  const defaultCoaTypes = [
    { code: "1", name: "Assets" },
    { code: "2", name: "Liabilities" },
    { code: "3", name: "Capital" },
    { code: "4", name: "Revenue" },
    { code: "5", name: "Expenditure" },
  ];

  const availableTypes = useMemo(() => {
    if (hierarchyData.types.length > 0) {
      return hierarchyData.types.map(t => ({ code: t.code, name: t.name }));
    }
    return defaultCoaTypes;
  }, [hierarchyData.types]);

  const availableGroups = useMemo(() => {
    const tc = form.type_code.trim();
    return hierarchyData.groups.filter(g => !tc || g.type_code === tc);
  }, [hierarchyData.groups, form.type_code]);

  const availableClasses = useMemo(() => {
    const tc = form.type_code.trim();
    const gc = form.group_code.trim();
    return hierarchyData.classes.filter(c =>
      (!tc || c.type_code === tc) && (!gc || c.group_code === gc)
    );
  }, [hierarchyData.classes, form.type_code, form.group_code]);

  const availableGls = useMemo(() => {
    const tc = form.type_code.trim();
    const gc = form.group_code.trim();
    const cc = form.class_code.trim();
    return hierarchyData.gls.filter(g =>
      (!tc || g.type_code === tc) && (!gc || g.group_code === gc) && (!cc || g.class_code === cc)
    );
  }, [hierarchyData.gls, form.type_code, form.group_code, form.class_code]);

  useEffect(() => {
    loadData();
    const handleCoaSync = async () => {
      await loadData();
      setGlSLs({});
    };
    window.addEventListener("banks-updated", handleCoaSync);
    window.addEventListener("fin_custom_coa_updated", handleCoaSync);
    return () => {
      window.removeEventListener("banks-updated", handleCoaSync);
      window.removeEventListener("fin_custom_coa_updated", handleCoaSync);
    };
  }, []);

  async function loadData() {
    setLoading(true);
    try {
      const [accs, uCoas, tree, propMaps] = await Promise.all([
        fetchERPChartOfAccounts(),
        fetchUnitCOAs(),
        fetchCoaHierarchyTree().catch(() => ({ types: [], groups: [], classes: [], gls: [] })),
        fetchPropertyCoaMappings().catch(() => [])
      ]);

      // Master COA comes directly from MariaDB (E2: removed fin_custom_coa_accounts_v1 KV merge)
      const masterMap = new Map<string, ERPChartOfAccount>();
      (accs || []).forEach(a => {
        const key = a.sl_code || a.code || a.gl_code || a.name;
        if (!masterMap.has(key)) {
          masterMap.set(key, a);
        }
      });
      const cleanMaster = Array.from(masterMap.values());
      const mergedGls = [...(tree.gls || [])];

      // ── Clean Unit Sub-Ledgers ──
      const distinctUnitMap = new Map<string, UnitCOA>();
      (uCoas || []).forEach(u => {
        const key = `${u.property_name || ''}__${u.unit_code || ''}`;
        if (!distinctUnitMap.has(key)) {
          distinctUnitMap.set(key, u);
        }
      });
      const cleanUnits = Array.from(distinctUnitMap.values());

      setErpAccounts(cleanMaster);
      setUnitCoas(cleanUnits);
      setHierarchyData({ ...tree, gls: mergedGls });
      setPropertyMappings(propMaps);
    } catch (e: any) {
      toast.error("Failed to load Chart of Accounts: " + e.message);
    } finally {
      setLoading(false);
    }
  }

  const toggleNode = async (nodeKey: string, glCode?: string) => {
    setExpandedNodes(prev => {
      const next = { ...prev, [nodeKey]: !prev[nodeKey] };
      return next;
    });

    if (glCode && !glSLs[glCode] && !loadingSLs[glCode]) {
      setLoadingSLs(prev => ({ ...prev, [glCode]: true }));
      try {
        const sls = await fetchCoaSLByGL(glCode);
        setGlSLs(prev => ({ ...prev, [glCode]: sls }));
      } catch (err) {
        console.error("Failed to fetch SLs for GL:", glCode, err);
      } finally {
        setLoadingSLs(prev => ({ ...prev, [glCode]: false }));
      }
    }
  };

  const expandAll = () => {
    const all: Record<string, boolean> = {};
    hierarchyData.types.forEach(t => {
      all[`type-${t.code}`] = true;
    });
    hierarchyData.groups.forEach(g => {
      all[`group-${g.code}`] = true;
    });
    hierarchyData.classes.forEach(c => {
      all[`class-${c.code}`] = true;
    });
    setExpandedNodes(all);
  };

  const collapseAll = () => {
    setExpandedNodes({});
  };

  async function handleCreate() {
    const payload = {
      type_code: form.type_code.trim(),
      type_name: form.type_name.trim(),
      group_code: form.group_code.trim(),
      group_name: form.group_name.trim(),
      class_code: form.class_code.trim(),
      class_name: form.class_name.trim(),
      gl_code: form.gl_code.trim(),
      gl_name: form.gl_name.trim(),
      sl_code: form.sl_code.trim(),
      sl_name: form.sl_name.trim(),
    };

    const missing: string[] = [];
    if (!payload.type_code) missing.push("TYPE");
    if (!payload.type_name) missing.push("TYPE NAME");
    if (!payload.group_code) missing.push("GROUP");
    if (!payload.group_name) missing.push("GROUP NAME");
    if (!payload.class_code) missing.push("CLASS");
    if (!payload.class_name) missing.push("CLASS NAME");
    if (!payload.gl_code) missing.push("GL");
    if (!payload.gl_name) missing.push("GL NAME");
    if (!payload.sl_code) missing.push("SL");
    if (!payload.sl_name) missing.push("SL NAME");

    if (missing.length > 0) {
      toast.error(`Please fill all required COA fields: ${missing.join(", ")}`);
      return;
    }

    setSavingCoa(true);
    try {
      await createCoaAccount(payload);
      window.dispatchEvent(new Event("fin_custom_coa_updated"));

      toast.success(`COA Account ${payload.sl_code} - ${payload.sl_name} created under ${payload.type_name} → ${payload.gl_code} ${payload.gl_name}!`);
      setForm(emptyCoaForm);
      setOpen(false);

      // Expand the newly created hierarchy path & refresh cached SLs for this GL
      setExpandedNodes(prev => ({
        ...prev,
        [`type-${payload.type_code}`]: true,
        [`group-${payload.group_code}`]: true,
        [`class-${payload.class_code}`]: true,
        [`gl-${payload.gl_code}`]: true,
      }));
      await loadData();
      try {
        const freshSls = await fetchCoaSLByGL(payload.gl_code);
        setGlSLs(prev => ({ ...prev, [payload.gl_code]: freshSls }));
      } catch {}
    } catch (e: any) {
      toast.error(e.message || "Failed to create Chart of Account");
    } finally {
      setSavingCoa(false);
    }
  }

  const filteredMaster = erpAccounts.filter(acc => {
    const typeText = (acc.type_name || acc.type || "").toLowerCase();
    const matchesType = typeFilter === "all" || typeText === typeFilter.toLowerCase();
    const q = search.toLowerCase();
    const matchesSearch = !search ||
      (acc.code || "").toLowerCase().includes(q) ||
      (acc.name || "").toLowerCase().includes(q) ||
      (acc.type_code || "").toLowerCase().includes(q) ||
      (acc.type_name || "").toLowerCase().includes(q) ||
      (acc.group_code || "").toLowerCase().includes(q) ||
      (acc.group_name || "").toLowerCase().includes(q) ||
      (acc.class_code || "").toLowerCase().includes(q) ||
      (acc.class_name || "").toLowerCase().includes(q) ||
      (acc.gl_code || "").toLowerCase().includes(q) ||
      (acc.gl_name || "").toLowerCase().includes(q) ||
      (acc.sl_code || "").toLowerCase().includes(q) ||
      (acc.sl_name || "").toLowerCase().includes(q);
    return matchesType && matchesSearch;
  });

  const filteredUnits = unitCoas.filter(u => {
    const q = search.toLowerCase();
    return !search ||
      (u.property_name || "").toLowerCase().includes(q) ||
      (u.unit_code || "").toLowerCase().includes(q) ||
      (u.pdc_in_hand_code || "").toLowerCase().includes(q) ||
      (u.pdc_in_hand_name || "").toLowerCase().includes(q) ||
      (u.deposit_code || "").toLowerCase().includes(q) ||
      (u.deposit_name || "").toLowerCase().includes(q) ||
      (u.receivables_code || "").toLowerCase().includes(q) ||
      (u.receivables_name || "").toLowerCase().includes(q);
  });

  const filteredProperties = propertyMappings.filter(p => {
    const q = search.toLowerCase();
    return !search ||
      (p.property_name || "").toLowerCase().includes(q) ||
      (p.property_code || "").toLowerCase().includes(q);
  });

  const totalMasterPages = Math.ceil(filteredMaster.length / pageSize) || 1;
  const paginatedMaster = filteredMaster.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className="space-y-4">
      <div className="flex flex-col md:flex-row gap-4 items-start md:items-center justify-between bg-card p-4 rounded-lg border shadow-xs">
        <div>
          <h3 className="text-base font-bold tracking-tight flex items-center gap-2">
            <FolderTree className="h-5 w-5 text-primary" />
            Company Chart of Accounts (COA) & Sub-Ledger System
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Authoritative 5-tier relational COA hierarchy (Type → Group → Class → GL → SL) with Property & Unit Sub-Ledger mappings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex bg-muted p-1 rounded-md text-xs font-medium">
            <button
              onClick={() => { setTab('tree'); setPage(1); }}
              className={`px-3 py-1.5 rounded-sm flex items-center gap-1.5 transition-all ${tab === 'tree' ? 'bg-background text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Network className="h-3.5 w-3.5" /> 5-Tier Hierarchy Tree
            </button>
            <button
              onClick={() => { setTab('master'); setPage(1); }}
              className={`px-3 py-1.5 rounded-sm flex items-center gap-1.5 transition-all ${tab === 'master' ? 'bg-background text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <BookOpen className="h-3.5 w-3.5" /> Enterprise Master ({erpAccounts.length})
            </button>
            <button
              onClick={() => { setTab('units'); setPage(1); }}
              className={`px-3 py-1.5 rounded-sm flex items-center gap-1.5 transition-all ${tab === 'units' ? 'bg-background text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Building2 className="h-3.5 w-3.5" /> Unit Sub-Ledgers ({unitCoas.length})
            </button>
            <button
              onClick={() => { setTab('properties'); setPage(1); }}
              className={`px-3 py-1.5 rounded-sm flex items-center gap-1.5 transition-all ${tab === 'properties' ? 'bg-background text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground'}`}
            >
              <Building className="h-3.5 w-3.5" /> Property Rules ({propertyMappings.length})
            </button>
          </div>

          {tab === 'properties' && (
            <Button size="sm" onClick={() => openPropRule()} className="gap-2"><Plus className="h-4 w-4" /> Set Property Rules</Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setBulkCoaOpen(true)} className="gap-2">
            <FileSpreadsheet className="h-4 w-4" /> Bulk Upload (Excel)
          </Button>
          <Button variant="outline" size="sm" onClick={() => setBulkUnitLedgerOpen(true)} className="gap-2">
            <FileSpreadsheet className="h-4 w-4" /> Unit Ledgers (Excel)
          </Button>
          <Button size="sm" onClick={() => setOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" /> Add Account
          </Button>
        </div>
      </div>

      {/* MODAL: BULK COA IMPORT (5-tier TYPE > GROUP > CLASS > GL > SL) */}
      <Dialog open={bulkCoaOpen} onOpenChange={setBulkCoaOpen}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto bg-card p-6">
          <ExcelImportEmbedded
            module="coa"
            operations={["CREATE"]}
            title="Chart of Accounts: Excel Bulk Upload"
            description="Upload SL (posting) accounts with their TYPE, GROUP, CLASS and GL parents. Missing parents are created automatically; existing parents are reused."
            onCompleted={() => {
              loadData();
            }}
          />
        </DialogContent>
      </Dialog>

      {/* MODAL: PROPERTY RULES (four revenue GL codes per property) */}
      <Dialog open={propRuleOpen} onOpenChange={setPropRuleOpen}>
        <DialogContent className="max-w-lg bg-card p-6">
          <DialogHeader>
            <DialogTitle>Property Rules</DialogTitle>
            <DialogDescription>Choose a property and the four GL accounts its revenue posts to. All four are required.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">Property</p>
              <Select value={propRuleForm.property_id} onValueChange={(v) => setPropRuleForm((f) => ({ ...f, property_id: v }))}>
                <SelectTrigger className="bg-background"><SelectValue placeholder="Select property" /></SelectTrigger>
                <SelectContent>
                  {propOptions.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.title}{p.property_code ? ` (${p.property_code})` : ""}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {([
              ["rental_revenue_gl_code", "Rental Revenue GL"],
              ["property_management_fee_gl_code", "Property Management Fee GL"],
              ["other_income_gl_code", "Other Income GL"],
              ["gain_loss_disposal_gl_code", "Gain / Loss on Disposal GL"],
            ] as const).map(([key, label]) => (
              <div key={key} className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">{label}</p>
                <Input value={propRuleForm[key]} onChange={(e) => setPropRuleForm((f) => ({ ...f, [key]: e.target.value }))} placeholder="Account code, e.g. 41100" />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPropRuleOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(savePropRule)} disabled={propRuleSaving}>{propRuleSaving ? "Saving..." : "Save Property Rules"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL: UNIT LEDGER IMPORT (PDC In Hand, Deposit, Receivables per unit) */}
      <Dialog open={bulkUnitLedgerOpen} onOpenChange={setBulkUnitLedgerOpen}>
        <DialogContent className="max-w-6xl max-h-[92vh] overflow-y-auto bg-card p-6">
          <ExcelImportEmbedded
            module="unit_ledger"
            operations={["CREATE"]}
            title="Unit Ledgers: Excel Bulk Upload"
            description="One row per existing unit: its PDC In Hand (12900), Deposit (21500) and Receivables (12413) sub-ledger codes and names. Units that already have ledgers are rejected."
            onCompleted={() => {
              loadData();
            }}
          />
        </DialogContent>
      </Dialog>

      <div className="flex flex-col sm:flex-row gap-3 items-center justify-between">
        <div className="relative w-full sm:w-80">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder={tab === 'master' ? "Search code, name, class..." : tab === 'units' ? "Search property, unit, COA..." : tab === 'properties' ? "Search property name..." : "Filter tree..."}
            value={search}
            onChange={e => { setSearch(e.target.value); setPage(1); }}
            className="pl-9 text-xs"
          />
        </div>

        {tab === 'master' && (
          <div className="flex items-center gap-2 overflow-x-auto w-full sm:w-auto">
            {['all', 'Assets', 'Liabilities', 'Capital', 'Revenue', 'Expenditure'].map(t => (
              <Badge
                key={t}
                variant={typeFilter.toLowerCase() === t.toLowerCase() ? "default" : "outline"}
                className="cursor-pointer capitalize text-xs px-3 py-1"
                onClick={() => { setTypeFilter(t); setPage(1); }}
              >
                {t}
              </Badge>
            ))}
          </div>
        )}

        {tab === 'tree' && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={expandAll} className="h-8 text-xs">
              Expand All
            </Button>
            <Button variant="outline" size="sm" onClick={collapseAll} className="h-8 text-xs">
              Collapse All
            </Button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex items-center justify-center p-12 text-muted-foreground gap-2">
          <Loader2 className="h-5 w-5 animate-spin" /> Loading Chart of Accounts...
        </div>
      ) : tab === 'tree' ? (
        <div className="border rounded-lg bg-card p-4 space-y-3">
          <div className="flex items-center justify-between pb-3 border-b text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">Relational 5-Tier Chart of Accounts Hierarchy</span>
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Debit Normal Balance</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" /> Credit Normal Balance</span>
            </div>
          </div>

          <div className="space-y-2">
            {hierarchyData.types.map(type => {
              const typeKey = `type-${type.code}`;
              const isTypeExpanded = !!expandedNodes[typeKey];
              const groupsInType = hierarchyData.groups.filter(g => g.type_code === type.code || g.type_id === type.id);

              return (
                <div key={type.id} className="border rounded-md overflow-hidden bg-muted/10">
                  {/* Tier 1: TYPE */}
                  <div
                    onClick={() => toggleNode(typeKey)}
                    className="flex items-center justify-between px-3 py-2.5 bg-muted/40 hover:bg-muted/60 cursor-pointer select-none transition-colors"
                  >
                    <div className="flex items-center gap-2.5">
                      {isTypeExpanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                      <span className="font-mono text-xs font-bold px-1.5 py-0.5 rounded bg-primary/10 text-primary">{type.code}</span>
                      <span className="font-bold text-sm text-foreground">{type.name}</span>
                      <Badge variant="outline" className={`text-[10px] uppercase font-bold ${(type as any).financial_statement === 'BS' ? 'border-blue-300 text-blue-700 bg-blue-50' : 'border-purple-300 text-purple-700 bg-purple-50'}`}>
                        {(type as any).financial_statement === 'BS' ? 'Balance Sheet' : 'Profit & Loss'}
                      </Badge>
                    </div>
                    <Badge variant={type.normal_balance === 'Debit' ? 'default' : 'secondary'} className="text-[10px]">
                      Normal: {type.normal_balance}
                    </Badge>
                  </div>

                  {/* Tier 2: GROUPS */}
                  {isTypeExpanded && (
                    <div className="pl-6 pr-3 py-2 space-y-2 border-t border-muted/50">
                      {groupsInType.map(group => {
                        const groupKey = `group-${group.code}`;
                        const isGroupExpanded = !!expandedNodes[groupKey];
                        const classesInGroup = hierarchyData.classes.filter(c => c.group_code === group.code || c.group_id === group.id);

                        return (
                          <div key={group.id} className="border rounded bg-card/60">
                            <div
                              onClick={() => toggleNode(groupKey)}
                              className="flex items-center justify-between px-3 py-2 bg-muted/20 hover:bg-muted/40 cursor-pointer select-none"
                            >
                              <div className="flex items-center gap-2">
                                {isGroupExpanded ? <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" /> : <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />}
                                <FolderOpen className="h-3.5 w-3.5 text-amber-500" />
                                <span className="font-mono text-xs font-semibold text-foreground/80">{group.code}</span>
                                <span className="font-semibold text-xs text-foreground">{group.name}</span>
                              </div>
                              <span className="text-[11px] text-muted-foreground font-medium">{classesInGroup.length} Classes</span>
                            </div>

                            {/* Tier 3: CLASSES */}
                            {isGroupExpanded && (
                              <div className="pl-6 pr-3 py-2 space-y-1.5 border-t border-muted/40 bg-muted/5">
                                {classesInGroup.map(cls => {
                                  const classKey = `class-${cls.code}`;
                                  const isClassExpanded = !!expandedNodes[classKey];
                                  const glsInClass = hierarchyData.gls.filter(g => g.class_code === cls.code || g.class_id === cls.id);

                                  return (
                                    <div key={cls.id} className="border rounded bg-card/80">
                                      <div
                                        onClick={() => toggleNode(classKey)}
                                        className="flex items-center justify-between px-3 py-1.5 hover:bg-muted/30 cursor-pointer select-none"
                                      >
                                        <div className="flex items-center gap-2">
                                          {isClassExpanded ? <ChevronDown className="h-3 w-3 text-muted-foreground" /> : <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                                          <Folder className="h-3 w-3 text-blue-500" />
                                          <span className="font-mono text-[11px] font-semibold text-foreground/70">{cls.code}</span>
                                          <span className="font-medium text-xs text-foreground">{cls.name}</span>
                                        </div>
                                        <span className="text-[10px] text-muted-foreground">{glsInClass.length} GL Accounts</span>
                                      </div>

                                      {/* Tier 4: GL ACCOUNTS */}
                                      {isClassExpanded && (
                                        <div className="pl-6 pr-3 py-1.5 space-y-1 border-t border-muted/30 bg-muted/10">
                                          {glsInClass.map(gl => {
                                            const glKey = `gl-${gl.code}`;
                                            const isGlExpanded = !!expandedNodes[glKey];
                                            const slList = glSLs[gl.code] || [];
                                            const isSlLoading = !!loadingSLs[gl.code];

                                            return (
                                              <div key={gl.id} className="border rounded bg-card text-xs">
                                                <div
                                                  onClick={() => toggleNode(glKey, gl.code)}
                                                  className="flex items-center justify-between px-3 py-1.5 hover:bg-muted/20 cursor-pointer select-none"
                                                >
                                                  <div className="flex items-center gap-2">
                                                    {isGlExpanded ? <ChevronDown className="h-3 w-3 text-muted-foreground" /> : <ChevronRight className="h-3 w-3 text-muted-foreground" />}
                                                    <span className="font-mono font-bold text-primary">{gl.code}</span>
                                                    <span className="font-medium">{gl.name}</span>
                                                  </div>
                                                  <div className="flex items-center gap-1.5">
                                                    <Badge variant={gl.normal_balance === 'Debit' ? 'outline' : 'secondary'} className="text-[9px] px-1.5 py-0">
                                                      {gl.normal_balance}
                                                    </Badge>
                                                    {gl.is_control_account && (
                                                      <Badge variant="outline" className="text-[9px] bg-amber-50 text-amber-700 border-amber-200">
                                                        Control
                                                      </Badge>
                                                    )}
                                                    {gl.requires_unit && (
                                                      <Badge variant="outline" className="text-[9px] bg-blue-50 text-blue-700 border-blue-200">
                                                        Unit Req
                                                      </Badge>
                                                    )}
                                                    {gl.requires_property && (
                                                      <Badge variant="outline" className="text-[9px] bg-purple-50 text-purple-700 border-purple-200">
                                                        Property Req
                                                      </Badge>
                                                    )}
                                                    <Button
                                                      type="button"
                                                      size="sm"
                                                      variant="ghost"
                                                      className="h-6 w-6 p-0 text-muted-foreground hover:text-primary"
                                                      title="Rename GL ledger"
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        setRenameTarget({ code: gl.code, name: gl.name, level: 'GL' });
                                                        setRenameValue(gl.name);
                                                      }}
                                                    >
                                                      <Pencil className="h-3 w-3" />
                                                    </Button>
                                                  </div>
                                                </div>

                                                {/* Tier 5: SUB-LEDGER (SL) ACCOUNTS */}
                                                {isGlExpanded && (
                                                  <div className="pl-6 pr-3 py-2 border-t bg-muted/20 text-xs">
                                                    {isSlLoading ? (
                                                      <div className="flex items-center gap-2 text-muted-foreground py-2">
                                                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading Sub-Ledger (SL) accounts...
                                                      </div>
                                                    ) : slList.length === 0 ? (
                                                      <div className="text-muted-foreground italic py-1">
                                                        No Sub-Ledgers configured directly under this GL account.
                                                      </div>
                                                    ) : (
                                                      <div className="space-y-1">
                                                        <div className="text-[11px] font-semibold text-muted-foreground mb-1">
                                                          Sub-Ledger Accounts ({slList.length} Accounts):
                                                        </div>
                                                        <div className="max-h-56 overflow-y-auto divide-y rounded border bg-card">
                                                          {slList.map(sl => (
                                                            <div key={sl.id} className="flex items-center justify-between px-3 py-1.5 hover:bg-muted/30">
                                                              <div className="flex items-center gap-2">
                                                                <span className="font-mono font-bold text-blue-600">{sl.code}</span>
                                                                <span className="text-foreground">{sl.name}</span>
                                                              </div>
                                                              <div className="flex items-center gap-2">
                                                                <span className="text-[10px] text-muted-foreground font-mono">GL: {sl.gl_code}</span>
                                                                <Button
                                                                  type="button"
                                                                  size="sm"
                                                                  variant="ghost"
                                                                  className="h-6 w-6 p-0 text-muted-foreground hover:text-primary"
                                                                  title="Rename sub-ledger"
                                                                  onClick={() => {
                                                                    setRenameTarget({ code: sl.code, name: sl.name, level: 'SL', glCode: sl.gl_code });
                                                                    setRenameValue(sl.name);
                                                                  }}
                                                                >
                                                                  <Pencil className="h-3 w-3" />
                                                                </Button>
                                                              </div>
                                                            </div>
                                                          ))}
                                                        </div>
                                                      </div>
                                                    )}
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : tab === 'master' ? (
        <div className="border rounded-lg overflow-x-auto bg-card">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 text-xs">
                <TableHead className="font-bold whitespace-nowrap">TYPE</TableHead>
                <TableHead className="font-bold whitespace-nowrap">TYPE NAME</TableHead>
                <TableHead className="font-bold whitespace-nowrap">GROUP</TableHead>
                <TableHead className="font-bold whitespace-nowrap">GROUP NAME</TableHead>
                <TableHead className="font-bold whitespace-nowrap">CLASS</TableHead>
                <TableHead className="font-bold whitespace-nowrap">CLASS NAME</TableHead>
                <TableHead className="font-bold whitespace-nowrap">GL</TableHead>
                <TableHead className="font-bold whitespace-nowrap">GL NAME</TableHead>
                <TableHead className="font-bold whitespace-nowrap">SL</TableHead>
                <TableHead className="font-bold whitespace-nowrap">SL NAME</TableHead>
                <TableHead className="font-bold whitespace-nowrap text-right">ACTIONS</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {paginatedMaster.map(acc => (
                <TableRow key={acc.id} className="hover:bg-muted/30 text-xs">
                  <TableCell className="font-mono font-semibold text-muted-foreground">{acc.type_code || '—'}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className={`capitalize text-[10px] font-semibold ${(acc.type_name || acc.type || '').toLowerCase().includes('asset') ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      (acc.type_name || acc.type || '').toLowerCase().includes('liab') ? 'bg-amber-50 text-amber-700 border-amber-200' :
                        (acc.type_name || acc.type || '').toLowerCase().includes('cap') ? 'bg-blue-50 text-blue-700 border-blue-200' :
                          (acc.type_name || acc.type || '').toLowerCase().includes('rev') ? 'bg-indigo-50 text-indigo-700 border-indigo-200' :
                            'bg-purple-50 text-purple-700 border-purple-200'
                      }`}>
                      {acc.type_name || acc.type || 'N/A'}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-muted-foreground">{acc.group_code || '—'}</TableCell>
                  <TableCell className="text-muted-foreground">{acc.group_name || '—'}</TableCell>
                  <TableCell className="font-mono text-muted-foreground">{acc.class_code || '—'}</TableCell>
                  <TableCell className="text-muted-foreground">{acc.class_name || '—'}</TableCell>
                  <TableCell className="font-mono font-semibold text-foreground">{acc.gl_code || '—'}</TableCell>
                  <TableCell className="font-medium">{acc.gl_name || '—'}</TableCell>
                  <TableCell className="font-mono font-bold text-primary">{acc.sl_code || acc.code}</TableCell>
                  <TableCell className="font-medium">{acc.sl_name || acc.name}</TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs gap-1 text-muted-foreground hover:text-primary"
                      onClick={() => {
                        const code = acc.sl_code || acc.code;
                        const currentName = acc.sl_name || acc.name;
                        setRenameTarget({ code, name: currentName, level: acc.sl_code ? 'SL' : 'GL', glCode: acc.gl_code || undefined });
                        setRenameValue(currentName);
                      }}
                    >
                      <Pencil className="h-3 w-3" /> Edit
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          {filteredMaster.length > pageSize && (
            <div className="flex items-center justify-between p-3 border-t text-xs text-muted-foreground bg-muted/20">
              <span>Showing {((page - 1) * pageSize) + 1}–{Math.min(page * pageSize, filteredMaster.length)} of {filteredMaster.length} Accounts</span>
              <div className="flex gap-1">
                <Button size="sm" variant="outline" className="h-7" disabled={page === 1} onClick={() => setPage(p => p - 1)}>← Prev</Button>
                {Array.from({ length: totalMasterPages }, (_, i) => i + 1).filter(p => Math.abs(p - page) <= 2).map(p => (
                  <Button key={p} size="sm" variant={p === page ? "default" : "outline"} className="h-7 w-7 p-0" onClick={() => setPage(p)}>{p}</Button>
                ))}
                <Button size="sm" variant="outline" className="h-7" disabled={page === totalMasterPages} onClick={() => setPage(p => p + 1)}>Next →</Button>
              </div>
            </div>
          )}
        </div>
      ) : tab === 'properties' ? (
        <div className="border rounded-lg overflow-hidden bg-card shadow-xs">
          <div className="bg-muted/70 px-4 py-2.5 flex items-center justify-between border-b">
            <div className="flex items-center gap-2">
              <Building className="h-4 w-4 text-primary" />
              <span className="font-bold text-sm text-foreground">Property-Level COA Routing Configuration</span>
              <Badge variant="secondary" className="text-[11px] font-semibold">
                {propertyMappings.length} Properties
              </Badge>
            </div>
            <span className="text-xs text-muted-foreground">Authoritative GL routing accounts per property</span>
          </div>

          <Table>
            <TableHeader>
              <TableRow className="bg-muted/30 text-xs">
                <TableHead className="font-bold">Property Name</TableHead>
                <TableHead className="font-bold">Rental Revenue GL</TableHead>
                <TableHead className="font-bold">Management Fee GL</TableHead>
                <TableHead className="font-bold">Other Income GL</TableHead>
                <TableHead className="font-bold">Gain/Loss Disposal GL</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProperties.map(p => (
                <TableRow key={p.id} className="hover:bg-muted/30 text-xs cursor-pointer" onClick={() => openPropRule(p)}>
                  <TableCell className="font-semibold text-foreground">{p.property_name}</TableCell>
                  <TableCell><Badge variant="outline" className="font-mono text-emerald-700 bg-emerald-50 border-emerald-200">{p.rental_revenue_gl_code || '41100'}</Badge></TableCell>
                  <TableCell><Badge variant="outline" className="font-mono text-blue-700 bg-blue-50 border-blue-200">{p.property_management_fee_gl_code || '41101'}</Badge></TableCell>
                  <TableCell><Badge variant="outline" className="font-mono text-purple-700 bg-purple-50 border-purple-200">{p.other_income_gl_code || '41201'}</Badge></TableCell>
                  <TableCell><Badge variant="outline" className="font-mono text-amber-700 bg-amber-50 border-amber-200">{p.gain_loss_disposal_gl_code || '41301'}</Badge></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <div className="space-y-4">
          {(() => {
            const propertiesMap = new Map<string, typeof unitCoas>();
            filteredUnits.forEach(u => {
              const prop = u.property_name || 'Portfolio Properties';
              if (!propertiesMap.has(prop)) propertiesMap.set(prop, []);
              propertiesMap.get(prop)!.push(u);
            });

            return Array.from(propertiesMap.entries()).map(([propertyName, unitsList]) => (
              <div key={propertyName} className="border rounded-lg overflow-hidden bg-card shadow-xs">
                <div className="bg-muted/70 px-4 py-2.5 flex items-center justify-between border-b">
                  <div className="flex items-center gap-2">
                    <Building className="h-4 w-4 text-primary" />
                    <span className="font-bold text-sm text-foreground">{propertyName}</span>
                    <Badge variant="secondary" className="text-[11px] font-semibold">
                      {unitsList.length} Units Configured
                    </Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">Unified Company COA Sub-Ledgers</span>
                </div>

                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/30 text-xs">
                      <TableHead className="font-bold w-28">Unit Code</TableHead>
                      <TableHead className="font-bold">PDC In Hand (Sub-Ledger Code)</TableHead>
                      <TableHead className="font-bold">Security Deposit (Sub-Ledger Code)</TableHead>
                      <TableHead className="font-bold">Customer Receivables (Sub-Ledger Code)</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {unitsList.map(u => (
                      <TableRow key={u.id} className="hover:bg-muted/30 text-xs">
                        <TableCell><Badge variant="outline" className="font-mono font-bold text-primary">{u.unit_code}</Badge></TableCell>
                        <TableCell className="text-xs">
                          <span className="font-mono font-bold text-blue-600 mr-1.5">{u.pdc_in_hand_code}</span>
                          <span className="text-muted-foreground">{u.pdc_in_hand_name}</span>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-mono font-bold text-amber-600 mr-1.5">{u.deposit_code}</span>
                          <span className="text-muted-foreground">{u.deposit_name}</span>
                        </TableCell>
                        <TableCell className="text-xs">
                          <span className="font-mono font-bold text-emerald-600 mr-1.5">{u.receivables_code}</span>
                          <span className="text-muted-foreground">{u.receivables_name}</span>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ));
          })()}
        </div>
      )}

      <Dialog open={open} onOpenChange={(nextOpen) => { setOpen(nextOpen); if (!nextOpen) setSavingCoa(false); }}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-primary" />
              Add New Chart of Account (5-Tier Structure)
            </DialogTitle>
            <DialogDescription className="text-xs">
              Enter all 5 hierarchy levels — TYPE, GROUP, CLASS, GL, and SL (code &amp; name). Pick an existing parent tier to auto-fill or type a new code &amp; name. Applicable to all COA types.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2 text-xs">
            {/* Tier 1: TYPE & TYPE NAME */}
            <div className="p-3 rounded-md border bg-muted/20 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-semibold text-foreground uppercase tracking-wide text-[11px]">
                  1. Account Type
                </span>
                <div className="w-full sm:w-64">
                  <Select
                    value={availableTypes.some(t => t.code === form.type_code) ? form.type_code : "__custom__"}
                    onValueChange={(val) => {
                      if (val === "__custom__") {
                        setForm(prev => ({ ...prev, type_code: "", type_name: "", group_code: "", group_name: "", class_code: "", class_name: "", gl_code: "", gl_name: "" }));
                        return;
                      }
                      const matched = availableTypes.find(t => t.code === val);
                      if (matched) {
                        setForm(prev => ({
                          ...prev,
                          type_code: matched.code,
                          type_name: matched.name,
                          group_code: prev.type_code === matched.code ? prev.group_code : "",
                          group_name: prev.type_code === matched.code ? prev.group_name : "",
                          class_code: prev.type_code === matched.code ? prev.class_code : "",
                          class_name: prev.type_code === matched.code ? prev.class_name : "",
                          gl_code: prev.type_code === matched.code ? prev.gl_code : "",
                          gl_name: prev.type_code === matched.code ? prev.gl_name : "",
                        }));
                      }
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Quick-pick existing Type..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableTypes.map(t => (
                        <SelectItem key={t.code} value={t.code}>
                          {t.code} — {t.name}
                        </SelectItem>
                      ))}
                      <SelectItem value="__custom__">+ Custom / New Type</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold">TYPE *</Label>
                  <Input
                    className="h-8 text-xs font-mono mt-1"
                    placeholder="e.g. 5"
                    value={form.type_code}
                    onChange={e => setForm({ ...form, type_code: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[11px] font-semibold">TYPE NAME *</Label>
                  <Input
                    className="h-8 text-xs mt-1"
                    placeholder="e.g. Expenditure"
                    value={form.type_name}
                    onChange={e => setForm({ ...form, type_name: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Tier 2: GROUP & GROUP NAME */}
            <div className="p-3 rounded-md border bg-muted/20 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-semibold text-foreground uppercase tracking-wide text-[11px]">
                  2. Account Group
                </span>
                {availableGroups.length > 0 && (
                  <div className="w-full sm:w-64">
                    <Select
                      value={availableGroups.some(g => g.code === form.group_code) ? form.group_code : "__custom__"}
                      onValueChange={(val) => {
                        if (val === "__custom__") {
                          setForm(prev => ({ ...prev, group_code: "", group_name: "", class_code: "", class_name: "", gl_code: "", gl_name: "" }));
                          return;
                        }
                        const matched = availableGroups.find(g => g.code === val);
                        if (matched) {
                          setForm(prev => ({
                            ...prev,
                            group_code: matched.code,
                            group_name: matched.name,
                            class_code: prev.group_code === matched.code ? prev.class_code : "",
                            class_name: prev.group_code === matched.code ? prev.class_name : "",
                            gl_code: prev.group_code === matched.code ? prev.gl_code : "",
                            gl_name: prev.group_code === matched.code ? prev.gl_name : "",
                          }));
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Quick-pick existing Group..." />
                      </SelectTrigger>
                      <SelectContent>
                        {availableGroups.map(g => (
                          <SelectItem key={g.id} value={g.code}>
                            {g.code} — {g.name}
                          </SelectItem>
                        ))}
                        <SelectItem value="__custom__">+ Custom / New Group</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold">GROUP *</Label>
                  <Input
                    className="h-8 text-xs font-mono mt-1"
                    placeholder="e.g. 51"
                    value={form.group_code}
                    onChange={e => setForm({ ...form, group_code: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[11px] font-semibold">GROUP NAME *</Label>
                  <Input
                    className="h-8 text-xs mt-1"
                    placeholder="e.g. Expenditure"
                    value={form.group_name}
                    onChange={e => setForm({ ...form, group_name: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Tier 3: CLASS & CLASS NAME */}
            <div className="p-3 rounded-md border bg-muted/20 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-semibold text-foreground uppercase tracking-wide text-[11px]">
                  3. Account Class
                </span>
                {availableClasses.length > 0 && (
                  <div className="w-full sm:w-64">
                    <Select
                      value={availableClasses.some(c => c.code === form.class_code) ? form.class_code : "__custom__"}
                      onValueChange={(val) => {
                        if (val === "__custom__") {
                          setForm(prev => ({ ...prev, class_code: "", class_name: "", gl_code: "", gl_name: "" }));
                          return;
                        }
                        const matched = availableClasses.find(c => c.code === val);
                        if (matched) {
                          setForm(prev => ({
                            ...prev,
                            class_code: matched.code,
                            class_name: matched.name,
                            gl_code: prev.class_code === matched.code ? prev.gl_code : "",
                            gl_name: prev.class_code === matched.code ? prev.gl_name : "",
                          }));
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Quick-pick existing Class..." />
                      </SelectTrigger>
                      <SelectContent>
                        {availableClasses.map(c => (
                          <SelectItem key={c.id} value={c.code}>
                            {c.code} — {c.name}
                          </SelectItem>
                        ))}
                        <SelectItem value="__custom__">+ Custom / New Class</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold">CLASS *</Label>
                  <Input
                    className="h-8 text-xs font-mono mt-1"
                    placeholder="e.g. 510"
                    value={form.class_code}
                    onChange={e => setForm({ ...form, class_code: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[11px] font-semibold">CLASS NAME *</Label>
                  <Input
                    className="h-8 text-xs mt-1"
                    placeholder="e.g. Direct Expenses"
                    value={form.class_name}
                    onChange={e => setForm({ ...form, class_name: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Tier 4: GL & GL NAME */}
            <div className="p-3 rounded-md border bg-muted/20 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="font-semibold text-foreground uppercase tracking-wide text-[11px]">
                  4. General Ledger (GL)
                </span>
                {availableGls.length > 0 && (
                  <div className="w-full sm:w-64">
                    <Select
                      value={availableGls.some(g => g.code === form.gl_code) ? form.gl_code : "__custom__"}
                      onValueChange={(val) => {
                        if (val === "__custom__") {
                          setForm(prev => ({ ...prev, gl_code: "", gl_name: "" }));
                          return;
                        }
                        const matched = availableGls.find(g => g.code === val);
                        if (matched) {
                          setForm(prev => ({
                            ...prev,
                            gl_code: matched.code,
                            gl_name: matched.name,
                          }));
                        }
                      }}
                    >
                      <SelectTrigger className="h-8 text-xs">
                        <SelectValue placeholder="Quick-pick existing GL..." />
                      </SelectTrigger>
                      <SelectContent>
                        {availableGls.map(g => (
                          <SelectItem key={g.id} value={g.code}>
                            {g.code} — {g.name}
                          </SelectItem>
                        ))}
                        <SelectItem value="__custom__">+ Custom / New GL</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold">GL *</Label>
                  <Input
                    className="h-8 text-xs font-mono mt-1"
                    placeholder="e.g. 51001"
                    value={form.gl_code}
                    onChange={e => setForm({ ...form, gl_code: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[11px] font-semibold">GL NAME *</Label>
                  <Input
                    className="h-8 text-xs mt-1"
                    placeholder="e.g. Labour Outsource"
                    value={form.gl_name}
                    onChange={e => setForm({ ...form, gl_name: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Tier 5: SL & SL NAME */}
            <div className="p-3 rounded-md border border-primary/30 bg-primary/5 space-y-2">
              <span className="font-semibold text-primary uppercase tracking-wide text-[11px] block">
                5. Sub-Ledger (SL)
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label className="text-[11px] font-semibold">SL *</Label>
                  <Input
                    className="h-8 text-xs font-mono mt-1 bg-background"
                    placeholder="e.g. 51001001"
                    value={form.sl_code}
                    onChange={e => setForm({ ...form, sl_code: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <Label className="text-[11px] font-semibold">SL NAME *</Label>
                  <Input
                    className="h-8 text-xs mt-1 bg-background"
                    placeholder="e.g. CMEP-Labor Cost-Facilities Mgt"
                    value={form.sl_name}
                    onChange={e => setForm({ ...form, sl_name: e.target.value })}
                  />
                </div>
              </div>
            </div>

            {/* Live 10-Column COA Row Preview */}
            <div className="rounded-md border overflow-x-auto bg-card">
              <div className="px-3 py-1.5 bg-muted/50 border-b text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                COA Structure Preview
              </div>
              <table className="w-full text-[11px]">
                <thead>
                  <tr className="border-b bg-muted/20 text-muted-foreground">
                    <th className="px-2 py-1 text-left font-semibold">TYPE</th>
                    <th className="px-2 py-1 text-left font-semibold">TYPE NAME</th>
                    <th className="px-2 py-1 text-left font-semibold">GROUP</th>
                    <th className="px-2 py-1 text-left font-semibold">GROUP NAME</th>
                    <th className="px-2 py-1 text-left font-semibold">CLASS</th>
                    <th className="px-2 py-1 text-left font-semibold">CLASS NAME</th>
                    <th className="px-2 py-1 text-left font-semibold">GL</th>
                    <th className="px-2 py-1 text-left font-semibold">GL NAME</th>
                    <th className="px-2 py-1 text-left font-semibold">SL</th>
                    <th className="px-2 py-1 text-left font-semibold">SL NAME</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td className="px-2 py-1.5 font-mono">{form.type_code || "—"}</td>
                    <td className="px-2 py-1.5">{form.type_name || "—"}</td>
                    <td className="px-2 py-1.5 font-mono">{form.group_code || "—"}</td>
                    <td className="px-2 py-1.5">{form.group_name || "—"}</td>
                    <td className="px-2 py-1.5 font-mono">{form.class_code || "—"}</td>
                    <td className="px-2 py-1.5">{form.class_name || "—"}</td>
                    <td className="px-2 py-1.5 font-mono">{form.gl_code || "—"}</td>
                    <td className="px-2 py-1.5">{form.gl_name || "—"}</td>
                    <td className="px-2 py-1.5 font-mono font-bold text-primary">{form.sl_code || "—"}</td>
                    <td className="px-2 py-1.5 font-medium">{form.sl_name || "—"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={savingCoa}>Cancel</Button>
            <Button onClick={() => void runSave(handleCreate)} disabled={savingCoa}>
              {savingCoa && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Save Account
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!renameTarget} onOpenChange={(v) => { if (!v) { setRenameTarget(null); setSavingRename(false); } }}>
        <DialogContent className="max-w-md bg-card">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-sm">
              <Pencil className="h-4 w-4 text-primary" />
              Rename Ledger Account
            </DialogTitle>
            <DialogDescription className="text-xs">
              Update the ledger name for account <span className="font-mono font-semibold text-foreground">{renameTarget?.code}</span> ({renameTarget?.level}).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Account Code</Label>
              <Input className="h-8 text-xs font-mono bg-muted" value={renameTarget?.code || ""} readOnly />
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Ledger Name *</Label>
              <Input
                className="h-8 text-xs"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                placeholder="Enter updated ledger name"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameTarget(null)} disabled={savingRename}>Cancel</Button>
            <Button onClick={() => void runSave(handleRenameSubmit)} disabled={savingRename || !renameValue.trim()}>
              {savingRename && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Save Name
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Units a journal line can be booked to: those of the line's property, or all of them when no property is picked. */
function journalUnitOptions(units: Array<{ id: string; unit: string; property: string }>, property?: string) {
  const all = !property || property.startsWith("All /");
  return [
    { label: "No unit", value: "none" },
    ...units
      .filter(u => all || resolveCanonicalPropertyName(u.property, undefined, u.property) === resolveCanonicalPropertyName(property, undefined, property))
      .sort((a, b) => a.unit.localeCompare(b.unit, undefined, { numeric: true }))
      .map(u => ({ label: all ? `${u.unit} (${u.property})` : u.unit, value: u.id })),
  ];
}

function JournalLedgerSubModule() {
  useGlAccountOptions();
  const { leases, units } = useAppData();
  const { journalEntries: storeJournalEntries, addJournalEntry } = useFinanceStore();
  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<{ id: string; posting_date: string; reference: string; narration: string; dr_account: string; cr_account: string; amount: number; status: string; property_name?: string }[]>([]);

  const propertiesList = useMemo(() => {
    const set = new Set<string>();
    leases.forEach(l => { if (l.property) set.add(l.property); });
    units.forEach(u => { if (u.property) set.add(u.property); });

    return Array.from(set).sort();
  }, [leases, units]);

  const [form, setForm] = useState({
    je_no: "",
    posting_date: new Date().toISOString().split("T")[0],
    reference: "",
    narration: "",
    property: "All / Corporate",
  });

  type JeLine = {
    /** units.id, so the line is booked to that unit. */
    unitId?: string;
    id: string;
    type: "DR" | "CR";
    account: string;
    property: string;
    amount: string;
    description: string;
  };

  const [jeLines, setJeLines] = useState<JeLine[]>([
    { id: "1", type: "DR", account: "", property: "All / Corporate", amount: "", description: "" },
    { id: "2", type: "CR", account: "", property: "All / Corporate", amount: "", description: "" },
  ]);

  const totalDr = useMemo(() => jeLines.filter(l => l.type === "DR").reduce((s, l) => s + (parseFloat(l.amount) || 0), 0), [jeLines]);
  const totalCr = useMemo(() => jeLines.filter(l => l.type === "CR").reduce((s, l) => s + (parseFloat(l.amount) || 0), 0), [jeLines]);
  const hasDrAndCr = useMemo(() => jeLines.some(l => l.type === "DR" && (parseFloat(l.amount) || 0) > 0) && jeLines.some(l => l.type === "CR" && (parseFloat(l.amount) || 0) > 0), [jeLines]);
  const isBalanced = Math.abs(totalDr - totalCr) < 0.01 && totalDr > 0 && hasDrAndCr;

  async function handleAddEntry() {
    if (!form.narration.trim()) {
      toast.error("Please fill in the journal narration / description.");
      return;
    }
    if (!isBalanced) {
      toast.error(`Journal Rejected: Total Debit (QAR ${totalDr.toLocaleString()}) and Total Credit (QAR ${totalCr.toLocaleString()}) must be tallied and greater than zero!`);
      return;
    }

    if (jeLines.some((l) => (parseFloat(l.amount) || 0) > 0 && !l.account.trim())) {
      toast.error("Choose a ledger account on every line that has an amount.");
      return;
    }

    const accountCode = (label: string) => label.trim().split(/\s+/)[0];
    let jeNo = form.je_no;
    try {
      // Each line carries its property as a real ledger dimension (not only text in the memo), so the General
      // Ledger and the property-wise P&L can attribute the entry. "All / Corporate" stays untagged.
      const { data: propRows } = await db.from("properties").select("id, title, property_code");
      const propId = (name: string) => {
        const n = String(name || "").trim().toLowerCase();
        if (!n || n.startsWith("all /")) return undefined;
        const hit = (propRows || []).find((r: any) => String(r.title || "").trim().toLowerCase() === n || String(r.property_code || "").trim().toLowerCase() === n);
        return hit ? String(hit.id) : undefined;
      };
      const posted = await postVoucher({
        voucher_date: form.posting_date,
        voucher_type: 'Journal',
        description: form.reference.trim() && form.reference.trim() !== "MANUAL-JE" ? `${form.narration} | Ref: ${form.reference.trim()}` : form.narration,
        // The document number: typed, or the next JV number. (The reference used to be sent here, so every entry left on
        // the default reference shared one number.)
        reference_no: form.je_no.trim() || undefined,
        source_type: "FINANCE_VOUCHER",
        lines: jeLines.map(l => ({
          account_code: accountCode(l.account),
          debit: l.type === "DR" ? (parseFloat(l.amount) || 0) : 0,
          credit: l.type === "CR" ? (parseFloat(l.amount) || 0) : 0,
          description: `${l.description || form.narration} [${l.property}]`,
          property_id: propId(l.property),
          unit_id: l.unitId,
        }))
      });
      jeNo = posted.voucher_number || form.je_no;
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Failed to post journal entry.");
      return;
    }

    const drSummary = jeLines.filter(l => l.type === "DR").map(l => `${l.account} [${l.property}] (${parseFloat(l.amount || '0').toLocaleString()})`).join("; ");
    const crSummary = jeLines.filter(l => l.type === "CR").map(l => `${l.account} [${l.property}] (${parseFloat(l.amount || '0').toLocaleString()})`).join("; ");
    const firstDr = jeLines.find(l => l.type === "DR");
    const firstCr = jeLines.find(l => l.type === "CR");
    const uniqueProps = Array.from(new Set(jeLines.map(l => l.property).filter(Boolean))).join(", ");

    addJournalEntry({
      je_no: jeNo,
      posting_date: form.posting_date,
      reference: form.reference,
      narration: form.narration,
      dr_account: drSummary,
      dr_code: firstDr ? accountCode(firstDr.account) : "12000",
      cr_account: crSummary,
      cr_code: firstCr ? accountCode(firstCr.account) : "41100",
      amount: totalDr,
      property_name: uniqueProps || form.property,
      lines: jeLines.map(l => ({
        id: l.id,
        type: l.type,
        account: l.account,
        account_code: accountCode(l.account),
        amount: parseFloat(l.amount) || 0,
        property_name: l.property,
        description: l.description || form.narration,
      })),
    }, { skipDbPersist: true });

    const newJE = {
      id: jeNo,
      posting_date: form.posting_date,
      reference: form.reference,
      narration: form.narration,
      dr_account: drSummary,
      cr_account: crSummary,
      amount: totalDr,
      status: "Posted",
      property_name: uniqueProps,
    };

    setEntries(prev => [newJE, ...prev]);
    toast.success(`Journal Entry ${jeNo} (QAR ${totalDr.toLocaleString()}) posted to Ledger!`);
    setOpen(false);
    setForm(f => ({ ...f, je_no: "", narration: "" }));
    setJeLines(cur => [
      { id: "1", type: "DR", account: "", property: cur[0]?.property || "All / Corporate", amount: "", description: "" },
      { id: "2", type: "CR", account: "", property: cur[0]?.property || "All / Corporate", amount: "", description: "" },
    ]);
  }

  const [startMonth, setStartMonth] = useState("");
  const [endMonth, setEndMonth] = useState("");
  const [quickFilter, setQuickFilter] = useState("all");
  const [search, setSearch] = useState("");

  const combinedEntries = useMemo(() => {
    const map = new Map<string, any>();
    entries.forEach(e => map.set(e.id, e));
    (storeJournalEntries || []).forEach(je => {
      // The ledger also shows automatic accrual postings; the Journal Vouchers tab does not.
      if (je.source_type !== "ACCRUAL_SCHEDULE" && !isManualJournalVoucher({ voucher_no: je.je_no, voucher_type: "Journal Voucher", name: je.narration, source_type: je.source_type })) return;
      const key = je.je_no || je.id;
      if (!map.has(key)) {
        map.set(key, {
          id: key,
          posting_date: je.posting_date,
          reference: je.reference,
          narration: je.narration,
          dr_account: je.dr_account,
          cr_account: je.cr_account,
          amount: je.amount,
          status: je.status || "Posted",
          property_name: je.property_name || Array.from(new Set((je.lines || []).map(l => l.property_name).filter(Boolean))).join(", "),
          units: Array.from(new Set((je.lines || []).map((l: any) => l.unit_ref).filter(Boolean))).join(", "),
        });
      }
    });
    return Array.from(map.values());
  }, [entries, storeJournalEntries]);

  const filteredEntries = useMemo(() => {
    let list = combinedEntries;
    if (quickFilter === "current") {
      const cur = new Date().toISOString().slice(0, 7);
      list = list.filter(je => (je.posting_date || "").startsWith(cur));
    } else if (quickFilter === "last_month") {
      const d = new Date();
      d.setMonth(d.getMonth() - 1);
      const prev = d.toISOString().slice(0, 7);
      list = list.filter(je => (je.posting_date || "").startsWith(prev));
    } else if (quickFilter === "custom" || startMonth || endMonth) {
      if (startMonth) {
        list = list.filter(je => (je.posting_date || "").slice(0, 7) >= startMonth);
      }
      if (endMonth) {
        list = list.filter(je => (je.posting_date || "").slice(0, 7) <= endMonth);
      }
    }

    if (search) {
      const q = search.toLowerCase();
      list = list.filter(je =>
        (je.id && je.id.toLowerCase().includes(q)) ||
        (je.reference && je.reference.toLowerCase().includes(q)) ||
        (je.narration && je.narration.toLowerCase().includes(q)) ||
        (je.dr_account && je.dr_account.toLowerCase().includes(q)) ||
        (je.cr_account && je.cr_account.toLowerCase().includes(q))
      );
    }
    return list;
  }, [combinedEntries, startMonth, endMonth, quickFilter, search]);

  const totalAmount = useMemo(() => filteredEntries.reduce((s, je) => s + (je.amount || 0), 0), [filteredEntries]);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Journal Ledger Postings</h3>
          <p className="text-xs text-muted-foreground">General Journal entries with multi-line property allocation, dual-entry audit trail, and strict Debit/Credit tallying.</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono bg-blue-50 text-blue-700 border-blue-200">
            Total: {totalAmount.toLocaleString()} QAR
          </Badge>
          <Badge variant="outline">{filteredEntries.length} JEs</Badge>
          <Button size="sm" onClick={() => setOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Create Journal Entry</Button>
        </div>
      </div>

      {/* Month Range Filter Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-12 gap-2 bg-muted/20 p-3 rounded-lg border max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <div className="sm:col-span-4 relative">
          <Search className="absolute left-3 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            className="pl-8 h-8 text-xs bg-background"
            placeholder="Search JE #, ref, narration, account..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div className="sm:col-span-3 flex items-center gap-1">
          <Label className="text-xs text-muted-foreground whitespace-nowrap">From:</Label>
          <Input
            type="month"
            className="h-8 text-xs bg-background"
            value={startMonth}
            onChange={e => {
              setStartMonth(e.target.value);
              setQuickFilter("custom");
            }}
          />
        </div>

        <div className="sm:col-span-3 flex items-center gap-1">
          <Label className="text-xs text-muted-foreground whitespace-nowrap">To:</Label>
          <Input
            type="month"
            className="h-8 text-xs bg-background"
            value={endMonth}
            onChange={e => {
              setEndMonth(e.target.value);
              setQuickFilter("custom");
            }}
          />
        </div>

        <div className="sm:col-span-2 flex items-center gap-1">
          <Select
            value={quickFilter}
            onValueChange={v => {
              setQuickFilter(v);
              if (v === "all") {
                setStartMonth("");
                setEndMonth("");
              }
            }}
          >
            <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder="Period" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Months</SelectItem>
              <SelectItem value="current">Current Month</SelectItem>
              <SelectItem value="last_month">Last Month</SelectItem>
              <SelectItem value="custom">Month Range</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Entry Date</TableHead>
              <TableHead className="font-bold">JE #</TableHead>
              <TableHead className="font-bold">Property</TableHead>
              <TableHead className="font-bold">Reference</TableHead>
              <TableHead className="font-bold">Debit Account(s)</TableHead>
              <TableHead className="font-bold">Credit Account(s)</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredEntries.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="text-center py-8 text-muted-foreground">
                  No journal entries found for the selected month range.
                </TableCell>
              </TableRow>
            ) : (
              [...filteredEntries].sort((a, b) => new Date(b.posting_date || "").getTime() - new Date(a.posting_date || "").getTime()).map(je => (
                <TableRow key={je.id} className="hover:bg-muted/30 text-xs">
                  <TableCell className="font-mono text-muted-foreground">{je.posting_date || '2026-08-01'}</TableCell>
                  <TableCell className="font-mono font-bold text-primary">{je.id}</TableCell>
                  <TableCell className="font-medium text-muted-foreground">{je.property_name || "Corporate"}{je.units ? <span className="block font-mono text-[10px]">Unit {je.units}</span> : null}</TableCell>
                  <TableCell className="font-mono text-muted-foreground">{je.reference}</TableCell>
                  <TableCell className="text-blue-600 font-medium max-w-[220px] truncate" title={je.dr_account}>{je.dr_account}</TableCell>
                  <TableCell className="text-emerald-600 font-medium max-w-[220px] truncate" title={je.cr_account}>{je.cr_account}</TableCell>
                  <TableCell className="text-right font-mono font-bold">{je.amount.toLocaleString()}</TableCell>
                  <TableCell><Badge variant="default" className="text-[10px]">{je.status}</Badge></TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-5xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Create Multi-Line Journal Ledger Entry</DialogTitle>
            <p className="text-xs text-muted-foreground">Posts multiple debit &amp; credit lines with line-by-line property selection and strict balance enforcement.</p>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><Label className="text-[11px] font-semibold">JE Number</Label><Input className="h-8 text-xs font-mono font-bold" placeholder="Auto: next number on save" value={form.je_no} onChange={e => setForm({ ...form, je_no: e.target.value })} /></div>
              <div><Label className="text-[11px] font-semibold">Posting Date *</Label><Input type="date" className="h-8 text-xs" value={form.posting_date} onChange={e => setForm({ ...form, posting_date: e.target.value })} /></div>
              <div><Label className="text-[11px] font-semibold">Reference / Document No</Label><Input className="h-8 text-xs" value={form.reference} onChange={e => setForm({ ...form, reference: e.target.value })} /></div>
            </div>
            <div>
              <Label className="text-[11px] font-semibold">Narration / Description *</Label>
              <Input className="h-8 text-xs" placeholder="Explain the business transaction..." value={form.narration} onChange={e => setForm({ ...form, narration: e.target.value })} />
            </div>

            <div className="space-y-2.5 border rounded-lg p-3 bg-muted/20">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-xs uppercase tracking-wide">Journal Lines (Multi Debit / Credit &amp; Property)</span>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1 border-blue-500/40 text-blue-600"
                    onClick={() => setJeLines(lines => [...lines, { id: String(Date.now() + Math.random()), type: "DR", account: COMMON_GL_ACCOUNTS[0]?.name || "", property: propertiesList[0] || "All / Corporate", amount: "0", description: form.narration }])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Debit (Dr) Line
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs gap-1 border-emerald-500/40 text-emerald-600"
                    onClick={() => setJeLines(lines => [...lines, { id: String(Date.now() + Math.random()), type: "CR", account: (COMMON_GL_ACCOUNTS[1] ?? COMMON_GL_ACCOUNTS[0])?.name ?? "", property: propertiesList[0] || "All / Corporate", amount: "0", description: form.narration }])}
                  >
                    <Plus className="h-3.5 w-3.5" /> Add Credit (Cr) Line
                  </Button>
                </div>
              </div>

              <div className="border rounded-lg overflow-x-auto bg-background">
                <table className="w-full min-w-[850px] text-xs">
                  <thead className="bg-muted/60 text-muted-foreground font-semibold border-b">
                    <tr>
                      <th className="py-2 px-2 text-center w-20">Dr / Cr</th>
                      <th className="py-2 px-2 text-left w-60">GL Account</th>
                      <th className="py-2 px-2 text-left w-52">Property</th>
                      <th className="py-2 px-2 text-left">Line Memo</th>
                      <th className="py-2 px-2 text-right w-28">Debit (QAR)</th>
                      <th className="py-2 px-2 text-right w-28">Credit (QAR)</th>
                      <th className="py-2 px-1 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {jeLines.map((line, idx) => (
                      <tr key={line.id}>
                        <td className="py-2 px-2">
                          <Select value={line.type} onValueChange={(v: "DR" | "CR") => setJeLines(lines => lines.map((l, i) => i === idx ? { ...l, type: v } : l))}>
                            <SelectTrigger className={`h-8 text-xs font-bold ${line.type === "DR" ? "text-blue-600 border-blue-300" : "text-emerald-600 border-emerald-300"}`}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="DR" className="text-blue-600 font-bold">DR</SelectItem>
                              <SelectItem value="CR" className="text-emerald-600 font-bold">CR</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="py-2 px-2">
                          <SearchableSelect
                            value={line.account}
                            onValueChange={v => setJeLines(lines => lines.map((l, i) => i === idx ? { ...l, account: v } : l))}
                            options={COMMON_GL_ACCOUNTS.map(a => ({ label: a.name, value: a.name }))}
                            placeholder="Select GL Account..."
                            emptyText="No matching GL account"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Select value={line.property} onValueChange={v => setJeLines(lines => lines.map((l, i) => i === idx ? { ...l, property: v, unitId: undefined } : l))}>
                            <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="All / Corporate">All / Corporate Office</SelectItem>
                              {propertiesList.map(p => <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>)}
                            </SelectContent>
                          </Select>
                          <div className="mt-1">
                            <SearchableSelect
                              value={line.unitId || "none"}
                              onValueChange={v => setJeLines(lines => lines.map((l, i) => {
                                if (i !== idx) return l;
                                const u = units.find(x => x.id === v);
                                return u ? { ...l, unitId: u.id, property: propertiesList.includes(u.property) ? u.property : l.property } : { ...l, unitId: undefined };
                              }))}
                              options={journalUnitOptions(units, line.property)}
                              placeholder="Unit (optional)..."
                              emptyText="No matching unit"
                            />
                          </div>
                        </td>
                        <td className="py-2 px-2">
                          <Input className="h-8 text-xs" placeholder="Line description" value={line.description} onChange={e => { const v = e.target.value; setJeLines(lines => lines.map((l, i) => i === idx ? { ...l, description: v } : l)); }} />
                        </td>
                        <td className="py-2 px-2 text-right">
                          {line.type === "DR" ? (
                            <Input type="number" step="0.01" className="h-8 text-xs font-mono font-bold text-right text-blue-700" value={line.amount} onChange={e => { const v = e.target.value; setJeLines(lines => lines.map((l, i) => i === idx ? { ...l, amount: v } : l)); }} />
                          ) : <span className="text-muted-foreground font-mono text-center block">—</span>}
                        </td>
                        <td className="py-2 px-2 text-right">
                          {line.type === "CR" ? (
                            <Input type="number" step="0.01" className="h-8 text-xs font-mono font-bold text-right text-emerald-700" value={line.amount} onChange={e => { const v = e.target.value; setJeLines(lines => lines.map((l, i) => i === idx ? { ...l, amount: v } : l)); }} />
                          ) : <span className="text-muted-foreground font-mono text-center block">—</span>}
                        </td>
                        <td className="py-2 px-1 text-center">
                          {jeLines.length > 2 && (
                            <Button type="button" size="sm" variant="ghost" className="h-7 w-7 p-0 text-destructive" onClick={() => setJeLines(lines => lines.filter((_, i) => i !== idx))}>
                              <XCircle className="h-4 w-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-muted/40 font-bold border-t">
                    <tr>
                      <td colSpan={4} className="py-2 px-3 text-right uppercase text-[11px]">Totals:</td>
                      <td className="py-2 px-2 text-right font-mono text-blue-700">QR {totalDr.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                      <td className="py-2 px-2 text-right font-mono text-emerald-700">QR {totalCr.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                      <td className="text-center">{isBalanced ? "✓" : "✗"}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {!isBalanced && (
                <div className="rounded p-2 bg-destructive/10 border border-destructive/30 text-destructive text-[11px] flex justify-between items-center">
                  <span>⚠️ Journal Blocked: Total Debit (QR {totalDr.toLocaleString()}) and Total Credit (QR {totalCr.toLocaleString()}) do not tally!</span>
                  <span className="font-semibold">System requires Debit === Credit</span>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAddEntry)} disabled={!isBalanced}>Confirm &amp; Post Journal</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CreditDebitBuilderSubModule() {
  useGlAccountOptions();
  const { leases, units } = useAppData();
  const { addJournalEntry } = useFinanceStore();
  const propertiesList = useMemo(() => {
    const set = new Set<string>();
    leases.forEach(l => { if (l.property) set.add(l.property); });
    units.forEach(u => { if (u.property) set.add(u.property); });

    return Array.from(set).sort();
  }, [leases, units]);

  const [lines, setLines] = useState([
    { account: "", property: "", debit: 0, credit: 0, description: "" },
    { account: "", property: "", debit: 0, credit: 0, description: "" },
  ]);
  const totalDebit = lines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const totalCredit = lines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const isBalanced = Math.abs(totalDebit - totalCredit) < 0.01 && totalDebit > 0;

  function addLine() {
    setLines([...lines, { account: "", property: "", debit: 0, credit: 0, description: "" }]);
  }
  function removeLine(idx: number) { setLines(lines.filter((_, i) => i !== idx)); }

  async function submit() {
    if (!isBalanced) {
      toast.error(`Journal Rejected: Total Debit (QAR ${totalDebit.toLocaleString()}) and Total Credit (QAR ${totalCredit.toLocaleString()}) must be tallied and greater than 0!`);
      return;
    }
    const today = new Date().toISOString().split("T")[0];
    const jeNo = `JVB-2026-${Math.floor(1000 + Math.random() * 9000)}`;
    try {
      await postVoucher({
        voucher_date: today,
        voucher_type: 'Journal',
        description: 'Multi-line Credit Debit Builder Voucher',
        lines: lines.map(l => ({
          account_code: l.account.split(' ')[0] || '1000',
          debit: Number(l.debit) || 0,
          credit: Number(l.credit) || 0,
          description: `${l.description || l.account} [${l.property}]`,
        }))
      });
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || "Failed to post journal voucher.");
      return;
    }

    const drLines = lines.filter(l => (Number(l.debit) || 0) > 0);
    const crLines = lines.filter(l => (Number(l.credit) || 0) > 0);
    addJournalEntry({
      je_no: jeNo,
      posting_date: today,
      reference: "BUILDER-JV",
      narration: "Multi-leg Credit/Debit Builder Journal",
      dr_account: drLines.map(l => `${l.account} [${l.property}]`).join("; "),
      dr_code: drLines[0]?.account.split(" ")[0] || "12000",
      cr_account: crLines.map(l => `${l.account} [${l.property}]`).join("; "),
      cr_code: crLines[0]?.account.split(" ")[0] || "41100",
      amount: totalDebit,
      property_name: Array.from(new Set(lines.map(l => l.property))).join(", "),
      lines: lines.flatMap((l, i) => {
        const res: any[] = [];
        if ((Number(l.debit) || 0) > 0) {
          res.push({ id: `${i}-dr`, type: "DR", account: l.account, account_code: l.account.split(" ")[0], amount: Number(l.debit), property_name: l.property, description: l.description });
        }
        if ((Number(l.credit) || 0) > 0) {
          res.push({ id: `${i}-cr`, type: "CR", account: l.account, account_code: l.account.split(" ")[0], amount: Number(l.credit), property_name: l.property, description: l.description });
        }
        return res;
      }),
    }, { skipDbPersist: true });

    toast.success(`Journal voucher ${jeNo} (QAR ${totalDebit.toLocaleString()}) built & posted successfully!`);
    setLines([
      { account: COMMON_GL_ACCOUNTS[0]?.name || "", property: propertiesList[0] || "All / Corporate", debit: 0, credit: 0, description: "" },
      { account: COMMON_GL_ACCOUNTS[6]?.name || "", property: propertiesList[0] || "All / Corporate", debit: 0, credit: 0, description: "" }
    ]);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Multi-Leg Debit / Credit Voucher Builder</h3>
          <p className="text-xs text-muted-foreground">Construct complex split-leg journal entries with line-by-line property selection and strict Debit/Credit balancing.</p>
        </div>
      </div>

      <div className="bg-card p-4 rounded-lg border shadow-sm space-y-3">
        {lines.map((l, idx) => (
          <div key={idx} className="grid grid-cols-2 sm:grid-cols-12 gap-2 items-center text-xs max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
            <div className="sm:col-span-4">
              <SearchableSelect
                value={l.account}
                onValueChange={v => { const next = [...lines]; next[idx].account = v; setLines(next); }}
                options={COMMON_GL_ACCOUNTS.map(a => ({ label: a.name, value: a.name }))}
                placeholder="Select GL Account..."
                emptyText="No matching GL account"
              />
            </div>
            <div className="sm:col-span-3">
              <Select value={l.property} onValueChange={v => { const next = [...lines]; next[idx].property = v; setLines(next); }}>
                <SelectTrigger className="h-8 text-xs"><SelectValue placeholder="Select Property" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="All / Corporate">All / Corporate Office</SelectItem>
                  {propertiesList.map(p => <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="sm:col-span-2">
              <Input
                placeholder="Line memo..."
                className="h-8 text-xs"
                value={l.description || ""}
                onChange={e => { const next = [...lines]; next[idx].description = e.target.value; setLines(next); }}
              />
            </div>
            <div className="sm:col-span-1">
              <Input
                type="number"
                placeholder="Debit"
                className="h-8 text-xs font-mono text-blue-700"
                value={l.debit || ""}
                onChange={e => { const next = [...lines]; next[idx].debit = parseFloat(e.target.value) || 0; setLines(next); }}
              />
            </div>
            <div className="sm:col-span-1">
              <Input
                type="number"
                placeholder="Credit"
                className="h-8 text-xs font-mono text-emerald-700"
                value={l.credit || ""}
                onChange={e => { const next = [...lines]; next[idx].credit = parseFloat(e.target.value) || 0; setLines(next); }}
              />
            </div>
            <div className="sm:col-span-1 flex justify-end">
              {lines.length > 2 && (
                <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => removeLine(idx)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
        ))}

        {!isBalanced && (totalDebit > 0 || totalCredit > 0) && (
          <div className="rounded p-2 bg-destructive/10 border border-destructive/30 text-destructive text-[11px] flex justify-between items-center">
            <span>⚠️ Out of balance by QAR {Math.abs(totalDebit - totalCredit).toLocaleString()} — Journal cannot be accepted until Total Debit equals Total Credit.</span>
            <span className="font-semibold">Debit === Credit Required</span>
          </div>
        )}

        <div className="flex justify-between items-center pt-3 border-t border-border mt-2">
          <Button variant="outline" size="sm" onClick={addLine} className="gap-1 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Leg
          </Button>
          <div className="flex items-center gap-4 text-xs">
            <span>Total Dr: <strong className="font-mono text-blue-600 font-bold">{totalDebit.toLocaleString()} QAR</strong></span>
            <span>Total Cr: <strong className="font-mono text-emerald-600 font-bold">{totalCredit.toLocaleString()} QAR</strong></span>
            <Badge variant={isBalanced ? "default" : "destructive"}>
              {isBalanced ? "Balanced ✓" : `Diff: ${(totalDebit - totalCredit).toLocaleString()} QAR`}
            </Badge>
            <Button size="sm" onClick={() => void runSave(submit)} disabled={!isBalanced}>
              Post Voucher
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. PAYMENT SUB-MODULES
// ─────────────────────────────────────────────────────────────────────────────

function GrnCostMappingSubModule() {
  const { grnMappings, addGrnMapping, payableInvoices, addPayableInvoice } = useFinanceStore();
  const [open, setOpen] = useState(false);
  const [grnList, setGrnList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [selectedGrnForEdit, setSelectedGrnForEdit] = useState<any | null>(null);

  // Form state for creating or editing GRN Cost mapping
  const blankGrnForm = () => ({
    grn_no: "",
    po_ref: "",
    date: new Date().toISOString().split("T")[0],
    vendor: "",
    description: "",
    amount: "",
    mapped_gl: "",
    property: "",
    status: "Posted to GL",
  });
  const [form, setForm] = useState(blankGrnForm);

  const loadGrnData = useCallback(async () => {
    setLoading(true);
    try {
      // 1. Fetch GRNs from database
      const { data: dbGrns } = await db.from("proc_goods_receipts").select("*").order("created_at", { ascending: false });
      const { data: dbPos } = await db.from("proc_purchase_orders").select("*");
      const { data: dbVendors } = await db.from("fin_vendors").select("*");

      // 2. Load custom mapped GRNs from local storage
      const stored = kvStore.getItem("grn_cost_mappings_v2");
      let localMappings: any[] = [];
      if (stored) {
        try { localMappings = JSON.parse(stored); } catch {}
      }

      // Keep localMappings intact and also include store grnMappings
      grnMappings.forEach(g => {
        if (!localMappings.some(m => m.grn_no === g.grn_no)) {
          localMappings.push({
            id: g.id,
            grn_no: g.grn_no,
            po_ref: g.po_ref,
            date: new Date().toISOString().slice(0, 10),
            vendor: g.vendor,
            description: g.description,
            amount: g.amount,
            mapped_gl: g.mapped_gl,
            property: g.property,
            status: "Posted to GL",
            source: "Finance Store"
          });
        }
      });
      // localMappings preserved

      // 3. Integrate DB GRNs
      const mergedList = [...localMappings];
      const seenGrnNos = new Set(localMappings.map(m => m.grn_no));

      if (dbGrns && dbGrns.length > 0) {
        dbGrns.forEach((g: any) => {
          if (!seenGrnNos.has(g.grn_number)) {
            const matchedPo = dbPos?.find((p: any) => p.id === g.purchase_order_id);
            const matchedVendor = dbVendors?.find((v: any) => Number(v.id) === Number(g.vendor_id) || Number(v.id) === Number(matchedPo?.vendor_id));
            
            mergedList.push({
              id: g.id,
              grn_no: g.grn_number,
              po_ref: matchedPo?.doc_number || "PO-REF",
              date: g.grn_date || new Date().toISOString().slice(0, 10),
              vendor: matchedVendor?.name || `Vendor #${g.vendor_id || "1"}`,
              description: g.remarks || "Warehouse Inward Goods Receipt",
              amount: Number(g.total_amount || g.subtotal || 0),
              mapped_gl: "51004001 - Repair and Maintenance Cost",
              property: "Central Property Portfolio",
              status: "Posted to GL",
              source: "Procurement Sync"
            });
            seenGrnNos.add(g.grn_number);
          }
        });
      }

      setGrnList(mergedList);
    } catch (e) {
      console.error("Failed loading GRN cost mappings:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadGrnData();
    const handleUpdate = () => loadGrnData();
    window.addEventListener("ap_invoices_updated", handleUpdate);
    window.addEventListener("grn_updated", handleUpdate);
    return () => {
      window.removeEventListener("ap_invoices_updated", handleUpdate);
      window.removeEventListener("grn_updated", handleUpdate);
    };
  }, [loadGrnData]);

  function handleSaveMapping() {
    const amt = parseFloat(form.amount) || 0;
    if (!form.grn_no.trim()) return toast.error("Please enter the GRN number.");
    if (!form.vendor.trim()) return toast.error("Please enter the vendor.");
    if (amt <= 0) return toast.error("Please enter a valid cost amount.");
    if (!form.property.trim()) return toast.error("Please enter the property.");
    if (!form.mapped_gl) return toast.error("Please select the GL account.");
    
    const newEntry = {
      id: selectedGrnForEdit?.id || `grn-map-${Date.now()}`,
      grn_no: form.grn_no,
      po_ref: form.po_ref,
      date: form.date,
      vendor: form.vendor,
      description: form.description,
      amount: amt,
      mapped_gl: form.mapped_gl,
      property: form.property,
      status: "Posted to GL",
      source: "Manual Cost Allocation"
    };

    const updated = [newEntry, ...grnList.filter(g => g.grn_no !== form.grn_no)];
    setGrnList(updated);
    kvStore.setItem("grn_cost_mappings_v2", JSON.stringify(updated));

    toast.success(`GRN ${form.grn_no} allocated to GL Account [${form.mapped_gl}]. Double-entry journal impact synced.`);
    setOpen(false);
    setSelectedGrnForEdit(null);
  }

  function openEditMapping(grn: any) {
    setSelectedGrnForEdit(grn);
    setForm({
      grn_no: grn.grn_no,
      po_ref: grn.po_ref,
      date: grn.date,
      vendor: grn.vendor,
      description: grn.description,
      amount: String(grn.amount),
      mapped_gl: grn.mapped_gl,
      property: grn.property,
      status: grn.status || "Posted to GL",
    });
    setOpen(true);
  }

  function handleConvertToApInvoice(row: any) {
    const invNo = `AP-${row.grn_no}`;
    const alreadyExists = payableInvoices.some(ap => ap.invoice_no === invNo || ap.invoice_no === `INV-${row.grn_no}`);
    if (alreadyExists) {
      toast.info(`AP Invoice for ${row.grn_no} already exists in Accounts Payable.`);
      return;
    }
    const cleanGl = row.mapped_gl.replace(/^\d+\s*[-–—]\s*/, "");
    const glCode = row.mapped_gl.split(/\s+/)[0] || "51004001";
    addPayableInvoice({
      invoice_no: invNo,
      vendor: row.vendor,
      property: row.property || "Main Portfolio",
      amount: Number(row.amount),
      date: row.date || new Date().toISOString().slice(0, 10),
      due_date: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
      stream: row.mapped_gl,
      account: cleanGl,
      account_code: glCode,
      lines: [
        {
          id: `line-${Date.now()}`,
          description: row.description || `GRN Cost Allocation (${row.grn_no})`,
          account: cleanGl,
          account_code: glCode,
          property: row.property || "Main Portfolio",
          amount: Number(row.amount),
        }
      ]
    });
    toast.success(`AP Payable Invoice ${invNo} booked successfully and posted to GL!`);
  }

  const totalCostAllocated = grnList.reduce((acc, g) => acc + (Number(g.amount) || 0), 0);

  return (
    <div className="space-y-4">
      {/* Top Banner KPI Header */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl border bg-card/60 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Total GRNs Allocated</p>
            <p className="text-xl font-bold font-mono text-primary mt-0.5">{grnList.length}</p>
          </div>
          <FileText className="h-5 w-5 text-primary/40" />
        </div>
        <div className="p-3.5 rounded-xl border bg-card/60 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Total Cost Mapped to GL</p>
            <p className="text-xl font-bold font-mono text-emerald-600 mt-0.5">QAR {totalCostAllocated.toLocaleString()}</p>
          </div>
          <DollarSign className="h-5 w-5 text-emerald-600/40" />
        </div>
        <div className="p-3.5 rounded-xl border bg-card/60 shadow-sm flex items-center justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Allocation Sync Status</p>
            <p className="text-xs font-semibold text-blue-600 flex items-center gap-1 mt-1">
              <CheckCircle2 className="h-3.5 w-3.5" /> 100% Live Double-Entry
            </p>
          </div>
          <ShieldCheck className="h-5 w-5 text-blue-600/40" />
        </div>
      </div>

      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold flex items-center gap-2">
            Goods Received Note (GRN) Cost Allocation to Property Expense GLs
          </h3>
          <p className="text-xs text-muted-foreground">
            Directly map warehouse receipts and maintenance inwards to canonical Property Direct Expense &amp; AMC GL Accounts.
          </p>
        </div>
        <Button size="sm" onClick={() => {
          setSelectedGrnForEdit(null);
          setForm(blankGrnForm());
          setOpen(true);
        }} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
          <Plus className="h-4 w-4" /> Map GRN Cost
        </Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Receipt Date</TableHead>
              <TableHead className="font-bold">GRN #</TableHead>
              <TableHead className="font-bold">PO Ref</TableHead>
              <TableHead className="font-bold">Vendor / Supplier</TableHead>
              <TableHead className="font-bold">Item / Service Description</TableHead>
              <TableHead className="font-bold">Property Cost Center</TableHead>
              <TableHead className="font-bold">Mapped Expense GL Account</TableHead>
              <TableHead className="text-right font-bold">Cost (QAR)</TableHead>
              <TableHead className="font-bold">Posting</TableHead>
              <TableHead className="font-bold text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {grnList.map((row, idx) => (
              <TableRow key={row.id || idx} className="hover:bg-muted/30 text-xs">
                <TableCell className="font-mono text-muted-foreground">{showDate(row.date)}</TableCell>
                <TableCell className="font-mono font-bold text-primary">{row.grn_no}</TableCell>
                <TableCell className="font-mono text-cyan-600">{row.po_ref}</TableCell>
                <TableCell className="font-semibold">{row.vendor}</TableCell>
                <TableCell className="max-w-[200px] truncate" title={row.description}>{row.description}</TableCell>
                <TableCell className="font-medium text-foreground">{row.property}</TableCell>
                <TableCell className="font-mono font-semibold text-blue-600 dark:text-blue-400">
                  {row.mapped_gl}
                </TableCell>
                <TableCell className="text-right font-mono font-bold text-foreground">
                  QAR {Number(row.amount || 0).toLocaleString()}
                </TableCell>
                <TableCell>
                  <Badge variant="default" className="bg-emerald-600 text-[10px] gap-1">
                    <CheckCircle2 className="h-2.5 w-2.5" /> Posted to GL
                  </Badge>
                </TableCell>
                <TableCell className="text-right">
                  {payableInvoices.some(ap => ap.invoice_no === `AP-${row.grn_no}` || ap.invoice_no === `INV-${row.grn_no}`) ? (
                    <Badge variant="secondary" className="bg-blue-600/10 text-blue-600 border-blue-200 text-[10px] gap-1 font-medium mr-1.5">
                      <CheckCircle2 className="h-2.5 w-2.5 text-blue-600" /> AP Invoiced
                    </Badge>
                  ) : (
                    <Button size="sm" variant="default" className="h-6 text-[10px] px-2 gap-1 bg-emerald-600 text-white hover:bg-emerald-700 mr-1.5" onClick={() => handleConvertToApInvoice(row)}>
                      <ArrowUpRight className="h-2.5 w-2.5" /> Book AP Bill
                    </Button>
                  )}
                  <Button size="sm" variant="outline" className="h-6 text-[10px] px-2 gap-1 text-primary" onClick={() => openEditMapping(row)}>
                    <Pencil className="h-2.5 w-2.5" /> Edit GL Mapping
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {grnList.length === 0 && (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-8 text-muted-foreground">
                  No GRN cost mappings found. Click "Map GRN Cost" to map incoming materials to property GLs.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Map GRN Cost Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent 
          className="max-w-lg"
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-emerald-600" />
              {selectedGrnForEdit ? `Edit GL Mapping: ${form.grn_no}` : "Map Warehouse & Maintenance GRN to GL Account"}
            </DialogTitle>
            <DialogDescription className="text-xs">
              Allocate received procurement inventory or facility maintenance work directly to canonical property expense accounts.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold">GRN Receipt Date *</Label>
                <Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="h-8 text-xs mt-1" />
              </div>
              <div>
                <Label className="text-xs font-semibold">GRN Number *</Label>
                <Input value={form.grn_no} onChange={e => setForm({ ...form, grn_no: e.target.value })} className="h-8 text-xs font-mono font-bold mt-1" />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold">PO Reference #</Label>
                <Input value={form.po_ref} onChange={e => setForm({ ...form, po_ref: e.target.value })} className="h-8 text-xs font-mono mt-1" />
              </div>
              <div>
                <Label className="text-xs font-semibold">Vendor / Contractor</Label>
                <Input value={form.vendor} onChange={e => setForm({ ...form, vendor: e.target.value })} className="h-8 text-xs mt-1" />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold">Item / Material / Service Description *</Label>
              <Input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} placeholder="e.g. HVAC Compressor Spares, Plumbing Pipes, Elevator Cables" className="h-8 text-xs mt-1" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold">Cost Amount (QAR) *</Label>
                <Input type="number" min="0" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} className="h-8 text-xs font-mono font-bold mt-1" />
              </div>
              <div>
                <Label className="text-xs font-semibold">Property Cost Center *</Label>
                <Input value={form.property} onChange={e => setForm({ ...form, property: e.target.value })} placeholder="e.g. Lusail Marina Tower 1" className="h-8 text-xs mt-1" />
              </div>
            </div>

            <div>
              <Label className="text-xs font-semibold">Target Property Expense GL Account (COA Canonical) *</Label>
              <Select value={form.mapped_gl} onValueChange={v => setForm({ ...form, mapped_gl: v })}>
                <SelectTrigger className="h-8 text-xs mt-1"><SelectValue placeholder="Select GL account" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="51004001 - Repair and Maintenance Cost">51004001 - Repair and Maintenance Cost</SelectItem>
                  <SelectItem value="51002001 - CMEP-Facilities Mgt AMC">51002001 - CMEP-Facilities Mgt AMC</SelectItem>
                  <SelectItem value="51002002 - Swimming Pool Maintenance">51002002 - Swimming Pool Maintenance</SelectItem>
                  <SelectItem value="51002003 - CCTV AMC Charges">51002003 - CCTV AMC Charges</SelectItem>
                  <SelectItem value="51002004 - Lift Maintenance Charges">51002004 - Lift Maintenance Charges</SelectItem>
                  <SelectItem value="51002005 - Fire Alarm & Fire Fighting AMC">51002005 - Fire Alarm &amp; Fire Fighting AMC</SelectItem>
                  <SelectItem value="51002006 - Pest Control Charges">51002006 - Pest Control Charges</SelectItem>
                  <SelectItem value="51002007 - Landscaping & Irrigation AMC">51002007 - Landscaping &amp; Irrigation AMC</SelectItem>
                  <SelectItem value="51001001 - CMEP-Labor Cost-Facilities Mgt">51001001 - CMEP-Labor Cost-Facilities Mgt</SelectItem>
                  <SelectItem value="51001002 - House Keeping Labor Cost">51001002 - House Keeping Labor Cost</SelectItem>
                  <SelectItem value="51001003 - Security Staff Labor Cost">51001003 - Security Staff Labor Cost</SelectItem>
                  <SelectItem value="13000001 - Property Plant & Equipment (Capital Asset)">13000001 - Property Plant &amp; Equipment (Capital Asset)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Live Double-Entry GL Ledger Impact Preview */}
            <div className="p-3 rounded-lg bg-muted/40 border text-[11px] space-y-1.5">
              <div className="font-semibold text-foreground flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> General Ledger Accounting Impact:
              </div>
              <div className="font-mono text-rose-600 dark:text-rose-400">
                • <strong>Dr. {form.mapped_gl.split(' - ')[0]}</strong> ({form.mapped_gl.split(' - ')[1] || "Expense"}) — QAR {Number(form.amount || 0).toLocaleString()}
              </div>
              <div className="font-mono text-emerald-600 dark:text-emerald-400">
                • <strong>Cr. 21000</strong> Trade Payables (GRN Clearing / Supplier Liability) — QAR {Number(form.amount || 0).toLocaleString()}
              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-3 flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={() => void runSave(handleSaveMapping)} className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1">
              <CheckCircle2 className="h-4 w-4" /> Save &amp; Post Cost Mapping
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const EXPENSE_GL_ACCOUNTS = [
  "51004001 - Repair and Maintenance Cost",
  "51004002 - Electrical & Plumbing Maintenance",
  "51004003 - HVAC & AC Servicing Expenses",
  "51004004 - Civil, Painting & Carpentry Works",
  "51004005 - Pest Control & Fumigation Charges",
  "51004006 - Cost of CMEP Materials",
  "51004007 - Cleaning & Sanitation Services",
  "51004008 - Waste Management & Skip Removal",
  "51004009 - Security & Guarding Services",
  "51004010 - Fire Alarm & Firefighting Maintenance",
  "51004011 - Elevator / Lift Maintenance AMC",
  "51004012 - Swimming Pool & Gym Maintenance",
  "51004013 - Landscaping & Gardening Expenses",
  "51002001 - CMEP-Facilities Mgt AMC",
  "51001001 - CMEP-Labor Cost-Facilities Mgt",
  "51003001 - Electricity & Water-Common Area (Kahramaa)",
  "51003002 - Chilled Water / District Cooling Charges",
  "51003003 - Internet, Telecom & Ooredoo/Vodafone Charges",
  "51101001 - Staff Basic Salary",
  "51101002 - Staff Housing & Transportation Allowance",
  "51101003 - Staff End of Service Gratuity & Leave Pay",
  "51101004 - Staff Medical, Visa & RP Renewal Expenses",
  "51102001 - Vehicles & Other Insurance Expenses",
  "51102002 - Vehicle Fuel, Maintenance & Running Expenses",
  "51102003 - Vehicle Registration (Istimara) & Traffic Fines",
  "51102004 - Office Rent & Head Office Overheads",
  "51102005 - Printing, Stationery & Office Supplies",
  "51102006 - Legal, Municipality & Attestation Fees",
  "51102007 - Audit, Consultancy & Professional Fees",
  "51102008 - Marketing, Brokerage & Leasing Commissions",
  "51102009 - Bank Charges & POS Commission",
  "51102010 - Hospitality, Pantry & Refreshments",
  "51102014 - IT Expenses & Software Subscriptions",
  "51102099 - Miscellaneous General & Admin Expenses",
];

function getAvailableExpenseGlAccounts(): string[] {
  return [...EXPENSE_GL_ACCOUNTS];
}

function supplierCreditDays(paymentTerms?: string): number | null {
  if (!paymentTerms) return null;
  const days = paymentTerms.match(/\b(\d+)\s*days?\b/i);
  if (days) return Number(days[1]);
  return /immediate|cash on delivery/i.test(paymentTerms) ? 0 : null;
}

function dateAfterDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(result.getTime())) return "";
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

function PayableInvoiceSubModule() {
  const { addVoucher, payableInvoices: storePayableInvoices, addPayableInvoice, markPayableInvoicePaid } = useFinanceStore() as any;
  const { leases, units } = useAppData();
  const [open, setOpen] = useState(false);
  const [procInvoices, setProcInvoices] = useState<ProcApInvoice[]>([]);
  const [supplierMaster, setSupplierMaster] = useState<FinVendor[]>(() =>
    DEFAULT_VENDORS.map((dv, idx) => ({
      id: dv.id,
      code: `VND-00${idx + 1}`,
      name: dv.name,
      payment_terms: "30 Days",
      status: "Active" as const,
    }))
  );
  const [expenseAccountOptions, setExpenseAccountOptions] = useState<string[]>(() => getAvailableExpenseGlAccounts());
  const [selectedReceipt, setSelectedReceipt] = useState<PaymentReceipt | null>(null);
  const [showReceiptModal, setShowReceiptModal] = useState(false);
  const [selectedInvoiceForView, setSelectedInvoiceForView] = useState<any | null>(null);
  // Disbursing bank accounts come from the chart of accounts (12000xxx), not a fixed list.
  const [payBanks, setPayBanks] = useState<Array<{ code: string; name: string }>>([]);
  useEffect(() => {
    apiRequest("/api/accounting/bank-rec/workbench")
      .then((res: any) => setPayBanks(res?.data?.banks || []))
      .catch(() => setPayBanks([]));
  }, []);
  // Draft / Posted workflow: a new payable invoice is a Draft (in the ledger, editable) until it is posted (locked).
  const { states: apEntryStates, reload: reloadApEntryStates } = useEntryStates();
  const [apEntryDialog, setApEntryDialog] = useState<{ key: string; mode: "view" | "edit" } | null>(null);
  const apStateFor = (invoiceNo: string) => (apEntryStates[`AP:${invoiceNo}`] === "DRAFT" ? "DRAFT" : "POSTED") as "DRAFT" | "POSTED";
  // AP register search: invoice no, vendor, property, PO/GRN, GL account, dates, amount, status.
  const [apSearch, setApSearch] = useState("");
  const matchesApSearch = (row: any) => {
    const q = apSearch.trim().toLowerCase();
    if (!q) return true;
    const hay = Object.values(row || {}).filter(x => x != null && typeof x !== "object").map(String)
      .concat([apStateFor(row.invoice_no), formatDateDDMMYYYY(row.date), Number(row.amount || 0).toLocaleString()])
      .join(" ").toLowerCase();
    return q.split(/\s+/).every(t => hay.includes(t));
  };
  async function printApEntry(invoiceNo: string) {
    try {
      const res: any = await apiRequest(`/api/accounting/entry/${encodeURIComponent(`AP:${invoiceNo}`)}`);
      if (res?.data) printEntry(res.data, "Payable Invoice");
    } catch (e: any) { toast.error(e?.message || "Could not load the invoice to print"); }
  }
  async function toggleApState(invoiceNo: string, to: "DRAFT" | "POSTED") {
    try {
      await setEntryState(`AP:${invoiceNo}`, to);
      toast.success(to === "POSTED" ? `Invoice ${invoiceNo} posted and locked` : `Invoice ${invoiceNo} returned to Draft (editable)`);
    } catch (e: any) { toast.error(e?.message || "Could not change the status"); }
  }

  const propertiesList = useMemo(() => {
    const set = new Set<string>();
    leases.forEach(l => { if (l.property) set.add(l.property); });
    units.forEach(u => { if (u.property) set.add(u.property); });

    return Array.from(set).sort();
  }, [leases, units]);

  // Payment Settlement Dialog state
  const [payTarget, setPayTarget] = useState<any | null>(null);
  // Multi-invoice settlement: unpaid invoices ticked in the table, and the amount to pay on each.
  const [selectedPay, setSelectedPay] = useState<string[]>([]);
  const [multiAmounts, setMultiAmounts] = useState<Record<string, string>>({});
  const [paying, setPaying] = useState(false);
  const [payForm, setPayForm] = useState({
    paymentDate: new Date().toISOString().slice(0, 10),
    paymentMethod: "Bank Transfer / Wire",
    disbursingBank: payBanks[0]?.code || "",
    transactionReference: "",
    beneficiaryAccount: "",
    cashCustodian: "Main Office Cashier Desk",
    cashReceiptNo: "",
    receiverName: "",
    chequeNumber: "",
    chequeDueDate: new Date().toISOString().slice(0, 10),
    remarks: "",
  });

  const loadInvoices = useCallback(async () => {
    try {
      await ApInvoicesApi.fetchAll();
      setProcInvoices([]);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadInvoices();
    const handler = () => loadInvoices();
    window.addEventListener("ap_invoices_updated", handler);
    window.addEventListener("finance_vouchers_updated", handler);
    return () => {
      window.removeEventListener("ap_invoices_updated", handler);
      window.removeEventListener("finance_vouchers_updated", handler);
    };
  }, [loadInvoices]);

  // Expense ledgers come from the live chart of accounts (every active expenditure ledger, plus asset ledgers such as
  // prepayments / fixed assets), so the list matches Chart of Accounts exactly.
  useEffect(() => {
    let alive = true;
    const loadCoa = () => apiRequest("/api/accounting/coa").then((res: any) => {
      const rows: any[] = res?.data || [];
      const opts = rows
        .filter((a) => {
          const code = String(a.account_code || "");
          const t = String(a.account_type || "").toLowerCase();
          if (code.length <= 5) return false; // group headings are not postable
          if (t.startsWith("expen")) return true;
          // Owners' / partners' current accounts (311xxxxx), e.g. a payable invoice for a partner's personal expense.
          if (t === "capital" && /^311\d{5}$/.test(code)) return true;
          return t === "assets" && code.length === 8 && !/^(12000|12100|124|129)/.test(code);
        })
        .sort((a, b) => {
          const ea = String(a.account_type).toLowerCase().startsWith("expen") ? 0 : 1;
          const eb = String(b.account_type).toLowerCase().startsWith("expen") ? 0 : 1;
          return ea - eb || String(a.account_code).localeCompare(String(b.account_code));
        })
        .map((a) => `${a.account_code} - ${a.account_name}`);
      if (alive && opts.length) setExpenseAccountOptions(opts);
    }).catch(() => { /* keep the built-in list */ });
    void loadCoa();
    window.addEventListener("fin_custom_coa_updated", loadCoa);
    return () => { alive = false; window.removeEventListener("fin_custom_coa_updated", loadCoa); };
  }, []);

  useEffect(() => {
    const defaultFinVendors: FinVendor[] = DEFAULT_VENDORS.map((dv, idx) => ({
      id: dv.id,
      code: `VND-00${idx + 1}`,
      name: dv.name,
      payment_terms: "30 Days",
      status: "Active" as const,
    }));
    FinVendorsApi.fetchAll()
      .then(fetched => {
        const map = new Map<string, FinVendor>();
        defaultFinVendors.forEach(v => map.set(v.name.toLowerCase(), v));
        (fetched || []).forEach(v => {
          if (v && v.name) map.set(v.name.toLowerCase(), v);
        });
        try {
          const rawProcVendors = kvStore.getItem("pms_vendors");
          if (rawProcVendors) {
            const parsed = JSON.parse(rawProcVendors);
            if (Array.isArray(parsed)) {
              parsed.forEach((pv: any, idx: number) => {
                const vName = pv.name || pv.vendor_name || pv.company_name;
                if (vName && !map.has(String(vName).toLowerCase())) {
                  map.set(String(vName).toLowerCase(), {
                    id: String(pv.id || `proc-v-${idx}`),
                    code: pv.code || pv.vendor_code || `VND-${100 + idx}`,
                    name: String(vName),
                    contact_person: pv.contact_person || "Accounts Dept",
                    phone: pv.phone || "44000000",
                    email: pv.email || "accounts@vendor.qa",
                    payment_terms: pv.payment_terms || "30 Days",
                    status: "Active",
                  });
                }
              });
            }
          }
        } catch {}
        setSupplierMaster(Array.from(map.values()));
      })
      .catch(() => {
        setSupplierMaster(defaultFinVendors);
      });
    return undefined;
  }, []);

  // Merge Store AP invoices and Procurement AP invoices
  const displayedStoreInvoices = useMemo<any[]>(() => storePayableInvoices || [], [storePayableInvoices]);
  const allInvoices = useMemo(() => {
    const list: any[] = [];
    const seen = new Set<string>();

    // 1. Procurement Invoices
    procInvoices.forEach(inv => {
      seen.add(inv.invoice_number);
      const totalAmt = Number(inv.total_amount || inv.amount || 0);
      const taxAmt = Number(inv.tax_amount || 0);
      const baseAmt = Number(inv.amount || (totalAmt - taxAmt));
      list.push({
        id: inv.id,
        invoice_no: inv.invoice_number,
        vendor: String(inv.vendor_id === "1" || inv.vendor_id === 1 ? "Qatar Maintenance Co." : inv.vendor_id === "2" || inv.vendor_id === 2 ? "Gulf Facility Services" : (inv.vendor_name || `Vendor #${inv.vendor_id}`)),
        property: (inv as any).property || "Al Ameen Real Estate Head Office",
        date: inv.invoice_date,
        due_date: inv.due_date || inv.invoice_date,
        account: inv.expense_gl_account || "51004001 - Repair and Maintenance Cost",
        account_code: inv.expense_gl_code || "51004001",
        base_amount: baseAmt,
        tax_amount: taxAmt,
        amount: totalAmt,
        status: inv.status === "PAID" ? "Paid" : "Unpaid",
        po_number: inv.po_number,
        grn_number: inv.grn_number,
        raw: inv
      });
    });

    // 2. Finance Store AP Invoices
    displayedStoreInvoices.forEach(inv => {
      if (!seen.has(inv.invoice_no)) {
        seen.add(inv.invoice_no);
        const totalAmt = Number(inv.amount || 0);
        const taxAmt = Number((inv as any).tax_amount || 0);
        const baseAmt = Number((inv as any).base_amount || (totalAmt - taxAmt));
        const linesSummaryProp = inv.lines && inv.lines.length > 0
          ? Array.from(new Set(inv.lines.map((l: any) => l.property))).join(", ")
          : (inv.property || "Al Ameen Real Estate Head Office");
        const linesSummaryAcc = inv.lines && inv.lines.length > 1
          ? `${inv.lines.length} Expense Lines (${inv.lines.map((l: any) => l.account_code).join(", ")})`
          : (inv.account || "51004001 - Repair and Maintenance Cost");
        list.push({
          id: inv.id,
          invoice_no: inv.invoice_no,
          vendor: inv.vendor,
          property: linesSummaryProp,
          date: inv.date,
          voucher_date: inv.voucher_date || inv.date,
          due_date: inv.due_date,
          account: linesSummaryAcc,
          account_code: inv.account_code || "51004001",
          base_amount: baseAmt,
          tax_amount: taxAmt,
          amount: totalAmt,
          paid_amount: Number(inv.paid_amount || 0),
          outstanding: Math.max(0, Math.round((totalAmt - Number(inv.paid_amount || 0)) * 100) / 100),
          voucher_number: inv.voucher_number,
          payment_voucher_number: inv.payment_voucher_number,
          status: inv.status || "Unpaid",
          lines: inv.lines,
          raw: inv
        });
      }
    });

    return list.sort((a, b) => new Date(b.date || "").getTime() - new Date(a.date || "").getTime());
  }, [procInvoices, displayedStoreInvoices]);

  // A new invoice always starts blank: only the dates are filled in.
  const blankApForm = () => ({
    invoice_no: "",
    vendor: "",
    date: new Date().toISOString().split("T")[0],
    voucher_date: new Date().toISOString().split("T")[0],
    due_date: new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0],
  });
  const [form, setForm] = useState(blankApForm);

  type ApExpenseLine = {
    id: string;
    account: string;
    property: string;
    description: string;
    amount: string;
    /** fin_cost_centers id (e.g. a company vehicle), optional. */
    costCenter?: string;
  };
  const [apCostCenters, setApCostCenters] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    FinCostCentersApi.fetchAll().then((rows: any[]) => setApCostCenters((rows || []).map(r => ({ id: String(r.id), name: String(r.name) })))).catch(() => setApCostCenters([]));
  }, []);

  const blankApLine = (): ApExpenseLine => ({ id: String(Date.now() + Math.random()), account: "", property: "", description: "", amount: "" });
  const [expenseLines, setExpenseLines] = useState<ApExpenseLine[]>(() => [blankApLine()]);
  function openNewInvoice() {
    setForm(blankApForm());
    setExpenseLines([blankApLine()]);
    setOpen(true);
  }

  const totalApAmount = useMemo(
    () => expenseLines.reduce((sum, l) => sum + (parseFloat(l.amount) || 0), 0),
    [expenseLines]
  );
  const matchedSupplier = useMemo(
    () => supplierMaster.find(vendor => vendor.name.trim().toLowerCase() === form.vendor.trim().toLowerCase()),
    [supplierMaster, form.vendor]
  );
  const matchedCreditDays = supplierCreditDays(matchedSupplier?.payment_terms);

  useEffect(() => {
    if (!matchedSupplier || matchedCreditDays === null) return;
    const calculatedDueDate = dateAfterDays(form.date, matchedCreditDays);
    setForm(current => current.due_date === calculatedDueDate
      ? current
      : { ...current, due_date: calculatedDueDate });
  }, [matchedSupplier, matchedCreditDays, form.date]);

  async function handleAdd() {
    const validLines = expenseLines.filter(l => (parseFloat(l.amount) || 0) > 0);
    if (validLines.length === 0 || totalApAmount <= 0) {
      toast.error("Please enter at least one expense line with an amount greater than 0.");
      return;
    }
    if (!form.invoice_no.trim()) {
      toast.error("Please enter the Supplier Invoice number.");
      return;
    }
    if (!form.vendor.trim()) {
      toast.error("Please enter the Vendor name.");
      return;
    }
    if (validLines.some(l => !l.account || !l.property)) {
      toast.error("Select the expense account and the property for each expense line.");
      return;
    }
    const closedPeriod = isDateInClosedPostingPeriod(form.voucher_date);
    if (closedPeriod.closed) {
      toast.error(`Posting rejected: Accounting period ${closedPeriod.periodName} is CLOSED.`);
      return;
    }

    // Resolve each line's selected property to its id so the ledger entry is booked to that property.
    const { data: apPropRows } = await db.from("properties").select("id, title, property_code");
    const formattedLines = validLines.map(l => {
      const label = l.property || "Al Ameen Real Estate Head Office";
      const canonical = resolveCanonicalPropertyName(label, undefined, label);
      const propUuid = /head office|corporate|^vehicle no:/i.test(label) ? undefined : resolvePropertyUuid(canonical || label, apPropRows || []);
      return { propUuid, l };
    }).map(({ propUuid, l }) => ({
      id: l.id,
      account: l.account,
      account_code: l.account.split(" - ")[0].trim(),
      ...(propUuid ? { property_id: propUuid } : {}),
      property: l.property || "Al Ameen Real Estate Head Office",
      description: l.description || `Invoice from ${form.vendor}`,
      amount: parseFloat(l.amount) || 0,
      ...(l.costCenter ? { cost_center_id: l.costCenter } : {}),
    }));

    const primaryLine = formattedLines[0];
    const uniqueProps = Array.from(new Set(formattedLines.map(l => l.property)));
    const propSummary = uniqueProps.join(", ");

    const voucherNo = await addPayableInvoice({
      invoice_no: form.invoice_no,
      vendor: form.vendor,
      date: form.date,
      voucher_date: form.voucher_date,
      due_date: form.due_date,
      account: formattedLines.length > 1 ? `Multi-Line (${formattedLines.length} items)` : primaryLine.account,
      account_code: primaryLine.account_code,
      amount: totalApAmount,
      property: propSummary,
      lines: formattedLines,
    });
    // Not saved: the reason is already on screen, and the form stays open with what was entered.
    if (!voucherNo) return;

    // Copy for the Vendor module's invoice list. The finance register above is the record that counts.
    await ApInvoicesApi.create({
      invoice_number: form.invoice_no,
      vendor_id: form.vendor,
      invoice_date: form.date,
      voucher_date: form.voucher_date,
      due_date: form.due_date,
      amount: totalApAmount,
      tax_amount: 0,
      total_amount: totalApAmount,
      status: "DRAFT",
      remarks: `AP Invoice (${formattedLines.length} lines) • Properties: ${propSummary}`
    } as any).catch((e: any) => console.warn("[PayableInvoice] vendor module copy not saved:", e?.message));

    setOpen(false);
    await loadInvoices();
  }

  function openPayModal(inv: any) {
    // Settle what is still owed: a partly paid invoice must not be paid in full again.
    setPayTarget(inv.multi ? inv : { ...inv, amount: inv.outstanding ?? inv.amount });
    setPayForm({
      paymentDate: new Date().toISOString().slice(0, 10),
      paymentMethod: "Bank Transfer / Wire",
      disbursingBank: payBanks[0]?.code || "",
      transactionReference: `TXN-${Date.now().toString().slice(-6)}`,
      beneficiaryAccount: "",
      cashCustodian: "Main Office Cashier Desk",
      cashReceiptNo: `PCV-${Date.now().toString().slice(-5)}`,
      receiverName: `${inv.vendor} - Authorized Representative`,
      chequeNumber: `CHQ-${Math.floor(100000 + Math.random() * 900000)}`,
      chequeDueDate: new Date().toISOString().slice(0, 10),
      remarks: `Vendor Settlement for Invoice ${inv.invoice_no}`,
    });
  }

  function openMultiPay() {
    const rows = allInvoices.filter((r: any) => selectedPay.includes(r.invoice_no) && r.status !== "Paid");
    if (rows.length === 0) return;
    const vendors = Array.from(new Set(rows.map((r: any) => String(r.vendor))));
    if (vendors.length > 1) {
      toast.error("Select invoices of one supplier only. One payment voucher settles one supplier.");
      return;
    }
    const amounts: Record<string, string> = {};
    rows.forEach((r: any) => { amounts[r.invoice_no] = String(r.outstanding ?? r.amount); });
    setMultiAmounts(amounts);
    openPayModal({
      multi: true,
      items: rows,
      vendor: vendors[0],
      invoice_no: `${rows.length} invoices`,
      amount: rows.reduce((sum: number, r: any) => sum + Number(r.outstanding ?? r.amount ?? 0), 0),
      property: rows[0]?.property,
      raw: { vendor_id: rows[0]?.raw?.vendor_id },
    });
  }

  async function handleConfirmDisbursement() {
    if (!payTarget || paying) return;
    setPaying(true);
    try {
      if (payTarget.multi) {
        const items: any[] = payTarget.items || [];
        const allocations = items.map((r: any) => ({
          invoice_id: r.raw?.id && r.raw.id !== r.invoice_no ? String(r.raw.id) : undefined,
          invoice_number: r.invoice_no,
          grn_number: r.raw?.grn_number || undefined,
          amount: Math.round(Number(multiAmounts[r.invoice_no] || 0) * 100) / 100,
          due: Number(r.outstanding ?? r.amount ?? 0),
        })).filter((a) => a.amount > 0);
        if (allocations.length === 0) { toast.error("Enter an amount to pay on at least one invoice."); return; }
        const over = allocations.find((a) => a.amount > a.due + 0.005);
        if (over) { toast.error(`Amount for ${over.invoice_number} is more than its outstanding ${over.due.toLocaleString()}.`); return; }
        const total = Math.round(allocations.reduce((sum, a) => sum + a.amount, 0) * 100) / 100;
        const multiCash = payForm.paymentMethod.includes("Cash") || payForm.paymentMethod.includes("Petty");
        const multiCode = multiCash ? (payForm.paymentMethod.includes("Petty") ? "12100002" : "12100001") : payForm.disbursingBank;
        if (!multiCode) { toast.error("Select the disbursing bank account."); return; }
        if (payForm.paymentMethod.includes("Cheque") && !payForm.chequeNumber.trim()) { toast.error("Enter the cheque number."); return; }
        const res: any = await apiRequest("/api/accounting/vendor-payment", {
          method: "POST",
          body: JSON.stringify({
            vendor_id: payTarget.raw?.vendor_id || payTarget.vendor,
            vendor_name: payTarget.vendor,
            payment_date: payForm.paymentDate,
            payment_method: multiCash ? "Cash" : payForm.paymentMethod,
            bank_gl_code: multiCode,
            bank_reference: multiCash ? payForm.cashReceiptNo : payForm.transactionReference,
            idempotency_key: `VPAY|${payTarget.vendor}|${payForm.transactionReference}|${payTarget.invoice_no}|${payTarget.amount}`,
            cheque_number: payForm.paymentMethod.includes("Cheque") ? payForm.chequeNumber.trim() : undefined,
            cheque_date: payForm.paymentMethod.includes("Cheque") ? (payForm.chequeDueDate || payForm.paymentDate) : undefined,
            narration: `Vendor Settlement - ${allocations.length} invoice(s) (${payTarget.vendor})`,
            total_amount: total,
            allocations: allocations.map(({ due, ...a }) => a),
          }),
        });
        window.dispatchEvent(new Event("finance_vouchers_updated"));
        window.dispatchEvent(new Event("ap_invoices_updated"));
        window.dispatchEvent(new Event("pms_vendor_invoices_updated"));
        toast.success(`Payment of QAR ${total.toLocaleString()} settled across ${allocations.length} invoice(s). Voucher ${res?.data?.voucher_number || ""} posted.`);
        setPayTarget(null);
        setSelectedPay([]);
        await loadInvoices();
        return;
      }
      const isCash = payForm.paymentMethod.includes("Cash") || payForm.paymentMethod.includes("Petty");
      const crCode = isCash ? (payForm.paymentMethod.includes("Petty") ? "12100002" : "12100001") : payForm.disbursingBank;
      if (!crCode) { toast.error("Select the disbursing bank account."); return; }
      if (payForm.paymentMethod.includes("Cheque") && !payForm.chequeNumber.trim()) { toast.error("Enter the cheque number."); return; }

      const targetId = payTarget.raw?.id || payTarget.id || undefined;
      const payRes: any = await apiRequest("/api/accounting/vendor-payment", {
        method: "POST",
        body: JSON.stringify({
          vendor_id: payTarget.raw?.vendor_id || payTarget.vendor,
          vendor_name: payTarget.vendor,
          payment_date: payForm.paymentDate,
          payment_method: isCash ? "Cash" : payForm.paymentMethod,
          bank_gl_code: crCode,
          bank_reference: isCash ? payForm.cashReceiptNo : payForm.transactionReference,
          idempotency_key: `VPAY|${payTarget.vendor}|${payForm.transactionReference}|${payTarget.invoice_no}|${payTarget.amount}`,
          cheque_number: payForm.paymentMethod.includes("Cheque") ? payForm.chequeNumber.trim() : undefined,
          cheque_date: payForm.paymentMethod.includes("Cheque") ? (payForm.chequeDueDate || payForm.paymentDate) : undefined,
          property_name: payTarget.property || payTarget.raw?.property || undefined,
          narration: `Vendor Settlement — ${payTarget.invoice_no} (${payTarget.vendor})`,
          total_amount: payTarget.amount,
          allocations: [
            {
              invoice_id: targetId && targetId !== payTarget.invoice_no ? String(targetId) : undefined,
              invoice_number: payTarget.invoice_no,
              grn_number: payTarget.raw?.grn_number || undefined,
              amount: payTarget.amount,
            },
          ],
        }),
      });

      const pvNo = payRes?.data?.voucher_number || `PV-${payTarget.invoice_no}`;

      // Trigger cross-module updates without duplicate voucher creation
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      window.dispatchEvent(new Event("ap_invoices_updated"));
      window.dispatchEvent(new Event("pms_vendor_invoices_updated"));

      toast.success(`Payment of QAR ${payTarget.amount.toLocaleString()} settled. Payment Voucher ${pvNo} posted to ${payRes?.data?.vendor_gl_code || "Supplier Ledger"}.`);
      setPayTarget(null);
      await loadInvoices();
    } catch (e: any) {
      toast.error(e.message || "Failed to settle payment");
    } finally {
      setPaying(false);
    }
  }

  function handleViewReceipt(inv: any) {
    const rcpt = ApInvoicesApi.getReceiptByInvoice(inv.invoice_no);
    if (rcpt) {
      setSelectedReceipt(rcpt);
      setShowReceiptModal(true);
    } else {
      const fallback: PaymentReceipt = {
        id: `rcpt-${Date.now()}`,
        receipt_number: "—",
        voucher_number: inv.payment_voucher_number || "—",
        invoice_number: inv.invoice_no,
        po_number: inv.po_number,
        grn_number: inv.grn_number,
        vendor_id: inv.vendor,
        vendor_name: inv.vendor,
        amount_paid: inv.amount,
        payment_date: inv.date,
        // No stored receipt was found: show blanks rather than invented bank details.
        payment_method: "—",
        reference_no: "—",
        bank_account: "—",
        gl_debit_account: "21000 - Trade Payables - Vendors",
        gl_credit_account: "—",
        status: "Settled",
        created_at: new Date().toISOString()
      };
      setSelectedReceipt(fallback);
      setShowReceiptModal(true);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Accounts Payable (AP) Invoices</h3>
          <p className="text-xs text-muted-foreground">Invoices from suppliers, utility providers, and procurement orders awaiting payment settlement.</p>
        </div>
        <div className="flex items-center gap-2">
          {selectedPay.length > 0 && (
            <Button size="sm" variant="outline" className="gap-2 border-emerald-500/50 text-emerald-700" onClick={openMultiPay}>
              <CreditCard className="h-4 w-4" /> Pay selected ({selectedPay.length})
            </Button>
          )}
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={apSearch} onChange={e => setApSearch(e.target.value)} placeholder="Search invoice, vendor, property, GL, amount…" className="h-9 w-72 pl-8 text-xs" />
          </div>
          {apSearch.trim() && <Badge variant="outline">{allInvoices.filter(matchesApSearch).length} of {allInvoices.length}</Badge>}
          <Button size="sm" onClick={openNewInvoice} className="gap-2"><Plus className="h-4 w-4" /> Create AP Invoice</Button>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="w-8"></TableHead>
              <TableHead className="font-bold">Entry Date</TableHead>
              <TableHead className="font-bold">Voucher #</TableHead>
              <TableHead className="font-bold">Supplier Invoice #</TableHead>
              <TableHead className="font-bold">Vendor Name</TableHead>
              <TableHead className="font-bold">Property / Cost Center</TableHead>
              <TableHead className="font-bold">PO / GRN Reference</TableHead>
              <TableHead className="font-bold">Due Date</TableHead>
              <TableHead className="font-bold">Expense GL Account</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="font-bold text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {allInvoices.length === 0 && (
              <TableRow><TableCell colSpan={12} className="text-center py-8 text-muted-foreground text-xs">No Accounts Payable invoices found.</TableCell></TableRow>
            )}
            {allInvoices.filter(matchesApSearch).map((row) => (
              <TableRow key={row.invoice_no} className="hover:bg-muted/30 text-xs">
                <TableCell>
                  {row.status !== "Paid" && (
                    <input
                      type="checkbox"
                      aria-label={`Select invoice ${row.invoice_no} for payment`}
                      checked={selectedPay.includes(row.invoice_no)}
                      onChange={(e) => setSelectedPay((cur) => e.target.checked ? [...cur, row.invoice_no] : cur.filter((n) => n !== row.invoice_no))}
                    />
                  )}
                </TableCell>
                <TableCell className="font-mono text-muted-foreground">{formatDateDDMMYYYY(row.date)}</TableCell>
                <TableCell className="font-mono font-bold text-primary">
                  {row.voucher_number || "—"}
                  {row.payment_voucher_number && <div className="text-[10px] font-normal text-muted-foreground" title="Payment voucher">Paid: {row.payment_voucher_number}</div>}
                </TableCell>
                <TableCell className="font-mono">{row.invoice_no}</TableCell>
                <TableCell className="font-semibold">{row.vendor}</TableCell>
                <TableCell>
                  <span className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-medium ${
                    row.property?.includes("Head Office") 
                      ? "bg-purple-100 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200" 
                      : "bg-muted text-foreground"
                  }`}>
                    {row.property || "Al Ameen Real Estate Head Office"}
                  </span>
                </TableCell>
                <TableCell className="font-mono text-cyan-600">
                  {row.po_number || row.grn_number ? `${row.po_number || ''} ${row.grn_number ? '· ' + row.grn_number : ''}` : "—"}
                </TableCell>
                <TableCell>{formatDateDDMMYYYY(row.due_date)}</TableCell>
                <TableCell className="text-blue-600 font-mono text-xs">{row.account}</TableCell>
                <TableCell className="text-right font-mono">
                  <div className="font-bold text-foreground">QAR {row.amount.toLocaleString()}</div>
                  <div className="text-[10px] text-muted-foreground">
                    Base: {Number(row.base_amount || (row.amount - (row.tax_amount || 0))).toLocaleString()} | Tax: {Number(row.tax_amount || 0).toLocaleString()}
                  </div>
                </TableCell>
                <TableCell>
                  <Badge variant={row.status === "Paid" ? "default" : "secondary"} className={row.status === "Paid" ? "bg-emerald-600 text-[10px]" : "text-amber-600 border-amber-500/40 text-[10px]"}>
                    {row.status === "Paid" ? "Paid & Settled" : row.paid_amount > 0 ? "Partly Paid" : "Unpaid"}
                  </Badge>
                  {row.status !== "Paid" && row.paid_amount > 0 && (
                    <div className="text-[10px] text-muted-foreground mt-0.5">Due QAR {Number(row.outstanding).toLocaleString()}</div>
                  )}
                  <div className="mt-1"><EntryStateBadge state={apStateFor(row.invoice_no)} /></div>
                </TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1.5">
                    <Button 
                      size="sm" 
                      variant="outline" 
                      className="h-7 text-xs gap-1 text-primary border-primary/40 hover:bg-primary/10"
                      onClick={() => setSelectedInvoiceForView(row.raw || row)}
                    >
                      <Eye className="h-3 w-3" /> View Proforma
                    </Button>
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" title="View voucher" onClick={() => setApEntryDialog({ key: `AP:${row.invoice_no}`, mode: "view" })}>
                      <FileText className="h-3 w-3" /> Voucher
                    </Button>
                    {apStateFor(row.invoice_no) === "DRAFT" && row.status !== "Paid" && (
                      <Button size="sm" variant="outline" className="h-7 px-2 text-xs gap-1" title="Edit" onClick={() => setApEntryDialog({ key: `AP:${row.invoice_no}`, mode: "edit" })}>
                        <Pencil className="h-3 w-3" /> Edit
                      </Button>
                    )}
                    <Button size="sm" variant="outline" className="h-7 px-2 text-xs" title="Print" onClick={() => void printApEntry(row.invoice_no)}>
                      <Printer className="h-3 w-3" />
                    </Button>
                    {apStateFor(row.invoice_no) === "DRAFT" ? (
                      <Button size="sm" className="h-7 px-2 text-xs bg-emerald-700 hover:bg-emerald-800" onClick={() => void runSave(() => toggleApState(row.invoice_no, "POSTED"))}>Post</Button>
                    ) : (
                      <Button size="sm" variant="outline" className="h-7 px-2 text-xs text-amber-700 border-amber-500/50" onClick={() => void runSave(() => toggleApState(row.invoice_no, "DRAFT"))}>To Draft</Button>
                    )}
                    {row.status !== "Paid" ? (
                      <Button size="sm" className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs" onClick={() => openPayModal(row)}>
                        <CreditCard className="h-3 w-3" /> Settle / Pay
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" className="h-7 text-xs gap-1 text-emerald-600 border-emerald-500/40" onClick={() => handleViewReceipt(row)}>
                        <FileText className="h-3 w-3" /> View Receipt
                      </Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <EntryVoucherDialog
        entryKey={apEntryDialog?.key || null}
        mode={apEntryDialog?.mode || "view"}
        title="Payable Invoice"
        onClose={() => setApEntryDialog(null)}
        onSaved={() => { void reloadApEntryStates(); void loadInvoices(); }}
      />

      {/* Modal: Create AP Invoice */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-4xl w-[95vw] max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold">
              <CreditCard className="h-5 w-5 text-primary" />
              <span>Create Accounts Payable Invoice (Multi-Line Expense &amp; Property Booking)</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Add one or more expense lines and select the target property / cost center for each expense item.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-5 gap-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
              <div>
                <Label className="text-[11px] font-semibold">Supplier Invoice # *</Label>
                <Input className="h-8 text-xs font-mono font-bold" placeholder="Invoice no." title="The number on the supplier's invoice. The voucher number is assigned when you save." value={form.invoice_no} onChange={e => setForm({ ...form, invoice_no: e.target.value })} />
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Vendor / Supplier *</Label>
                <div className="space-y-1.5">
                  <Select
                    value={supplierMaster.some(v => v.name === form.vendor) ? form.vendor : form.vendor ? "__custom__" : ""}
                    onValueChange={val => {
                      if (val === "__custom__") return;
                      const supplier = supplierMaster.find(v => v.name.trim().toLowerCase() === val.trim().toLowerCase());
                      const creditDays = supplierCreditDays(supplier?.payment_terms);
                      setForm(current => ({
                        ...current,
                        vendor: val,
                        ...(creditDays !== null ? { due_date: dateAfterDays(current.date, creditDays) } : {}),
                      }));
                    }}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Select Supplier / Vendor..." />
                    </SelectTrigger>
                    <SelectContent className="max-h-64">
                      {supplierMaster.filter(v => v.status !== "Inactive").map(v => (
                        <SelectItem key={v.id || v.name} value={v.name} className="text-xs">
                          {v.name} {v.code ? `(${v.code})` : ""}
                        </SelectItem>
                      ))}
                      <SelectItem value="__custom__" className="text-xs font-semibold text-primary">
                        + Type Custom Supplier Name Below...
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    className="h-7 text-xs"
                    value={form.vendor}
                    onChange={e => {
                      const vendorName = e.target.value;
                      const supplier = supplierMaster.find(v => v.name.trim().toLowerCase() === vendorName.trim().toLowerCase());
                      const creditDays = supplierCreditDays(supplier?.payment_terms);
                      setForm(current => ({
                        ...current,
                        vendor: vendorName,
                        ...(creditDays !== null ? { due_date: dateAfterDays(current.date, creditDays) } : {}),
                      }));
                    }}
                    placeholder="Or type Supplier / Vendor Name..."
                  />
                </div>
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Supplier Invoice Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs"
                  value={form.date}
                  onChange={e => setForm(current => ({
                    ...current,
                    date: e.target.value,
                    ...(matchedCreditDays !== null ? { due_date: dateAfterDays(e.target.value, matchedCreditDays) } : {}),
                  }))}
                />
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Voucher / Posting Date *</Label>
                <Input type="date" className="h-8 text-xs" value={form.voucher_date} onChange={e => setForm({ ...form, voucher_date: e.target.value })} />
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Due Date *</Label>
                <Input type="date" className="h-8 text-xs" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} />
                {matchedSupplier && matchedCreditDays !== null && (
                  <p className="mt-1 text-[10px] text-muted-foreground">
                    From supplier terms: {matchedSupplier.payment_terms || `${matchedCreditDays} days`}
                  </p>
                )}
              </div>
            </div>

            {/* Multi-Line Expense Allocation Table */}
            <div className="space-y-2.5 border rounded-lg p-3 bg-muted/20">
              <div className="flex justify-between items-center">
                <span className="font-semibold text-xs uppercase tracking-wide text-foreground">
                  Expense Lines &amp; Property Allocation ({expenseLines.length} Line{expenseLines.length > 1 ? "s" : ""})
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs gap-1 border-primary/40 text-primary hover:bg-primary/10"
                  onClick={() =>
                    setExpenseLines(lines => [
                      ...lines,
                      blankApLine(),
                    ])
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> Add Expense Line
                </Button>
              </div>

              <div className="border rounded-lg overflow-x-auto bg-background">
                <table className="w-full min-w-[740px] text-xs">
                  <thead className="bg-muted/60 text-muted-foreground font-semibold border-b">
                    <tr>
                      <th className="py-2 px-2.5 text-left w-64">Expense GL Account (COA)</th>
                      <th className="py-2 px-2.5 text-left w-60">Property / Cost Center</th>
                      <th className="py-2 px-2.5 text-left">Line Description / Work Details</th>
                      <th className="py-2 px-2.5 text-right w-32">Amount (QAR)</th>
                      <th className="py-2 px-1 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {expenseLines.map((line, idx) => (
                      <tr key={line.id} className="hover:bg-muted/20">
                        <td className="py-2 px-2">
                          <SearchableSelect
                            value={line.account}
                            onValueChange={val =>
                              setExpenseLines(lines => lines.map((l, i) => (i === idx ? { ...l, account: val } : l)))
                            }
                            options={expenseAccountOptions.map(acc => ({ label: acc, value: acc }))}
                            placeholder="Search expense account (code or name)..."
                            emptyText="No matching expense account"
                          />
                        </td>
                        <td className="py-2 px-2">
                          <Select
                            value={line.property}
                            onValueChange={val =>
                              setExpenseLines(lines => lines.map((l, i) => (i === idx ? { ...l, property: val } : l)))
                            }
                          >
                            <SelectTrigger className="h-8 text-xs w-full">
                              <SelectValue placeholder="Select Property / Vehicle Cost Center" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="Al Ameen Real Estate Head Office" className="font-semibold text-purple-700">
                                🏢 Al Ameen Real Estate Head Office
                              </SelectItem>
                              {COMPANY_VEHICLE_COST_CENTERS.map(veh => (
                                <SelectItem key={veh.code} value={veh.name} className="text-xs font-medium text-blue-700">
                                  🚗 Vehicle No: {veh.vehicleNo} — {veh.vehicleName} ({veh.brandName}{veh.model && veh.model !== "—" ? ` ${veh.model}` : ""})
                                </SelectItem>
                              ))}
                              {propertiesList.map(propName => (
                                <SelectItem key={propName} value={propName} className="text-xs">
                                  {propName}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          {apCostCenters.length > 0 && (
                            <div className="mt-1">
                              <SearchableSelect
                                value={line.costCenter || "none"}
                                onValueChange={val =>
                                  setExpenseLines(lines => lines.map((l, i) => (i === idx ? { ...l, costCenter: !val || val === "none" ? undefined : val } : l)))
                                }
                                options={[{ label: "No cost center", value: "none" }, ...apCostCenters.map(cc => ({ label: cc.name, value: cc.id }))]}
                                placeholder="Cost center / vehicle / employee..."
                                emptyText="No matching cost center"
                              />
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2">
                          <Input
                            className="h-8 text-xs w-full"
                            placeholder="Description of work / materials..."
                            value={line.description}
                            onChange={e => {
                              const val = e.target.value;
                              setExpenseLines(lines => lines.map((l, i) => (i === idx ? { ...l, description: val } : l)));
                            }}
                          />
                        </td>
                        <td className="py-2 px-2 text-right">
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            className="h-8 text-xs font-mono font-bold text-right w-full"
                            value={line.amount}
                            onChange={e => {
                              const val = e.target.value;
                              setExpenseLines(lines => lines.map((l, i) => (i === idx ? { ...l, amount: val } : l)));
                            }}
                          />
                        </td>
                        <td className="py-2 px-1 text-center">
                          {expenseLines.length > 1 && (
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                              onClick={() => setExpenseLines(lines => lines.filter((_, i) => i !== idx))}
                            >
                              <XCircle className="h-4 w-4" />
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-muted/40 font-bold border-t">
                    <tr>
                      <td colSpan={3} className="py-2 px-3 text-right uppercase text-[11px]">
                        Total Payable Invoice Amount:
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono text-primary text-xs">
                        QAR {totalApAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Live GL / COA Impact Preview */}
            {totalApAmount > 0 && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Ledgers / Accounts Updated by this AP Invoice</span>
                </div>
                <div className="space-y-1 font-mono text-[11px]">
                  {expenseLines.map((line, i) => {
                    const amt = parseFloat(line.amount) || 0;
                    if (amt <= 0) return null;
                    return (
                      <div key={i} className="flex justify-between text-blue-700 dark:text-blue-300">
                        <span>Dr. {line.account || "Select account"} ({line.property || "Select property"})</span>
                        <span>QAR {amt.toLocaleString()}</span>
                      </div>
                    );
                  })}
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-300 border-t border-emerald-500/20 pt-1 font-bold">
                    <span>Cr. 21000 - Trade Payables - Vendors ({form.vendor || "Vendor"})</span>
                    <span>QAR {totalApAmount.toLocaleString()}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)} disabled={totalApAmount <= 0}>Save AP Invoice</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Modal: Settle Payment */}
      <Dialog open={!!payTarget} onOpenChange={() => setPayTarget(null)}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CreditCard className="h-5 w-5 text-emerald-600" />
              Disburse Payment & Select Payment Mode
            </DialogTitle>
            <DialogDescription>
              Record vendor settlement, specify bank/cash accounts, and post Payment Voucher to General Ledger.
            </DialogDescription>
          </DialogHeader>
          {payTarget && (
            <div className="space-y-4 py-2 text-xs">
              <div className="p-3.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 space-y-1.5">
                <div className="flex justify-between font-semibold">
                  <span className="text-muted-foreground">Invoice Reference:</span>
                  <span className="font-mono text-primary">{payTarget.invoice_no}</span>
                </div>
                <div className="flex justify-between font-semibold">
                  <span className="text-muted-foreground">Vendor Name:</span>
                  <span>{payTarget.vendor}</span>
                </div>
                <div className="flex justify-between text-sm font-bold border-t border-emerald-500/20 pt-1.5">
                  <span>Net Payable Settlement:</span>
                  <span className="text-emerald-600 font-mono">
                    QAR {(payTarget.multi
                      ? (payTarget.items || []).reduce((sum: number, r: any) => sum + (Number(multiAmounts[r.invoice_no]) || 0), 0)
                      : Number(payTarget.amount || 0)).toLocaleString()}
                  </span>
                </div>
              </div>
              {payTarget.multi && (
                <div className="border rounded-lg divide-y">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2 text-[11px] font-semibold text-muted-foreground">
                    <span>Invoice</span><span className="text-right">Outstanding</span><span className="text-right">Pay now</span>
                  </div>
                  {(payTarget.items || []).map((r: any) => (
                    <div key={r.invoice_no} className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-2 items-center">
                      <span className="font-mono">{r.invoice_no}</span>
                      <span className="text-right font-mono">{Number(r.outstanding ?? r.amount ?? 0).toLocaleString()}</span>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        className="h-7 text-right font-mono"
                        value={multiAmounts[r.invoice_no] ?? ""}
                        onChange={(e) => setMultiAmounts((cur) => ({ ...cur, [r.invoice_no]: e.target.value }))}
                      />
                    </div>
                  ))}
                  <p className="p-2 text-[10px] text-muted-foreground">Leave an invoice at 0 to skip it (for example one under dispute). A smaller amount leaves the invoice partly paid.</p>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Payment Date *</Label>
                  <Input type="date" value={payForm.paymentDate} onChange={e => setPayForm({ ...payForm, paymentDate: e.target.value })} />
                </div>
                <div>
                  <Label>Payment Mode *</Label>
                  <Select value={payForm.paymentMethod} onValueChange={v => setPayForm({ ...payForm, paymentMethod: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Bank Transfer / Wire">Bank Transfer / Electronic Wire</SelectItem>
                      <SelectItem value="Cash in Hand / Office Vault Cash">Cash in Hand / Office Vault Cash</SelectItem>
                      <SelectItem value="Petty Cash / Direct Cash">Petty Cash / Direct Cash Voucher</SelectItem>
                      <SelectItem value="Cheque">Cheque</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Dynamic Cash Fields */}
              {(payForm.paymentMethod.includes("Cash") || payForm.paymentMethod.includes("Petty")) && (
                <div className="p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/20 space-y-3">
                  <div className="flex items-center gap-1.5 font-bold text-amber-700 dark:text-amber-400">
                    <DollarSign className="h-4 w-4" /> Cash Disbursement & Handover Details
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Disbursing Cash Vault</Label>
                      <Input disabled value="12100001 - Cash in Hand (Office Vault)" className="bg-background" />
                    </div>
                    <div>
                      <Label>Petty Cash Slip / Voucher # *</Label>
                      <Input value={payForm.cashReceiptNo} onChange={e => setPayForm({ ...payForm, cashReceiptNo: e.target.value })} placeholder="PCV-00821" />
                    </div>
                  </div>
                  <div>
                    <Label>Receiver / Vendor Rep Name *</Label>
                    <Input value={payForm.receiverName} onChange={e => setPayForm({ ...payForm, receiverName: e.target.value })} placeholder="Full name of recipient" />
                  </div>
                </div>
              )}

              {/* Disbursing bank (chart of accounts) for any bank payment */}
              {!(payForm.paymentMethod.includes("Cash") || payForm.paymentMethod.includes("Petty")) && (
                <div>
                  <Label>Disbursing Bank Account *</Label>
                  <Select value={payForm.disbursingBank} onValueChange={v => setPayForm({ ...payForm, disbursingBank: v })}>
                    <SelectTrigger><SelectValue placeholder={payBanks.length ? "Select bank account…" : "No bank accounts in the chart of accounts"} /></SelectTrigger>
                    <SelectContent>
                      {payBanks.map((b) => <SelectItem key={b.code} value={b.code}>{b.code} - {b.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {/* Dynamic Cheque Fields */}
              {payForm.paymentMethod.includes("Cheque") && (
                <div className="p-3.5 rounded-lg bg-blue-500/10 border border-blue-500/20 space-y-3">
                  <div className="flex items-center gap-1.5 font-bold text-blue-700 dark:text-blue-400">
                    <FileText className="h-4 w-4" /> Corporate Cheque Details
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Cheque Date</Label>
                      <Input type="date" value={payForm.chequeDueDate} onChange={e => setPayForm({ ...payForm, chequeDueDate: e.target.value })} />
                    </div>
                    <div>
                      <Label>Cheque Number *</Label>
                      <Input value={payForm.chequeNumber} onChange={e => setPayForm({ ...payForm, chequeNumber: e.target.value })} placeholder="CHQ-004812" />
                    </div>
                  </div>
                </div>
              )}

              {/* Dynamic Bank Wire Fields */}
              {payForm.paymentMethod.includes("Wire") && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Transfer Reference #</Label>
                      <Input value={payForm.transactionReference} onChange={e => setPayForm({ ...payForm, transactionReference: e.target.value })} />
                    </div>
                    <div>
                      <Label>Beneficiary Account / IBAN</Label>
                      <Input value={payForm.beneficiaryAccount} onChange={e => setPayForm({ ...payForm, beneficiaryAccount: e.target.value })} />
                    </div>
                  </div>
                </div>
              )}

              {/* GL Impact */}
              <div className="p-3 rounded-lg bg-muted/40 border text-[11px] text-muted-foreground space-y-1.5">
                <div className="flex items-center gap-1 font-semibold text-foreground">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  General Ledger Posting Impact (Auto-Posted upon Settlement):
                </div>
                <div className="font-mono">
                  • <strong className="text-blue-600">Dr. 21000</strong> Trade Payables - Vendors — QAR {(payTarget.multi ? (payTarget.items || []).reduce((sum: number, r: any) => sum + (Number(multiAmounts[r.invoice_no]) || 0), 0) : Number(payTarget.amount || 0)).toLocaleString()}
                </div>
                <div className="font-mono">
                  {payForm.paymentMethod.includes("Cash") || payForm.paymentMethod.includes("Petty") ? (
                    <>• <strong className="text-amber-600">Cr. 12100001</strong> Cash in Hand / Operating Cash — QAR {(payTarget.multi ? (payTarget.items || []).reduce((sum: number, r: any) => sum + (Number(multiAmounts[r.invoice_no]) || 0), 0) : Number(payTarget.amount || 0)).toLocaleString()}</>
                  ) : (
                    <>• <strong className="text-emerald-600">Cr. {payForm.disbursingBank || "(select bank)"}</strong> {payBanks.find((b) => b.code === payForm.disbursingBank)?.name || "Bank"} — QAR {(payTarget.multi ? (payTarget.items || []).reduce((sum: number, r: any) => sum + (Number(multiAmounts[r.invoice_no]) || 0), 0) : Number(payTarget.amount || 0)).toLocaleString()}</>
                  )}
                </div>
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1" disabled={paying} onClick={() => void runSave(handleConfirmDisbursement)}>
              <CheckCircle2 className="h-4 w-4" /> Confirm & Disburse Settlement
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Proforma Invoice Dialog */}
      <ProformaInvoiceDialog
        invoice={selectedInvoiceForView}
        open={!!selectedInvoiceForView}
        onOpenChange={(open) => !open && setSelectedInvoiceForView(null)}
        onViewReceiptClick={(inv) => handleViewReceipt(inv)}
        onPayClick={(inv) => {
          setSelectedInvoiceForView(null);
          openPayModal(inv);
        }}
      />

      {/* Payment Receipt Printable Dialog */}
      <PaymentReceiptDialog
        receipt={selectedReceipt}
        open={showReceiptModal}
        onOpenChange={setShowReceiptModal}
        vendorName={selectedReceipt?.vendor_name || selectedReceipt?.vendor_id ? String(selectedReceipt.vendor_id) : "Vendor"}
      />
    </div>
  );
}


function VoucherManagerSubModule({ type }: { type: "Journal Voucher" | "Payment Voucher" | "Receipt Voucher" }) {
  useGlAccountOptions();
  const { vouchers: sharedVouchers, setVouchers: setSharedVouchers, leases, units } = useAppData();
  const { vouchers: storeVouchers, addVoucher: addFinanceStoreVoucher } = useFinanceStore();
  const [open, setOpen] = useState(false);
  const submitLockRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [paymentMode, setPaymentMode] = useState<"supplier" | "manual">("supplier");
  const [vendors, setVendors] = useState<FinVendor[]>([]);
  const [selectedVendorKey, setSelectedVendorKey] = useState<string>("");
  const [vendorLedgerInfo, setVendorLedgerInfo] = useState<{
    vendor_gl_code: string | null;
    vendor_gl_name: string;
    ledger_balance: number;
  }>({ vendor_gl_code: null, vendor_gl_name: "", ledger_balance: 0 });
  const [openApItems, setOpenApItems] = useState<Array<{
    id: string;
    invoice_number: string;
    grn_number: string | null;
    po_number: string | null;
    invoice_date: string | null;
    total_amount: number;
    paid_amount: number;
    remaining_amount: number;
    status: string;
  }>>([]);
  const [loadingVendorItems, setLoadingVendorItems] = useState(false);
  const [selectedAllocs, setSelectedAllocs] = useState<Record<string, { checked: boolean; amount: string }>>({});
  const [unallocatedPayAmount, setUnallocatedPayAmount] = useState<string>("");
  const [paymentBankGl, setPaymentBankGl] = useState<string>("12000001 - Bank");
  // Draft / Posted workflow (Journal Vouchers): View / Edit / Print dialog and per-voucher state.
  const { states: entryStates, reload: reloadEntryStates } = useEntryStates();
  const [entryDialog, setEntryDialog] = useState<{ key: string; mode: "view" | "edit" } | null>(null);
  const entryStateFor = (key: string) => (entryStates[key] === "DRAFT" ? "DRAFT" : "POSTED") as "DRAFT" | "POSTED";
  // Register search: voucher number, date, name, property, accounts, method, amount, status.
  const [registerSearch, setRegisterSearch] = useState("");
  const matchesRegisterSearch = (v: any) => {
    const q = registerSearch.trim().toLowerCase();
    if (!q) return true;
    const no = String(v.voucher_no || v.receiptNo || v.id || "");
    const hay = [no, v.date, v.period, v.name, v.property_name, v.method, v.debit, v.credit, v.status, entryStateFor(no),
      String(v.amount ?? ""), Number(v.amount || 0).toLocaleString()].join(" ").toLowerCase();
    return q.split(/\s+/).every(t => hay.includes(t));
  };
  async function printJournalEntry(key: string) {
    try {
      const res: any = await apiRequest(`/api/accounting/entry/${encodeURIComponent(key)}`);
      if (res?.data) printEntry(res.data, type === "Payment Voucher" ? "Payment Voucher" : "Journal Voucher");
    } catch (e: any) { toast.error(e?.message || "Could not load the voucher to print"); }
  }
  async function toggleJournalState(key: string, to: "DRAFT" | "POSTED") {
    try {
      await setEntryState(key, to);
      toast.success(to === "POSTED" ? `${key} posted and locked` : `${key} returned to Draft (editable)`);
    } catch (e: any) { toast.error(e?.message || "Could not change the status"); }
  }

  // A new voucher always starts blank: carrying the last voucher's tenant, amount and accounts into the form
  // made it look as if that voucher had not been saved.
  const blankVoucherForm = () => ({
    // Blank = the next continuous number (PV-/JV-/RV-YYYY-NNNNNN) is allocated by the server on save.
    voucher_no: "",
    date: new Date().toISOString().split("T")[0],
    name: "",
    property: "",
    leaseId: "",
    debit: "",
    credit: "",
    amount: "",
    method: type === "Payment Voucher" ? "Bank Transfer" : type === "Receipt Voucher" ? "Bank Transfer" : "Batch",
    chequeNo: "",
    chequeDate: new Date().toISOString().split("T")[0],
    // Receipt Voucher only: what the money is for. A deposit is recorded against the unit's deposit register.
    receiptFor: "RENT" as "RENT" | "SECURITY" | "KAHRAMAA",
  });
  const [form, setForm] = useState(blankVoucherForm);

  useEffect(() => {
    if (type !== "Payment Voucher") return;
    FinVendorsApi.fetchAll().then((list) => setVendors(list || [])).catch(() => setVendors([]));
  }, [type]);

  useEffect(() => {
    if (type !== "Payment Voucher") return;
    if (BANK_GL_ACCOUNTS.length > 0 && (!paymentBankGl || paymentBankGl === "12000001 - Bank")) {
      setPaymentBankGl(BANK_GL_ACCOUNTS[0].name);
    }
  }, [type, BANK_GL_ACCOUNTS.length]);

  const loadVendorOpenItems = useCallback(async (vendorKey: string) => {
    if (!vendorKey) {
      setOpenApItems([]);
      setSelectedAllocs({});
      setVendorLedgerInfo({ vendor_gl_code: null, vendor_gl_name: "", ledger_balance: 0 });
      return;
    }
    const vendor = vendors.find((v) => String(v.id) === vendorKey || v.code === vendorKey || v.name === vendorKey);
    setLoadingVendorItems(true);
    try {
      const qs = new URLSearchParams();
      if (vendor?.id) qs.set("vendor_id", String(vendor.id));
      if (vendor?.name || vendorKey) qs.set("vendor_name", vendor?.name || vendorKey);
      const res = await apiRequest<{
        data: {
          vendor_gl_code: string | null;
          vendor_gl_name: string;
          ledger_balance: number;
          items: any[];
        };
      }>(`/api/accounting/vendor-open-items?${qs.toString()}`);
      const d = res?.data;
      setVendorLedgerInfo({
        vendor_gl_code: d?.vendor_gl_code ?? null,
        vendor_gl_name: d?.vendor_gl_name || vendor?.name || vendorKey,
        ledger_balance: Number(d?.ledger_balance || 0),
      });
      const openOnly = (d?.items || []).filter((it) => Number(it.remaining_amount || 0) > 0.005);
      setOpenApItems(openOnly);
      setSelectedAllocs({});
    } catch {
      setOpenApItems([]);
    } finally {
      setLoadingVendorItems(false);
    }
  }, [vendors]);

  const selectedInvoicePayTotal = useMemo(() => {
    return Object.entries(selectedAllocs).reduce((sum, [, entry]) => {
      if (!entry.checked) return sum;
      return sum + (parseFloat(entry.amount) || 0);
    }, 0);
  }, [selectedAllocs]);

  const anyInvoiceChecked = useMemo(
    () => Object.values(selectedAllocs).some((e) => e.checked),
    [selectedAllocs],
  );

  // Extract distinct properties
  const propertiesList = useMemo(() => {
    const set = new Set<string>();
    leases.forEach(l => { if (l.property) set.add(l.property); });
    units.forEach(u => { if (u.property) set.add(u.property); });

    return Array.from(set).sort();
  }, [leases, units]);

  const selectedReceiptLease = type === "Receipt Voucher"
    ? leases.find(lease => lease.id === form.leaseId)
    : undefined;
  const debitAccountOptions = type === "Receipt Voucher"
    ? [...BANK_GL_ACCOUNTS, { code: "12100001", name: "12100001 - Cash In Hand" }, { code: "12100002", name: "12100002 - Petty Cash" }]
    : COMMON_GL_ACCOUNTS;
  // Receipt Vouchers settle AR (12413001) or specific non-AR streams; block 41100 Rental Revenue double-counting.
  const creditAccountOptions = type === "Receipt Voucher"
    ? COMMON_GL_ACCOUNTS.filter(a => a.code !== "41100" && a.code !== "41100001")
    : type === "Payment Voucher"
      ? [...BANK_GL_ACCOUNTS, { code: "12100001", name: "12100001 - Cash In Hand" }, { code: "12100002", name: "12100002 - Petty Cash" }, ...COMMON_GL_ACCOUNTS.filter(a => !a.code.startsWith("12000") && a.code !== "12100001" && a.code !== "12100002")]
      : COMMON_GL_ACCOUNTS;

  // Print a posted Receipt Voucher (rent / security deposit / Kahramaa deposit) as a receipt.
  const [rvPrintOpen, setRvPrintOpen] = useState(false);
  const [rvPrintData, setRvPrintData] = useState<VoucherReceiptDetails | null>(null);
  function openReceiptVoucherPrint(v: any) {
    const vUnit = String(v.unit_ref || v.unit_name || "").trim().toUpperCase();
    const isLive = (l: any) => !/terminat|cancel|vacat|expired|closed/i.test(String(l.status || ""));
    // Vouchers saved from the register carry no lease id, so fall back to the lease on the same unit
    // (the live one first) to get the real tenant, lease period and rent.
    const lease: any =
      (v.leaseId && (leases || []).find((l: any) => String(l.id) === String(v.leaseId) || String(l.reservationId) === String(v.leaseId))) ||
      (vUnit
        ? (leases || []).find((l: any) => String(l.unit || "").toUpperCase() === vUnit && isLive(l)) ||
          (leases || []).find((l: any) => String(l.unit || "").toUpperCase() === vUnit)
        : undefined);
    const date = String(v.date || v.period || "").slice(0, 10) || new Date().toISOString().slice(0, 10);
    const amount = Number(v.amount) || 0;
    const voucherNo = String(v.voucher_no || v.receiptNo || v.id);
    setRvPrintData({
      receiptNo: voucherNo,
      date,
      tenantName: lease?.tenantName || (String(v.tenant_name || "").trim().length > 1 ? v.tenant_name : "") || "—",
      propertyName: v.property_name || lease?.property || "—",
      unitRef: v.unit_ref || v.unit_name || lease?.unit || "—",
      leaseNo: lease?.contractNumber || lease?.id,
      leaseStartDate: lease?.startDate || "",
      leaseEndDate: lease?.endDate || "",
      monthlyRent: Number(lease?.monthlyRent) || 0,
      totalContractRent: 0,
      depositAmount: 0,
      depositMode: "N/A",
      pdcCount: 0,
      pdcs: [],
      vouchers: [{ receiptNo: voucherNo, name: v.name || "Receipt", amount, method: v.method || "System", debit: v.debit, credit: v.credit }],
      totalCollected: amount,
      notes: v.name || undefined,
    });
    setRvPrintOpen(true);
  }

  // Multi-line state for Journal Voucher
  type JournalLine = {
    id: string;
    type: "DR" | "CR";
    account: string;
    property: string;
    amount: string;
    description: string;
    /** fin_cost_centers id (e.g. a company vehicle), optional. */
    costCenter?: string;
    /** Tenant lease (DB id) this line belongs to, so the line also reaches that unit and the customer's SOA. */
    leaseRef?: string;
    /** units.id for a line that is not on Tenant Receivables (an expense of one unit, for example). */
    unitId?: string;
  };
  // Cost centers (company vehicles etc.) a journal line can be charged to.
  const [jvCostCenters, setJvCostCenters] = useState<{ id: string; code: string; name: string }[]>([]);
  useEffect(() => {
    FinCostCentersApi.fetchAll().then((rows: any[]) => setJvCostCenters((rows || []).map(r => ({ id: String(r.id), code: String(r.code), name: String(r.name) })))).catch(() => setJvCostCenters([]));
  }, []);

  const [journalLines, setJournalLines] = useState<JournalLine[]>([
    { id: "1", type: "DR", account: "", property: propertiesList[0] || "All / Corporate", amount: "0", description: "" },
    { id: "2", type: "CR", account: "", property: propertiesList[0] || "All / Corporate", amount: "0", description: "" },
  ]);

  const totalDr = useMemo(() => {
    return journalLines.filter(l => l.type === "DR").reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);
  }, [journalLines]);

  const totalCr = useMemo(() => {
    return journalLines.filter(l => l.type === "CR").reduce((s, l) => s + (parseFloat(l.amount) || 0), 0);
  }, [journalLines]);

  const hasValidDrAndCr = useMemo(() => {
    const hasDr = journalLines.some(l => l.type === "DR" && (parseFloat(l.amount) || 0) > 0);
    const hasCr = journalLines.some(l => l.type === "CR" && (parseFloat(l.amount) || 0) > 0);
    return hasDr && hasCr;
  }, [journalLines]);

  const isBalanced = Math.abs(totalDr - totalCr) < 0.01 && totalDr > 0 && hasValidDrAndCr;

  const mergedVouchers = useMemo(() => {
    const byKey = new Map<string, any>();
    for (const sv of storeVouchers || []) {
      const key = String(sv.voucher_no || sv.id || "").trim().toUpperCase();
      if (!key) continue;
      byKey.set(key, {
        ...sv,
        receiptNo: sv.voucher_no,
        period: sv.date,
      });
    }
    for (const v of sharedVouchers || []) {
      const key = String(v.receiptNo || (v as any).voucher_no || v.id || "").trim().toUpperCase();
      if (!key || byKey.has(key)) continue;
      byKey.set(key, v);
    }
    return Array.from(byKey.values());
  }, [storeVouchers, sharedVouchers]);

  const filtered = useMemo(() => {
    return mergedVouchers.filter(v => {
      const candidate = {
        ...v,
        voucher_no: String(v.receiptNo || (v as any).voucher_no || ""),
        name: String(v.name || ""),
        credit: String(v.credit || ""),
      } as VoucherFilterCandidate;
      if (type.includes("Journal")) return isManualJournalVoucher(candidate);
      if (type.includes("Payment")) return isPaymentRegisterVoucher(candidate);
      if (type.includes("Receipt")) return isReceiptRegisterVoucher(candidate);
      return true;
    });
  }, [mergedVouchers, type]);

  async function handleAdd() {
    if (submitLockRef.current) return;
    const accountCode = (label: string) => label.trim().split(/\s+/)[0];
    // Continuous numbering: when no number was typed, take the next one in the server sequence for this voucher type.
    if (!form.voucher_no.trim()) {
      try {
        const kind = type === "Payment Voucher" ? "Payment" : type === "Receipt Voucher" ? "Receipt" : "Journal";
        const r: any = await apiRequest("/api/accounting/next-voucher-number", { method: "POST", body: JSON.stringify({ type: kind, date: form.date }) });
        form.voucher_no = String(r?.data?.voucher_number || "");
      } catch (e: any) {
        toast.error(e?.message || "Could not allocate a voucher number");
        return;
      }
    }

    if (type === "Payment Voucher" && paymentMode === "supplier") {
      if (!selectedVendorKey) {
        toast.error("Please select a Supplier / Vendor.");
        return;
      }
      const vendor = vendors.find((v) => String(v.id) === selectedVendorKey || v.code === selectedVendorKey || v.name === selectedVendorKey);
      const allocations = Object.entries(selectedAllocs)
        .filter(([, entry]) => entry.checked && (parseFloat(entry.amount) || 0) > 0)
        .map(([invNo, entry]) => {
          const item = openApItems.find((i) => i.invoice_number === invNo);
          return {
            invoice_id: item?.id,
            invoice_number: invNo,
            grn_number: item?.grn_number || undefined,
            amount: parseFloat(entry.amount) || 0,
          };
        });

      const payTotal = allocations.length > 0
        ? Math.round(allocations.reduce((s, a) => s + a.amount, 0) * 100) / 100
        : (parseFloat(unallocatedPayAmount) || 0);

      if (payTotal <= 0) {
        toast.error("Enter a positive payment amount or select at least one GRN / invoice to pay.");
        return;
      }
      if (form.method === "Cheque" && !form.chequeNo.trim()) {
        toast.error("Enter the cheque number.");
        return;
      }

      const bankGlCode = form.method === "Cash" && !paymentBankGl.startsWith("12100")
        ? "12100001"
        : accountCode(paymentBankGl || "12000001");

      submitLockRef.current = true;
      setSubmitting(true);
      try {
        const res = await apiRequest<{ data: { voucher_id: string | null; voucher_number: string; vendor_gl_code: string; vendor_gl_name: string; remaining_ledger_balance: number; closed_all: boolean } }>("/api/accounting/vendor-payment", {
          method: "POST",
          body: JSON.stringify({
            vendor_id: vendor?.id ?? selectedVendorKey,
            vendor_name: vendor?.name ?? vendorLedgerInfo.vendor_gl_name,
            payment_date: form.date,
            payment_method: form.method,
            cheque_number: form.method === "Cheque" ? form.chequeNo.trim() : undefined,
            cheque_date: form.method === "Cheque" ? form.chequeDate : undefined,
            bank_gl_code: bankGlCode,
            reference_no: form.voucher_no,
            idempotency_key: form.voucher_no,
            property_name: form.property && form.property !== "All / Corporate" ? form.property : undefined,
            narration: form.name.trim() || undefined,
            total_amount: payTotal,
            allocations,
          }),
        });
        const d = res.data;
        window.dispatchEvent(new Event("finance_vouchers_updated"));
        window.dispatchEvent(new Event("ap_invoices_updated"));
        window.dispatchEvent(new Event("pms_vendor_invoices_updated"));
        // A new Payment Voucher is saved as a DRAFT (in the ledger, editable) until posted from the register.
        try { await setEntryState(String(d.voucher_number), "DRAFT"); } catch { /* state can be set from the register */ }
        toast.success(
          `Payment Voucher ${d.voucher_number} saved as Draft (Dr ${d.vendor_gl_code} / Cr ${bankGlCode}).${d.closed_all ? " Vendor balance settled to 0 — all open GRNs closed!" : ` Remaining payable: QAR ${d.remaining_ledger_balance.toLocaleString()}`}`
        );
        setOpen(false);
        setSelectedAllocs({});
        setUnallocatedPayAmount("");
        void loadVendorOpenItems(selectedVendorKey);
      } catch (error: any) {
        toast.error(error?.message || "Failed to post Supplier Payment Voucher.");
      } finally {
        submitLockRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (type === "Journal Voucher") {
      if (!isBalanced) {
        toast.error(`Journal voucher is unbalanced! Total Debit (QAR ${totalDr.toLocaleString()}) must equal Total Credit (QAR ${totalCr.toLocaleString()}).`);
        return;
      }
      // A line on Tenant Receivables must name the tenant lease (unit), or it never reaches the customer statement or ageing.
      const untiedReceivable = journalLines.find((l) => accountCode(l.account).startsWith("12413") && !l.leaseRef);
      if (untiedReceivable) {
        toast.error("A Tenant Receivables line needs the tenant lease and unit. Select the lease on that line before posting.");
        return;
      }

      try {
        const { data: propRows } = await db.from("properties").select("id, title, property_code");
        const resolvedProp = resolveCanonicalPropertyName(form.property, undefined, "");
        const linePropUuids = journalLines.map(l => {
          const linePropLabel = l.property || form.property;
          const canonicalLineProp = resolveCanonicalPropertyName(linePropLabel, undefined, linePropLabel);
          return resolvePropertyUuid(canonicalLineProp || linePropLabel, propRows || []);
        });
        const uniqueUuidSet = new Set(linePropUuids.filter((id): id is string => Boolean(id)));
        const headerPropUuid =
          resolvePropertyUuid(resolvedProp || form.property, propRows || []) ||
          (uniqueUuidSet.size === 1 ? Array.from(uniqueUuidSet)[0] : undefined);

        const postingLines = journalLines.map((l, idx) => {
          const linePropLabel = l.property || form.property;
          const linePropName = resolveCanonicalPropertyName(linePropLabel, undefined, linePropLabel);
          const baseDesc = l.description || form.name;
          return {
            account_code: accountCode(l.account),
            account_name: l.account,
            debit: l.type === "DR" ? parseFloat(l.amount) || 0 : 0,
            credit: l.type === "CR" ? parseFloat(l.amount) || 0 : 0,
            description: linePropName && !baseDesc.includes(`[${linePropName}]`) ? `${baseDesc} [${linePropName}]` : baseDesc,
            property_id: linePropUuids[idx] || headerPropUuid,
            ...(l.costCenter ? { cost_center_id: l.costCenter } : {}),
            // A line tied to a tenant lease carries the lease, unit and customer, so it shows on that unit and in
            // the customer's statement of account.
            ...(() => {
              const tl: any = l.leaseRef ? (leases || []).find((x: any) => String(x.reservationId || x.id) === l.leaseRef) : undefined;
              return tl
                ? { lease_id: tl.reservationId || undefined, unit_id: tl.unitId || undefined, customer_id: tl.customerId || undefined, property_id: tl.propertyId || linePropUuids[idx] || headerPropUuid }
                : l.unitId ? { unit_id: l.unitId } : {};
            })(),
          };
        });

        const result = await postVoucher({
          voucher_date: form.date,
          voucher_type: "Journal Voucher",
          description: form.name,
          reference_no: form.voucher_no,
          source_type: "FINANCE_VOUCHER",
          property_id: headerPropUuid,
          metadata: {
            voucher_type: "Journal",
            property_name: resolvedProp || (form.property !== "All / Corporate" ? form.property : undefined),
            client_voucher_no: form.voucher_no,
          },
          lines: postingLines,
        });

        // Add to shared vouchers
        const drSummary = journalLines.filter(l => l.type === "DR").map(l => `${l.account} [${l.property || form.property}] (QR ${parseFloat(l.amount || '0').toLocaleString()})`).join("; ");
        const crSummary = journalLines.filter(l => l.type === "CR").map(l => `${l.account} [${l.property || form.property}] (QR ${parseFloat(l.amount || '0').toLocaleString()})`).join("; ");
        const uniqueLineProps = Array.from(new Set(journalLines.map(l => resolveCanonicalPropertyName(l.property || form.property, undefined, l.property || form.property)).filter(Boolean)));
        const propDisplay = uniqueLineProps.join(", ");
        const hasRealDbPost = Boolean(result.voucher_id && result.voucher_id !== "00000000-0000-0000-0000-000000000002");
        const persistedVoucherNo = hasRealDbPost && result.voucher_number ? result.voucher_number : form.voucher_no;

        setSharedVouchers(prev => [{
          id: result.voucher_id,
          leaseId: "",
          name: form.name,
          receiptNo: result.receipt_number || persistedVoucherNo,
          method: form.method,
          period: form.date,
          debit: drSummary,
          credit: crSummary,
          amount: totalDr,
          status: "posted" as const,
          property_name: propDisplay,
        }, ...prev]);

        // Mirror to Central Finance Store so General Ledger reflects each line and its property immediately
        const firstDr = journalLines.find(l => l.type === "DR");
        const firstCr = journalLines.find(l => l.type === "CR");
        addFinanceStoreVoucher({
          voucher_no: persistedVoucherNo,
          voucher_type: "Journal Voucher",
          date: form.date,
          name: `${form.name}${propDisplay ? ` — ${propDisplay}` : ""}`,
          debit: firstDr?.account || "General Ledger",
          debit_code: firstDr ? accountCode(firstDr.account) : "51004001",
          credit: firstCr?.account || "General Ledger",
          credit_code: firstCr ? accountCode(firstCr.account) : "12100001",
          amount: totalDr,
          method: "Journal Voucher",
          property_name: propDisplay || "Corporate / General",
          lines: journalLines.map(l => ({
            id: l.id,
            type: l.type,
            account: l.account,
            account_code: accountCode(l.account),
            amount: parseFloat(l.amount) || 0,
            property_name: resolveCanonicalPropertyName(l.property || form.property, undefined, l.property || form.property),
            description: l.description || form.name,
          })),
        }, { skipDbPersist: hasRealDbPost });

        // A new Journal Voucher is saved as a DRAFT: it is in the ledger (financials) and stays editable until posted.
        if (hasRealDbPost) {
          try { await setEntryState(persistedVoucherNo, "DRAFT"); } catch { /* state can be set from the register */ }
        }
        toast.success(`Journal Voucher ${persistedVoucherNo} saved as Draft. Post it from the register to lock it.`);
        setOpen(false);
      } catch (error: any) {
        console.error(error);
        toast.error(error?.message || "Failed to post Journal Voucher.");
      }
      return;
    }

    // Default for Payment & Receipt Vouchers
    const amt = parseFloat(form.amount) || 0;
    if (amt <= 0) {
      toast.error("Amount must be greater than zero.");
      return;
    }
    // Security / Kahramaa deposit received directly: posted by the deposit service (Dr Cash / Bank, Cr 21500 unit SL
    // or 21100004 Kahramaa Deposit) and saved in the deposit register against the lease and unit, like a deposit
    // collected at lease signing.
    if (type === "Receipt Voucher" && form.receiptFor !== "RENT") {
      const lease = selectedReceiptLease;
      if (!lease) {
        toast.error("Select the tenant lease and unit the deposit belongs to.");
        return;
      }
      const drCode = accountCode(form.debit);
      if (!drCode) {
        toast.error("Select the Cash or Bank account that received the deposit.");
        return;
      }
      const isCash = drCode.startsWith("121");
      const depositType = form.receiptFor === "KAHRAMAA" ? "KAHRAMAA" : "SECURITY";
      const label = depositType === "KAHRAMAA" ? "Kahramaa Deposit" : "Security Deposit";
      try {
        const { collectSecurityDeposit } = await import("@/lib/finance/depositService");
        await collectSecurityDeposit({
          amount: amt,
          tenant_id: String((lease as any).customerId || ""),
          property_id: String((lease as any).propertyId || lease.property),
          unit_id: String((lease as any).unitId || lease.unit),
          lease_id: lease.id,
          mode: isCash ? "Cash" : "Bank",
          bankGlCode: isCash ? undefined : drCode,
          paymentMode: form.method,
          depositType,
          receiptDate: form.date,
          ref: form.voucher_no.trim() || form.name.trim() || `${label} received`,
          unit_name: lease.unit,
        });
        addFinanceStoreVoucher({
          voucher_no: form.voucher_no.trim() || `RV-DEP-${Date.now().toString().slice(-6)}`,
          voucher_type: "Receipt Voucher",
          date: form.date,
          name: `${form.name || label} — ${lease.tenantName} (${lease.unit})`,
          debit: form.debit,
          debit_code: drCode,
          credit: form.credit,
          credit_code: depositType === "KAHRAMAA" ? "21100004" : "21500",
          amount: amt,
          method: form.method,
          property_name: lease.property,
          unit_ref: lease.unit,
          tenant_name: lease.tenantName,
        }, { skipDbPersist: true });
        window.dispatchEvent(new CustomEvent("finance_vouchers_updated"));
        toast.success(`${label} of QAR ${amt.toLocaleString()} received for ${lease.tenantName} (${lease.unit}).`);
        setOpen(false);
      } catch (error: any) {
        console.error(error);
        toast.error(error?.message || `Failed to record the ${label.toLowerCase()}.`);
      }
      return;
    }

    const crCode = accountCode(form.credit);
    if (type === "Receipt Voucher" && (crCode === "41100" || crCode === "41100001")) {
      toast.error("Receipt Vouchers cannot credit 41100 Rental Revenue directly. Use 12413001 Tenant Receivables — Unit SL (or 41200/41900 for non-AR income).");
      return;
    }
    if (type === "Receipt Voucher" && crCode.startsWith("12413") && !selectedReceiptLease) {
      toast.error("Select the tenant lease and unit before posting a receipt to Tenant Receivables — Unit SL.");
      return;
    }

    try {
      const { data: propRows } = await db.from("properties").select("id, title, property_code");
      const effectiveProperty = resolveCanonicalPropertyName(
        selectedReceiptLease?.property || form.property,
        selectedReceiptLease?.unit,
        ""
      );
      const effectivePropUuid = resolvePropertyUuid(effectiveProperty || form.property, propRows || []);
      const leaseDims: Record<string, string> = selectedReceiptLease
        ? {
            ...((selectedReceiptLease as any).reservationId || selectedReceiptLease.id ? { lease_id: String((selectedReceiptLease as any).reservationId || selectedReceiptLease.id) } : {}),
            ...((selectedReceiptLease as any).unitId ? { unit_id: String((selectedReceiptLease as any).unitId) } : {}),
            ...((selectedReceiptLease as any).customerId ? { customer_id: String((selectedReceiptLease as any).customerId) } : {}),
          }
        : {};
      const voucherName = selectedReceiptLease
        ? `${form.name} — ${selectedReceiptLease.tenantName} (${selectedReceiptLease.unit})`
        : form.name;
      const result = await postVoucher({
        voucher_date: form.date,
        voucher_type: type,
        description: voucherName,
        reference_no: form.voucher_no,
        source_type: "FINANCE_VOUCHER",
        lease_id: (selectedReceiptLease as any)?.reservationId || selectedReceiptLease?.id,
        unit_id: (selectedReceiptLease as any)?.unitId || undefined,
        customer_id: (selectedReceiptLease as any)?.customerId || undefined,
        property_id: effectivePropUuid,
        metadata: {
          voucher_type: type === "Payment Voucher" ? "Payment" : type === "Receipt Voucher" ? "Receipt" : "Journal",
          property_name: effectiveProperty || undefined,
          unit_ref: selectedReceiptLease?.unit,
          tenant_name: selectedReceiptLease?.tenantName,
          client_voucher_no: form.voucher_no,
        },
        lines: [
          {
            account_code: accountCode(form.debit),
            account_name: form.debit,
            debit: amt,
            credit: 0,
            property_id: effectivePropUuid,
            // The tenant's lease, unit and customer ride on every line, so the receipt reaches the unit ledger,
            // the customer's statement of account and the receivables ageing.
            ...leaseDims,
            description: selectedReceiptLease
              ? `${form.debit} — ${selectedReceiptLease.tenantName}, ${selectedReceiptLease.unit}`
              : form.debit,
          },
          {
            account_code: crCode,
            account_name: form.credit,
            debit: 0,
            credit: amt,
            property_id: effectivePropUuid,
            ...leaseDims,
            description: selectedReceiptLease
              ? `${form.credit} — ${selectedReceiptLease.tenantName}, ${selectedReceiptLease.unit}`
              : form.credit,
          },
        ],
      });
      const hasRealDbPost = Boolean(result.voucher_id && result.voucher_id !== "00000000-0000-0000-0000-000000000002");
      const persistedVoucherNo = hasRealDbPost && result.voucher_number ? result.voucher_number : form.voucher_no;
      if (form.method === "Cheque" && form.chequeNo.trim()) {
        try {
          await apiRequest("/api/accounting/voucher-cheque", { method: "POST", body: JSON.stringify({ voucher_number: persistedVoucherNo, cheque_number: form.chequeNo.trim(), cheque_date: form.chequeDate }) });
        } catch (e: any) { toast.error(e?.message || "Voucher posted, but the cheque number could not be saved"); }
      }

      setSharedVouchers(prev => [{
        id: result.voucher_id,
        leaseId: selectedReceiptLease?.id || "",
        name: voucherName,
        receiptNo: result.receipt_number,
        method: form.method,
        period: form.date,
        debit: form.debit,
        credit: form.credit,
        amount: amt,
        status: "posted" as const,
        property_name: effectiveProperty || undefined,
        unit_name: selectedReceiptLease?.unit,
        tenant_name: selectedReceiptLease?.tenantName,
      }, ...prev]);

      addFinanceStoreVoucher({
        voucher_no: persistedVoucherNo,
        voucher_type: type,
        date: form.date,
        name: `${voucherName}${effectiveProperty ? ` — ${effectiveProperty}` : ""}`,
        debit: form.debit,
        debit_code: accountCode(form.debit),
        credit: form.credit,
        credit_code: crCode,
        amount: amt,
        method: form.method,
        property_name: effectiveProperty || "Corporate / General",
        unit_ref: selectedReceiptLease?.unit,
        tenant_name: selectedReceiptLease?.tenantName,
      }, { skipDbPersist: hasRealDbPost });

      if (type === "Payment Voucher" && hasRealDbPost) {
        try { await setEntryState(persistedVoucherNo, "DRAFT"); } catch { /* state can be set from the register */ }
        void reloadEntryStates();
      }
      toast.success(type === "Payment Voucher"
        ? `Payment Voucher ${persistedVoucherNo} saved as Draft. Post it from the register to lock it.`
        : `${type} ${persistedVoucherNo} posted. Receipt ${result.receipt_number} generated.`);
      setOpen(false);
    } catch (error: any) {
      console.error(error);
      toast.error(error?.message || `Failed to post ${type}.`);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">{type}s Register</h3>
          <p className="text-xs text-muted-foreground">Transactions and double-entry postings for {type.toLowerCase()} operations.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input value={registerSearch} onChange={e => setRegisterSearch(e.target.value)} placeholder="Search number, name, property, account, amount…" className="h-9 w-72 pl-8 text-xs" />
          </div>
          <Badge variant="outline">{registerSearch.trim() ? `${filtered.filter(matchesRegisterSearch).length} of ${filtered.length}` : filtered.length} Vouchers</Badge>
          <Button size="sm" onClick={() => {
            setForm(blankVoucherForm());
            setOpen(true);
          }} className="gap-2">
            <Plus className="h-4 w-4" /> Create {type}
          </Button>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Entry Date</TableHead>
              <TableHead className="font-bold">Voucher #</TableHead>
              <TableHead className="font-bold">Name & Description</TableHead>
              <TableHead className="font-bold">Property</TableHead>
              <TableHead className="font-bold">Method</TableHead>
              <TableHead className="font-bold">Debit Account (GL)</TableHead>
              <TableHead className="font-bold">Credit Account (GL)</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="text-right font-bold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...filtered].filter(matchesRegisterSearch).sort((a, b) => new Date((b as any).date || b.period || "2026-08-18").getTime() - new Date((a as any).date || a.period || "2026-08-18").getTime()).map((v) => (
              <TableRow key={v.id} className="hover:bg-muted/30 text-xs">
                <TableCell className="font-mono text-muted-foreground">{(() => {
                  const raw = (v as any).date || v.period || "2026-08-18";
                  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
                  const d = new Date(raw);
                  return !isNaN(d.getTime()) ? d.toISOString().split("T")[0] : "2026-08-18";
                })()}</TableCell>
                <TableCell className="font-mono font-bold text-primary">{(v as any).voucher_no || v.receiptNo || v.id}</TableCell>
                <TableCell className="font-medium">{v.name}</TableCell>
                <TableCell className="text-muted-foreground font-medium">{(v as any).property_name || "Corporate"}</TableCell>
                <TableCell><Badge variant="outline" className="text-[10px]">{v.method || "System"}</Badge></TableCell>
                <TableCell className="font-mono text-blue-600 text-xs max-w-[200px] truncate" title={v.debit}>{v.debit}</TableCell>
                <TableCell className="font-mono text-emerald-600 text-xs max-w-[200px] truncate" title={v.credit}>{v.credit}</TableCell>
                <TableCell className="text-right font-mono font-bold">{Number(v.amount).toLocaleString()}</TableCell>
                <TableCell>
                  {type === "Journal Voucher" || type === "Payment Voucher" ? (
                    <EntryStateBadge state={entryStateFor(String((v as any).voucher_no || v.receiptNo || v.id))} />
                  ) : (
                  <Badge
                    variant={(v.status as string) === "posted" || (v.status as string) === "Posted" ? "default" : "secondary"}
                    className="text-[10px] capitalize"
                  >
                    {v.status || "Posted"}
                  </Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {type === "Journal Voucher" || type === "Payment Voucher" ? (() => {
                    const key = String((v as any).voucher_no || v.receiptNo || v.id);
                    const st = entryStateFor(key);
                    return (
                      <div className="flex justify-end gap-1">
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1" title="View" onClick={() => setEntryDialog({ key, mode: "view" })}><Eye className="h-3 w-3" /> View</Button>
                        {st === "DRAFT" && (
                          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1" title="Edit" onClick={() => setEntryDialog({ key, mode: "edit" })}><Pencil className="h-3 w-3" /> Edit</Button>
                        )}
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1" title="Print" onClick={() => void printJournalEntry(key)}><Printer className="h-3 w-3" /></Button>
                        {st === "DRAFT" ? (
                          <Button size="sm" className="h-7 px-2 text-[11px] bg-emerald-700 hover:bg-emerald-800" onClick={() => void runSave(() => toggleJournalState(key, "POSTED"))}>Post</Button>
                        ) : (
                          <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] text-amber-700 border-amber-500/50" onClick={() => void runSave(() => toggleJournalState(key, "DRAFT"))}>To Draft</Button>
                        )}
                      </div>
                    );
                  })() : (v.status as string) === "draft" || (v.status as string) === "Draft" || (v.status as string) === "pending" || (v.status as string) === "Pending" ? (
                    <Button
                      size="sm"
                      variant="default"
                      className="h-7 text-xs gap-1 bg-emerald-600 hover:bg-emerald-700 text-white"
                      onClick={() => {
                        setSharedVouchers(prev => prev.map(item => item.id === v.id ? { ...item, status: "posted" as const } : item));
                        toast.success(`Payment voucher ${v.receiptNo || v.id} approved & payment completed.`);
                      }}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Complete Payment
                    </Button>
                  ) : (
                    <div className="flex items-center justify-end gap-2">
                      {type === "Receipt Voucher" && (
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px] gap-1" title="Print receipt" onClick={() => openReceiptVoucherPrint(v)}>
                          <Printer className="h-3 w-3" /> Print
                        </Button>
                      )}
                      <span className="text-[11px] text-muted-foreground font-mono">Approved</span>
                    </div>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {type === "Receipt Voucher" && (
        <VoucherReceiptModal open={rvPrintOpen} onOpenChange={setRvPrintOpen} data={rvPrintData} />
      )}

      {(type === "Journal Voucher" || type === "Payment Voucher") && (
        <EntryVoucherDialog
          entryKey={entryDialog?.key || null}
          mode={entryDialog?.mode || "view"}
          title={type}
          onClose={() => setEntryDialog(null)}
          onSaved={() => void reloadEntryStates()}
        />
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={type === "Journal Voucher" ? "sm:max-w-5xl w-[95vw] max-h-[90vh] overflow-y-auto" : type === "Payment Voucher" ? "sm:max-w-4xl w-[95vw] max-h-[90vh] overflow-y-auto" : "max-w-md"}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base font-bold text-foreground">
              <FileText className="h-5 w-5 text-primary" />
              <span>Create {type}</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {type === "Journal Voucher"
                ? "Add multi-line debit and credit entries with individual line descriptions and property tagging."
                : type === "Payment Voucher"
                  ? "Pay one or multiple supplier GRNs / invoices (full or partial), post an on-account partial payment, or create a manual GL payment."
                  : `Enter voucher details and post double-entry record.`}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1 text-xs">
            {type === "Payment Voucher" && (
              <div className="flex items-center gap-2 p-1 rounded-md bg-muted w-fit">
                <button
                  type="button"
                  onClick={() => setPaymentMode("supplier")}
                  className={`px-3 py-1 rounded text-xs font-semibold transition-all ${paymentMode === "supplier" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground"}`}
                >
                  Supplier / Multi-Invoice Payment
                </button>
                <button
                  type="button"
                  onClick={() => setPaymentMode("manual")}
                  className={`px-3 py-1 rounded text-xs font-semibold transition-all ${paymentMode === "manual" ? "bg-background shadow-xs text-foreground" : "text-muted-foreground"}`}
                >
                  Manual GL Payment
                </button>
              </div>
            )}

            {/* Top Row: Date, Voucher #, Property (Optional on Payment Voucher) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <Label className="text-[11px] font-semibold">Entry Date *</Label>
                <Input type="date" className="h-8 text-xs bg-background" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
              </div>
              <div>
                <Label className="text-[11px] font-semibold">Voucher / Reference # *</Label>
                <Input className="h-8 text-xs font-mono font-bold bg-background" placeholder="Auto: next number on save" value={form.voucher_no} onChange={e => setForm({ ...form, voucher_no: e.target.value })} />
              </div>
              <div>
                <Label className="text-[11px] font-semibold flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-primary" /> {type === "Payment Voucher" ? "Property (Optional)" : "Related Property / Vehicle Cost Center"}
                </Label>
                <Select
                  value={form.property}
                  onValueChange={v => setForm({ ...form, property: v })}
                  disabled={type === "Receipt Voucher" && !!selectedReceiptLease}
                >
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue placeholder={type === "Payment Voucher" ? "Not property-specific (Optional)" : "Select Property or Vehicle Cost Center"} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All / Corporate">All / Not Property-Specific</SelectItem>
                    {COMPANY_VEHICLE_COST_CENTERS.map(veh => (
                      <SelectItem key={veh.code} value={veh.name}>
                        🚗 Vehicle No: {veh.vehicleNo} — {veh.vehicleName} ({veh.brandName}{veh.model && veh.model !== "—" ? ` ${veh.model}` : ""})
                      </SelectItem>
                    ))}
                    {propertiesList.map(p => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {type === "Receipt Voucher" && (
              <div>
                <Label className="text-[11px] font-semibold">Tenant / Lease / Unit *</Label>
                <SearchableSelect
                  value={form.leaseId || "none"}
                  placeholder="Search tenant, unit or property..."
                  emptyText="No matching tenant"
                  options={[
                    { label: "Select tenant and unit", value: "none" },
                    ...leases.map(lease => ({
                      label: `${lease.tenantName} — ${lease.unit} (${lease.property})`,
                      value: lease.id,
                    })),
                  ]}
                  onValueChange={value => {
                    const lease = leases.find(item => item.id === value);
                    setForm(current => ({
                      ...current,
                      leaseId: lease?.id || "",
                      property: lease ? resolveCanonicalPropertyName(lease.property, lease.unit, current.property) : current.property,
                      credit: lease
                        ? current.receiptFor === "SECURITY" ? "21500 - Security Deposit — Unit SL"
                          : current.receiptFor === "KAHRAMAA" ? "21100004 - Kahramaa Deposit"
                          : "12413001 - Tenant Receivables — Unit SL"
                        : current.credit,
                    }));
                  }}
                />
              </div>
            )}

            {type === "Receipt Voucher" && (
              <div>
                <Label className="text-[11px] font-semibold">Receipt For *</Label>
                <Select
                  value={form.receiptFor}
                  onValueChange={(v: "RENT" | "SECURITY" | "KAHRAMAA") => setForm(current => ({
                    ...current,
                    receiptFor: v,
                    credit: v === "SECURITY" ? "21500 - Security Deposit — Unit SL"
                      : v === "KAHRAMAA" ? "21100004 - Kahramaa Deposit"
                      : current.leaseId ? "12413001 - Tenant Receivables — Unit SL" : "",
                  }))}
                >
                  <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="RENT">Rent / Tenant Receivable</SelectItem>
                    <SelectItem value="SECURITY">Security Deposit (held against the unit)</SelectItem>
                    <SelectItem value="KAHRAMAA">Kahramaa Deposit (held against the unit)</SelectItem>
                  </SelectContent>
                </Select>
                {form.receiptFor !== "RENT" && (
                  <p className="text-[10px] text-muted-foreground mt-1">
                    Recorded in the Deposits register for the selected lease and unit (Cr {form.receiptFor === "KAHRAMAA" ? "21100004 Kahramaa Deposit" : "21500 Security Deposit — unit SL"}).
                  </p>
                )}
              </div>
            )}

            {/* Description */}
            <div>
              <Label className="text-[11px] font-semibold">Journal Description / Narration *</Label>
              <Input
                className="h-8 text-xs bg-background"
                placeholder="e.g. End of month adjustment, reclassification, depreciation"
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
              />
            </div>

            {/* ── MULTI-LINE JOURNAL ENTRY SECTION (IF TYPE === "Journal Voucher") ── */}
            {type === "Journal Voucher" ? (
              <div className="space-y-2.5 border rounded-lg p-3 bg-muted/20">
                <div className="flex justify-between items-center">
                  <span className="font-semibold text-xs uppercase tracking-wide text-foreground">
                    Journal Lines (Multi Debit / Credit &amp; Line-by-Line Property)
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs gap-1 border-blue-500/40 text-blue-600 hover:bg-blue-50"
                      onClick={() => setJournalLines(lines => [
                        ...lines,
                        { id: String(Date.now() + Math.random()), type: "DR", account: COMMON_GL_ACCOUNTS[0]?.name || "", property: form.property || propertiesList[0] || "All / Corporate", amount: "0", description: form.name }
                      ])}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Debit (Dr) Line
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs gap-1 border-emerald-500/40 text-emerald-600 hover:bg-emerald-50"
                      onClick={() => setJournalLines(lines => [
                        ...lines,
                        { id: String(Date.now() + Math.random()), type: "CR", account: (COMMON_GL_ACCOUNTS[1] ?? COMMON_GL_ACCOUNTS[0])?.name ?? "", property: form.property || propertiesList[0] || "All / Corporate", amount: "0", description: form.name }
                      ])}
                    >
                      <Plus className="h-3.5 w-3.5" /> Add Credit (Cr) Line
                    </Button>
                  </div>
                </div>

                <div className="border rounded-lg overflow-x-auto bg-background">
                  <table className="w-full min-w-[880px] text-xs">
                    <thead className="bg-muted/60 text-muted-foreground font-semibold border-b">
                      <tr>
                        <th className="py-2.5 px-2 text-center w-20 whitespace-nowrap">Dr / Cr</th>
                        <th className="py-2.5 px-2 text-left w-60 whitespace-nowrap">GL Account</th>
                        <th className="py-2.5 px-2 text-left w-52 whitespace-nowrap">Property / Cost Center</th>
                        <th className="py-2.5 px-2 text-left min-w-[180px] whitespace-nowrap">Line Description / Memo</th>
                        <th className="py-2.5 px-2 text-right w-28 whitespace-nowrap">Debit (QAR)</th>
                        <th className="py-2.5 px-2 text-right w-28 whitespace-nowrap">Credit (QAR)</th>
                        <th className="py-2.5 px-1 text-center w-10"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {journalLines.map((line, idx) => (
                        <tr key={line.id} className="hover:bg-muted/20">
                          <td className="py-2 px-2 text-center">
                            <Select
                              value={line.type}
                              onValueChange={(val: "DR" | "CR") => {
                                setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, type: val } : l));
                              }}
                            >
                              <SelectTrigger className={`h-8 text-xs font-bold w-full ${line.type === "DR" ? "text-blue-600 border-blue-300 bg-blue-50/50" : "text-emerald-600 border-emerald-300 bg-emerald-50/50"}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="DR" className="text-blue-600 font-bold">DR</SelectItem>
                                <SelectItem value="CR" className="text-emerald-600 font-bold">CR</SelectItem>
                              </SelectContent>
                            </Select>
                          </td>
                          <td className="py-2 px-2">
                            <SearchableSelect
                              value={line.account}
                              onValueChange={(val) => {
                                setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, account: val } : l));
                              }}
                              options={COMMON_GL_ACCOUNTS.map(a => ({ label: a.name, value: a.name }))}
                              placeholder="Select GL Account..."
                              emptyText="No matching GL account"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <Select
                              value={line.property || form.property || "All / Corporate"}
                              onValueChange={(val) => {
                                setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, property: val, unitId: undefined, leaseRef: undefined } : l));
                              }}
                            >
                              <SelectTrigger className="h-8 text-xs w-full">
                                <SelectValue placeholder="Select Property" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="All / Corporate">All / Corporate Office</SelectItem>
                                {propertiesList.map(p => (
                                  <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            {jvCostCenters.length > 0 && (
                              <div className="mt-1">
                                <SearchableSelect
                                  value={line.costCenter || "none"}
                                  onValueChange={(val) => {
                                    setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, costCenter: !val || val === "none" ? undefined : val } : l));
                                  }}
                                  options={[{ label: "No cost center", value: "none" }, ...jvCostCenters.map(cc => ({ label: cc.name, value: cc.id }))]}
                                  placeholder="Cost center / vehicle / employee..."
                                  emptyText="No matching cost center"
                                />
                              </div>
                            )}
                            {!/receivable/i.test(line.account) && (
                              <div className="mt-1">
                                <SearchableSelect
                                  value={line.unitId || "none"}
                                  onValueChange={(val) => {
                                    const u = units.find(x => x.id === val);
                                    setJournalLines(lines => lines.map((l, i) => i !== idx ? l : u
                                      ? { ...l, unitId: u.id, property: propertiesList.includes(u.property) ? u.property : l.property }
                                      : { ...l, unitId: undefined }));
                                  }}
                                  options={journalUnitOptions(units, line.property || form.property)}
                                  placeholder="Unit (optional)..."
                                  emptyText="No matching unit"
                                />
                              </div>
                            )}
                            {/receivable/i.test(line.account) && (
                              <div className="mt-1">
                                <SearchableSelect
                                  value={line.leaseRef || ""}
                                  onValueChange={(val) => {
                                    setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, leaseRef: val || undefined } : l));
                                  }}
                                  options={((leases || []) as any[])
                                    .filter((l) => !["cancelled", "draft"].includes(String(l.status || "").toLowerCase()))
                                    .filter((l) => {
                                      const lp = line.property || form.property;
                                      return !lp || lp === "All / Corporate" || resolveCanonicalPropertyName(l.property, undefined, l.property) === resolveCanonicalPropertyName(lp, undefined, lp);
                                    })
                                    .sort((a, b) => String(a.unit).localeCompare(String(b.unit)) || String(b.startDate).localeCompare(String(a.startDate)))
                                    .map((l) => ({
                                      label: `${l.unit} — ${l.tenantName} [${String(l.startDate).slice(0, 10)} to ${String(l.endDate).slice(0, 10)}]`,
                                      value: String(l.reservationId || l.id),
                                    }))}
                                  placeholder="Unit / tenant (for SOA)..."
                                  emptyText="Select a property first"
                                />
                              </div>
                            )}
                          </td>
                          <td className="py-2 px-2">
                            <Input
                              className="h-8 text-xs w-full"
                              placeholder="Line description / reason"
                              value={line.description}
                              onChange={(e) => {
                                const val = e.target.value;
                                setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, description: val } : l));
                              }}
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            {line.type === "DR" ? (
                              <Input
                                type="number"
                                step="0.01"
                                className="h-8 text-xs font-mono font-bold text-right text-blue-700 bg-blue-50/30 border-blue-200 w-full"
                                value={line.amount}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, amount: val } : l));
                                }}
                              />
                            ) : (
                              <span className="text-muted-foreground font-mono text-center block">—</span>
                            )}
                          </td>
                          <td className="py-2 px-2 text-right">
                            {line.type === "CR" ? (
                              <Input
                                type="number"
                                step="0.01"
                                className="h-8 text-xs font-mono font-bold text-right text-emerald-700 bg-emerald-50/30 border-emerald-200 w-full"
                                value={line.amount}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setJournalLines(lines => lines.map((l, i) => i === idx ? { ...l, amount: val } : l));
                                }}
                              />
                            ) : (
                              <span className="text-muted-foreground font-mono text-center block">—</span>
                            )}
                          </td>
                          <td className="py-2 px-1 text-center">
                            {journalLines.length > 2 && (
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                                onClick={() => setJournalLines(lines => lines.filter((_, i) => i !== idx))}
                              >
                                <XCircle className="h-4 w-4" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-muted/40 font-bold border-t">
                      <tr>
                        <td colSpan={4} className="py-2.5 px-3 text-right uppercase text-[11px]">
                          Totals &amp; Trial Balance:
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-blue-700 text-xs">
                          QR {totalDr.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono text-emerald-700 text-xs">
                          QR {totalCr.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </td>
                        <td className="text-center py-2.5">
                          {isBalanced ? (
                            <span className="text-emerald-600 font-bold text-sm" title="Balanced">✓</span>
                          ) : (
                            <span className="text-destructive font-bold text-sm" title="Out of balance">✗</span>
                          )}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Balance validation alert */}
                {!isBalanced && (
                  <div className="rounded p-2 bg-destructive/10 border border-destructive/30 text-destructive text-[11px] flex justify-between items-center">
                    <span>⚠️ Journal Blocked: Total Debit (QR {totalDr.toLocaleString(undefined, { minimumFractionDigits: 2 })}) and Total Credit (QR {totalCr.toLocaleString(undefined, { minimumFractionDigits: 2 })}) are not tallied! Difference: QR {Math.abs(totalDr - totalCr).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                    <span className="font-semibold">System requires Debit === Credit to accept Journal</span>
                  </div>
                )}
              </div>
            ) : type === "Payment Voucher" && paymentMode === "supplier" ? (
              /* Multi-Invoice / Multi-GRN & Partial Supplier Payment Mode */
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <Label className="text-[11px] font-semibold">Supplier / Vendor *</Label>
                    <SearchableSelect
                      value={selectedVendorKey}
                      placeholder="Select supplier..."
                      emptyText="No vendors found"
                      options={vendors.map(v => ({ label: `${v.name} (${v.code})`, value: String(v.id) }))}
                      onValueChange={(val) => {
                        setSelectedVendorKey(val);
                        setUnallocatedPayAmount("");
                        void loadVendorOpenItems(val);
                      }}
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold">Payment Method</Label>
                    <Select value={form.method} onValueChange={v => {
                      setForm(current => ({ ...current, method: v }));
                      if (v === "Cash") setPaymentBankGl("12100001 - Cash In Hand");
                      else if (paymentBankGl.startsWith("12100") && BANK_GL_ACCOUNTS[0]) setPaymentBankGl(BANK_GL_ACCOUNTS[0].name);
                    }}>
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                        <SelectItem value="Cheque">Cheque</SelectItem>
                        <SelectItem value="Cash">Cash</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold">Disbursing Bank / Cash Account *</Label>
                    <SearchableSelect
                      value={paymentBankGl}
                      placeholder="Select Bank / Cash GL..."
                      emptyText="No matching bank/cash account"
                      options={[
                        ...BANK_GL_ACCOUNTS,
                        { code: "12100001", name: "12100001 - Cash In Hand" },
                        { code: "12100002", name: "12100002 - Petty Cash" },
                      ].map(a => ({ label: a.name, value: a.name }))}
                      onValueChange={setPaymentBankGl}
                    />
                  </div>
                  {form.method === "Cheque" && (
                    <>
                      <div>
                        <Label className="text-[11px] font-semibold">Cheque Number *</Label>
                        <Input className="h-8 text-xs font-mono bg-background" value={form.chequeNo} onChange={e => setForm(f => ({ ...f, chequeNo: e.target.value }))} placeholder="e.g. 971020" />
                      </div>
                      <div>
                        <Label className="text-[11px] font-semibold">Cheque Date</Label>
                        <Input type="date" className="h-8 text-xs bg-background" value={form.chequeDate} onChange={e => setForm(f => ({ ...f, chequeDate: e.target.value }))} />
                      </div>
                    </>
                  )}
                </div>

                {selectedVendorKey && (
                  <div className="rounded-lg border bg-muted/20 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-foreground">{vendorLedgerInfo.vendor_gl_name}</span>
                        <Badge variant="outline" className="font-mono text-[10px] text-amber-700 border-amber-300 bg-amber-50">
                          Supplier GL: {vendorLedgerInfo.vendor_gl_code || "21000 (Auto-Assigned on Post)"}
                        </Badge>
                      </div>
                      <span className="font-mono font-bold text-primary">
                        Current Payable Balance: QAR {vendorLedgerInfo.ledger_balance.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                      </span>
                    </div>

                    {loadingVendorItems ? (
                      <div className="py-4 text-center text-muted-foreground flex items-center justify-center gap-2">
                        <Loader2 className="h-4 w-4 animate-spin" /> Loading open GRNs / invoices...
                      </div>
                    ) : openApItems.length === 0 ? (
                      <div className="text-[11px] text-muted-foreground italic py-2">
                        No unpaid GRNs or invoices found. You can still post a lump-sum / on-account supplier payment below.
                      </div>
                    ) : (
                      <div className="border rounded bg-background overflow-x-auto max-h-56 overflow-y-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-muted/60 text-muted-foreground border-b">
                            <tr>
                              <th className="py-1.5 px-2 w-8 text-center">Pay</th>
                              <th className="py-1.5 px-2 text-left">GRN / Invoice #</th>
                              <th className="py-1.5 px-2 text-left">PO #</th>
                              <th className="py-1.5 px-2 text-left">Date</th>
                              <th className="py-1.5 px-2 text-right">Total (QAR)</th>
                              <th className="py-1.5 px-2 text-right">Remaining</th>
                              <th className="py-1.5 px-2 text-right w-32">Pay Amount (QAR)</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y">
                            {openApItems.map((inv) => {
                              const state = selectedAllocs[inv.invoice_number] || { checked: false, amount: String(inv.remaining_amount) };
                              return (
                                <tr key={inv.id} className={state.checked ? "bg-primary/5" : "hover:bg-muted/20"}>
                                  <td className="py-1.5 px-2 text-center">
                                    <input
                                      type="checkbox"
                                      checked={state.checked}
                                      onChange={(e) => {
                                        const checked = e.target.checked;
                                        setSelectedAllocs(prev => ({
                                          ...prev,
                                          [inv.invoice_number]: {
                                            checked,
                                            amount: prev[inv.invoice_number]?.amount || String(inv.remaining_amount),
                                          },
                                        }));
                                      }}
                                    />
                                  </td>
                                  <td className="py-1.5 px-2 font-mono font-semibold">{inv.invoice_number}</td>
                                  <td className="py-1.5 px-2 font-mono text-emerald-700">{inv.po_number || "—"}</td>
                                  <td className="py-1.5 px-2">{showDate(inv.invoice_date || "—")}</td>
                                  <td className="py-1.5 px-2 text-right font-mono">{inv.total_amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                  <td className="py-1.5 px-2 text-right font-mono font-bold text-amber-700">{inv.remaining_amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}</td>
                                  <td className="py-1.5 px-2 text-right">
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      max={inv.remaining_amount}
                                      disabled={!state.checked}
                                      className="h-7 text-xs font-mono text-right"
                                      value={state.amount}
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setSelectedAllocs(prev => ({
                                          ...prev,
                                          [inv.invoice_number]: { checked: true, amount: val },
                                        }));
                                      }}
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                      <div>
                        <Label className="text-[11px] font-semibold">
                          {anyInvoiceChecked ? "Total Selected Allocation (QAR)" : "Partial / On-Account Payment Amount (QAR)"}
                        </Label>
                        {anyInvoiceChecked ? (
                          <Input
                            readOnly
                            className="h-8 text-xs font-mono font-bold bg-muted"
                            value={selectedInvoicePayTotal.toFixed(2)}
                          />
                        ) : (
                          <Input
                            type="number"
                            step="0.01"
                            min="0"
                            placeholder="Enter partial payment without selecting invoices..."
                            className="h-8 text-xs font-mono font-bold bg-background"
                            value={unallocatedPayAmount}
                            onChange={(e) => setUnallocatedPayAmount(e.target.value)}
                          />
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground flex items-end pb-1">
                        {anyInvoiceChecked
                          ? "Selected GRNs / invoices will be marked Settled or Partial; the rest stay open."
                          : "Unallocated partial payments reduce the supplier ledger; final zero-settlement closes all open GRNs."}
                      </div>
                    </div>

                    {(anyInvoiceChecked ? selectedInvoicePayTotal : parseFloat(unallocatedPayAmount) || 0) > 0 && (
                      <div className="rounded border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-2 font-mono text-[11px] flex justify-between">
                        <span>Dr. {vendorLedgerInfo.vendor_gl_code || "21000xxx"} - {vendorLedgerInfo.vendor_gl_name}</span>
                        <span>Cr. {paymentBankGl}</span>
                        <span className="font-bold">QAR {(anyInvoiceChecked ? selectedInvoicePayTotal : parseFloat(unallocatedPayAmount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Single Debit & Credit for Manual Payment / Receipt Voucher */
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-[11px] font-semibold">Debit GL Account</Label>
                    <SearchableSelect
                      value={form.debit}
                      onValueChange={v => setForm({ ...form, debit: v })}
                      options={debitAccountOptions.map(a => ({ label: a.name, value: a.name }))}
                      placeholder="Select Debit GL Account..."
                      emptyText="No matching GL account"
                    />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold">Credit GL Account</Label>
                    <SearchableSelect
                      value={form.credit}
                      onValueChange={v => setForm({ ...form, credit: v })}
                      disabled={type === "Receipt Voucher" && form.receiptFor !== "RENT"}
                      options={
                        type === "Receipt Voucher" && form.receiptFor !== "RENT"
                          ? [{ label: form.credit, value: form.credit }]
                          : creditAccountOptions.map(a => ({ label: a.name, value: a.name }))
                      }
                      placeholder="Select Credit GL Account..."
                      emptyText="No matching GL account"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label className="text-[11px] font-semibold">Amount (QAR)</Label>
                    <Input type="number" className="h-8 text-xs font-mono font-bold bg-background" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} />
                  </div>
                  <div>
                    <Label className="text-[11px] font-semibold">Payment Method</Label>
                    <Select value={form.method} onValueChange={v => setForm(current => ({
                      ...current,
                      method: v,
                      ...(type === "Receipt Voucher" ? {
                        debit: v === "Cash"
                          ? "12100001 - Cash In Hand / Operating Cash"
                          : current.debit.startsWith("12100001")
                            ? (BANK_GL_ACCOUNTS[0]?.name ?? "")
                            : current.debit,
                      } : {}),
                    }))}>
                      <SelectTrigger className="h-8 text-xs bg-background"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Bank Transfer">Bank Transfer</SelectItem>
                        <SelectItem value="Cheque">Cheque</SelectItem>
                        <SelectItem value="Cash">Cash</SelectItem>
                        <SelectItem value="PDC">PDC</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {form.method === "Cheque" && (
                    <>
                      <div>
                        <Label className="text-[11px] font-semibold">Cheque Number *</Label>
                        <Input className="h-8 text-xs font-mono bg-background" value={form.chequeNo} onChange={e => setForm(f => ({ ...f, chequeNo: e.target.value }))} placeholder="e.g. 971020" />
                      </div>
                      <div>
                        <Label className="text-[11px] font-semibold">Cheque Date</Label>
                        <Input type="date" className="h-8 text-xs bg-background" value={form.chequeDate} onChange={e => setForm(f => ({ ...f, chequeDate: e.target.value }))} />
                      </div>
                    </>
                  )}
                </div>

                {/* Live GL / COA Impact Preview */}
                {parseFloat(form.amount) > 0 && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-2.5 space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-semibold">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <span>Ledgers / Accounts Updated by this {type}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                      <div className="bg-background p-2 rounded border border-emerald-200">
                        <span className="text-emerald-700 dark:text-emerald-400 font-bold block">Debit (DR):</span>
                        <span>{form.debit}</span>
                        <span className="block font-bold text-emerald-600 mt-1">QR {parseFloat(form.amount || '0').toLocaleString()}</span>
                      </div>
                      <div className="bg-background p-2 rounded border border-rose-200">
                        <span className="text-rose-600 dark:text-rose-400 font-bold block">Credit (CR):</span>
                        <span>{form.credit}</span>
                        <span className="block font-bold text-rose-600 mt-1">QR {parseFloat(form.amount || '0').toLocaleString()}</span>
                      </div>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={submitting}>Cancel</Button>
            <Button
              className="bg-primary text-primary-foreground"
              disabled={submitting || (type === "Journal Voucher" && !isBalanced)}
              onClick={() => void runSave(handleAdd)}
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
              Post {type}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ReceivableInvoiceSubModule({ role }: { role: FinanceModuleProps["role"] }) {
  const navigate = useNavigate({ from: FINANCE_ROUTE_BY_ROLE[role] });
  const { leases, units, customers } = useAppData();
  const { addReceivableInvoice, receivableInvoices: storeReceivables, markReceivableInvoicePaid } = useFinanceStore();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<ReceivableInvoice[]>([]);
  const [selectedLeaseId, setSelectedLeaseId] = useState<string>("");

  // Dialog States
  const [bulkDialogOpen, setBulkDialogOpen] = useState(false);
  const [bulkDialogMode, setBulkDialogMode] = useState<"property" | "customer">("property");
  const [selectedInvoiceForView, setSelectedInvoiceForView] = useState<ReceivableInvoice | null>(null);
  const [statementCustomer, setStatementCustomer] = useState<{ id: string; name: string } | null>(null);

  // Filters & Search
  const [searchTerm, setSearchTerm] = useState("");
  const [propertyFilter, setPropertyFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");

  // Unique properties list
  const propertiesList = useMemo(() => {
    const set = new Set<string>();
    leases.forEach(l => { if (l.property) set.add(l.property); });
    units.forEach(u => { if (u.property) set.add(u.property); });

    return Array.from(set).sort();
  }, [leases, units]);

  const blankArForm = () => ({
    invoice_no: `INV-AR-${Math.floor(1000 + Math.random() * 9000)}`,
    tenant: "",
    property: "",
    unit: "",
    date: new Date().toISOString().split("T")[0],
    due_date: new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0],
    stream: "",
    amount: "",
  });
  const [form, setForm] = useState(blankArForm);

  // Filtered units based on selected property
  const availableUnits = useMemo(() => {
    return units.filter(u => !form.property || u.property === form.property);
  }, [units, form.property]);

  // Quick select a lease
  function handleSelectLease(leaseId: string) {
    setSelectedLeaseId(leaseId);
    const l = leases.find(item => item.id === leaseId);
    if (l) {
      setForm(prev => ({
        ...prev,
        tenant: l.tenantName || prev.tenant,
        property: l.property || prev.property,
        unit: l.unit || prev.unit,
        amount: String(l.monthlyRent || prev.amount),
      }));
    }
  }

  function handleAdd() {
    const amt = parseFloat(form.amount) || 0;
    if (amt <= 0) {
      toast.error("Invoice amount must be greater than zero.");
      return;
    }
    if (!form.tenant) {
      toast.error("Please specify tenant name.");
      return;
    }

    const targetUnit = (form.unit || "").trim().toUpperCase();
    const targetPeriod = (form.date || "").slice(0, 7);
    if (targetUnit && targetPeriod) {
      const duplicateInv = allInvoices.find(inv => {
        const st = String(inv.status || "");
        if (st === "Cancelled" || st === "Void") return false;
        const invUnit = (inv.unit || "").trim().toUpperCase();
        const invPeriod = (inv.billingPeriod || (inv as any).billing_month || (inv.date || "").slice(0, 7)).trim();
        return invUnit === targetUnit && invPeriod === targetPeriod;
      });
      if (duplicateInv) {
        toast.error(
          `Duplicate Restricted: Unit ${form.unit} already has an invoice (${duplicateInv.invoice_no}) generated for period ${targetPeriod}.`
        );
        return;
      }
    }

    const newInv: ReceivableInvoice = {
      id: `ar-${Date.now()}`,
      invoice_no: form.invoice_no,
      tenant: form.tenant,
      property: form.property,
      unit: form.unit,
      date: form.date,
      due_date: form.due_date,
      billingPeriod: targetPeriod || undefined,
      stream: form.stream,
      account_code: form.stream.split(/\s+/)[0] || "41100",
      amount: amt,
      status: "Pending",
    };

    setData(prev => [newInv, ...prev]);

    // Authoritative FinanceStore sync
    addReceivableInvoice(newInv);

    toast.success(`AR Invoice ${form.invoice_no} created and posted to Tenant Receivables.`);
    setOpen(false);
  }

  // Combined Invoices (strictly real store + user-created invoices; no synthetic seed rows)
  const allInvoices = useMemo(() => {
    const list = [...storeReceivables];
    data.forEach(d => {
      if (!list.some(item => item.invoice_no === d.invoice_no)) {
        list.push(d);
      }
    });

    return list.sort((a, b) => new Date(b.date || "").getTime() - new Date(a.date || "").getTime());
  }, [storeReceivables, data]);

  // Filtered Invoices
  const filteredInvoices = useMemo(() => {
    return allInvoices.filter(inv => {
      if (propertyFilter !== "ALL" && inv.property !== propertyFilter) return false;
      if (statusFilter !== "ALL" && inv.status !== statusFilter) return false;
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        return (
          inv.invoice_no.toLowerCase().includes(term) ||
          inv.tenant.toLowerCase().includes(term) ||
          inv.unit.toLowerCase().includes(term) ||
          inv.property.toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [allInvoices, propertyFilter, statusFilter, searchTerm]);

  const totalInvoiced = useMemo(() => filteredInvoices.reduce((s, i) => s + (Number(i.amount) || 0), 0), [filteredInvoices]);
  const totalPending = useMemo(() => filteredInvoices.filter(i => i.status !== "Paid").reduce((s, i) => s + (Number(i.amount) || 0), 0), [filteredInvoices]);

  return (
    <div className="space-y-4">
      {/* Header and Bulk Actions Toolbar */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h3 className="text-base font-bold text-foreground">Accounts Receivable (AR) Invoices &amp; Bulk Billing</h3>
          <p className="text-xs text-muted-foreground">
            Generate and manage rental invoices, CAM, and service charges bulk property-wise or customer-wise.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Unbilled Units Report Shortcut */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigate({ search: { tab: "unbilled_units_report" } })}
            className="gap-1.5 border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 font-semibold text-xs shadow-xs"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            Unbilled Units Report
          </Button>

          {/* Bulk Invoices - Property-Wise */}
          <Button
            size="sm"
            onClick={() => {
              setBulkDialogMode("property");
              setBulkDialogOpen(true);
            }}
            className="gap-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs shadow-xs"
          >
            <Building2 className="h-3.5 w-3.5" />
            Bulk Invoice (Property-Wise)
          </Button>

          {/* Bulk Invoices - Customer-Wise */}
          <Button
            size="sm"
            onClick={() => {
              setBulkDialogMode("customer");
              setBulkDialogOpen(true);
            }}
            className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs shadow-xs"
          >
            <Users className="h-3.5 w-3.5" />
            Bulk Invoice (Customer-Wise)
          </Button>

          {/* Single Invoice */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSelectedLeaseId("");
              setForm(blankArForm());
              setOpen(true);
            }}
            className="gap-1.5 text-xs border-primary/20 hover:bg-primary/5"
          >
            <Plus className="h-3.5 w-3.5 text-primary" /> Create AR Invoice
          </Button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
        <Card className="border bg-card">
          <CardContent className="p-3.5 space-y-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground">Total Invoices</span>
            <p className="text-lg font-bold font-mono text-foreground">{filteredInvoices.length}</p>
            <p className="text-[10px] text-muted-foreground">Active in ledger</p>
          </CardContent>
        </Card>

        <Card className="border bg-card">
          <CardContent className="p-3.5 space-y-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground">Total Invoiced Amount</span>
            <p className="text-lg font-bold font-mono text-foreground">
              QAR {totalInvoiced.toLocaleString()}
            </p>
            <p className="text-[10px] text-muted-foreground">Current filtered sum</p>
          </CardContent>
        </Card>

        <Card className="border bg-card">
          <CardContent className="p-3.5 space-y-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground">Total Collected</span>
            <p className="text-lg font-bold font-mono text-emerald-600 dark:text-emerald-400">
              QAR {(totalInvoiced - totalPending).toLocaleString()}
            </p>
            <p className="text-[10px] text-muted-foreground">Settled invoices</p>
          </CardContent>
        </Card>

        <Card className="border bg-card">
          <CardContent className="p-3.5 space-y-1">
            <span className="text-[10px] uppercase font-bold text-muted-foreground">Pending / Overdue</span>
            <p className="text-lg font-bold font-mono text-rose-600 dark:text-rose-400">
              QAR {totalPending.toLocaleString()}
            </p>
            <p className="text-[10px] text-muted-foreground">Awaiting payment</p>
          </CardContent>
        </Card>
      </div>

      {/* Search and Filters Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 rounded-lg border bg-muted/20 text-xs">
        <div className="flex items-center gap-2 w-full sm:w-auto flex-1 max-w-md">
          <div className="relative w-full">
            <Search className="h-3.5 w-3.5 text-muted-foreground absolute left-2.5 top-2.5" />
            <Input
              className="h-8 pl-8 text-xs bg-background"
              placeholder="Search by invoice #, tenant, unit, or property..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          {/* Property Filter */}
          <Select value={propertyFilter} onValueChange={setPropertyFilter}>
            <SelectTrigger className="h-8 text-xs w-44 bg-background">
              <SelectValue placeholder="All Properties" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Properties</SelectItem>
              {propertiesList.map(p => (
                <SelectItem key={p} value={p}>{p}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Status Filter */}
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="h-8 text-xs w-32 bg-background">
              <SelectValue placeholder="All Statuses" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Statuses</SelectItem>
              <SelectItem value="Pending">Pending</SelectItem>
              <SelectItem value="Paid">Paid</SelectItem>
              <SelectItem value="Overdue">Overdue</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Invoices Table */}
      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Entry Date</TableHead>
              <TableHead className="font-bold">Invoice #</TableHead>
              <TableHead className="font-bold">Tenant / Customer</TableHead>
              <TableHead className="font-bold">Property &amp; Unit</TableHead>
              <TableHead className="font-bold">Revenue GL Stream</TableHead>
              <TableHead className="font-bold">Due Date</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
              <TableHead className="text-center font-bold">Status</TableHead>
              <TableHead className="text-center font-bold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredInvoices.length === 0 ? (
              <TableRow>
                <TableCell colSpan={9} className="text-center py-8 text-xs text-muted-foreground">
                  No invoices found matching criteria.
                </TableCell>
              </TableRow>
            ) : (
              filteredInvoices.map((row) => (
                <TableRow key={row.invoice_no} className="hover:bg-muted/30 text-xs">
                  <TableCell className="font-mono text-muted-foreground">{showDate(row.date)}</TableCell>
                  <TableCell className="font-mono font-bold text-primary">
                    <button
                      onClick={() => setSelectedInvoiceForView(row)}
                      className="hover:underline text-left text-primary"
                      title="View / Print Invoice"
                    >
                      {row.invoice_no}
                    </button>
                  </TableCell>
                  <TableCell className="font-semibold">{row.tenant}</TableCell>
                  <TableCell className="text-muted-foreground">{row.property} — <strong className="font-mono text-foreground">{row.unit}</strong></TableCell>
                  <TableCell className="font-mono text-xs text-blue-600 dark:text-blue-400">{row.stream}</TableCell>
                  <TableCell className="font-mono">{showDate(row.due_date)}</TableCell>
                  <TableCell className="text-right font-mono font-bold">{row.amount.toLocaleString()}</TableCell>
                  <TableCell className="text-center">
                    <Badge variant={row.status === "Paid" ? "default" : row.status === "Overdue" ? "destructive" : "outline"} className="text-[10px]">
                      {row.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-center">
                    <div className="flex items-center justify-center gap-1.5">
                      {/* View & Print */}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSelectedInvoiceForView(row)}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-primary"
                        title="View / Print Invoice"
                      >
                        <Printer className="h-3.5 w-3.5" />
                      </Button>

                      {/* Customer Statement */}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          const cust = customers.find(c => c.name.toLowerCase() === row.tenant.toLowerCase());
                          setStatementCustomer({
                            id: cust ? String(cust.id || cust.customerId) : row.tenant,
                            name: row.tenant,
                          });
                        }}
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-emerald-600"
                        title="View Customer Statement of Account"
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </Button>

                      {/* Mark Paid / Settle */}
                      {row.status !== "Paid" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => markReceivableInvoicePaid(row.invoice_no)}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-emerald-600"
                          title="Record Collection / Mark Paid"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Single Invoice Generation Dialog */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              <span>Create Accounts Receivable Invoice</span>
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Select or enter tenant, property, unit, and income account to bill tenant receivables.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-1 text-xs">
            {/* Quick Lease Autofill Option */}
            {leases.length > 0 && (
              <div className="p-2.5 rounded-lg border bg-muted/40 space-y-1">
                <Label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wide">
                  ⚡ Quick Auto-Fill from Active Lease
                </Label>
                <Select value={selectedLeaseId} onValueChange={handleSelectLease}>
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="Choose active lease to auto-populate..." />
                  </SelectTrigger>
                  <SelectContent>
                    {leases.map(l => (
                      <SelectItem key={l.id} value={l.id}>
                        {l.tenantName} — {l.unit} ({l.property}) &bull; QR {l.monthlyRent?.toLocaleString()}/mo
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Entry Date & Invoice # */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Entry Date *</Label>
                <Input type="date" className="h-8 text-xs bg-background" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Invoice # *</Label>
                <Input className="h-8 text-xs font-mono font-bold bg-background" value={form.invoice_no} onChange={e => setForm({ ...form, invoice_no: e.target.value })} />
              </div>
            </div>

            {/* Tenant Name & Amount */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <div className="flex justify-between items-center">
                  <Label className="text-[11px] font-semibold">Tenant Name *</Label>
                  {selectedLeaseId && (
                    <span className="text-[10px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                      Locked to Lease
                    </span>
                  )}
                </div>
                <Input
                  className={`h-8 text-xs ${selectedLeaseId ? "bg-muted/70 text-foreground cursor-not-allowed font-medium" : "bg-background"}`}
                  placeholder="Enter or select tenant"
                  value={form.tenant}
                  readOnly={Boolean(selectedLeaseId)}
                  onChange={e => {
                    if (!selectedLeaseId) {
                      setForm({ ...form, tenant: e.target.value });
                    }
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Amount (QAR) *</Label>
                <Input
                  type="number"
                  className="h-8 text-xs font-mono font-bold bg-background"
                  value={form.amount}
                  onChange={e => setForm({ ...form, amount: e.target.value })}
                />
              </div>
            </div>

            {/* Property & Unit Selectors */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold flex items-center gap-1">
                  <Building2 className="h-3.5 w-3.5 text-primary" /> Property *
                </Label>
                <Select
                  value={form.property}
                  onValueChange={v => setForm({ ...form, property: v, unit: availableUnits.find(u => u.property === v)?.unit || form.unit })}
                >
                  <SelectTrigger className="h-8 text-xs bg-background">
                    <SelectValue placeholder="Select Property" />
                  </SelectTrigger>
                  <SelectContent>
                    {propertiesList.map(p => (
                      <SelectItem key={p} value={p}>{p}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Unit *</Label>
                {availableUnits.length > 0 ? (
                  <Select value={form.unit} onValueChange={v => setForm({ ...form, unit: v })}>
                    <SelectTrigger className="h-8 text-xs bg-background">
                      <SelectValue placeholder="Select Unit" />
                    </SelectTrigger>
                    <SelectContent>
                      {availableUnits.map(u => (
                        <SelectItem key={u.id || u.unit} value={u.unit}>
                          {u.unit} {u.currentTenant ? `(${u.currentTenant})` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    className="h-8 text-xs bg-background"
                    placeholder="Unit reference e.g. Flat16"
                    value={form.unit}
                    onChange={e => setForm({ ...form, unit: e.target.value })}
                  />
                )}
              </div>
            </div>

            {/* Issue Date & Due Date */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Issue Date</Label>
                <Input type="date" className="h-8 text-xs bg-background" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label className="text-[11px] font-semibold">Due Date</Label>
                <Input type="date" className="h-8 text-xs bg-background" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} />
              </div>
            </div>

            {/* Target Revenue Account */}
            <div className="space-y-1">
              <Label className="text-[11px] font-semibold">Target Revenue GL Account</Label>
              <Select value={form.stream} onValueChange={v => setForm({ ...form, stream: v })}>
                <SelectTrigger className="h-8 text-xs font-mono bg-background"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="41100 - Rental Revenue">41100 - Rental Revenue (Residential/Commercial)</SelectItem>
                  <SelectItem value="41200 - Parking Fee Revenue">41200 - Parking Space / Slot Fee</SelectItem>
                  <SelectItem value="41300 - Utility Recovery Revenue">41300 - Utility &amp; Electricity Recovery</SelectItem>
                  <SelectItem value="41400 - Common Area Maintenance (CAM)">41400 - Common Area Maintenance (CAM)</SelectItem>
                  <SelectItem value="41500 - Management &amp; Admin Fee">41500 - Management &amp; Admin Fee</SelectItem>
                  <SelectItem value="41600 - Late Fee &amp; Penalties">41600 - Late Fee &amp; Penalties</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Live GL / COA Impact Preview */}
            {parseFloat(form.amount) > 0 && (
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-50/50 dark:bg-emerald-950/20 p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Ledgers / Accounts Updated by this AR Invoice</span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="bg-background p-2 rounded border border-emerald-200">
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold block">Debit (Asset/AR):</span>
                    <span>12413 - Tenant Receivables ({form.tenant || 'Tenant'})</span>
                    <span className="block font-bold text-emerald-600 mt-1">QR {parseFloat(form.amount || '0').toLocaleString()}</span>
                  </div>
                  <div className="bg-background p-2 rounded border border-rose-200">
                    <span className="text-rose-600 dark:text-rose-400 font-bold block">Credit (Revenue):</span>
                    <span>{form.stream}</span>
                    <span className="block font-bold text-rose-600 mt-1">QR {parseFloat(form.amount || '0').toLocaleString()}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button className="bg-primary text-primary-foreground" onClick={() => void runSave(handleAdd)}>
              Generate Invoice
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Bulk Invoices Modal (Property-Wise and Customer-Wise) */}
      <BulkInvoiceDialog
        open={bulkDialogOpen}
        onOpenChange={setBulkDialogOpen}
        defaultMode={bulkDialogMode}
      />

      {/* Printable Invoice Dialog */}
      <InvoiceViewDialog
        invoice={selectedInvoiceForView}
        open={Boolean(selectedInvoiceForView)}
        onOpenChange={open => { if (!open) setSelectedInvoiceForView(null); }}
      />

      {/* Customer Statement Dialog Modal */}
      {statementCustomer && (
        <Dialog open={Boolean(statementCustomer)} onOpenChange={() => setStatementCustomer(null)}>
          <DialogContent className="max-w-5xl max-h-[92vh] overflow-y-auto p-4 rounded-xl">
            <CustomerStatementSubModule
              initialCustomerId={statementCustomer.id}
              isDialogMode={true}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. BANK ACCOUNTING SUB-MODULES
// ─────────────────────────────────────────────────────────────────────────────

function BankSubModule() {
  const [open, setOpen] = useState(false);
  const [editingBank, setEditingBank] = useState<FinBank | null>(null);
  const [data, setData] = useState<FinBank[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<{
    code: string;
    name: string;
    swift_code: string;
    status: 'Active' | 'Inactive';
  }>({
    code: "",
    name: "",
    swift_code: "",
    status: "Active"
  });

  const LOCAL_STORAGE_KEY = "pms_fin_banks_override_v2";

  useEffect(() => {
    load();
    const handleSync = () => load();
    window.addEventListener("banks-updated", handleSync);
    return () => window.removeEventListener("banks-updated", handleSync);
  }, []);

  async function load() {
    setLoading(true);
    try {
      const res = await FinBanksApi.fetchAll();
      setData(res || []);
    } catch {
      setData([]);
    } finally {
      setLoading(false);
    }
  }
  function handleOpenAdd() {
    setEditingBank(null);
    setForm({ code: "", name: "", swift_code: "", status: "Active" });
    setOpen(true);
  }

  function handleOpenEdit(bank: FinBank) {
    setEditingBank(bank);
    setForm({
      code: bank.code || "",
      name: bank.name || "",
      swift_code: bank.swift_code || "",
      status: (bank.status || "Active") as "Active" | "Inactive"
    });
    setOpen(true);
  }

  async function handleSave() {
    if (!form.code.trim() || !form.name.trim()) {
      toast.error("Please enter both bank code and bank name");
      return;
    }

    if (editingBank) {
      const updatedBank: FinBank = {
        ...editingBank,
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        swift_code: form.swift_code.trim().toUpperCase(),
        status: form.status
      };

      try {
        await FinBanksApi.update(String(editingBank.id), {
          code: updatedBank.code,
          name: updatedBank.name,
          swift_code: updatedBank.swift_code,
          status: updatedBank.status
        });
      } catch (err: any) {
        toast.error(`Bank was not updated: ${err?.message || "the server rejected it"}`);
        return;
      }

      setData(prev => {
        const next = prev.map(b => String(b.id) === String(editingBank.id) ? updatedBank : b);
        try { kvStore.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next)); } catch {}
        return next;
      });
      window.dispatchEvent(new Event("banks-updated"));
      window.dispatchEvent(new Event("fin_custom_coa_updated"));
      toast.success(`Bank "${updatedBank.name}" updated successfully`);
    } else {
      const newBankPayload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        swift_code: form.swift_code.trim().toUpperCase(),
        status: form.status
      };

      let createdBank: FinBank = { id: String(Date.now()), ...newBankPayload };
      try {
        const res = await FinBanksApi.create(newBankPayload);
        if (res && res.id) {
          createdBank = { ...res, status: res.status || form.status };
        }
      } catch (err) {
        console.warn("DB bank create error:", err);
      }

      setData(prev => {
        const next = [createdBank, ...prev];
        try { kvStore.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next)); } catch {}
        return next;
      });
      window.dispatchEvent(new Event("banks-updated"));
      toast.success(`Bank "${createdBank.name}" registered successfully`);
    }

    setOpen(false);
  }

  async function handleToggleStatus(bank: FinBank) {
    const newStatus: 'Active' | 'Inactive' = bank.status === 'Inactive' ? 'Active' : 'Inactive';
    const updatedBank: FinBank = { ...bank, status: newStatus };

    try {
      await FinBanksApi.update(String(bank.id), { status: newStatus });
    } catch (err) {
      console.warn("DB bank status update error:", err);
    }

    setData(prev => {
      const next = prev.map(b => String(b.id) === String(bank.id) ? updatedBank : b);
      try { kvStore.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next)); } catch {}
      return next;
    });

    window.dispatchEvent(new Event("banks-updated"));
    toast.success(`Bank "${bank.name}" marked as ${newStatus}`);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Registered Banking Institutions</h3>
          <p className="text-xs text-muted-foreground">List of financial institutions for collection, disbursement, and PDC deposit clearing.</p>
        </div>
        <Button size="sm" onClick={handleOpenAdd} className="gap-2">
          <Plus className="h-4 w-4" /> Add Bank
        </Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Code</TableHead>
              <TableHead className="font-bold">Bank Name</TableHead>
              <TableHead className="font-bold">SWIFT / Routing Code</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="text-right font-bold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-6 text-muted-foreground text-xs">
                  {loading ? "Loading banks..." : "No banks registered yet."}
                </TableCell>
              </TableRow>
            ) : (
              data.map(b => {
                const isActive = b.status !== 'Inactive';
                return (
                  <TableRow key={b.id} className="hover:bg-muted/30 text-xs">
                    <TableCell className="font-mono font-bold text-primary">{b.code}</TableCell>
                    <TableCell className="font-semibold">{b.name}</TableCell>
                    <TableCell className="font-mono text-xs">{b.swift_code || "—"}</TableCell>
                    <TableCell>
                      {isActive ? (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25 border-emerald-500/30 text-[10px] font-medium">
                          Active
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-muted text-muted-foreground border-muted-foreground/30 text-[10px] font-medium">
                          Inactive
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs gap-1 hover:text-primary"
                          onClick={() => handleOpenEdit(b)}
                          title="Edit Bank"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className={`h-7 px-2 text-[11px] ${isActive ? 'text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40' : 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'}`}
                          onClick={() => void runSave(() => handleToggleStatus(b))}
                          title={isActive ? "Mark Inactive" : "Mark Active"}
                        >
                          {isActive ? "Deactivate" : "Activate"}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingBank ? "Edit Bank Institution" : "Add Bank Institution"}</DialogTitle>
            <DialogDescription className="text-xs">
              {editingBank ? "Update details or status for this registered bank." : "Register a new financial institution for treasury accounts."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label>Bank Code <span className="text-destructive">*</span></Label>
              <Input
                placeholder="e.g. QNB, CBQ"
                value={form.code}
                onChange={e => setForm({ ...form, code: e.target.value })}
              />
            </div>
            <div>
              <Label>Bank Full Name <span className="text-destructive">*</span></Label>
              <Input
                placeholder="e.g. Qatar National Bank (QNB)"
                value={form.name}
                onChange={e => setForm({ ...form, name: e.target.value })}
              />
            </div>
            <div>
              <Label>SWIFT Code / Routing Code</Label>
              <Input
                placeholder="e.g. QNBAQAQA"
                value={form.swift_code}
                onChange={e => setForm({ ...form, swift_code: e.target.value })}
              />
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={form.status}
                onValueChange={(v: 'Active' | 'Inactive') => setForm({ ...form, status: v })}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active" className="text-xs">Active</SelectItem>
                  <SelectItem value="Inactive" className="text-xs">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleSave)}>
              {editingBank ? "Update Bank" : "Save Bank"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BankAccountSubModule() {
  const { trialBalanceDetailed } = useFinanceStore();
  const [open, setOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<FinBankAccount | null>(null);
  const [data, setData] = useState<FinBankAccount[]>([]);
  const [banksList, setBanksList] = useState<FinBank[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState<{
    bank_id: string;
    account_number: string;
    account_title: string;
    currency: string;
    opening_balance: number;
    status: 'Active' | 'Inactive';
  }>({
    bank_id: "",
    account_number: "",
    account_title: "",
    currency: "QAR",
    opening_balance: 0,
    status: "Active"
  });

  useEffect(() => {
    load();
    const handleSync = () => load();
    window.addEventListener("banks-updated", handleSync);
    return () => window.removeEventListener("banks-updated", handleSync);
  }, []);

  async function load() {
    setLoading(true);
    let loadedBanks: FinBank[] = [];
    try {
      const resBanks = await FinBanksApi.fetchAll();
      if (resBanks && resBanks.length > 0) {
        loadedBanks = resBanks.map(b => ({
          ...b,
          status: (b.status || 'Active') as 'Active' | 'Inactive'
        }));
      }
    } catch (e) {
      console.warn('Failed to fetch fin_banks', e);
    }
    setBanksList(loadedBanks);

    try {
      const resAcc = await FinBankAccountsApi.fetchAll();
      if (resAcc && resAcc.length > 0) {
        setData(resAcc.map((a: any) => ({
          ...a,
          status: (a.status || 'Active') as 'Active' | 'Inactive'
        })));
      } else {
        setData([]);
      }
    } catch (e) {
      setData([]);
    } finally {
      setLoading(false);
    }
  }
  function handleOpenAdd() {
    setEditingAccount(null);
    setForm({
      bank_id: banksList[0]?.id ? String(banksList[0].id) : "",
      account_number: "",
      account_title: "",
      currency: "QAR",
      opening_balance: 0,
      status: "Active"
    });
    setOpen(true);
  }

  function handleOpenEdit(account: FinBankAccount) {
    setEditingAccount(account);
    setForm({
      bank_id: account.bank_id ? String(account.bank_id) : (banksList[0]?.id ? String(banksList[0].id) : ""),
      account_number: account.account_number || "",
      account_title: account.account_title || "",
      currency: account.currency || "QAR",
      opening_balance: Number(account.opening_balance) || 0,
      status: (account.status || "Active") as "Active" | "Inactive"
    });
    setOpen(true);
  }

  async function handleSave() {
    if (!form.account_number.trim() || !form.account_title.trim()) {
      toast.error("Please enter both account number and account title");
      return;
    }

    if (editingAccount) {
      const updatedAccount: FinBankAccount = {
        ...editingAccount,
        bank_id: form.bank_id,
        account_number: form.account_number.trim(),
        account_title: form.account_title.trim(),
        currency: form.currency.trim().toUpperCase() || "QAR",
        opening_balance: Number(form.opening_balance) || 0,
        status: form.status
      };

      try {
        // Updates fin_bank_accounts and renames its GL 12000 sub-ledger across coa_sl, fin_coa_accounts, and erp_chart_of_accounts in one transaction.
        await apiRequest(`/api/accounting/bank-accounts/${editingAccount.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            bank_id: updatedAccount.bank_id,
            account_number: updatedAccount.account_number,
            account_title: updatedAccount.account_title,
            currency: updatedAccount.currency,
            opening_balance: updatedAccount.opening_balance,
            status: updatedAccount.status,
          }),
        });
      } catch (err: any) {
        toast.error(`Bank account was not updated: ${err?.message || "the server rejected it"}`);
        return;
      }
      window.dispatchEvent(new Event("banks-updated"));
      window.dispatchEvent(new Event("fin_custom_coa_updated"));
      await load();
      toast.success(`Bank account ${updatedAccount.account_number} updated successfully`);
    } else {
      // New accounts are created by the backend, which assigns the account's own GL code (12000001, 12000002, ...)
      // and creates its ledger account. A failed save is reported; nothing is kept only in the browser.
      const bank = banksList.find((x) => String(x.id) === String(form.bank_id));
      if (!bank) {
        toast.error("Choose the bank for this account. Add the bank first if it is not listed.");
        return;
      }
      try {
        await saveCompanyBankAccount({
          id: "",
          bankName: bank.name,
          accountTitle: form.account_title.trim(),
          accountNumber: form.account_number.trim(),
          iban: form.account_number.trim(),
          glCode: "",
          glName: "",
          currency: form.currency.trim().toUpperCase() || "QAR",
        });
      } catch (err: any) {
        toast.error(`Bank account was not saved: ${err?.message || "the server rejected it"}`);
        return;
      }
      window.dispatchEvent(new Event("banks-updated"));
      window.dispatchEvent(new Event("fin_custom_coa_updated"));
      await load();
      toast.success("Bank account created with its own GL account. It now appears in the deposit and receipt pickers.");
    }

    setOpen(false);
  }

  async function handleToggleStatus(account: FinBankAccount) {
    const newStatus: 'Active' | 'Inactive' = account.status === 'Inactive' ? 'Active' : 'Inactive';
    const updatedAccount: FinBankAccount = { ...account, status: newStatus };

    try {
      await FinBankAccountsApi.update(String(account.id), { status: newStatus });
    } catch (err) {
      console.warn("DB account status update error:", err);
    }

    setData(prev => prev.map(a => String(a.id) === String(account.id) ? updatedAccount : a));

    toast.success(`Account "${account.account_title || account.account_number}" marked as ${newStatus}`);
  }

  async function handleDeleteAccount(account: FinBankAccount) {
    if (!confirm(`Are you sure you want to permanently delete account "${account.account_title || account.account_number}" from the database?`)) {
      return;
    }
    try {
      await FinBankAccountsApi.delete(String(account.id));
    } catch (err) {
      console.warn("DB delete account error:", err);
    }
    setData(prev => prev.filter(a => String(a.id) !== String(account.id)));
    window.dispatchEvent(new Event("banks-updated"));
    toast.success(`Account "${account.account_title || account.account_number}" deleted from database`);
  }

  function getBankName(bankId: string) {
    const b = banksList.find(x => String(x.id) === String(bankId) || x.code === bankId);
    return b ? `${b.name} (${b.code})` : (banksList[0] ? `${banksList[0].name} (${banksList[0].code})` : "Qatar National Bank (QNB)");
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Bank Accounts Portfolio & IBAN Register</h3>
          <p className="text-xs text-muted-foreground">Corporate treasury accounts linked to GL cash and bank clearing sub-ledgers.</p>
        </div>
        <Button size="sm" onClick={handleOpenAdd} className="gap-2">
          <Plus className="h-4 w-4" /> Add Bank Account
        </Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Bank Name</TableHead>
              <TableHead className="font-bold">IBAN / Account #</TableHead>
              <TableHead className="font-bold">Account Title &amp; GL</TableHead>
              <TableHead className="font-bold">Currency</TableHead>
              <TableHead className="text-right font-bold">Current Balance (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="text-right font-bold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center py-6 text-muted-foreground text-xs">
                  {loading ? "Loading bank accounts..." : "No bank accounts registered yet."}
                </TableCell>
              </TableRow>
            ) : (
              data.map(a => {
                const isActive = a.status !== 'Inactive';
                const resolvedBank = resolvePdcBankGl(
                  [(a as any).gl_code, a.account_number, a.account_title, getBankName(a.bank_id ?? "")].filter(Boolean).join(" ")
                );
                const glMatch = resolveBankTrialBalanceMatch(
                  { gl_code: (a as any).gl_code, account_title: a.account_title },
                  trialBalanceDetailed,
                  resolvedBank.glCode
                );
                const linkedGlCode = String((a as any).gl_code || glMatch?.code || resolvedBank.glCode || "").trim();
                const currentBalance = (Number(a.opening_balance) || 0) + (glMatch ? glMatch.balance : 0);

                return (
                  <TableRow key={a.id} className="hover:bg-muted/30 text-xs">
                    <TableCell className="font-semibold text-primary">{getBankName(a.bank_id ?? "")}</TableCell>
                    <TableCell className="font-mono font-bold">{a.account_number}</TableCell>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2">
                        <span>{a.account_title}</span>
                        {linkedGlCode && (
                          <Badge variant="outline" className="font-mono text-[10px] text-muted-foreground" title={glMatch ? `Linked GL: ${glMatch.code} — ${glMatch.name}` : `Configured GL: ${linkedGlCode}`}>
                            {linkedGlCode}
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell><Badge variant="outline" className="text-[10px]">{a.currency}</Badge></TableCell>
                    <TableCell className="text-right font-mono font-bold text-emerald-600">{currentBalance.toLocaleString()} QAR</TableCell>
                    <TableCell>
                      {isActive ? (
                        <Badge className="bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/25 border-emerald-500/30 text-[10px] font-medium">
                          Active
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="bg-muted text-muted-foreground border-muted-foreground/30 text-[10px] font-medium">
                          Inactive
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2 text-xs gap-1 hover:text-primary"
                          onClick={() => handleOpenEdit(a)}
                          title="Edit Bank Account"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className={`h-7 px-2 text-[11px] ${isActive ? 'text-amber-600 hover:text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40' : 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'}`}
                          onClick={() => void runSave(() => handleToggleStatus(a))}
                          title={isActive ? "Mark Inactive" : "Mark Active"}
                        >
                          {isActive ? "Deactivate" : "Activate"}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          onClick={() => void runSave(() => handleDeleteAccount(a))}
                          title="Delete Bank Account"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingAccount ? "Edit Bank Account" : "Add Bank Account"}</DialogTitle>
            <DialogDescription className="text-xs">
              {editingAccount ? "Update treasury account attributes, institution link, or active status." : "Register an operating or escrow bank account mapped to the general ledger."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label>Select Bank Institution <span className="text-destructive">*</span></Label>
              <Select value={form.bank_id} onValueChange={v => setForm({ ...form, bank_id: v })}>
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select Registered Bank" />
                </SelectTrigger>
                <SelectContent>
                  {banksList.map(b => (
                    <SelectItem key={b.id} value={String(b.id)} className="text-xs">
                      <span className="font-medium">{b.name} ({b.code})</span>
                      {b.status === 'Inactive' && (
                        <span className="ml-2 text-muted-foreground text-[10px]">(Inactive)</span>
                      )}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label>IBAN / Account Number <span className="text-destructive">*</span></Label>
              <Input
                placeholder="e.g. QA55QNBA00000000123456789"
                value={form.account_number}
                onChange={e => setForm({ ...form, account_number: e.target.value })}
              />
            </div>
            <div>
              <Label>Account Title <span className="text-destructive">*</span></Label>
              <Input
                placeholder="e.g. ZYNO Main Operations Account"
                value={form.account_title}
                onChange={e => setForm({ ...form, account_title: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label>Currency</Label>
                <Input
                  value={form.currency}
                  onChange={e => setForm({ ...form, currency: e.target.value })}
                />
              </div>
              <div>
                <Label>Opening Balance (QAR)</Label>
                <Input
                  type="number"
                  value={form.opening_balance}
                  onChange={e => setForm({ ...form, opening_balance: parseFloat(e.target.value) || 0 })}
                />
              </div>
            </div>
            <div>
              <Label>Status</Label>
              <Select
                value={form.status}
                onValueChange={(v: 'Active' | 'Inactive') => setForm({ ...form, status: v })}
              >
                <SelectTrigger className="text-xs">
                  <SelectValue placeholder="Select Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Active" className="text-xs">Active</SelectItem>
                  <SelectItem value="Inactive" className="text-xs">Inactive</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleSave)}>
              {editingAccount ? "Update Account" : "Save Account"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BankClearanceSubModule() {
  const { bankClearances, addBankClearance } = useFinanceStore();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState([]);

  const blankClearanceForm = () => ({
    ref: "",
    bank: "",
    type: "PDC Clearance",
    amount: "",
    date: new Date().toISOString().split("T")[0],
    status: "Cleared" as const,
  });
  const [form, setForm] = useState(blankClearanceForm);

  const combinedClearances = [...bankClearances, ...data];

  function handleAdd() {
    const amt = parseFloat(form.amount) || 0;
    if (!form.ref.trim()) { toast.error("Please enter the cheque / reference number."); return; }
    if (!form.bank) { toast.error("Please select the bank account."); return; }
    if (amt <= 0) { toast.error("Please enter an amount greater than zero."); return; }
    addBankClearance({
      ref: form.ref,
      bank: form.bank,
      type: form.type,
      amount: amt,
      date: form.date,
      status: form.status,
    });
    setOpen(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Cheque & Wire Clearance Console</h3>
          <p className="text-xs text-muted-foreground">Clear deposited cheques and wire transfers once credited by the central clearing house.</p>
        </div>
        <Button size="sm" onClick={() => { setForm(blankClearanceForm()); setOpen(true); }} className="gap-2"><Plus className="h-4 w-4" /> Record Clearance</Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Entry Date</TableHead>
              <TableHead className="font-bold">Transaction / Cheque #</TableHead>
              <TableHead className="font-bold">Bank</TableHead>
              <TableHead className="font-bold">Type</TableHead>
              <TableHead className="font-bold">Clearance Date</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...combinedClearances].sort((a, b) => new Date(b.date || "").getTime() - new Date(a.date || "").getTime()).map((row, idx) => (
              <TableRow key={idx} className="hover:bg-muted/30 text-xs">
                <TableCell className="font-mono text-muted-foreground">{showDate(row.date)}</TableCell>
                <TableCell className="font-mono font-bold text-primary">{row.ref}</TableCell>
                <TableCell className="font-medium">{row.bank}</TableCell>
                <TableCell>{row.type}</TableCell>
                <TableCell>{showDate(row.date)}</TableCell>
                <TableCell className="text-right font-mono font-bold">{row.amount.toLocaleString()}</TableCell>
                <TableCell>
                  <Badge variant={row.status === "Cleared" ? "default" : "outline"} className="text-[10px]">
                    {row.status}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Record Bank Clearance</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Entry Date</Label><Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div>
              <div><Label>Cheque / Reference Number</Label><Input value={form.ref} onChange={e => setForm({ ...form, ref: e.target.value })} /></div>
            </div>
            <div>
              <Label>Bank Account</Label>
              <Select value={form.bank} onValueChange={v => setForm({ ...form, bank: v })}>
                <SelectTrigger className="text-xs"><SelectValue placeholder="Select bank account" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Qatar National Bank (QNB)">Qatar National Bank (QNB)</SelectItem>
                  <SelectItem value="Commercial Bank of Qatar (CBQ)">Commercial Bank of Qatar (CBQ)</SelectItem>
                  <SelectItem value="Doha Bank">Doha Bank</SelectItem>
                  <SelectItem value="Qatar Islamic Bank (QIB)">Qatar Islamic Bank (QIB)</SelectItem>
                  <SelectItem value="Masraf Al Rayan">Masraf Al Rayan</SelectItem>
                  <SelectItem value="Dukhan Bank">Dukhan Bank</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Amount (QAR)</Label><Input type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
              <div>
                <Label>Clearance Status</Label>
                <Select value={form.status} onValueChange={(v: any) => setForm({ ...form, status: v })}>
                  <SelectTrigger className="text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Cleared">Cleared</SelectItem>
                    <SelectItem value="Pending Clearance">Pending Clearance</SelectItem>
                    <SelectItem value="Returned">Returned</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)}>Confirm Clearance</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BankReconciliationSubModule() {
  // Banks come from the chart of accounts (12000xxx). The GL book balance and every bank line (with its cheque number)
  // are read from the ledger; lines are ticked as cleared when they appear on the bank statement.
  type RecLine = { line_id: string; date: string; voucher_number: string; voucher_type: string; description: string; cheque_number: string; cheque_date: string; reference_no: string; debit: number; credit: number; cleared_date: string | null };
  const { bankReconciliations, addBankReconciliation } = useFinanceStore();
  const today = new Date().toISOString().split("T")[0];
  const [banks, setBanks] = useState<Array<{ code: string; name: string }>>([]);
  const [bankCode, setBankCode] = useState("");
  const [asOf, setAsOf] = useState(today);
  const [statementBalance, setStatementBalance] = useState("");
  const [bookBalance, setBookBalance] = useState(0);
  const [lines, setLines] = useState<RecLine[]>([]);
  const [cleared, setCleared] = useState<Record<string, string | null>>({});
  const [search, setSearch] = useState("");
  const [showCleared, setShowCleared] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ as_of: asOf });
      if (bankCode) qs.set("bank_code", bankCode);
      const res: any = await apiRequest(`/api/accounting/bank-rec/workbench?${qs.toString()}`);
      const d = res?.data || {};
      setBanks(d.banks || []);
      setBookBalance(Number(d.book_balance) || 0);
      setLines(d.lines || []);
      const c: Record<string, string | null> = {};
      (d.lines || []).forEach((l: RecLine) => { c[l.line_id] = l.cleared_date; });
      setCleared(c);
    } catch (e: any) {
      toast.error(e?.message || "Could not load the bank reconciliation");
    } finally {
      setLoading(false);
    }
  }, [bankCode, asOf]);
  useEffect(() => { void load(); }, [load]);

  // A line counts as cleared for this statement when it was ticked on or before the statement date.
  const isCleared = (id: string) => { const d = cleared[id]; return Boolean(d && d <= asOf); };
  const unclearedReceipts = lines.filter((l) => l.debit > 0 && !isCleared(l.line_id)).reduce((s, l) => s + l.debit, 0);
  const unpresentedPayments = lines.filter((l) => l.credit > 0 && !isCleared(l.line_id)).reduce((s, l) => s + l.credit, 0);
  const expectedBank = bookBalance - unclearedReceipts + unpresentedPayments;
  const stmt = parseFloat(statementBalance) || 0;
  const diff = Math.round((stmt - expectedBank) * 100) / 100;
  const fmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const visible = lines.filter((l) => {
    if (!showCleared && isCleared(l.line_id)) return false;
    if (!search) return true;
    const q = search.toLowerCase();
    return [l.voucher_number, l.cheque_number, l.description, l.reference_no].some((x) => String(x || "").toLowerCase().includes(q));
  });

  async function saveCleared() {
    if (!bankCode) return;
    setSaving(true);
    try {
      const items = lines.filter((l) => (cleared[l.line_id] || null) !== (l.cleared_date || null)).map((l) => ({ line_id: l.line_id, cleared_date: cleared[l.line_id] || null }));
      if (items.length) await apiRequest("/api/accounting/bank-rec/clear", { method: "POST", body: JSON.stringify({ bank_code: bankCode, items }) });
      toast.success(`Saved ${items.length} cleared item change(s)`);
      await load();
    } catch (e: any) {
      toast.error(e?.message || "Could not save cleared items");
    } finally {
      setSaving(false);
    }
  }

  async function complete() {
    if (!bankCode) { toast.error("Select a bank account"); return; }
    if (statementBalance === "") { toast.error("Enter the bank statement balance"); return; }
    await saveCleared();
    addBankReconciliation({
      account_number: `${bankCode} - ${banks.find((b) => b.code === bankCode)?.name || ""}`,
      statement_date: asOf,
      book_balance: bookBalance,
      statement_balance: stmt,
      difference: diff,
      status: Math.abs(diff) < 0.01 ? "Reconciled" : "Discrepancy",
    } as any);
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold">Bank Reconciliation Workbench</h3>
        <p className="text-xs text-muted-foreground">Tick the ledger lines (with cheque numbers) that appear on the bank statement, then compare with the statement balance.</p>
      </div>

      <Card className="p-4 space-y-3 text-xs">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
          <div className="sm:col-span-2">
            <Label className="text-[11px]">Bank Account</Label>
            <Select value={bankCode} onValueChange={setBankCode}>
              <SelectTrigger className="h-8 text-xs"><SelectValue placeholder={banks.length ? "Select bank account…" : "Loading bank accounts…"} /></SelectTrigger>
              <SelectContent>
                {banks.length === 0 && <SelectItem value="none" disabled>No bank accounts in the chart of accounts (12000xxx)</SelectItem>}
                {banks.map((b) => <SelectItem key={b.code} value={b.code}>{b.code} - {b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label className="text-[11px]">Statement Date</Label>
            <Input type="date" className="h-8 text-xs" value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </div>
          <div>
            <Label className="text-[11px]">Bank Statement Balance (QAR)</Label>
            <Input type="number" className="h-8 text-xs font-mono" value={statementBalance} onChange={(e) => setStatementBalance(e.target.value)} />
          </div>
        </div>

        {bankCode && (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <div className="rounded border p-2"><div className="text-muted-foreground">GL Book Balance</div><div className="font-mono font-bold">{fmt(bookBalance)}</div></div>
            <div className="rounded border p-2"><div className="text-muted-foreground">Less: Uncleared Receipts</div><div className="font-mono font-bold">{fmt(unclearedReceipts)}</div></div>
            <div className="rounded border p-2"><div className="text-muted-foreground">Add: Unpresented Cheques / Payments</div><div className="font-mono font-bold">{fmt(unpresentedPayments)}</div></div>
            <div className="rounded border p-2"><div className="text-muted-foreground">Expected Bank Balance</div><div className="font-mono font-bold">{fmt(expectedBank)}</div></div>
            <div className={`rounded border p-2 ${Math.abs(diff) < 0.01 ? "bg-emerald-50 border-emerald-300" : "bg-rose-50 border-rose-300"}`}>
              <div className="text-muted-foreground">Difference (Statement − Expected)</div>
              <div className={`font-mono font-bold ${Math.abs(diff) < 0.01 ? "text-emerald-700" : "text-rose-700"}`}>{fmt(diff)}</div>
            </div>
          </div>
        )}
      </Card>

      {bankCode && (
        <Card className="p-0 overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 p-3 border-b text-xs">
            <Input className="h-8 text-xs w-64" placeholder="Search cheque #, voucher #, description…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={showCleared} onChange={(e) => setShowCleared(e.target.checked)} /> Show cleared</label>
            <div className="ml-auto flex gap-2">
              <Button size="sm" variant="outline" className="h-8 text-xs" disabled={saving} onClick={() => void runSave(() => saveCleared())}>Save Cleared Items</Button>
              <Button size="sm" className="h-8 text-xs" disabled={saving} onClick={() => void complete()}>Complete Reconciliation</Button>
            </div>
          </div>
          <div className="max-h-[480px] overflow-y-auto">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 text-xs">
                  <TableHead className="w-16">Cleared</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Voucher #</TableHead>
                  <TableHead>Cheque #</TableHead>
                  <TableHead>Description</TableHead>
                  <TableHead className="text-right">Receipt (Dr)</TableHead>
                  <TableHead className="text-right">Payment (Cr)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading && <TableRow><TableCell colSpan={7} className="text-center text-xs py-6 text-muted-foreground">Loading…</TableCell></TableRow>}
                {!loading && visible.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-xs py-6 text-muted-foreground">No uncleared lines up to the statement date.</TableCell></TableRow>}
                {visible.map((l) => (
                  <TableRow key={l.line_id} className="text-xs">
                    <TableCell>
                      <input
                        type="checkbox"
                        aria-label={`Mark ${l.voucher_number} cleared`}
                        checked={isCleared(l.line_id)}
                        onChange={(e) => setCleared((c) => ({ ...c, [l.line_id]: e.target.checked ? asOf : null }))}
                      />
                    </TableCell>
                    <TableCell className="font-mono">{showDate(l.date)}</TableCell>
                    <TableCell className="font-mono">{l.voucher_number}</TableCell>
                    <TableCell className="font-mono font-semibold">{l.cheque_number || "—"}{l.cheque_date ? <div className="text-[10px] text-muted-foreground">{showDate(l.cheque_date)}</div> : null}</TableCell>
                    <TableCell className="max-w-[320px] truncate" title={l.description}>{l.description}</TableCell>
                    <TableCell className="text-right font-mono">{l.debit ? fmt(l.debit) : ""}</TableCell>
                    <TableCell className="text-right font-mono">{l.credit ? fmt(l.credit) : ""}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card>
      )}

      <div className="border rounded-lg overflow-hidden bg-card">
        <div className="px-3 py-2 text-xs font-semibold border-b">Completed Reconciliations</div>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead>Account</TableHead>
              <TableHead>Statement Date</TableHead>
              <TableHead className="text-right">GL Book Balance</TableHead>
              <TableHead className="text-right">Statement Balance</TableHead>
              <TableHead className="text-right">Difference</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {[...bankReconciliations].sort((a, b) => String(b.statement_date || "").localeCompare(String(a.statement_date || ""))).map((r) => (
              <TableRow key={r.id} className="text-xs">
                <TableCell className="font-mono">{r.account_number}</TableCell>
                <TableCell>{r.statement_date}</TableCell>
                <TableCell className="text-right font-mono">{Number(r.book_balance).toLocaleString()}</TableCell>
                <TableCell className="text-right font-mono">{Number(r.statement_balance).toLocaleString()}</TableCell>
                <TableCell className="text-right font-mono">{Number(r.difference ?? 0).toLocaleString()}</TableCell>
                <TableCell><Badge variant="outline" className="text-[10px]">{r.status}</Badge></TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function BankReconciliationStatementListSubModule() {
  const [data, setData] = useState<{ id: string; entry_date: string; title: string; period: string; balance: string }[]>([]);

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Reconciliation Statements Archive</h3>
          <p className="text-xs text-muted-foreground">Certified monthly bank reconciliations with auditor sign-offs.</p>
        </div>
      </div>
      <div className="space-y-2">
        {[...data].sort((a, b) => new Date(b.entry_date || "").getTime() - new Date(a.entry_date || "").getTime()).map((item) => (
          <div key={item.id} className="border rounded-lg p-3.5 bg-card flex justify-between items-center text-xs shadow-sm">
            <div>
              <p className="font-semibold text-foreground">{item.title}</p>
              <p className="text-[11px] text-muted-foreground">Entry Date: <span className="font-mono">{item.entry_date}</span> • Period: {item.period} • Certified Balance: <strong className="text-emerald-600">{item.balance}</strong></p>
            </div>
            <Button size="sm" variant="outline" className="h-7 text-xs gap-1" onClick={() => toast.success(`Exporting Statement PDF for ${item.title}`)}>
              <Download className="h-3 w-3" /> PDF Statement
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. FINANCE REPORTS SUB-MODULES — Live FinanceStore Driven
// ─────────────────────────────────────────────────────────────────────────────

type TrialBalanceAccount = {
  code: string;
  name: string;
  type: "Assets" | "Liabilities" | "Capital" | "Revenue" | "Expenses";
  debit: number;
  credit: number;
  balance: number;
};

/** Trial balance accounts for a period, computed by the backend from posted voucher lines. */
function useTrialBalanceFromDb(fromDate: string, toDate: string) {
  const [accounts, setAccounts] = useState<TrialBalanceAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set("from", fromDate);
      if (toDate) qs.set("to", toDate);
      const res: any = await apiRequest(`/api/accounting/trial-balance${qs.toString() ? `?${qs}` : ""}`);
      setAccounts(Array.isArray(res?.data) ? res.data : []);
      setError(null);
    } catch (e: any) {
      setError(e?.message || "Could not load the trial balance");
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
  return { accounts, loading, error };
}

function getTrialBalanceForPeriod(
  chartAccounts: TrialBalanceAccount[],
  transactions: Array<{
    date: string;
    account_code: string;
    account_name: string;
    account_type: TrialBalanceAccount["type"];
    debit: number;
    credit: number;
  }>,
  fromDate: string,
  toDate: string,
): TrialBalanceAccount[] {
  const accounts = new Map<string, TrialBalanceAccount>();
  chartAccounts.forEach(account => {
    accounts.set(account.code, { ...account, debit: 0, credit: 0, balance: 0 });
  });
  transactions.forEach(tx => {
    const date = String(tx.date || "").slice(0, 10);
    if ((fromDate && date < fromDate) || (toDate && date > toDate)) return;
    const account = accounts.get(tx.account_code) || {
      code: tx.account_code,
      name: tx.account_name,
      type: tx.account_type,
      debit: 0,
      credit: 0,
      balance: 0,
    };
    account.debit += tx.debit || 0;
    account.credit += tx.credit || 0;
    account.balance = account.debit - account.credit;
    accounts.set(tx.account_code, account);
  });
  return Array.from(accounts.values());
}

function summarizeTrialBalance(accounts: TrialBalanceAccount[]) {
  // Same basis as the detailed Trial Balance: every account's net balance goes to the debit or the credit side on its
  // own (an overdrawn bank account is a credit even though it is an asset). The class rows are just those lines added
  // up, so the grand totals of the two reports are always equal.
  const empty = () => ({ debit: 0, credit: 0 });
  const byClass = { assets: empty(), liabilities: empty(), capital: empty(), revenue: empty(), expenses: empty() };
  accounts.forEach(account => {
    const net = account.debit - account.credit;
    const key = account.type === "Liabilities" ? "liabilities" : account.type === "Capital" ? "capital"
      : account.type === "Revenue" ? "revenue" : account.type === "Expenses" ? "expenses" : "assets";
    if (net > 0) byClass[key].debit += net; else byClass[key].credit += -net;
  });
  const totalDebit = Object.values(byClass).reduce((s, c) => s + c.debit, 0);
  const totalCredit = Object.values(byClass).reduce((s, c) => s + c.credit, 0);
  return {
    ...byClass,
    totalDebit,
    totalCredit,
    isBalanced: Math.abs(totalDebit - totalCredit) < 0.01,
  };
}

function TrialBalanceSimpleSubModule() {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const { accounts: dbAccounts, error: tbError } = useTrialBalanceFromDb(fromDate, toDate);
  const trialBalanceSummary = useMemo(() => summarizeTrialBalance(dbAccounts), [dbAccounts]);
  const { totalDebit, totalCredit, isBalanced } = trialBalanceSummary;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Trial Balance (Simple Summary)</h3>
          <p className="text-xs text-muted-foreground">Summary totals across Asset, Liability, Equity, Revenue, and Expense classes for the selected posting period.</p>
          {tbError && <p className="text-xs text-red-600 mt-1">{tbError}</p>}
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">From</Label>
            <Input type="date" className="h-8 w-36 text-xs" value={fromDate} onChange={e => setFromDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">To</Label>
            <Input type="date" className="h-8 w-36 text-xs" value={toDate} onChange={e => setToDate(e.target.value)} />
          </div>
          {(fromDate || toDate) && (
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => { setFromDate(""); setToDate(""); }}>
              All Dates
            </Button>
          )}
          <Badge variant="outline" className={`font-mono ${isBalanced ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-rose-50 text-rose-700 border-rose-300'}`}>
            {isBalanced ? '✓ Balanced (Dr = Cr)' : '⚠ Out of Balance'}
          </Badge>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Account Classification</TableHead>
              <TableHead className="text-right font-bold">Total Debit (QAR)</TableHead>
              <TableHead className="text-right font-bold">Total Credit (QAR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            <TableRow className="hover:bg-muted/30">
              <TableCell className="font-semibold text-emerald-700">1000 — Assets (Bank, Cash, Receivables, PDCs, Fixed Assets)</TableCell>
              <TableCell className="text-right font-mono font-bold text-blue-600">{trialBalanceSummary.assets.debit ? trialBalanceSummary.assets.debit.toLocaleString() : "—"}</TableCell>
              <TableCell className="text-right font-mono font-bold text-emerald-600">{trialBalanceSummary.assets.credit ? trialBalanceSummary.assets.credit.toLocaleString() : "—"}</TableCell>
            </TableRow>
            <TableRow className="hover:bg-muted/30">
              <TableCell className="font-semibold text-amber-700">2000 — Liabilities (Security Deposits, AP, PDC Customer Liability)</TableCell>
              <TableCell className="text-right font-mono font-bold text-blue-600">{trialBalanceSummary.liabilities.debit ? trialBalanceSummary.liabilities.debit.toLocaleString() : "—"}</TableCell>
              <TableCell className="text-right font-mono font-bold text-emerald-600">{trialBalanceSummary.liabilities.credit ? trialBalanceSummary.liabilities.credit.toLocaleString() : "—"}</TableCell>
            </TableRow>
            <TableRow className="hover:bg-muted/30">
              <TableCell className="font-semibold text-blue-700">3000 — Capital & Owner Equity (Retained Earnings)</TableCell>
              <TableCell className="text-right font-mono font-bold text-blue-600">{trialBalanceSummary.capital.debit ? trialBalanceSummary.capital.debit.toLocaleString() : "—"}</TableCell>
              <TableCell className="text-right font-mono font-bold text-emerald-600">{trialBalanceSummary.capital.credit ? trialBalanceSummary.capital.credit.toLocaleString() : "—"}</TableCell>
            </TableRow>
            <TableRow className="hover:bg-muted/30">
              <TableCell className="font-semibold text-indigo-700">4000 — Revenue (Rental, Commercial Lease, Service Income)</TableCell>
              <TableCell className="text-right font-mono font-bold text-blue-600">{trialBalanceSummary.revenue.debit ? trialBalanceSummary.revenue.debit.toLocaleString() : "—"}</TableCell>
              <TableCell className="text-right font-mono font-bold text-emerald-600">{trialBalanceSummary.revenue.credit ? trialBalanceSummary.revenue.credit.toLocaleString() : "—"}</TableCell>
            </TableRow>
            <TableRow className="hover:bg-muted/30">
              <TableCell className="font-semibold text-rose-700">5000 — Expenses (Maintenance, Utility, Payroll, Cleaning)</TableCell>
              <TableCell className="text-right font-mono font-bold text-blue-600">{trialBalanceSummary.expenses.debit ? trialBalanceSummary.expenses.debit.toLocaleString() : "—"}</TableCell>
              <TableCell className="text-right font-mono font-bold text-emerald-600">{trialBalanceSummary.expenses.credit ? trialBalanceSummary.expenses.credit.toLocaleString() : "—"}</TableCell>
            </TableRow>
            <TableRow className="font-bold border-t-2 bg-muted/20">
              <TableCell className="font-bold">Total Trial Balance</TableCell>
              <TableCell className="text-right font-mono font-bold text-primary">{totalDebit.toLocaleString()} QAR</TableCell>
              <TableCell className="text-right font-mono font-bold text-primary">{totalCredit.toLocaleString()} QAR</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function TrialBalanceFullSubModule() {
  const [viewMode, setViewMode] = useState<"net" | "gross">("net");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const { accounts: periodTrialBalance, error: tbFullError } = useTrialBalanceFromDb(fromDate, toDate);

  // Net Period Balances mode: compute net Dr / Cr per account
  const netAccounts = useMemo(() => {
    return periodTrialBalance.map(acc => {
      const netDr = Math.max(0, acc.debit - acc.credit);
      const netCr = Math.max(0, acc.credit - acc.debit);
      return {
        ...acc,
        displayDr: viewMode === "net" ? netDr : acc.debit,
        displayCr: viewMode === "net" ? netCr : acc.credit,
      };
    });
  }, [periodTrialBalance, viewMode]);

  const totalDr = netAccounts.reduce((s, a) => s + (a.displayDr || 0), 0);
  const totalCr = netAccounts.reduce((s, a) => s + (a.displayCr || 0), 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Detailed General Ledger Trial Balance</h3>
          {tbFullError && <p className="text-xs text-red-600">{tbFullError}</p>}
          <p className="text-xs text-muted-foreground">
            {viewMode === "net"
              ? "Net debit and credit movements per account for the selected posting period."
              : "Gross debit and credit turnover for the selected posting period."}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">From</Label>
            <Input type="date" className="h-8 w-36 text-xs" value={fromDate} onChange={e => setFromDate(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label className="text-[10px] text-muted-foreground">To</Label>
            <Input type="date" className="h-8 w-36 text-xs" value={toDate} onChange={e => setToDate(e.target.value)} />
          </div>
          {(fromDate || toDate) && (
            <Button type="button" size="sm" variant="outline" className="h-8 text-xs" onClick={() => { setFromDate(""); setToDate(""); }}>
              All Dates
            </Button>
          )}
          {/* Mode Switcher */}
          <div className="flex bg-muted/60 p-0.5 rounded-lg text-xs border">
            <button
              type="button"
              className={`px-2.5 py-1 rounded-md font-semibold transition-all ${viewMode === "net" ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setViewMode("net")}
            >
              Net Period Balances
            </button>
            <button
              type="button"
              className={`px-2.5 py-1 rounded-md font-semibold transition-all ${viewMode === "gross" ? "bg-background text-primary shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
              onClick={() => setViewMode("gross")}
            >
              Gross Turnover Movements
            </button>
          </div>
          <Badge variant="outline" className="font-mono">{periodTrialBalance.length} Accounts</Badge>
        </div>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Code</TableHead>
              <TableHead className="font-bold">Account Name</TableHead>
              <TableHead className="font-bold">Type</TableHead>
              <TableHead className="text-right font-bold">{viewMode === "net" ? "Net Debit (QAR)" : "Gross Debit (QAR)"}</TableHead>
              <TableHead className="text-right font-bold">{viewMode === "net" ? "Net Credit (QAR)" : "Gross Credit (QAR)"}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {netAccounts.sort((a, b) => a.code.localeCompare(b.code)).map(acc => (
              <TableRow key={acc.code} className="hover:bg-muted/30">
                <TableCell className="font-mono font-bold text-primary">{acc.code}</TableCell>
                <TableCell className="font-medium">{acc.name}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={`text-[10px] font-semibold ${acc.type === 'Assets' ? 'text-emerald-700' : acc.type === 'Liabilities' ? 'text-amber-700' : acc.type === 'Revenue' ? 'text-indigo-700' : acc.type === 'Expenses' ? 'text-rose-700' : 'text-blue-700'}`}>
                    {acc.type}
                  </Badge>
                </TableCell>
                <TableCell className="text-right font-mono text-blue-600 font-semibold">{acc.displayDr > 0 ? acc.displayDr.toLocaleString() : "—"}</TableCell>
                <TableCell className="text-right font-mono text-emerald-600 font-semibold">{acc.displayCr > 0 ? acc.displayCr.toLocaleString() : "—"}</TableCell>
              </TableRow>
            ))}
            <TableRow className="font-bold border-t-2 bg-muted/20">
              <TableCell colSpan={3}>Grand Total ({viewMode === "net" ? "Net Period Balances" : "Gross Movements"})</TableCell>
              <TableCell className="text-right font-mono font-bold text-primary">{totalDr.toLocaleString()} QAR</TableCell>
              <TableCell className="text-right font-mono font-bold text-primary">{totalCr.toLocaleString()} QAR</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// REVENUE GENERATION REPORT SUB-MODULE
// GL Accounts: 41100 Rental | 41200 Parking | 41300 Utility Recovery |
//              41400 CAM Recovery | 41500 Mgmt Fee | 41600 Late Payment Penalty
// ─────────────────────────────────────────────────────────────────────────────
function RevenueGenerationSubModule() {
  const { receivableInvoices, vouchers, journalEntries, allLedgerTransactions, addVoucher } = useFinanceStore();
  const { pdcs: contextPdcs, leases } = useAppData();
  const [activeSubTab, setActiveSubTab] = useState<"asOf" | "gl">("asOf");
  const [periodFilter, setPeriodFilter] = useState<"all" | "thisMonth" | "lastMonth">("all");
  const [dbPdcs, setDbPdcs] = useState<any[]>([]);

  // ── Period-Based Recognition Engine State (Revenue As-Of) ─────────────────
  const todayStr = new Date().toISOString().split("T")[0];
  const [asOfDate, setAsOfDate] = useState<string>(todayStr);
  const [prorationMethod, setProrationMethod] = useState<ProrationMethod>("30_DAY_MONTH");
  const [asOfProperty, setAsOfProperty] = useState<string>("all");
  const [asOfUnit, setAsOfUnit] = useState<string>("all");
  const [asOfTenant, setAsOfTenant] = useState<string>("all");
  const [asOfStatusFilter, setAsOfStatusFilter] = useState<string>("all");
  const [asOfSearch, setAsOfSearch] = useState<string>("");
  // Month / period of the schedule to show ("all" or YYYY-MM): only the rental periods that start in that month.
  const [asOfPeriod, setAsOfPeriod] = useState<string>("all");
  const [savedBatches, setSavedBatches] = useState<RevenueGenerationBatchSummary[]>(() => {
    try {
      const stored = kvStore.getItem("fin_revenue_generation_batches_v2");
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedBatchDetails, setSelectedBatchDetails] = useState<RevenueGenerationBatchSummary | null>(null);

  // ── Multi-dimensional filter state (GL Actuals Tab) ───────────────────────
  const [filterProperty, setFilterProperty] = useState<string>("all");
  const [filterUnit, setFilterUnit] = useState<string>("all");
  const [filterCustomer, setFilterCustomer] = useState<string>("all");
  const [filterMonth, setFilterMonth] = useState<string>("all");
  const [filterSource, setFilterSource] = useState<string>("all");
  const [filterFromDate, setFilterFromDate] = useState<string>("");
  const [filterToDate, setFilterToDate] = useState<string>("");
  const [filterSearch, setFilterSearch] = useState<string>("");

  const resetFilters = () => {
    setFilterProperty("all");
    setFilterUnit("all");
    setFilterCustomer("all");
    setFilterMonth("all");
    setFilterSource("all");
    setFilterFromDate("");
    setFilterToDate("");
    setFilterSearch("");
    setPeriodFilter("all");
  };

  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const lastMonthDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const lastMonth = `${lastMonthDate.getFullYear()}-${String(lastMonthDate.getMonth() + 1).padStart(2, "0")}`;

  // Fetch all live database PDCs
  useEffect(() => {
    async function fetchPdcRecords() {
      try {
        const { data: regData } = await db.from("fin_pdc_register").select("*").neq("status", "SCHEDULED");
        const { data: altData } = await db.from("pdcs").select("*");
        const combined = [...(regData || []), ...(altData || [])];
        setDbPdcs(combined);
      } catch {
        // fallback
      }
    }
    fetchPdcRecords();
  }, []);

  const combinedPdcs = useMemo(() => {
    const list = [...(contextPdcs || []), ...dbPdcs];
    const map = new Map<string, any>();
    list.forEach(p => {
      const key = p.id || p.chequeNo || p.cheque_number || Math.random().toString();
      if (!map.has(key)) {
        map.set(key, {
          leaseId: p.leaseId || p.lease_id,
          chequeNo: p.chequeNo || p.cheque_number,
          date: p.date || p.cheque_date || p.dueDate,
          amount: Number(p.amount || 0),
          status: p.status,
          period: p.period || p.rental_period,
        });
      }
    });
    return Array.from(map.values());
  }, [contextPdcs, dbPdcs]);

  // ── Calculate Live Preview from Revenue Engine ───────────────────────────
  const activeBatchPreview: RevenueGenerationBatchSummary = useMemo(() => {
    const leaseData = (leases || []).map((l: any) => ({
      id: l.id || l.leaseId,
      tenantName: l.tenantName || l.tenant || "Unknown Tenant",
      property: l.property || l.propertyName || "Unknown Property",
      unit: l.unit || l.unitRef || "Unknown Unit",
      startDate: l.startDate || l.start_date || "",
      endDate: l.endDate || l.end_date || "",
      monthlyRent: Number(l.monthlyRent || l.rentAmount || l.rent || 0),
      plannedVacateDate: l.plannedVacateDate || l.vacateDate,
      actualVacateDate: l.settlement?.moveOutDate || l.actualVacateDate || l.moveOutDate,
      earlyVacate: !!(l.settlement?.moveOutDate || l.earlyVacate || l.actualVacateDate),
      status: l.status,
    }));

    return generatePortfolioRevenueBatch({
      leases: leaseData,
      asOfDate,
      prorationMethod,
      pdcs: combinedPdcs,
    });
  }, [leases, asOfDate, prorationMethod, combinedPdcs]);

  // Filtered preview records
  const filteredPreviewRecords = useMemo(() => {
    return activeBatchPreview.records.filter((rec) => {
      if (asOfProperty !== "all" && rec.propertyName !== asOfProperty) return false;
      if (asOfUnit !== "all" && rec.unitRef !== asOfUnit) return false;
      if (asOfTenant !== "all" && rec.tenantName !== asOfTenant) return false;
      if (asOfStatusFilter !== "all" && rec.status !== asOfStatusFilter) return false;
      if (asOfPeriod !== "all" && String(rec.periodStart || "").slice(0, 7) !== asOfPeriod) return false;
      if (asOfSearch) {
        const q = asOfSearch.toLowerCase();
        const str = [rec.tenantName, rec.propertyName, rec.unitRef, rec.periodStart, rec.periodEnd, rec.reasonCode].join(" ").toLowerCase();
        if (!str.includes(q)) return false;
      }
      return true;
    });
  }, [activeBatchPreview, asOfProperty, asOfUnit, asOfTenant, asOfStatusFilter, asOfPeriod, asOfSearch]);

  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    activeBatchPreview.records.forEach((r) => { const m = String(r.periodStart || "").slice(0, 7); if (m) set.add(m); });
    return Array.from(set).sort();
  }, [activeBatchPreview]);

  const previewRecognizedSum = useMemo(() => {
    return filteredPreviewRecords.reduce((sum, r) => sum + r.netRecognizedRevenue, 0);
  }, [filteredPreviewRecords]);

  const previewDeferredSum = useMemo(() => {
    return filteredPreviewRecords.reduce((sum, r) => sum + r.deferredRevenue, 0);
  }, [filteredPreviewRecords]);

  const previewContractualSum = useMemo(() => {
    return filteredPreviewRecords.reduce((sum, r) => sum + r.grossRevenue, 0);
  }, [filteredPreviewRecords]);

  // Post / Generate Revenue Batch (Posts recognized period revenue into the GL ledger)
  const handleGenerateBatch = () => {
    setIsGenerating(true);
    setTimeout(() => {
      const newBatchId = `RGB-${Date.now().toString().slice(-6)}`;
      const newBatch: RevenueGenerationBatchSummary = {
        ...activeBatchPreview,
        batchId: newBatchId,
        generatedAt: new Date().toISOString(),
      };
      const updated = [newBatch, ...savedBatches];
      setSavedBatches(updated);
      try {
        kvStore.setItem("fin_revenue_generation_batches_v2", JSON.stringify(updated));
      } catch (e) {
        console.error("Failed to persist revenue batch", e);
      }

      // Post recognized completed periods to GL (Rental Revenue 41100)
      const recognizedRecords = activeBatchPreview.records.filter(r => r.status === "RECOGNIZED" && r.netRecognizedRevenue > 0);
      recognizedRecords.forEach((rec) => {
        const existingVoucherNo = `REV-${rec.leaseId}-${rec.periodStart.slice(0, 7)}`;
        const alreadyExists = vouchers.some(v => v.voucher_no === existingVoucherNo);
        if (!alreadyExists) {
          addVoucher({
            voucher_no: existingVoucherNo,
            voucher_type: "Journal Voucher",
            date: rec.effectiveRevenueEnd || rec.periodEnd || asOfDate,
            name: `Rental Revenue Recognized – ${rec.tenantName} (${rec.periodStart} to ${rec.periodEnd})`,
            debit: "Customer (PDC) Liability",
            debit_code: "21400",
            credit: "Rental Revenue",
            credit_code: "41100",
            amount: rec.netRecognizedRevenue,
            method: "Revenue Recognition",
            property_name: rec.propertyName,
            unit_ref: rec.unitRef,
            tenant_name: rec.tenantName,
          });
        }
      });

      setIsGenerating(false);
      toast.success(`Revenue Batch ${newBatch.batchId} generated & posted to GL!`, {
        description: `Recognized QR ${newBatch.totalRecognizedRevenue.toLocaleString()} across ${newBatch.totalTenants} tenants as of ${asOfDate}.`
      });
    }, 600);
  };

  // ── Revenue stream definitions (GL code + label + color) ──────────────────
  const REVENUE_STREAMS = [
    { code: "41100", label: "Rental Revenue",            color: "bg-emerald-500", textColor: "text-emerald-700", border: "border-emerald-200", bg: "bg-emerald-50" },
    { code: "41200", label: "Parking Revenue",           color: "bg-blue-500",    textColor: "text-blue-700",    border: "border-blue-200",    bg: "bg-blue-50"    },
    { code: "41300", label: "Utility Recovery",          color: "bg-violet-500",  textColor: "text-violet-700",  border: "border-violet-200",  bg: "bg-violet-50"  },
    { code: "41400", label: "CAM / Maintenance Recovery",color: "bg-amber-500",   textColor: "text-amber-700",   border: "border-amber-200",   bg: "bg-amber-50"   },
    { code: "41500", label: "Property Management Fee",   color: "bg-rose-500",    textColor: "text-rose-700",    border: "border-rose-200",    bg: "bg-rose-50"    },
    { code: "41600", label: "Late Payment Penalty",      color: "bg-orange-500",  textColor: "text-orange-700",  border: "border-orange-200",  bg: "bg-orange-50"  },
  ];

  // Combine unified PDCs — sources: DB tables + kvStore context + fin_voucher PDC events
  const unifiedRealizedPdcs = useMemo(() => {
    const map = new Map<string, any>();

    // Helper: build contextPdc lookup by chequeNo for date recovery
    const ctxByChq = new Map<string, any>();
    (contextPdcs || []).forEach((p: any) => {
      const k = (p.chequeNo || p.cheque_number || p.id || "").toLowerCase();
      if (k) ctxByChq.set(k, p);
    });

    // 1. DB PDC tables (fin_pdc_register / pdcs)
    dbPdcs.forEach((p) => {
      const chq = p.cheque_number || p.chequeNo || p.id;
      const status = (p.status || p.status_pdc || "").toLowerCase();
      const isRealized = ["cleared","deposited","replaced","partial cash","partial_cash"].includes(status);
      if (!isRealized) return;
      const amt = Number(p.paid_amount) || Number(p.amount) || 0;
      const prop   = p.property_name || p.property_code || p.property || "";
      const unit   = p.unit_ref || p.unit_name || p.unit || "";
      const tenant = p.tenant_name || p.tenant || "";
      const date   = p.cheque_date || p.maturity_date || p.deposit_date || p.created_at?.split("T")[0] || now.toISOString().split("T")[0];
      map.set(String(chq), { id: String(p.id || chq), chqNo: String(chq), date, property: prop, unit, tenant, amount: amt, status: p.status, source: "PDC" });
    });

    // 2. Context PDCs from kvStore — primary source with real historical cheque dates
    (contextPdcs || []).forEach((p: any) => {
      const chq    = p.chequeNo || p.cheque_number || p.id;
      const status = (p.status || "").toLowerCase();
      const isRealized = ["cleared","deposited","replaced","partial cash","partial_cash"].includes(status);
      if (!isRealized) return;
      const lease  = leases?.find((l) => l.id === p.leaseId);
      const amt    = Number(p.paid_amount) || Number(p.amount) || 0;
      const prop   = p.propertyName || p.property_name || p.property || lease?.property || "";
      const unit   = p.unitRef || p.unit_ref || p.unit || lease?.unit || "";
      const tenant = p.tenantName || p.tenant_name || p.payerName || p.tenant || lease?.tenantName || "";
      // p.date IS the actual PDC cheque maturity date (historical month)
      const date   = p.date || p.cheque_date || now.toISOString().split("T")[0];
      const entry  = { id: String(p.id || chq), chqNo: String(chq), date, property: prop, unit, tenant, amount: amt, status: p.status, source: "PDC" };
      if (!map.has(String(chq))) {
        map.set(String(chq), entry);
      } else {
        // Enrich existing DB entry with richer metadata & real date
        const ex = map.get(String(chq))!;
        map.set(String(chq), { ...ex, date: ex.date || date, property: ex.property || prop, unit: ex.unit || unit, tenant: ex.tenant || tenant });
      }
    });

    // 3. Finance-store vouchers (from fin_vouchers DB) — PDC cleared / deposited / cash-replace events
    //    These carry the confirmed revenue event. Match cheque ID back to contextPdc for real date.
    vouchers.forEach((v: any) => {
      const vNo  = (v.voucher_no || "").toLowerCase();
      const desc = (v.name || "").toLowerCase();
      const isClear = vNo.includes("vch-clr-") || desc.includes("pdc cleared");
      const isDep   = vNo.includes("vch-dep-") || desc.includes("pdc deposited");
      const isCash  = vNo.includes("vch-csh-pdc-") || desc.includes("cash collected in place of pdc");
      if (!isClear && !isDep && !isCash) return;

      // Extract PDC cheque ref from voucher number: VCH-CLR-PDC-Flat01-001 → PDC-Flat01-001
      const rawNo = v.voucher_no || "";
      const m = rawNo.match(/^(?:VCH-CLR-|VCH-DEP-|VCH-CSH-PDC-)(.+)$/i);
      const pdcRef = m ? m[1] : rawNo;
      if (!pdcRef) return;

      // Skip if context PDC already provided this entry
      if (map.has(pdcRef)) return;

      // Find matching contextPdc for real date + metadata
      const ctxPdc = ctxByChq.get(pdcRef.toLowerCase()) ||
        Array.from(ctxByChq.values()).find((cp: any) => {
          const cn = (cp.chequeNo || "").toLowerCase();
          return cn && (cn.includes(pdcRef.toLowerCase()) || pdcRef.toLowerCase().includes(cn));
        });
      const lease = ctxPdc ? leases?.find((l) => l.id === ctxPdc.leaseId) : null;

      // Parse tenant/unit from description e.g. "PDC Cleared – PDC-Flat01-001 (Prabhat - Flat01)"
      let tenant = "", prop = "", unit = "";
      const bracketMatch = (v.name || "").match(/\(([^)]+)\)/);
      if (bracketMatch) {
        const parts = bracketMatch[1].split(" - ");
        tenant = parts[0]?.trim() || "";
        unit   = parts[1]?.trim() || "";
      }
      if (ctxPdc) {
        prop   = ctxPdc.propertyName || ctxPdc.property_name || ctxPdc.property || lease?.property || prop;
        unit   = ctxPdc.unitRef || ctxPdc.unit_ref || ctxPdc.unit || lease?.unit || unit;
        tenant = ctxPdc.tenantName || ctxPdc.tenant_name || ctxPdc.payerName || lease?.tenantName || tenant;
      } else if (lease) {
        prop = lease.property || prop; unit = lease.unit || unit; tenant = lease.tenantName || tenant;
      }

      // Real historical date: prefer contextPdc.date (actual cheque maturity) over voucher date
      const realDate = ctxPdc?.date || ctxPdc?.cheque_date || v.date || now.toISOString().split("T")[0];
      map.set(pdcRef, {
        id: (v.id || pdcRef) + "-rev",
        chqNo: pdcRef,
        date: realDate,
        property: prop,
        unit,
        tenant,
        amount: Number(v.amount) || 0,
        status: isCash ? "partial_cash" : isClear ? "cleared" : "deposited",
        source: "PDC",
      });
    });

    return Array.from(map.values());
  }, [dbPdcs, contextPdcs, leases, vouchers]);

  // ── Filter option lists derived from allLedgerTransactions & context data ─────────
  const allProperties = useMemo(() => {
    const s = new Set<string>();
    allLedgerTransactions.forEach(tx => {
      if (tx.account_type === "Revenue" && tx.property_name && tx.property_name !== "Unassigned") {
        s.add(tx.property_name);
      }
    });
    receivableInvoices.forEach(ar => { if (ar.property) s.add(ar.property); });
    unifiedRealizedPdcs.forEach(p => { if (p.property) s.add(p.property); });
    return Array.from(s).sort();
  }, [allLedgerTransactions, receivableInvoices, unifiedRealizedPdcs]);

  const allUnits = useMemo(() => {
    const s = new Set<string>();
    allLedgerTransactions.forEach(tx => {
      if (tx.account_type === "Revenue" && tx.unit_ref && tx.unit_ref !== "Unassigned" && tx.unit_ref !== "General") {
        s.add(tx.unit_ref);
      }
    });
    receivableInvoices.forEach(ar => { if ((ar as any).unit) s.add((ar as any).unit); });
    unifiedRealizedPdcs.forEach(p => { if (p.unit) s.add(p.unit); });
    return Array.from(s).sort();
  }, [allLedgerTransactions, receivableInvoices, unifiedRealizedPdcs]);

  const allCustomers = useMemo(() => {
    const s = new Set<string>();
    allLedgerTransactions.forEach(tx => {
      if (tx.account_type === "Revenue" && tx.tenant_name && tx.tenant_name !== "Unassigned") {
        s.add(tx.tenant_name);
      }
    });
    receivableInvoices.forEach(ar => { if (ar.tenant) s.add(ar.tenant); });
    unifiedRealizedPdcs.forEach(p => { if (p.tenant) s.add(p.tenant); });
    return Array.from(s).sort();
  }, [allLedgerTransactions, receivableInvoices, unifiedRealizedPdcs]);

  const allMonthOptions = useMemo(() => {
    const months: { value: string; label: string }[] = [];
    const seen = new Set<string>();
    allLedgerTransactions.forEach(tx => {
      if (tx.account_type === "Revenue" && tx.date) {
        const d = new Date(tx.date);
        if (!isNaN(d.getTime())) {
          const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
          if (!seen.has(val)) {
            seen.add(val);
            months.push({ value: val, label: d.toLocaleString("default", { month: "long", year: "numeric" }) });
          }
        }
      }
    });
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const val = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      if (!seen.has(val)) {
        seen.add(val);
        months.push({ value: val, label: d.toLocaleString("default", { month: "long", year: "numeric" }) });
      }
    }
    return months.sort((a, b) => b.value.localeCompare(a.value));
  }, [allLedgerTransactions]);

  // ── Helper to normalize date to YYYY-MM ───────────────────────────────
  const getMonthStr = (dateStr?: string) => {
    if (!dateStr) return "";
    const clean = dateStr.trim();
    if (/^\d{4}-\d{2}/.test(clean)) return clean.slice(0, 7);
    const d = new Date(clean);
    if (!isNaN(d.getTime())) {
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    }
    return clean.slice(0, 7);
  };

  // Helper to map any Revenue GL account code to the 6 primary revenue stream cards
  const getStreamCodeKey = (accountCode: string): string => {
    if (!accountCode) return "41100";
    if (accountCode.startsWith("411")) return "41100"; // 41100, 41100001 Rental Revenue
    if (accountCode.startsWith("41201001") || accountCode.startsWith("41200")) return "41200"; // 41200, 41201001 Parking Revenue
    if (accountCode.startsWith("41201003") || accountCode.startsWith("41300")) return "41300"; // 41300, 41201003 Utility Recovery
    if (accountCode.startsWith("41201004") || accountCode.startsWith("41400")) return "41400"; // 41400, 41201004 CAM / Maintenance Recovery
    if (accountCode.startsWith("41201002") || accountCode.startsWith("41500")) return "41500"; // 41500, 41201002 Property Management Fee / Commission
    if (accountCode.startsWith("41201005") || accountCode.startsWith("41201006") || accountCode.startsWith("41201007") || accountCode.startsWith("41600")) return "41600"; // 41600, 41201005 Late Payment / Penalty / Dishonour
    return "41100";
  };

  // ── Universal record filter helper ───────────────────────────────────
  const passesFilter = useCallback((rec: {
    date?: string; property?: string; unit?: string;
    tenant?: string; source?: string;
  }) => {
    const mon = getMonthStr(rec.date);
    // Period quick filter
    if (periodFilter === "thisMonth" && mon !== thisMonth) return false;
    if (periodFilter === "lastMonth" && mon !== lastMonth) return false;
    // Dropdown filters
    if (filterProperty !== "all" && rec.property !== filterProperty) return false;
    if (filterUnit !== "all" && rec.unit !== filterUnit) return false;
    if (filterCustomer !== "all" && rec.tenant !== filterCustomer) return false;
    if (filterMonth !== "all" && mon !== filterMonth) return false;
    if (filterSource !== "all" && rec.source !== filterSource) return false;
    // Date range
    if (filterFromDate && rec.date && rec.date < filterFromDate) return false;
    if (filterToDate && rec.date && rec.date > filterToDate) return false;
    // Text search
    if (filterSearch) {
      const q = filterSearch.toLowerCase();
      const haystack = [rec.property, rec.unit, rec.tenant, rec.source].join(" ").toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  }, [periodFilter, thisMonth, lastMonth, filterProperty, filterUnit, filterCustomer, filterMonth, filterSource, filterFromDate, filterToDate, filterSearch]);

  // ── Unified Revenue GL Ledger Transactions (Filtered) ─────────────────────
  // Derived from allLedgerTransactions (Revenue account_type, credit > debit)
  // PLUS realized/cleared PDCs not already covered by a GL revenue voucher.
  const filteredRevenueTransactions = useMemo(() => {
    // Part 1: GL journal rows
    const glRows = allLedgerTransactions.filter(tx => {
      if (tx.account_type !== "Revenue") return false;
      const netRev = (tx.credit || 0) - (tx.debit || 0);
      if (netRev <= 0) return false;

      const mon = getMonthStr(tx.date);
      if (periodFilter === "thisMonth" && mon !== thisMonth) return false;
      if (periodFilter === "lastMonth" && mon !== lastMonth) return false;
      if (filterFromDate && (tx.date || "") < filterFromDate) return false;
      if (filterToDate && (tx.date || "") > filterToDate) return false;
      if (filterMonth !== "all" && mon !== filterMonth) return false;
      if (filterProperty !== "all" && tx.property_name !== filterProperty) return false;
      if (filterUnit !== "all" && tx.unit_ref !== filterUnit) return false;
      if (filterCustomer !== "all" && tx.tenant_name !== filterCustomer) return false;
      if (filterSource !== "all") {
        const src = (tx.source || "").toLowerCase();
        if (!src.includes(filterSource.toLowerCase())) return false;
      }
      if (filterSearch) {
        const q = filterSearch.toLowerCase();
        const hay = [tx.property_name, tx.unit_ref, tx.tenant_name, tx.account_name, tx.reference, tx.description].join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Part 2: Cleared/deposited PDC rows not already in GL
    const pdcRows: typeof glRows = [];
    unifiedRealizedPdcs.forEach((pdc) => {
      const isCleared = ["cleared", "deposited", "replaced", "partial cash", "partial_cash"].includes((pdc.status || "").toLowerCase());
      if (!isCleared) return;
      const isAlreadyCounted = allLedgerTransactions.some(tx =>
        tx.account_type === "Revenue" &&
        ((tx.reference && pdc.chqNo && tx.reference.includes(pdc.chqNo)) ||
         (tx.description && pdc.chqNo && tx.description.includes(pdc.chqNo)))
      );
      if (isAlreadyCounted) return;

      // Apply filters
      const mon = getMonthStr(pdc.date);
      if (periodFilter === "thisMonth" && mon !== thisMonth) return;
      if (periodFilter === "lastMonth" && mon !== lastMonth) return;
      if (filterFromDate && (pdc.date || "") < filterFromDate) return;
      if (filterToDate && (pdc.date || "") > filterToDate) return;
      if (filterMonth !== "all" && mon !== filterMonth) return;
      if (filterProperty !== "all" && pdc.property !== filterProperty) return;
      if (filterUnit !== "all" && pdc.unit !== filterUnit) return;
      if (filterCustomer !== "all" && pdc.tenant !== filterCustomer) return;
      if (filterSource !== "all" && filterSource.toLowerCase() !== "pdc") return;
      if (filterSearch) {
        const q = filterSearch.toLowerCase();
        const hay = [pdc.property, pdc.unit, pdc.tenant, pdc.chqNo, "Rental Revenue", "41100"].join(" ").toLowerCase();
        if (!hay.includes(q)) return;
      }

      pdcRows.push({
        id: `pdc-rev-${pdc.id || pdc.chqNo}`,
        date: pdc.date || "",
        account_code: "41100",
        account_name: "Rental Revenue",
        account_type: "Revenue",
        reference: pdc.chqNo || "",
        debit: 0,
        credit: Number(pdc.amount) || 0,
        source: "PDC",
        description: `PDC Cleared – ${pdc.chqNo}${pdc.tenant ? " (" + pdc.tenant + (pdc.unit ? " - " + pdc.unit : "") + ")" : ""}`,
        property_name: pdc.property || "Unassigned",
        unit_ref: pdc.unit || "Unassigned",
        tenant_name: pdc.tenant || "Unassigned",
      });
    });

    return [...glRows, ...pdcRows].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }, [allLedgerTransactions, unifiedRealizedPdcs, periodFilter, thisMonth, lastMonth, filterProperty, filterUnit, filterCustomer, filterMonth, filterSource, filterFromDate, filterToDate, filterSearch]);

  // ── Aggregate revenue by stream code from unified filtered entries ─────────
  const revenueByCode = useMemo(() => {
    const totals: Record<string, number> = {};
    REVENUE_STREAMS.forEach(s => { totals[s.code] = 0; });

    filteredRevenueTransactions.forEach(tx => {
      const netRev = (tx.credit || 0) - (tx.debit || 0);
      if (netRev <= 0) return;
      const codeKey = getStreamCodeKey(tx.account_code);
      totals[codeKey] = (totals[codeKey] || 0) + netRev;
    });

    return totals;
  }, [filteredRevenueTransactions]);

  const totalRevenue = Object.values(revenueByCode).reduce((s, v) => s + v, 0);

  // ── Monthly trend — computed directly from all posted revenue entries (filteredRevenueTransactions) ──
  const monthlyTrend = useMemo(() => {
    // Collect all unique months from filteredRevenueTransactions or fallback to trailing 6 months
    const allMonthsSet = new Set<string>();
    filteredRevenueTransactions.forEach(tx => {
      const mon = getMonthStr(tx.date);
      if (mon && /^\d{4}-\d{2}$/.test(mon)) {
        allMonthsSet.add(mon);
      }
    });

    // Ensure at least trailing/surrounding 6 months are present
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const mon = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      allMonthsSet.add(mon);
    }

    // Sort months chronologically
    const sortedMonths = Array.from(allMonthsSet).sort();
    // Keep the most relevant window (up to last 6-12 months containing data)
    const activeMonthsWithData = sortedMonths.filter(m => {
      return filteredRevenueTransactions.some(tx => getMonthStr(tx.date) === m);
    });

    let displayMonths = sortedMonths;
    if (sortedMonths.length > 6) {
      if (activeMonthsWithData.length > 0) {
        const firstActiveIdx = sortedMonths.indexOf(activeMonthsWithData[0]);
        const lastActiveIdx = sortedMonths.indexOf(activeMonthsWithData[activeMonthsWithData.length - 1]);
        const start = Math.max(0, Math.min(firstActiveIdx, sortedMonths.length - 6));
        displayMonths = sortedMonths.slice(start, Math.max(start + 6, lastActiveIdx + 1));
      } else {
        displayMonths = sortedMonths.slice(-6);
      }
    }

    const rev: Record<string, number> = {};
    displayMonths.forEach(m => { rev[m] = 0; });

    filteredRevenueTransactions.forEach(tx => {
      const mon = getMonthStr(tx.date);
      if (mon in rev) {
        const netRev = (tx.credit || 0) - (tx.debit || 0);
        if (netRev > 0) rev[mon] += netRev;
      }
    });

    const maxVal = Math.max(...Object.values(rev), 1);
    return displayMonths.map(m => {
      const d = new Date(m + "-01");
      const label = !isNaN(d.getTime())
        ? d.toLocaleString("default", { month: "short", year: "2-digit" })
        : m;
      return {
        month: label,
        amount: rev[m] || 0,
        pct: Math.round(((rev[m] || 0) / maxVal) * 100),
      };
    });
  }, [filteredRevenueTransactions, now]);

  // ── Property breakdown (filtered) — from filteredRevenueTransactions ───────
  const propertyBreakdown = useMemo(() => {
    const map: Record<string, number> = {};
    filteredRevenueTransactions.forEach(tx => {
      const netRev = (tx.credit || 0) - (tx.debit || 0);
      if (netRev <= 0) return;

      const key = tx.property_name && tx.property_name !== "Unassigned" ? tx.property_name : "General Portfolio";
      map[key] = (map[key] || 0) + netRev;
    });

    return Object.entries(map)
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([property, amount]) => ({ property, amount }));
  }, [filteredRevenueTransactions]);

  // ── Top Tenant Contributions (filtered) — from filteredRevenueTransactions ──
  const topTenants = useMemo(() => {
    const map: Record<string, number> = {};
    filteredRevenueTransactions.forEach(tx => {
      const netRev = (tx.credit || 0) - (tx.debit || 0);
      if (netRev <= 0) return;

      const key = tx.tenant_name && tx.tenant_name !== "Unassigned" ? tx.tenant_name : "Other / Direct Revenue";
      map[key] = (map[key] || 0) + netRev;
    });

    return Object.entries(map)
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([tenant, amount]) => ({ tenant, amount }));
  }, [filteredRevenueTransactions]);



  const activeFilterCount = [
    filterProperty !== "all", filterUnit !== "all", filterCustomer !== "all",
    filterMonth !== "all", filterSource !== "all",
    !!filterFromDate, !!filterToDate, !!filterSearch, periodFilter !== "all",
  ].filter(Boolean).length;

  const availableProperties = useMemo(() => {
    return Array.from(new Set(activeBatchPreview.records.map((r) => r.propertyName))).filter(Boolean);
  }, [activeBatchPreview]);

  const availableUnits = useMemo(() => {
    return Array.from(new Set(activeBatchPreview.records.map((r) => r.unitRef))).filter(Boolean);
  }, [activeBatchPreview]);

  const availableTenants = useMemo(() => {
    return Array.from(new Set(activeBatchPreview.records.map((r) => r.tenantName))).filter(Boolean);
  }, [activeBatchPreview]);

  const activeAsOfFilterCount = [
    asOfProperty !== "all",
    asOfUnit !== "all",
    asOfTenant !== "all",
    asOfStatusFilter !== "all",
    asOfPeriod !== "all",
    !!asOfSearch,
  ].filter(Boolean).length;

  const resetAsOfFilters = () => {
    setAsOfProperty("all");
    setAsOfUnit("all");
    setAsOfTenant("all");
    setAsOfStatusFilter("all");
    setAsOfPeriod("all");
    setAsOfSearch("");
  };

  return (
    <div className="space-y-5">
      {/* Top Header & Mode Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <TrendingUp className="h-5 w-5 text-emerald-600" />
            <h3 className="text-base font-bold tracking-tight">Revenue Generation &amp; Recognition</h3>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Recognize earned rental revenue by service completion date • Separate cash/PDCs from income earned
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-lg border">
          <Button
            size="sm"
            variant={activeSubTab === "asOf" ? "default" : "ghost"}
            className="h-8 text-xs font-medium gap-1.5"
            onClick={() => setActiveSubTab("asOf")}
          >
            <Calendar className="h-3.5 w-3.5" />
            Revenue As-Of Engine
          </Button>
          <Button
            size="sm"
            variant={activeSubTab === "gl" ? "default" : "ghost"}
            className="h-8 text-xs font-medium gap-1.5"
            onClick={() => setActiveSubTab("gl")}
          >
            <BookOpen className="h-3.5 w-3.5" />
            GL Actuals Ledger
          </Button>
        </div>
      </div>

      {activeSubTab === "asOf" ? (
        /* ────────────────────────────────────────────────────────────────────────
           TAB 1: PERIOD-BASED REVENUE RECOGNITION ENGINE (AS-OF DATE)
        ──────────────────────────────────────────────────────────────────────── */
        <div className="space-y-5">
          {/* Revenue vs Cash Concept Distinction Banner */}
          <Card className="p-3.5 bg-gradient-to-r from-emerald-50/70 via-blue-50/50 to-purple-50/50 border-emerald-200/80 shadow-sm">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="p-1.5 bg-emerald-500 text-white rounded-md mt-0.5">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-950 flex items-center gap-2">
                    <span>Accrual / Period-Based Recognition Standard</span>
                    <Badge variant="outline" className="bg-white/80 text-[10px] text-emerald-800 border-emerald-300">
                      IFRS / Accrual Compliant
                    </Badge>
                  </div>
                  <p className="text-[11px] text-emerald-900/80 mt-0.5 leading-relaxed">
                    <strong>Rule:</strong> Revenue is earned strictly when the rental service period is completed as of the As-Of Date.
                    Advance PDCs or uncollected dues represent payment collections, <em>not</em> earned revenue.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono shrink-0">
                <div className="px-2.5 py-1 bg-white/80 rounded border border-emerald-200 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-sans">Active Leases</div>
                  <div className="font-bold text-emerald-700">{activeBatchPreview.totalTenants}</div>
                </div>
                <div className="px-2.5 py-1 bg-white/80 rounded border border-emerald-200 text-center">
                  <div className="text-[9px] uppercase tracking-wider text-muted-foreground font-sans">Units In Scope</div>
                  <div className="font-bold text-emerald-700">{activeBatchPreview.totalUnits}</div>
                </div>
              </div>
            </div>
          </Card>

          {/* Engine Parameters & Controls Card */}
          <Card className="p-4 shadow-sm border-slate-200 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3 border-b">
              <div className="flex flex-wrap items-center gap-3">
                {/* Revenue As-Of Date Picker */}
                <div className="flex flex-col gap-1">
                  <Label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Calendar className="h-3.5 w-3.5 text-primary" />
                    Revenue As-Of Date:
                  </Label>
                  <Input
                    type="date"
                    value={asOfDate}
                    onChange={(e) => setAsOfDate(e.target.value || todayStr)}
                    className="h-8 text-xs w-44 font-mono font-semibold"
                  />
                </div>

                {/* Proration Method Selector */}
                <div className="flex flex-col gap-1">
                  <Label className="text-xs font-bold text-slate-700">Proration Method:</Label>
                  <Select value={prorationMethod} onValueChange={(val: ProrationMethod) => setProrationMethod(val)}>
                    <SelectTrigger className="h-8 text-xs w-44">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CALENDAR_DAYS" className="text-xs">Calendar Days (Exact)</SelectItem>
                      <SelectItem value="30_DAY_MONTH" className="text-xs">30-Day Month (Commercial)</SelectItem>
                      <SelectItem value="ACTUAL_365" className="text-xs">Actual / 365</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Action CTA */}
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 text-xs gap-1.5"
                  onClick={() => setAsOfDate(todayStr)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Reset to Today
                </Button>
                <Button
                  size="sm"
                  className="h-8 text-xs font-semibold gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                  onClick={handleGenerateBatch}
                  disabled={isGenerating}
                >
                  {isGenerating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  )}
                  Generate &amp; Post Revenue Batch
                </Button>
              </div>
            </div>

            {/* ── Multi-Dimensional Filter Panel for Revenue Recognition ── */}
            <div className="pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-1.5">
                  <Filter className="h-3.5 w-3.5 text-muted-foreground" />
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Multi-Dimensional Filters</span>
                  {activeAsOfFilterCount > 0 && (
                    <Badge className="h-4 text-[10px] px-1.5 bg-primary text-primary-foreground">{activeAsOfFilterCount}</Badge>
                  )}
                </div>
                {activeAsOfFilterCount > 0 && (
                  <Button variant="ghost" size="sm" className="h-6 text-xs text-muted-foreground hover:text-foreground" onClick={resetAsOfFilters}>
                    Reset All
                  </Button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-5 gap-2.5 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
                {/* Property Filter */}
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-0.5 block">Property</Label>
                  <Select value={asOfProperty} onValueChange={setAsOfProperty}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="All Properties" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Properties ({availableProperties.length})</SelectItem>
                      {availableProperties.map((p) => (
                        <SelectItem key={p} value={p} className="text-xs">{p}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Unit Filter */}
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-0.5 block">Unit</Label>
                  <Select value={asOfUnit} onValueChange={setAsOfUnit}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="All Units" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Units ({availableUnits.length})</SelectItem>
                      {availableUnits.map((u) => (
                        <SelectItem key={u} value={u} className="text-xs">{u}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Tenant Filter */}
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-0.5 block">Customer / Tenant</Label>
                  <Select value={asOfTenant} onValueChange={setAsOfTenant}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="All Tenants" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Tenants ({availableTenants.length})</SelectItem>
                      {availableTenants.map((t) => (
                        <SelectItem key={t} value={t} className="text-xs">{t}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Status Filter */}
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-0.5 block">Recognition Status</Label>
                  <Select value={asOfStatusFilter} onValueChange={setAsOfStatusFilter}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="All Statuses" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Statuses</SelectItem>
                      <SelectItem value="RECOGNIZED" className="text-xs">Recognized (Earned)</SelectItem>
                      <SelectItem value="DEFERRED" className="text-xs">Deferred (Unearned)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {/* Month / period filter */}
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-0.5 block">Month / Period</Label>
                  <Select value={asOfPeriod} onValueChange={setAsOfPeriod}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="All Periods" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all" className="text-xs">All Periods</SelectItem>
                      {availablePeriods.map((m) => (
                        <SelectItem key={m} value={m} className="text-xs">
                          {new Date(`${m}-01T00:00:00`).toLocaleString("en-GB", { month: "long", year: "numeric" })}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {/* Search */}
                <div>
                  <Label className="text-[10px] text-muted-foreground mb-0.5 block">Search Schedule</Label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      placeholder="Tenant, Unit, Period..."
                      value={asOfSearch}
                      onChange={(e) => setAsOfSearch(e.target.value)}
                      className="h-8 text-xs pl-8"
                    />
                  </div>
                </div>
              </div>
            </div>
          </Card>

          {/* Revenue Recognition Portfolio Summary KPIs */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-3.5 border-emerald-200 bg-emerald-50/50 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                Recognized Revenue (Earned)
              </div>
              <div className="text-lg font-bold font-mono text-emerald-700 mt-1">
                QR {previewRecognizedSum.toLocaleString()}
              </div>
              <p className="text-[10px] text-emerald-600/90 mt-0.5">
                Completed service periods as of {asOfDate}
              </p>
            </Card>

            <Card className="p-3.5 border-amber-200 bg-amber-50/50 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                Deferred Revenue (Unearned)
              </div>
              <div className="text-lg font-bold font-mono text-amber-700 mt-1">
                QR {previewDeferredSum.toLocaleString()}
              </div>
              <p className="text-[10px] text-amber-600/90 mt-0.5">
                Future / uncompleted periods
              </p>
            </Card>

            <Card className="p-3.5 border-blue-200 bg-blue-50/50 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-blue-800">
                Contractual Portfolio Rent
              </div>
              <div className="text-lg font-bold font-mono text-blue-700 mt-1">
                QR {previewContractualSum.toLocaleString()}
              </div>
              <p className="text-[10px] text-blue-600/90 mt-0.5">
                Total scheduled monthly billings
              </p>
            </Card>

            <Card className="p-3.5 border-purple-200 bg-purple-50/50 shadow-sm">
              <div className="text-[10px] font-bold uppercase tracking-wider text-purple-800">
                Schedule Periods Evaluated
              </div>
              <div className="text-lg font-bold font-mono text-purple-700 mt-1">
                {filteredPreviewRecords.length} periods
              </div>
              <p className="text-[10px] text-purple-600/90 mt-0.5">
                Across {availableTenants.length} tenants
              </p>
            </Card>
          </div>

          {/* Revenue Recognition Schedule Table */}
          <Card className="p-0 shadow-sm overflow-hidden border">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between px-4 py-3 border-b bg-muted/30 gap-2">
              <div>
                <h4 className="text-xs font-bold flex items-center gap-1.5">
                  <Layers className="h-3.5 w-3.5 text-primary" />
                  Period-by-Period Revenue Recognition Schedule (Live Calculation)
                </h4>
                <p className="text-[10px] text-muted-foreground mt-0.5">
                  Evaluating completed service periods vs As-Of Date: <span className="font-mono font-semibold">{asOfDate}</span>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-[10px] font-mono">
                  Method: {prorationMethod}
                </Badge>
                <Badge variant="secondary" className="text-[10px]">
                  {filteredPreviewRecords.length} rows
                </Badge>
              </div>
            </div>

            <div className="max-h-[440px] overflow-y-auto overflow-x-auto relative border-t">
              <table className="w-full caption-bottom text-xs text-left border-collapse">
                <thead className="sticky top-0 z-20 shadow-xs">
                  <tr className="border-b bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-bold text-xs">Tenant / Unit</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-bold text-xs">Property</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-bold text-xs">Rental Period</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 text-right font-bold text-xs">Contractual Rent</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 text-center font-bold text-xs">Days (Rec / Total)</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 text-right font-bold text-xs">Recognized (QAR)</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 text-right font-bold text-xs">Deferred (QAR)</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-bold text-xs">PDC Info</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-bold text-xs">Status</th>
                    <th className="sticky top-0 z-20 bg-slate-100 dark:bg-slate-800 py-2.5 px-3 font-bold text-xs">Calculation Logic</th>
                  </tr>
                </thead>
                <tbody className="text-xs divide-y">
                  {filteredPreviewRecords.map((rec) => {
                    const isRec = rec.status === "RECOGNIZED";
                    return (
                      <TableRow key={rec.id} className="hover:bg-muted/30">
                        <TableCell>
                          <div className="font-semibold text-slate-800">{rec.tenantName}</div>
                          <div className="text-[10px] text-muted-foreground font-mono">Unit: {rec.unitRef}</div>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground max-w-[120px] truncate" title={rec.propertyName}>
                          {rec.propertyName}
                        </TableCell>
                        <TableCell>
                          <div className="font-mono text-[11px] font-medium">
                            {rec.periodStart} → {rec.periodEnd}
                          </div>
                          {rec.isEarlyVacate && (
                            <Badge variant="outline" className="text-[9px] bg-rose-50 text-rose-700 border-rose-200 mt-0.5">
                              Early Vacate ({rec.effectiveRevenueEnd})
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right font-mono font-medium">
                          QR {rec.contractualRent.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-center font-mono">
                          <span className={isRec ? "font-bold text-emerald-700" : "text-muted-foreground"}>
                            {rec.recognizableDays}
                          </span>
                          <span className="text-muted-foreground"> / {rec.totalDaysInPeriod}</span>
                        </TableCell>
                        <TableCell className="text-right font-mono font-bold text-emerald-600">
                          {isRec ? `QR ${rec.netRecognizedRevenue.toLocaleString()}` : "—"}
                        </TableCell>
                        <TableCell className="text-right font-mono font-medium text-amber-600">
                          {rec.deferredRevenue > 0 ? `QR ${rec.deferredRevenue.toLocaleString()}` : "—"}
                        </TableCell>
                        <TableCell>
                          {rec.pdcChequeNo ? (
                            <div className="text-[10px] font-mono">
                              <span className="text-primary font-semibold">#{rec.pdcChequeNo}</span>
                              <div className="text-muted-foreground">QR {rec.pdcAmount?.toLocaleString() || "—"}</div>
                            </div>
                          ) : (
                            <span className="text-[10px] text-muted-foreground italic">No PDC linked</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {isRec ? (
                            <Badge className="bg-emerald-600 hover:bg-emerald-700 text-[10px]">
                              RECOGNIZED
                            </Badge>
                          ) : (
                            <Badge variant="outline" className="border-amber-300 text-amber-800 bg-amber-50 text-[10px]">
                              DEFERRED
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="max-w-[240px] text-[11px] text-muted-foreground leading-snug">
                          {rec.calculationExplanation}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {filteredPreviewRecords.length === 0 && (
                    <tr>
                      <td colSpan={10} className="text-center text-muted-foreground py-8 text-xs">
                        No lease records match the selected filters for as-of date {asOfDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          {/* Generated Revenue Batches History */}
          {savedBatches.length > 0 && (
            <Card className="p-0 shadow-sm overflow-hidden border">
              <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30">
                <h4 className="text-xs font-bold flex items-center gap-1.5">
                  <FileSpreadsheet className="h-3.5 w-3.5 text-primary" />
                  Generated Revenue Batch History (Audit Trail)
                </h4>
                <Badge variant="secondary" className="text-[10px]">
                  {savedBatches.length} batches posted
                </Badge>
              </div>
              <div className="overflow-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold text-xs">Batch ID</TableHead>
                      <TableHead className="font-bold text-xs">As-Of Date</TableHead>
                      <TableHead className="font-bold text-xs">Generated At</TableHead>
                      <TableHead className="font-bold text-xs">Proration</TableHead>
                      <TableHead className="text-center font-bold text-xs">Tenants</TableHead>
                      <TableHead className="text-center font-bold text-xs">Units</TableHead>
                      <TableHead className="text-right font-bold text-xs">Recognized Revenue</TableHead>
                      <TableHead className="text-right font-bold text-xs">Deferred Revenue</TableHead>
                      <TableHead className="text-right font-bold text-xs">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {savedBatches.map((b) => (
                      <TableRow key={b.batchId} className="hover:bg-muted/30">
                        <TableCell className="font-mono font-bold text-primary">{b.batchId}</TableCell>
                        <TableCell className="font-mono">{b.asOfDate}</TableCell>
                        <TableCell className="text-muted-foreground">{new Date(b.generatedAt).toLocaleString()}</TableCell>
                        <TableCell className="text-[11px]">{b.prorationMethod}</TableCell>
                        <TableCell className="text-center font-mono">{b.totalTenants}</TableCell>
                        <TableCell className="text-center font-mono">{b.totalUnits}</TableCell>
                        <TableCell className="text-right font-mono font-bold text-emerald-600">
                          QR {b.totalRecognizedRevenue.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-mono text-amber-600">
                          QR {b.totalDeferredRevenue.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 text-[10px] text-primary"
                            onClick={() => setSelectedBatchDetails(b)}
                          >
                            <Eye className="h-3 w-3 mr-1" />
                            View Records
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </Card>
          )}

          {/* Revenue vs Cash Collections Separation Card (Spec §26) */}
          <Card className="p-4 border-slate-200 bg-gradient-to-r from-slate-50 to-emerald-50/30 shadow-sm">
            <div className="flex items-center gap-2 mb-2">
              <Scale className="h-4 w-4 text-primary" />
              <h4 className="text-xs font-bold text-slate-800">Authoritative Accounting Principle: Revenue Recognition vs. Cash Collection</h4>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-3 bg-white rounded border border-emerald-200 shadow-xs">
                <div className="font-semibold text-emerald-800 flex items-center gap-1.5 mb-1">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  Recognized Revenue (Earned)
                </div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Earned strictly when the rental service period is completed or days are elapsed as of the As-Of Date ({asOfDate}).
                  Independent of cheque maturity or receipt date.
                </p>
                <div className="mt-2 font-mono font-bold text-sm text-emerald-700">
                  Total Earned: QR {previewRecognizedSum.toLocaleString()}
                </div>
              </div>
              <div className="p-3 bg-white rounded border border-blue-200 shadow-xs">
                <div className="font-semibold text-blue-800 flex items-center gap-1.5 mb-1">
                  <CreditCard className="h-3.5 w-3.5 text-blue-600" />
                  Cash / PDC Collections (Instruments)
                </div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  PDCs, bank clearances, and receipts represent payment instruments and liquidity tracking.
                  PDC clearance alone does not determine monthly earning periods.
                </p>
                <div className="mt-2 font-mono font-bold text-sm text-blue-700">
                  Total Evaluated Contractual: QR {previewContractualSum.toLocaleString()}
                </div>
              </div>
            </div>
          </Card>

          {/* Decision Tree Reference Visualizer */}
          <Card className="p-4 border-slate-200 bg-white shadow-sm space-y-2">
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-indigo-600" />
              <h4 className="text-xs font-bold text-slate-800">Recognition Decision Logic &amp; Proration Hierarchy</h4>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-4 gap-2.5 text-[11px] max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700 mb-1">1. Full Service Month</div>
                <p className="text-muted-foreground leading-snug">
                  If period end &le; As-Of Date &amp; full month elapsed &rarr; <strong>Full monthly rent recognized</strong> (100%).
                </p>
              </div>
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700 mb-1">2. Partial / Mid-Month Start</div>
                <p className="text-muted-foreground leading-snug">
                  Lease start mid-month &rarr; <strong>Chargeable days / days in month &times; rent</strong>.
                </p>
              </div>
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700 mb-1">3. Early Vacancy / Notice</div>
                <p className="text-muted-foreground leading-snug">
                  Effective revenue end date bounds the recognizable days &rarr; <strong>Prorated to exit date</strong>.
                </p>
              </div>
              <div className="p-2.5 rounded bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-700 mb-1">4. Uncompleted Period</div>
                <p className="text-muted-foreground leading-snug">
                  Period end &gt; As-Of Date &rarr; <strong>100% Deferred (Unearned)</strong> until period completion.
                </p>
              </div>
            </div>
          </Card>

          {/* Dialog for Viewing Batch Details */}
          <Dialog open={!!selectedBatchDetails} onOpenChange={() => setSelectedBatchDetails(null)}>
            <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col">
              <DialogHeader>
                <DialogTitle className="text-sm font-bold flex items-center gap-2">
                  <FileText className="h-4 w-4 text-primary" />
                  Revenue Batch Details — {selectedBatchDetails?.batchId}
                </DialogTitle>
                <DialogDescription className="text-xs">
                  As-Of Date: <span className="font-mono font-bold text-slate-800">{selectedBatchDetails?.asOfDate}</span> • Generated: {selectedBatchDetails?.generatedAt ? new Date(selectedBatchDetails.generatedAt).toLocaleString() : ""}
                </DialogDescription>
              </DialogHeader>
              <ScrollArea className="flex-1 mt-2">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/50 text-xs">
                      <TableHead className="font-bold text-xs">Tenant</TableHead>
                      <TableHead className="font-bold text-xs">Unit</TableHead>
                      <TableHead className="font-bold text-xs">Period</TableHead>
                      <TableHead className="text-right font-bold text-xs">Recognized</TableHead>
                      <TableHead className="text-right font-bold text-xs">Deferred</TableHead>
                      <TableHead className="font-bold text-xs">Status</TableHead>
                      <TableHead className="font-bold text-xs">Calculation</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody className="text-xs">
                    {selectedBatchDetails?.records.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">{r.tenantName}</TableCell>
                        <TableCell className="font-mono">{r.unitRef}</TableCell>
                        <TableCell className="font-mono text-[11px]">{r.periodStart} → {r.periodEnd}</TableCell>
                        <TableCell className="text-right font-mono text-emerald-600 font-bold">
                          QR {r.netRecognizedRevenue.toLocaleString()}
                        </TableCell>
                        <TableCell className="text-right font-mono text-amber-600">
                          QR {r.deferredRevenue.toLocaleString()}
                        </TableCell>
                        <TableCell>
                          <Badge variant={r.status === "RECOGNIZED" ? "default" : "outline"} className="text-[10px]">
                            {r.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-[11px] text-muted-foreground">{r.calculationExplanation}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </ScrollArea>
              <DialogFooter className="mt-4 pt-2 border-t flex justify-end">
                <Button size="sm" variant="outline" onClick={() => setSelectedBatchDetails(null)} className="h-8 text-xs">
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
      ) : (
        /* ────────────────────────────────────────────────────────────────────────
           TAB 2: GL ACTUALS LEDGER (Existing View)
        ──────────────────────────────────────────────────────────────────────── */
        <div className="space-y-5">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-semibold flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-emerald-600" />
                Revenue Generation Report — Live GL View
              </h4>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                Breakdowns across GL accounts 41100–41600 • Realized PDC settlements &amp; double-entry credits
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {(["all", "thisMonth", "lastMonth"] as const).map(f => (
                <Button
                  key={f}
                  size="sm"
                  variant={periodFilter === f ? "default" : "outline"}
                  className="h-7 text-xs"
                  onClick={() => setPeriodFilter(f)}
                >
                  {f === "all" ? "All Time" : f === "thisMonth" ? "This Month" : "Last Month"}
                </Button>
              ))}
            </div>
          </div>

      {/* KPI Row (6 Revenue Streams as in Image 1) - Placed Above Filters */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        {REVENUE_STREAMS.map(stream => {
          const amount = revenueByCode[stream.code] || 0;
          const pct = totalRevenue > 0 ? ((amount / totalRevenue) * 100).toFixed(1) : "0.0";
          return (
            <Card key={stream.code} className={`p-3 border ${stream.border} ${stream.bg} shadow-sm`}>
              <div className={`text-[10px] font-bold uppercase tracking-wide ${stream.textColor} mb-1`}>
                GL {stream.code}
              </div>
              <div className="text-xs text-muted-foreground mb-1 leading-tight">{stream.label}</div>
              <div className={`text-sm font-bold font-mono ${stream.textColor}`}>
                QR {amount.toLocaleString()}
              </div>
              <div className="mt-1.5 h-1 rounded-full bg-black/10 overflow-hidden">
                <div className={`h-full ${stream.color} rounded-full`} style={{ width: `${pct}%` }} />
              </div>
              <div className="text-[10px] text-muted-foreground mt-0.5">{pct}% of total</div>
            </Card>
          );
        })}
      </div>

      {/* Total Banner (Total Revenue Generated) - Placed Above Filters */}
      <Card className="p-4 border-2 border-emerald-300 bg-gradient-to-r from-emerald-50 to-teal-50">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs text-muted-foreground font-medium">Total Revenue Generated</div>
            <div className="text-2xl font-bold font-mono text-emerald-700 mt-0.5">
              QR {totalRevenue.toLocaleString()}
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs text-muted-foreground">GL Range</div>
            <div className="text-sm font-bold text-emerald-600 font-mono">41100 – 41600</div>
            <div className="text-xs text-muted-foreground mt-0.5">{REVENUE_STREAMS.length} revenue streams</div>
          </div>
        </div>
      </Card>

      {/* ── Multi-Dimensional Filter Panel ── */}
      <Card className="p-3 border border-dashed border-muted-foreground/30 bg-muted/10">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <Filter className="h-3.5 w-3.5 text-muted-foreground" />
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Multi-Dimensional Filters</span>
            {activeFilterCount > 0 && (
              <Badge className="h-4 text-[10px] px-1.5 bg-primary text-primary-foreground">{activeFilterCount}</Badge>
            )}
          </div>
          {activeFilterCount > 0 && (
            <Button variant="ghost" size="sm" className="h-6 text-xs text-muted-foreground" onClick={resetFilters}>
              Reset All
            </Button>
          )}
        </div>
        {/* Row 1: Dropdowns */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mb-2">
          {/* Property */}
          <div>
            <label className="text-[10px] text-muted-foreground mb-0.5 block">Property</label>
            <Select value={filterProperty} onValueChange={setFilterProperty}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="All Properties" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Properties ({allProperties.length})</SelectItem>
                {allProperties.map(p => <SelectItem key={p} value={p}>{p}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* Unit */}
          <div>
            <label className="text-[10px] text-muted-foreground mb-0.5 block">Unit</label>
            <Select value={filterUnit} onValueChange={setFilterUnit}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="All Units" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Units ({allUnits.length})</SelectItem>
                {allUnits.map(u => <SelectItem key={u} value={u}>{u}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* Customer Name */}
          <div>
            <label className="text-[10px] text-muted-foreground mb-0.5 block">Customer Name</label>
            <Select value={filterCustomer} onValueChange={setFilterCustomer}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="All Customers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Customers ({allCustomers.length})</SelectItem>
                {allCustomers.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* Month */}
          <div>
            <label className="text-[10px] text-muted-foreground mb-0.5 block">Month</label>
            <Select value={filterMonth} onValueChange={setFilterMonth}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="All Months" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Months</SelectItem>
                {allMonthOptions.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {/* Source / Type */}
          <div>
            <label className="text-[10px] text-muted-foreground mb-0.5 block">Source / Type</label>
            <Select value={filterSource} onValueChange={setFilterSource}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="All Sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sources</SelectItem>
                <SelectItem value="PDC">PDC (Cleared/Deposited)</SelectItem>
                <SelectItem value="Invoice">Receivable Invoice</SelectItem>
                <SelectItem value="Voucher">Journal Voucher</SelectItem>
                <SelectItem value="Journal">Journal Entry</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>
        {/* Row 2: Search + Date Range */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex-1 min-w-[200px] relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              value={filterSearch}
              onChange={e => setFilterSearch(e.target.value)}
              placeholder="Search account, code, reference, description, tenant..."
              className="pl-8 h-8 text-xs"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">From Date:</span>
            <Input type="date" value={filterFromDate} onChange={e => setFilterFromDate(e.target.value)} className="h-8 text-xs w-36" />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-muted-foreground">To Date:</span>
            <Input type="date" value={filterToDate} onChange={e => setFilterToDate(e.target.value)} className="h-8 text-xs w-36" />
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Monthly Trend Chart */}
        <Card className="col-span-1 lg:col-span-2 p-4 shadow-sm bg-card border">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
              <Activity className="h-4 w-4 text-emerald-600" />
              Monthly Revenue Trend ({monthlyTrend.length} Months)
            </h4>
            <div className="text-[11px] font-mono text-muted-foreground">
              Total: <span className="font-bold text-emerald-600">QR {monthlyTrend.reduce((s, m) => s + m.amount, 0).toLocaleString()}</span>
            </div>
          </div>
          <div className="flex items-end gap-3 h-32 pt-2 px-1 border-b border-muted">
            {monthlyTrend.map(m => (
              <div key={m.month} className="flex-1 flex flex-col items-center gap-1.5 group relative h-full justify-end">
                <div className="text-[10px] font-mono font-semibold text-slate-600 dark:text-slate-300 transition-all group-hover:scale-110 group-hover:text-emerald-600">
                  {m.amount > 0 ? (m.amount >= 1000 ? `QR ${(m.amount / 1000).toFixed(1).replace(/\.0$/, '')}k` : `QR ${m.amount}`) : "0"}
                </div>
                <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-t-md h-full flex items-end p-0.5 overflow-hidden">
                  <div
                    className={`w-full rounded-t transition-all duration-500 ease-out ${
                      m.amount > 0
                        ? "bg-gradient-to-t from-emerald-600 to-teal-400 group-hover:from-emerald-500 group-hover:to-teal-300 shadow-sm"
                        : "bg-slate-200 dark:bg-slate-700 opacity-40"
                    }`}
                    style={{ height: `${m.amount > 0 ? Math.max(m.pct, 8) : 4}%` }}
                    title={`${m.month}: QR ${m.amount.toLocaleString()}`}
                  />
                </div>
                <div className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider">{m.month}</div>
              </div>
            ))}
          </div>
        </Card>

        {/* Property Breakdown */}
        <Card className="p-4 shadow-sm">
          <h4 className="text-xs font-bold mb-3 flex items-center gap-1.5">
            <Building className="h-3.5 w-3.5 text-primary" />
            Revenue by Property
          </h4>
          <div className="space-y-2">
            {propertyBreakdown.map(({ property, amount }) => {
              const maxProp = propertyBreakdown[0]?.amount || 1;
              return (
                <div key={property}>
                  <div className="flex justify-between text-[11px] mb-0.5">
                    <span className="text-muted-foreground truncate max-w-[140px]" title={property}>{property}</span>
                    <span className="font-mono font-semibold">QR {amount.toLocaleString()}</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full"
                      style={{ width: `${(amount / maxProp) * 100}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* GL Journal Audit Table */}
      <Card className="p-0 shadow-sm overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b bg-muted/30">
          <h4 className="text-xs font-bold flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5 text-primary" />
            Revenue GL Ledger — Posted Entries
          </h4>
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-[10px] font-mono">Accounts 41100–41600</Badge>
            <Badge variant="secondary" className="text-[10px]">
              {filteredRevenueTransactions.length} entries
            </Badge>
          </div>
        </div>
        <div className="overflow-auto max-h-72">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50 text-xs">
                <TableHead className="font-bold text-xs">Date</TableHead>
                <TableHead className="font-bold text-xs">Reference</TableHead>
                <TableHead className="font-bold text-xs">Description</TableHead>
                <TableHead className="font-bold text-xs">GL Code</TableHead>
                <TableHead className="font-bold text-xs">Revenue Stream</TableHead>
                <TableHead className="font-bold text-xs">Customer</TableHead>
                <TableHead className="font-bold text-xs">Unit</TableHead>
                <TableHead className="text-right font-bold text-xs">Cr Amount (QAR)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody className="text-xs">
              {filteredRevenueTransactions.map(tx => {
                const streamCode = getStreamCodeKey(tx.account_code);
                const stream = REVENUE_STREAMS.find(s => s.code === streamCode);
                const netRev = (tx.credit || 0) - (tx.debit || 0);
                const isPdc = (tx.source || "").toLowerCase() === "pdc";
                return (
                  <TableRow key={tx.id} className={`hover:bg-muted/30 ${isPdc ? "bg-blue-50/30" : ""}`}>
                    <TableCell className="font-mono">{showDate(tx.date)}</TableCell>
                    <TableCell className="font-mono text-primary">
                      {tx.reference}
                      {isPdc && <span className="ml-1 text-[9px] bg-blue-100 text-blue-700 rounded px-1 py-0.5">PDC</span>}
                    </TableCell>
                    <TableCell className="max-w-[220px] truncate" title={tx.description}>
                      {tx.description}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className={`text-[10px] font-mono font-bold ${stream?.textColor || "text-emerald-700"} ${stream?.bg || "bg-emerald-50"} ${stream?.border || "border-emerald-300"}`}>
                        {tx.account_code}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{stream?.label || tx.account_name || "Revenue"}</TableCell>
                    <TableCell className="text-xs max-w-[120px] truncate" title={tx.tenant_name}>
                      {tx.tenant_name && tx.tenant_name !== "Unassigned" ? tx.tenant_name : <span className="text-muted-foreground italic">—</span>}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {tx.unit_ref && tx.unit_ref !== "Unassigned" ? tx.unit_ref : <span className="text-muted-foreground italic">—</span>}
                    </TableCell>
                    <TableCell className="text-right font-mono font-semibold text-emerald-600">
                      {netRev.toLocaleString()}
                    </TableCell>
                  </TableRow>
                );
              })}
              {filteredRevenueTransactions.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground py-6 text-xs">
                    No entries match the current filters.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      </Card>

      {/* Top Tenant Contributions */}
      <Card className="p-4 shadow-sm">
        <h4 className="text-xs font-bold mb-3 flex items-center gap-1.5">
          <Users className="h-3.5 w-3.5 text-primary" />
          Top Tenant Revenue Contributions
        </h4>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
          {topTenants.map(({ tenant, amount }, idx) => {
            return (
              <div key={tenant} className="bg-muted/30 rounded-lg p-3 border text-center">
                <div className="text-xs font-bold truncate mb-1" title={tenant}>{tenant}</div>
                <div className="text-sm font-mono font-bold text-primary">QR {amount.toLocaleString()}</div>
                <div className="text-[10px] text-muted-foreground mt-0.5">#{idx + 1} Contributor</div>
              </div>
            );
          })}
        </div>
      </Card>
        </div>
      )}
    </div>
  );
}

function ProfitAndLossSubModule() {
  // The statement is computed by the backend from posted voucher lines.
  const [selectedPeriod, setSelectedPeriod] = useState<string>("all");
  const emptyPl = { rentalRevenue: 0, otherRevenue: 0, totalRevenue: 0, maintenanceExpense: 0, payrollExpense: 0, utilitiesExpense: 0, cleaningExpense: 0, rentToLandlordExpense: 0, otherExpense: 0, totalExpenses: 0, netProfit: 0, ledgers: [] as Array<{ code: string; name: string; section: string; amount: number }> };
  const [pl, setPl] = useState<typeof emptyPl>(emptyPl);
  const [periodMonths, setPeriodMonths] = useState<string[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const [plError, setPlError] = useState<string | null>(null);
  const loadPl = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res: any = await apiRequest(`/api/accounting/profit-loss${selectedPeriod === "all" ? "" : `?month=${selectedPeriod}`}`);
      setPl({ ...emptyPl, ...(res?.data || {}) });
      setPeriodMonths(Array.isArray(res?.months) ? res.months : []);
      setPlError(null);
    } catch (e: any) {
      setPlError(e?.message || "Could not load the profit and loss");
    } finally {
      setIsSyncing(false);
    }
  }, [selectedPeriod]);
  useEffect(() => {
    void loadPl();
    const onChange = () => { void loadPl(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadPl]);
  const refreshFinanceData = () => { void loadPl(); };
  const periodOptions = periodMonths;

  const incomeLedgers = (pl.ledgers || []).filter((l) => l.section === "Revenue");
  const expenseLedgers = (pl.ledgers || []).filter((l) => l.section === "Expenses");
  const fmtAmt = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const exportPnLToCSV = () => {
    const rows: Array<Array<string>> = [
      ["Profit and Loss Statement (Detailed, Ledger-wise)", selectedPeriod === "all" ? "All Periods (Consolidated)" : selectedPeriod],
      [],
      ["Ledger Code", "Ledger Name", "Section", "Amount (QAR)"],
      ...incomeLedgers.map((l) => [l.code, l.name, "Income", l.amount.toFixed(2)]),
      ["", "TOTAL INCOME (A)", "Income", pl.totalRevenue.toFixed(2)],
      [],
      ...expenseLedgers.map((l) => [l.code, l.name, "Expenses", l.amount.toFixed(2)]),
      ["", "TOTAL EXPENSES (B)", "Expenses", pl.totalExpenses.toFixed(2)],
      [],
      ["", pl.netProfit >= 0 ? "NET PROFIT (A - B)" : "NET LOSS (A - B)", "Net Result", pl.netProfit.toFixed(2)],
    ];
    const csv = "\uFEFF" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Profit_And_Loss_${selectedPeriod}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Profit & Loss Statement exported to Excel/CSV");
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center gap-3 flex-wrap">
        <div>
          <h3 className="text-sm font-semibold">Profit and Loss Statement (Detailed — Ledger-wise)</h3>
          {plError && <p className="text-xs text-red-600">{plError}</p>}
          <p className="text-xs text-muted-foreground">
            {selectedPeriod === "all" ? "Consolidated vertical financial performance across all periods" : `Performance report for month: ${selectedPeriod === "2026-10" ? "Oct-26 (October 2026)" : selectedPeriod}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Select value={selectedPeriod} onValueChange={setSelectedPeriod}>
            <SelectTrigger className="h-7 text-xs w-[180px]">
              <SelectValue placeholder="Select Period" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Periods (Consolidated)</SelectItem>
              {periodOptions.map((period) => (
                <SelectItem key={period} value={period}>
                  {period === "2026-10" ? "Oct-26 (October 2026)" : period}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            onClick={exportPnLToCSV}
            className="h-7 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
          >
            <Download className="h-3 w-3" /> Export Excel / CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={refreshFinanceData}
            disabled={isSyncing}
            className="h-7 text-xs gap-1.5"
            title="Refresh P&L Report from DB"
          >
            <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            {isSyncing ? "Syncing..." : "Refresh"}
          </Button>
        </div>
      </div>

      {/* Vertically Aligned P&L Statement */}
      <Card className="p-0 overflow-hidden text-xs shadow-sm bg-card border">
        <div className="bg-muted/50 px-5 py-3 border-b flex justify-between items-center">
          <span className="font-bold uppercase tracking-wider text-[11px] text-muted-foreground">Particulars / Ledger Head (Vertical Statement)</span>
          <span className="font-bold uppercase tracking-wider text-[11px] text-muted-foreground font-mono">Amount (QAR)</span>
        </div>

        <div className="p-5 space-y-6">
          {/* SECTION I: OPERATING REVENUE */}
          <div className="space-y-2">
            <div className="font-bold text-xs uppercase tracking-wider text-emerald-700 bg-emerald-500/10 px-3 py-1.5 rounded border border-emerald-500/20">
              I. Gross Rental &amp; Property Operating Revenue
            </div>
            <div className="divide-y border rounded-lg bg-background">
              {incomeLedgers.length === 0 ? (
                <div className="px-4 py-2.5 italic text-muted-foreground">No income postings in this period</div>
              ) : incomeLedgers.map((l) => (
                <div key={l.code} className="flex justify-between items-center px-4 py-2">
                  <span><span className="font-mono text-muted-foreground mr-3">{l.code}</span>{l.name}</span>
                  <span className="font-mono font-medium">{l.amount < 0 ? `(QAR ${fmtAmt(-l.amount)})` : `QAR ${fmtAmt(l.amount)}`}</span>
                </div>
              ))}
              <div className="flex justify-between items-center px-4 py-2.5 bg-emerald-50/60 dark:bg-emerald-950/20 font-bold text-sm">
                <span>Total Operating Revenue (A)</span>
                <span className="text-emerald-600 font-mono text-base">QAR {pl.totalRevenue?.toLocaleString() ?? '0'}</span>
              </div>
            </div>
          </div>

          {/* SECTION II: OPERATING EXPENSES (STACKED VERTICALLY BELOW REVENUE) */}
          <div className="space-y-2">
            <div className="font-bold text-xs uppercase tracking-wider text-rose-700 bg-rose-500/10 px-3 py-1.5 rounded border border-rose-500/20">
              II. Less: Operating, Maintenance &amp; Administrative Expenses
            </div>
            <div className="divide-y border rounded-lg bg-background">
              {expenseLedgers.length === 0 ? (
                <div className="px-4 py-2.5 italic text-muted-foreground">No expense postings in this period</div>
              ) : expenseLedgers.map((l) => (
                <div key={l.code} className="flex justify-between items-center px-4 py-2">
                  <span><span className="font-mono text-muted-foreground mr-3">{l.code}</span>{l.name}</span>
                  <span className="font-mono font-medium">{l.amount < 0 ? `(QAR ${fmtAmt(-l.amount)})` : `QAR ${fmtAmt(l.amount)}`}</span>
                </div>
              ))}
              <div className="flex justify-between items-center px-4 py-2.5 bg-rose-50/60 dark:bg-rose-950/20 font-bold text-sm text-rose-600">
                <span>Total Operating Expenses (B)</span>
                <span className="font-mono text-base">(QAR {pl.totalExpenses.toLocaleString()})</span>
              </div>
            </div>
          </div>

          {/* SECTION III: NET OPERATING PROFIT / LOSS */}
          <div className={`flex justify-between items-center font-bold text-base p-4 rounded-lg border-2 ${pl.netProfit >= 0 ? 'bg-emerald-500/10 border-emerald-500/30' : 'bg-rose-500/10 border-rose-500/30'}`}>
            <div>
              <span className="text-foreground block">III. Net Operating {pl.netProfit >= 0 ? 'Profit' : 'Loss'} (A − B)</span>
              <span className="text-[11px] font-normal text-muted-foreground">Transferred to Retained Earnings / Balance Sheet</span>
            </div>
            <span className={`font-mono text-xl ${pl.netProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {pl.netProfit < 0 ? "-" : ""}QAR {Math.abs(pl.netProfit).toLocaleString()}
            </span>
          </div>
        </div>
      </Card>
    </div>
  );
}

function BalanceSheetSubModule() {
  // The balance sheet is computed by the backend from posted voucher lines.
  const emptyBs = { bankCashAssets: 0, pdcInHandAssets: 0, arReceivablesAssets: 0, legalReceivablesAssets: 0, fixedAssets: 0, totalAssets: 0, apLiabilities: 0, securityDepositLiabilities: 0, pdcCustomerLiabilities: 0, bankOverdraft: 0, customerAdvances: 0, totalLiabilities: 0, ownerCapital: 0, retainedNetProfit: 0, totalEquity: 0, totalLiabilitiesAndEquity: 0, isBalanced: true };
  const [bs, setBs] = useState<typeof emptyBs>(emptyBs);
  const [isSyncing, setIsSyncing] = useState(false);
  const [bsError, setBsError] = useState<string | null>(null);
  const loadBs = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res: any = await apiRequest("/api/accounting/balance-sheet");
      setBs({ ...emptyBs, ...(res?.data || {}) });
      setBsError(null);
    } catch (e: any) {
      setBsError(e?.message || "Could not load the balance sheet");
    } finally {
      setIsSyncing(false);
    }
  }, []);
  useEffect(() => {
    void loadBs();
    const onChange = () => { void loadBs(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadBs]);
  const refreshFinanceData = () => { void loadBs(); };

  const exportBalanceSheetToCSV = () => {
    const rows = [
      [`Balance Sheet Statement — ${getDocumentBranding().companyName}`, `Generated: ${formatDateDDMMYYYY(new Date().toISOString().slice(0, 10))}`],
      [],
      ["Section", "Line Item / Ledger Group", "Amount (QAR)"],
      ["Assets", "Bank Operating & Escrow Balances", bs.bankCashAssets.toFixed(2)],
      ["Assets", "Post-Dated Cheques In Hand", bs.pdcInHandAssets.toFixed(2)],
      ["Assets", "Tenant Receivables (AR Ledger)", bs.arReceivablesAssets.toFixed(2)],
      ["Assets", "Legal Receivables (Defaulted)", bs.legalReceivablesAssets.toFixed(2)],
      ["Assets", "Property & Fixed Assets Portfolio", bs.fixedAssets.toFixed(2)],
      ["Assets Subtotal", "TOTAL ASSETS", (bs.totalAssets ?? 0).toFixed(2)],
      [],
      ["Liabilities", "Accounts Payable (Vendors)", bs.apLiabilities.toFixed(2)],
      ["Liabilities", "Bank Overdraft", (bs.bankOverdraft || 0).toFixed(2)],
      ["Liabilities", "Customer Advances (tenant overpayments)", (bs.customerAdvances || 0).toFixed(2)],
      ["Liabilities", "PDC Received — Customer Liability", bs.pdcCustomerLiabilities.toFixed(2)],
      ["Liabilities", "Tenant Security Deposits Held", bs.securityDepositLiabilities.toFixed(2)],
      ["Equity", "Owner Capital & Reserves", bs.ownerCapital.toFixed(2)],
      ["Equity", "Current Period Net Profit / Retained Earnings", bs.retainedNetProfit.toFixed(2)],
      ["Liabilities & Equity Subtotal", "TOTAL LIABILITIES & EQUITY", bs.totalLiabilitiesAndEquity.toFixed(2)],
    ];
    const csv = "\uFEFF" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Balance_Sheet_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Balance Sheet exported to Excel/CSV");
  };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center flex-wrap gap-2">
        <h3 className="text-sm font-semibold">Balance Sheet Statement — Live</h3>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={exportBalanceSheetToCSV}
            className="h-7 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
          >
            <Download className="h-3 w-3" /> Export Excel / CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={refreshFinanceData}
            disabled={isSyncing}
            className="h-7 text-xs gap-1.5"
            title="Refresh Balance Sheet from DB"
          >
            <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            {isSyncing ? "Syncing..." : "Refresh"}
          </Button>
          <Badge variant="outline" className={`font-mono ${bs.isBalanced ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-rose-50 text-rose-700 border-rose-300'}`}>
            {bs.isBalanced ? '✓ Balanced' : '⚠ Discrepancy'}
          </Badge>
        </div>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
        <Card className="p-5 space-y-3 shadow-sm bg-card">
          <h4 className="font-bold text-sm border-b pb-2 text-primary flex items-center gap-1.5">
            <Building className="h-4 w-4" /> Assets
          </h4>
          <div className="space-y-1.5">
            <div className="flex justify-between"><span>Bank Operating & Escrow Balances</span><span className="font-mono">QR {bs.bankCashAssets.toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Post-Dated Cheques In Hand</span><span className="font-mono">QR {bs.pdcInHandAssets.toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Tenant Receivables (AR Ledger)</span><span className="font-mono">QR {bs.arReceivablesAssets.toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Legal Receivables (Defaulted)</span><span className="font-mono">QR {bs.legalReceivablesAssets.toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Property & Fixed Assets Portfolio</span><span className="font-mono">QR {bs.fixedAssets.toLocaleString()}</span></div>
          </div>
          <div className="flex justify-between font-bold border-t pt-2 text-sm text-foreground">
            <span>Total Assets</span>
            <span className="font-mono text-primary">QR {bs.totalAssets?.toLocaleString() ?? '0'}</span>
          </div>
        </Card>

        <Card className="p-5 space-y-3 shadow-sm bg-card">
          <h4 className="font-bold text-sm border-b pb-2 text-amber-600 flex items-center gap-1.5">
            <Landmark className="h-4 w-4" /> Liabilities & Equity
          </h4>
          <div className="space-y-1.5">
            <div className="flex justify-between"><span>Accounts Payable (Vendors)</span><span className="font-mono">QR {bs.apLiabilities.toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Bank Overdraft</span><span className="font-mono">QR {(bs.bankOverdraft || 0).toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Customer Advances (tenant overpayments)</span><span className="font-mono">QR {(bs.customerAdvances || 0).toLocaleString()}</span></div>
            <div className="flex justify-between"><span>PDC Received — Customer Liability</span><span className="font-mono">QR {bs.pdcCustomerLiabilities.toLocaleString()}</span></div>
            <div className="flex justify-between"><span>Tenant Security Deposits Held</span><span className="font-mono">QR {bs.securityDepositLiabilities.toLocaleString()}</span></div>
            <div className="flex justify-between border-t pt-1.5"><span className="font-semibold">Owner Capital & Reserves</span><span className="font-mono">QR {bs.ownerCapital.toLocaleString()}</span></div>
            <div className="flex justify-between"><span className="text-emerald-700 font-semibold">Current Period Net Profit</span><span className={`font-mono ${bs.retainedNetProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>QR {bs.retainedNetProfit.toLocaleString()}</span></div>
          </div>
          <div className="flex justify-between font-bold border-t pt-2 text-sm text-foreground">
            <span>Total Liabilities & Equity</span>
            <span className="font-mono text-amber-600">QR {bs.totalLiabilitiesAndEquity.toLocaleString()}</span>
          </div>
        </Card>
      </div>
    </div>
  );
}

function GeneralLedgerReportSubModule() {
  useGlAccountOptions();
  const { allLedgerTransactions, leases, units, customers, isSyncing, refreshFinanceData, resetAndInitializeGLFromPDCs, correctVoucherDate, voucherDateCorrections } = useFinanceStore() as any;
  const [dateCorrectionModalOpen, setDateCorrectionModalOpen] = useState(false);
  const [selectedVoucherForCorrection, setSelectedVoucherForCorrection] = useState<{
    reference: string;
    currentDate: string;
    accountCode?: string;
    accountName?: string;
    property?: string;
    unit?: string;
    tenant?: string;
    amount?: number;
  } | null>(null);
  const [correctionNewDate, setCorrectionNewDate] = useState("");
  const [correctionNewBankCode, setCorrectionNewBankCode] = useState("unchanged");
  const [correctionReason, setCorrectionReason] = useState("");
  const [isSavingCorrection, setIsSavingCorrection] = useState(false);

  // Bank and cash accounts come from the live chart of accounts (useGlAccountOptions above), so each code shows its real name.
  const BANK_CORRECTION_OPTIONS: Array<{ code: string; name: string }> = (() => {
    const seen = new Set<string>();
    const out: Array<{ code: string; name: string }> = [];
    for (const a of [...BANK_GL_ACCOUNTS, ...COMMON_GL_ACCOUNTS.filter((x) => x.code.startsWith("12100"))]) {
      if (seen.has(a.code)) continue;
      seen.add(a.code);
      out.push({ code: a.code, name: a.name.replace(/^\S+\s-\s/, "") });
    }
    return out;
  })();

  async function handleSaveDateCorrection() {
    const targetDate = correctionNewDate || selectedVoucherForCorrection?.currentDate || new Date().toISOString().split("T")[0];
    if (!selectedVoucherForCorrection?.reference) {
      toast.error("Please enter a valid voucher / transaction reference.");
      return;
    }
    setIsSavingCorrection(true);
    try {
      const chosenBank = correctionNewBankCode && correctionNewBankCode !== "unchanged"
        ? BANK_CORRECTION_OPTIONS.find(b => b.code === correctionNewBankCode)
        : undefined;
      await correctVoucherDate({
        voucherNo: selectedVoucherForCorrection.reference,
        newDate: targetDate,
        newBankCode: chosenBank?.code,
        newBankName: chosenBank?.name,
        reason: correctionReason || (chosenBank ? `Bank account corrected to ${chosenBank.code} (${chosenBank.name})` : "Date correction by finance administrator"),
      });
      setDateCorrectionModalOpen(false);
      setSelectedVoucherForCorrection(null);
      setCorrectionNewBankCode("unchanged");
      setCorrectionNewDate("");
      setCorrectionReason("");
    } catch (err: any) {
      toast.error(err.message || "Failed to update transaction");
    } finally {
      setIsSavingCorrection(false);
    }
  }
  // The ledger comes from the backend (posted voucher lines in the database), not from browser state.
  const [dbLedger, setDbLedger] = useState<any[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const loadLedger = useCallback(async () => {
    setLedgerLoading(true);
    try {
      const res: any = await apiRequest("/api/accounting/general-ledger");
      setDbLedger(Array.isArray(res?.data) ? res.data : []);
      setLedgerError(null);
    } catch (e: any) {
      setLedgerError(e?.message || "Could not load the general ledger");
    } finally {
      setLedgerLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadLedger();
    const onChange = () => { void loadLedger(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadLedger]);
  const [search, setSearch] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedMonth, setSelectedMonth] = useState("all");
  const [selectedProperty, setSelectedProperty] = useState("all");
  const [selectedUnit, setSelectedUnit] = useState("all");
  const [selectedCustomer, setSelectedCustomer] = useState("all");
  const [selectedAccount, setSelectedAccount] = useState("all");
  const [selectedSource, setSelectedSource] = useState("all");
  const [sortField, setSortField] = useState<"date" | "account_code" | "debit" | "credit">("date");
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(100);
  const [showInitConfirm, setShowInitConfirm] = useState(false);
  const [initResult, setInitResult] = useState<{ created: number; cleared: number } | null>(null);

  // ── Compute ascending filter options ──────────────────────────────────────
  const txList: any[] = dbLedger;

  const propertyOptions = useMemo(() => {
    const set = new Set<string>();
    txList.forEach(tx => { if (tx.property_name) set.add(tx.property_name); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [txList]);

  const unitOptions = useMemo(() => {
    const set = new Set<string>();
    txList.forEach(tx => {
      if (selectedProperty !== "all" && tx.property_name !== selectedProperty) return;
      if (tx.unit_ref) set.add(tx.unit_ref);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
  }, [txList, selectedProperty]);

  const customerOptions = useMemo(() => {
    const set = new Set<string>();
    txList.forEach(tx => { if (tx.tenant_name) set.add(tx.tenant_name); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [txList]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    txList.forEach(tx => { if (tx.date && tx.date.length >= 7) set.add(tx.date.slice(0, 7)); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));  // Ascending chronological
  }, [txList]);

  const sourceOptions = useMemo(() => {
    const set = new Set<string>();
    txList.forEach(tx => { if (tx.source) set.add(tx.source); });
    return Array.from(set).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }, [txList]);

  const accountOptions = useMemo(() => {
    const accounts = new Map<string, Set<string>>();
    // Every postable ledger in the chart of accounts, then any posted name that differs from it.
    COMMON_GL_ACCOUNTS.forEach(a => accounts.set(a.code, new Set([a.name.replace(/^\S+\s-\s/, "")])));
    txList.forEach(tx => {
      if (!tx.account_code) return;
      const names = accounts.get(tx.account_code) || new Set<string>();
      names.add(tx.account_name || tx.account_code);
      accounts.set(tx.account_code, names);
    });
    return Array.from(accounts, ([code, names]) => ({ code, name: Array.from(names).join(" / ") }))
      .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    // The chart loads after the first render, into the same array: its length is what changes.
  }, [txList, COMMON_GL_ACCOUNTS.length]);
  const accountSearchCodes = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return new Set<string>();
    const matchingBanks = BANK_GL_ACCOUNTS.filter(account =>
      account.code.toLowerCase().includes(query) || account.name.toLowerCase().includes(query)
    );
    if (matchingBanks.length > 0) return new Set(matchingBanks.map(account => account.code));
    return new Set(accountOptions
      .filter(account => account.code.toLowerCase().includes(query) || account.name.toLowerCase().includes(query))
      .map(account => account.code));
  }, [accountOptions, search]);

  // ── Filtered + Sorted list ────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let list = txList.filter(tx => {
      // Property
      if (selectedProperty !== "all" && tx.property_name !== selectedProperty) return false;
      // Unit
      if (selectedUnit !== "all" && tx.unit_ref !== selectedUnit) return false;
      // Customer
      if (selectedCustomer !== "all" && tx.tenant_name !== selectedCustomer) return false;
      // Account — selecting a GL account isolates its postings for a proper ledger view.
      if (selectedAccount !== "all" && tx.account_code !== selectedAccount) return false;
      // Source
      if (selectedSource !== "all" && tx.source !== selectedSource) return false;
      // Month
      if (selectedMonth !== "all" && !(tx.date || "").startsWith(selectedMonth)) return false;
      // Date range
      if (startDate && (tx.date || "") < startDate) return false;
      if (endDate && (tx.date || "") > endDate) return false;
      // Text search
      if (search.trim()) {
        const q = search.toLowerCase();
        if (accountSearchCodes.size > 0) {
          if (!accountSearchCodes.has(tx.account_code)) return false;
        } else if (!(
          (tx.account_name || "").toLowerCase().includes(q) ||
          (tx.account_code || "").includes(q) ||
          (tx.reference || "").toLowerCase().includes(q) ||
          (tx.source || "").toLowerCase().includes(q) ||
          (tx.description || "").toLowerCase().includes(q) ||
          (tx.property_name || "").toLowerCase().includes(q) ||
          (tx.unit_ref || "").toLowerCase().includes(q) ||
          (tx.tenant_name || "").toLowerCase().includes(q)
        )) return false;
      }
      return true;
    });

    // Sort
    list = [...list].sort((a, b) => {
      let comp = 0;
      if (sortField === "date") {
        comp = (a.date || "").localeCompare(b.date || "");
      } else if (sortField === "account_code") {
        comp = (a.account_code || "").localeCompare(b.account_code || "");
      } else if (sortField === "debit") {
        comp = (a.debit || 0) - (b.debit || 0);
      } else if (sortField === "credit") {
        comp = (a.credit || 0) - (b.credit || 0);
      }
      return sortAsc ? comp : -comp;
    });

    return list;
  }, [txList, selectedProperty, selectedUnit, selectedCustomer, selectedAccount, selectedSource, selectedMonth, startDate, endDate, search, accountSearchCodes, sortField, sortAsc]);

  const effectivePageSize = pageSize === 0 ? Math.max(1, filtered.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const paginated = useMemo(() => {
    if (pageSize === 0) return filtered;
    return filtered.slice((page - 1) * effectivePageSize, page * effectivePageSize);
  }, [filtered, page, pageSize, effectivePageSize]);

  const totalDebit = useMemo(() => filtered.reduce((s, tx) => s + (tx.debit || 0), 0), [filtered]);
  const totalCredit = useMemo(() => filtered.reduce((s, tx) => s + (tx.credit || 0), 0), [filtered]);

  function resetFilters() {
    setSearch(""); setStartDate(""); setEndDate("");
    setSelectedMonth("all"); setSelectedProperty("all");
    setSelectedUnit("all"); setSelectedCustomer("all"); setSelectedAccount("all");
    setSelectedSource("all"); setSortField("date"); setSortAsc(false); setPage(1);
  }

  function toggleSort(field: "date" | "account_code" | "debit" | "credit") {
    if (sortField === field) setSortAsc(!sortAsc);
    else { setSortField(field); setSortAsc(true); }
    setPage(1);
  }

  const sortIcon = (field: string) => sortField === field ? (sortAsc ? " ↑" : " ↓") : "";

  return (
    <div className="space-y-4">
      {/* ── Confirmation Dialog for GL Reset + Init ─────────────────────── */}
      <Dialog open={showInitConfirm} onOpenChange={setShowInitConfirm}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <span className="text-lg">⚠️</span> Initialize GL from PDCs
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground space-y-2 pt-2">
              <p>This is a <strong>one-time setup operation</strong>. It will:</p>
              <ul className="list-disc pl-4 space-y-1 text-xs">
                <li>Clear all stale or mismatched voucher entries from the GL</li>
                <li>Re-fetch all PDCs fresh from the database (resolving names via customers &amp; leases tables)</li>
                <li>Post <strong>Entry 1 (In Hand)</strong> for all 1,809 PDCs — Dr Rent PDC In Hand / Cr Customer PDC Liability</li>
                <li>Ensure 100% exact reconciliation across Leasing Vouchers, Trial Balance, and General Ledger (QAR 9,702,908)</li>
                <li>No Contra Vouchers — clean double-entry Receipt Vouchers</li>
              </ul>
              <p className="pt-1 text-xs rounded bg-emerald-50 border border-emerald-200 px-2 py-1.5 text-emerald-800">
                <strong>ℹ️ Reconciliation:</strong> All 1,809 cheques will be initialized as In Hand, ensuring Trial Balance, General Ledger, and Leasing Vouchers match identically at QAR 9,702,908.
              </p>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setShowInitConfirm(false)}>Cancel</Button>
            <Button
              size="sm"
              className="bg-amber-600 hover:bg-amber-700 text-white"
              disabled={isSyncing}
              onClick={async () => {
                setShowInitConfirm(false);
                const result = await (resetAndInitializeGLFromPDCs as () => Promise<{ created: number; cleared: number }>)();
                setInitResult(result);
              }}
            >
              {isSyncing ? "Processing..." : "Yes, Initialize GL"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Result Banner ──────────────────────────────────────────────────── */}
      {initResult && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 space-y-1">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs text-emerald-700 font-medium">
              ✅ GL Initialized: <strong>{initResult.created}</strong> voucher entries for <strong>{initResult.cleared + Math.round((initResult.created - initResult.cleared * 3) / 1)}</strong> PDCs
              {" — "}<strong>{initResult.cleared}</strong> Deposited &amp; Cleared,
              {" "}<strong>{initResult.created - initResult.cleared * 3}</strong> In Hand.
            </p>
            <button className="text-xs text-emerald-600 underline shrink-0" onClick={() => setInitResult(null)}>Dismiss</button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            ℹ️ The GL DR/CR total will exceed the PDC face-value sum because past-due cheques
            each have 3 ledger entries (RCV + DEP + CLR) — their amount appears in the DR column 3×.
            This is correct double-entry accounting.
          </p>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">General Ledger Transaction Audit — Live</h3>
          <p className="text-xs text-muted-foreground">Complete double-entry log with multi-dimensional filters: Property, Unit, Date, Month &amp; Customer.</p>
          {ledgerError && <p className="text-xs text-red-600 mt-1">{ledgerError}</p>}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {/* One-time Init button */}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowInitConfirm(true)}
            disabled={isSyncing}
            className="h-7 text-xs gap-1.5 border-amber-400 text-amber-700 hover:bg-amber-50"
            title="One-time: Reset GL and initialize all PDC entries from database"
          >
            <span className="text-base leading-none">⚡</span> Init GL from PDCs
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              const rows = [
                ["Date", "Account Code", "Account Name", "Account Type", "Property", "Unit", "Customer / Tenant", "Reference", "Source", "Debit (QAR)", "Credit (QAR)", "Description"],
                ...filtered.map(tx => [
                  formatDateDDMMYYYY(tx.date),
                  tx.account_code,
                  tx.account_name,
                  tx.account_type || "",
                  tx.property_name || "",
                  tx.unit_ref || "",
                  tx.tenant_name || "",
                  tx.reference || "",
                  tx.source || "",
                  (tx.debit || 0).toFixed(2),
                  (tx.credit || 0).toFixed(2),
                  tx.description || "",
                ]),
              ];
              const csv = "\uFEFF" + rows.map(r => r.map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
              const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = `General_Ledger_${new Date().toISOString().slice(0, 10)}.csv`;
              a.click();
              URL.revokeObjectURL(url);
              toast.success(`Exported ${filtered.length} General Ledger postings to Excel/CSV`);
            }}
            className="h-7 text-xs gap-1.5 border-emerald-500/40 text-emerald-700 hover:bg-emerald-50"
            title="Export filtered General Ledger transactions to Excel / CSV"
          >
            <Download className="h-3 w-3" /> Export GL (Excel / CSV)
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { void refreshFinanceData?.(); void loadLedger(); }}
            disabled={isSyncing || ledgerLoading}
            className="h-7 text-xs gap-1.5"
            title="Refresh General Ledger from DB"
          >
            <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            {isSyncing ? "Syncing..." : "Refresh"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setSelectedVoucherForCorrection({
                reference: "",
                currentDate: new Date().toISOString().split("T")[0],
                amount: 0,
              });
              setCorrectionNewDate("");
              setCorrectionNewBankCode("unchanged");
              setCorrectionReason("");
              setDateCorrectionModalOpen(true);
            }}
            className="h-7 text-xs gap-1.5 border-primary/30 text-primary hover:bg-primary/5 font-medium"
            title="Correct the posted date or receiving bank account of any direct transfer, receipt, or PDC"
          >
            <Calendar className="h-3 w-3" /> Correct Date / Bank Account
          </Button>
          <Badge variant="outline" className="font-mono bg-blue-50 text-blue-700 border-blue-200 text-xs">
            DR: {totalDebit.toLocaleString()} QAR
          </Badge>
          <Badge variant="outline" className="font-mono bg-emerald-50 text-emerald-700 border-emerald-200 text-xs">
            CR: {totalCredit.toLocaleString()} QAR
          </Badge>
          <Badge variant="outline" className="text-xs">{filtered.length} Postings</Badge>
        </div>
      </div>

      {/* ── Multi-Dimensional Filter Bar ──────────────────────────────────── */}
      <div className="rounded-xl border bg-muted/25 p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-primary" />
            <span className="text-xs font-bold uppercase tracking-wider">Multi-Dimensional Filters</span>
          </div>
          <Button size="sm" variant="ghost" className="h-6 text-xs text-muted-foreground px-2" onClick={resetFilters}>
            Reset All
          </Button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
          {/* 1. Property Filter — Searchable */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
              <Building2 className="h-3 w-3" /> Property
            </Label>
            <SearchableSelect
              value={selectedProperty}
              onValueChange={v => { setSelectedProperty(v); setSelectedUnit("all"); setPage(1); }}
              placeholder={`All Properties (${propertyOptions.length})`}
              emptyText="No properties found"
              options={[
                { label: `All Properties (${propertyOptions.length})`, value: "all" },
                ...propertyOptions.map(p => ({ label: p, value: p }))
              ]}
            />
          </div>

          {/* 2. Unit Filter — Searchable */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
              <HomeIcon className="h-3 w-3" /> Unit
            </Label>
            <SearchableSelect
              value={selectedUnit}
              onValueChange={v => { setSelectedUnit(v); setPage(1); }}
              placeholder={`All Units (${unitOptions.length})`}
              emptyText="No units found"
              options={[
                { label: `All Units (${unitOptions.length})`, value: "all" },
                ...unitOptions.map(u => ({ label: u, value: u }))
              ]}
            />
          </div>

          {/* 3. Customer / Tenant Name Filter — Searchable */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
              <UserIcon className="h-3 w-3" /> Customer Name
            </Label>
            <SearchableSelect
              value={selectedCustomer}
              onValueChange={v => { setSelectedCustomer(v); setPage(1); }}
              placeholder={`All Customers (${customerOptions.length})`}
              emptyText="No customers found"
              options={[
                { label: `All Customers (${customerOptions.length})`, value: "all" },
                ...customerOptions.map(c => ({ label: c, value: c }))
              ]}
            />
          </div>

          {/* Account Filter — exact account postings for ledger/SOA views */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
              <Landmark className="h-3 w-3" /> GL Account / Bank
            </Label>
            <SearchableSelect
              value={selectedAccount}
              onValueChange={v => { setSelectedAccount(v); setPage(1); }}
              placeholder={`All Accounts (${accountOptions.length})`}
              emptyText="No accounts found"
              options={[
                { label: `All Accounts (${accountOptions.length})`, value: "all" },
                ...accountOptions.map(account => ({ label: `${account.code} - ${account.name}`, value: account.code }))
              ]}
            />
          </div>

          {/* 4. Month Filter (Ascending Chronological) */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
              <Calendar className="h-3 w-3" /> Month
            </Label>
            <Select value={selectedMonth} onValueChange={v => { setSelectedMonth(v); setPage(1); }}>
              <SelectTrigger className="h-8 text-xs bg-background font-mono">
                <SelectValue placeholder="All Months" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Months</SelectItem>
                {monthOptions.map(m => {
                  const [y, mm] = m.split("-");
                  const label = new Date(Number(y), Number(mm) - 1, 1).toLocaleString("default", { month: "short", year: "numeric" });
                  return <SelectItem key={m} value={m} className="font-mono text-xs">{label} ({m})</SelectItem>;
                })}
              </SelectContent>
            </Select>
          </div>

          {/* 5. Source / Transaction Type Filter */}
          <div className="space-y-1">
            <Label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1">
              <FileText className="h-3 w-3" /> Source / Type
            </Label>
            <Select value={selectedSource} onValueChange={v => { setSelectedSource(v); setPage(1); }}>
              <SelectTrigger className="h-8 text-xs bg-background">
                <SelectValue placeholder="All Sources" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Sources</SelectItem>
                {sourceOptions.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Sub-row: Search + Date Range with Current Date (Today) shortcuts + Sort toggle */}
        <div className="grid grid-cols-2 sm:grid-cols-12 gap-2.5 pt-1 items-center max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
          <div className="sm:col-span-4 relative">
            <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              className="pl-8 h-8 text-xs bg-background"
              placeholder="Search account, code, reference, description, tenant..."
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
            />
          </div>
          <div className="sm:col-span-3 flex items-center gap-1.5">
            <Label className="text-[11px] text-muted-foreground whitespace-nowrap">From:</Label>
            <div className="relative flex-1">
              <Input
                type="date"
                className="h-8 text-xs bg-background pr-7"
                value={startDate}
                onChange={e => { setStartDate(e.target.value); setPage(1); }}
              />
              <button
                type="button"
                onClick={() => {
                  const todayStr = new Date().toISOString().split("T")[0];
                  setStartDate(todayStr);
                  setPage(1);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-primary hover:text-primary/80 font-bold px-1 py-0.5 rounded bg-muted/60"
                title="Set From Date to Current Date (Today)"
              >
                Now
              </button>
            </div>
          </div>
          <div className="sm:col-span-3 flex items-center gap-1.5">
            <Label className="text-[11px] text-muted-foreground whitespace-nowrap">To:</Label>
            <div className="relative flex-1">
              <Input
                type="date"
                className="h-8 text-xs bg-background pr-7"
                value={endDate}
                onChange={e => { setEndDate(e.target.value); setPage(1); }}
              />
              <button
                type="button"
                onClick={() => {
                  const todayStr = new Date().toISOString().split("T")[0];
                  setEndDate(todayStr);
                  setPage(1);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-primary hover:text-primary/80 font-bold px-1 py-0.5 rounded bg-muted/60"
                title="Set To Date to Current Date (Today)"
              >
                Now
              </button>
            </div>
          </div>
          <div className="sm:col-span-2 flex items-center gap-1.5 justify-end">
            <Button size="sm" variant="outline" className="h-8 text-xs w-full gap-1" onClick={() => { setSortAsc(!sortAsc); setPage(1); }}>
              <ArrowUpDown className="h-3 w-3" />{sortAsc ? "Asc ↑" : "Desc ↓"}
            </Button>
          </div>
        </div>

        {/* Quick Date Presets Row */}
        <div className="flex items-center justify-between flex-wrap gap-2 pt-0.5 border-t border-border/40 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-muted-foreground font-semibold flex items-center gap-1">
              <Calendar className="h-3 w-3 text-primary" /> Date Presets:
            </span>
            <button
              type="button"
              onClick={() => {
                const todayStr = new Date().toISOString().split("T")[0];
                setStartDate(todayStr);
                setEndDate(todayStr);
                setPage(1);
              }}
              className="px-2 py-0.5 rounded-md border text-xs font-semibold bg-primary/10 text-primary hover:bg-primary/20 border-primary/30 transition-colors shadow-xs"
            >
              📅 Select Current Date (Today)
            </button>
            <button
              type="button"
              onClick={() => {
                const now = new Date();
                const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().split("T")[0];
                const lastDay = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().split("T")[0];
                setStartDate(firstDay);
                setEndDate(lastDay);
                setPage(1);
              }}
              className="px-2 py-0.5 rounded-md border text-xs font-medium bg-background hover:bg-muted text-foreground transition-colors"
            >
              This Month
            </button>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate("");
                  setEndDate("");
                  setPage(1);
                }}
                className="px-2 py-0.5 rounded-md text-xs text-muted-foreground hover:text-destructive underline"
              >
                Clear Date Range
              </button>
            )}
          </div>
          {startDate && endDate && (
            <span className="font-mono text-[10px] text-muted-foreground bg-background px-2 py-0.5 rounded border">
              Active Range: {startDate} → {endDate}
            </span>
          )}
        </div>
      </div>

      {/* Summary Banner with Page Size & Density Selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs px-1">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-muted-foreground">
            Showing <strong className="text-foreground">{pageSize === 0 ? filtered.length : Math.min(effectivePageSize, filtered.length - (page - 1) * effectivePageSize)}</strong> of <strong className="text-foreground">{filtered.length}</strong> postings
            {selectedProperty !== "all" ? ` • Property: ${selectedProperty}` : ""}
            {selectedUnit !== "all" ? ` • Unit: ${selectedUnit}` : ""}
            {selectedCustomer !== "all" ? ` • Customer: ${selectedCustomer}` : ""}
            {selectedMonth !== "all" ? ` • Month: ${selectedMonth}` : ""}
          </span>
          <div className="flex items-center gap-1 ml-2 border-l pl-2">
            <span className="text-[11px] text-muted-foreground">Rows:</span>
            {[25, 50, 100, 200, 0].map(size => (
              <button
                key={size}
                type="button"
                onClick={() => { setPageSize(size); setPage(1); }}
                className={`px-1.5 py-0.5 rounded text-[11px] font-medium transition-colors ${
                  pageSize === size
                    ? "bg-primary text-primary-foreground font-bold"
                    : "bg-muted hover:bg-muted/80 text-muted-foreground"
                }`}
              >
                {size === 0 ? "All" : size}
              </button>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-3">
          {(() => {
            const isAccountFiltered = selectedAccount !== "all" || accountSearchCodes.size === 1;
            const netDiff = totalDebit - totalCredit;
            if (isAccountFiltered) {
              return (
                <span className="font-mono text-xs">
                  Account Net: <span className={`font-bold ${netDiff >= 0 ? "text-blue-600" : "text-emerald-600"}`}>
                    QR {Math.abs(netDiff).toLocaleString()} {netDiff >= 0 ? "DR" : "CR"}
                  </span>
                </span>
              );
            }
            return (
              <span className="font-mono text-xs">
                Balance: <span className={`font-bold ${Math.abs(netDiff) < 1 ? "text-emerald-600" : "text-red-600"}`}>
                  {Math.abs(netDiff) < 1 ? "✓ Balanced" : `Out by QR ${Math.abs(netDiff).toLocaleString()}`}
                </span>
              </span>
            );
          })()}
        </div>
      </div>

      {/* Table with responsive horizontal scroll and compact density */}
      <div className="border rounded-lg overflow-x-auto max-w-full bg-card shadow-sm scrollbar-thin">
        <Table className="w-full text-[11px] border-collapse">
          <TableHeader>
            <TableRow className="bg-muted/60 text-[11px] font-semibold">
              <TableHead className="py-2 px-2.5 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort("date")}>
                Date{sortIcon("date")}
              </TableHead>
              <TableHead className="py-2 px-2 font-bold cursor-pointer whitespace-nowrap" onClick={() => toggleSort("account_code")}>
                A/C Code{sortIcon("account_code")}
              </TableHead>
              <TableHead className="py-2 px-2.5 font-bold min-w-[180px]">Account Name</TableHead>
              <TableHead className="py-2 px-2 font-bold min-w-[140px]">Property</TableHead>
              <TableHead className="py-2 px-2 font-bold min-w-[100px]">Unit</TableHead>
              <TableHead className="py-2 px-2 font-bold min-w-[140px]">Customer / Tenant</TableHead>
              <TableHead className="py-2 px-2 font-bold min-w-[110px]">Reference</TableHead>
              <TableHead className="py-2 px-2 font-bold whitespace-nowrap">Source</TableHead>
              <TableHead className="py-2 px-2.5 text-right font-bold cursor-pointer whitespace-nowrap min-w-[90px]" onClick={() => toggleSort("debit")}>
                Debit (QAR){sortIcon("debit")}
              </TableHead>
              <TableHead className="py-2 px-2.5 text-right font-bold cursor-pointer whitespace-nowrap min-w-[90px]" onClick={() => toggleSort("credit")}>
                Credit (QAR){sortIcon("credit")}
              </TableHead>
              <TableHead className="py-2 px-2 text-center font-bold whitespace-nowrap min-w-[50px]">Action
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-[11px]">
            {paginated.length === 0 ? (
              <TableRow>
                <TableCell colSpan={11} className="text-center py-10 text-muted-foreground">
                  No GL postings match the selected Property, Unit, Date, Month, or Customer filter criteria.
                </TableCell>
              </TableRow>
            ) : (
              paginated.map(tx => (
                <TableRow key={tx.id} className="hover:bg-muted/40 transition-colors border-b border-border/40">
                  <TableCell className="py-1.5 px-2.5 font-mono whitespace-nowrap font-medium">{formatDateDDMMYYYY(tx.date)}</TableCell>
                  <TableCell className="py-1.5 px-2 font-mono font-bold text-primary whitespace-nowrap">{tx.account_code}</TableCell>
                  <TableCell className="py-1.5 px-2.5 font-medium">{tx.account_name}</TableCell>
                  <TableCell className="py-1.5 px-2 text-muted-foreground">{tx.property_name || "—"}</TableCell>
                  <TableCell className="py-1.5 px-2 font-mono">{tx.unit_ref || "—"}</TableCell>
                  <TableCell className="py-1.5 px-2">{tx.tenant_name || "—"}</TableCell>
                  <TableCell className="py-1.5 px-2 font-mono">{tx.reference}</TableCell>
                  <TableCell className="py-1.5 px-2 whitespace-nowrap">
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                      {tx.source}
                    </Badge>
                  </TableCell>
                  <TableCell className="py-1.5 px-2.5 text-right font-mono font-semibold text-blue-600 whitespace-nowrap">
                    {tx.debit > 0 ? tx.debit.toLocaleString() : "—"}
                  </TableCell>
                  <TableCell className="py-1.5 px-2.5 text-right font-mono font-semibold text-emerald-600 whitespace-nowrap">
                    {tx.credit > 0 ? tx.credit.toLocaleString() : "—"}
                  </TableCell>
                  <TableCell className="py-1 px-1.5 text-center whitespace-nowrap">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 hover:bg-muted text-muted-foreground hover:text-foreground inline-flex items-center justify-center rounded"
                      title={`Correct date or bank account for voucher ${tx.reference}`}
                      onClick={() => {
                        setSelectedVoucherForCorrection({
                          reference: tx.reference,
                          currentDate: tx.date,
                          accountCode: tx.account_code,
                          accountName: tx.account_name,
                          property: tx.property_name,
                          unit: tx.unit_ref,
                          tenant: tx.tenant_name,
                          amount: tx.debit > 0 ? tx.debit : tx.credit,
                        });
                        setCorrectionNewDate(tx.date);
                        setCorrectionNewBankCode(
                          BANK_CORRECTION_OPTIONS.some(b => b.code === tx.account_code)
                            ? tx.account_code
                            : "unchanged"
                        );
                        setCorrectionReason("");
                        setDateCorrectionModalOpen(true);
                      }}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Pagination Controls */}
      {pageSize !== 0 && filtered.length > effectivePageSize && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-muted-foreground pt-1 pb-4">
          <span>Showing {((page - 1) * effectivePageSize) + 1}–{Math.min(page * effectivePageSize, filtered.length)} of {filtered.length} postings (Page {page} of {totalPages})</span>
          <div className="flex items-center gap-1">
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={page === 1} onClick={() => setPage(p => Math.max(1, p - 1))}>← Prev</Button>
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter(p => p === 1 || p === totalPages || Math.abs(p - page) <= 2)
              .map((p, idx, arr) => (
                <span key={p} className="flex items-center">
                  {idx > 0 && arr[idx - 1] !== p - 1 && <span className="px-1 text-muted-foreground">…</span>}
                  <Button
                    size="sm"
                    variant={p === page ? "default" : "outline"}
                    className="h-7 w-7 p-0 text-xs"
                    onClick={() => setPage(p)}
                  >
                    {p}
                  </Button>
                </span>
              ))}
            <Button size="sm" variant="outline" className="h-7 text-xs" disabled={page === totalPages} onClick={() => setPage(p => Math.min(totalPages, p + 1))}>Next →</Button>
          </div>
        </div>
      )}
      {/* ── Transaction / Voucher Date & Bank Account Correction Dialog ───────── */}
      <Dialog open={dateCorrectionModalOpen} onOpenChange={setDateCorrectionModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Calendar className="h-4 w-4 text-primary" />
              Correct Transaction Date / Bank Account
            </DialogTitle>
            <DialogDescription className="text-xs">
              Change the posted accounting date and/or receiving Bank / Cash account of any Direct Transfer, Receipt Voucher, or PDC deposit.
              This immediately updates the General Ledger, Trial Balance, Cash Book, and Financial Statements with an audit entry.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3.5 py-2">
            <div className="space-y-1">
              <Label className="text-xs font-semibold">Voucher / Direct Transfer / PDC Reference</Label>
              <Input
                placeholder="e.g. VCH-TRF-..., RV-..., or VCH-DEP-..."
                value={selectedVoucherForCorrection?.reference || ""}
                onChange={e => {
                  const ref = e.target.value.trim();
                  const match = (allLedgerTransactions || []).find((tx: any) =>
                    tx.reference?.toLowerCase() === ref.toLowerCase() ||
                    tx.id?.toLowerCase() === ref.toLowerCase()
                  );
                  setSelectedVoucherForCorrection({
                    reference: ref,
                    currentDate: match?.date || selectedVoucherForCorrection?.currentDate || "",
                    accountCode: match?.account_code,
                    accountName: match?.account_name,
                    tenant: match?.tenant_name,
                    unit: match?.unit_ref,
                    amount: match ? (match.debit > 0 ? match.debit : match.credit) : (selectedVoucherForCorrection?.amount || 0)
                  });
                  if (match?.date) setCorrectionNewDate(match.date);
                  if (match?.account_code && BANK_CORRECTION_OPTIONS.some(b => b.code === match.account_code)) {
                    setCorrectionNewBankCode(match.account_code);
                  }
                }}
                className="font-mono text-xs"
              />
            </div>

            {selectedVoucherForCorrection && (
              <div className="rounded-lg border bg-muted/30 p-2.5 text-xs grid grid-cols-2 gap-2">
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">Current Date</span>
                  <span className="font-mono font-semibold">{selectedVoucherForCorrection.currentDate || "Unknown"}</span>
                </div>
                <div>
                  <span className="text-muted-foreground block text-[10px] uppercase font-bold">Amount</span>
                  <span className="font-mono font-semibold">QAR {(selectedVoucherForCorrection.amount || 0).toLocaleString()}</span>
                </div>
                {selectedVoucherForCorrection.accountName && (
                  <div className="col-span-2">
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">Current Ledger Account</span>
                    <span className="font-mono font-medium">
                      {selectedVoucherForCorrection.accountCode ? `${selectedVoucherForCorrection.accountCode} — ` : ""}
                      {selectedVoucherForCorrection.accountName}
                    </span>
                  </div>
                )}
                {selectedVoucherForCorrection.tenant && (
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">Customer</span>
                    <span className="truncate block font-medium">{selectedVoucherForCorrection.tenant}</span>
                  </div>
                )}
                {selectedVoucherForCorrection.unit && (
                  <div>
                    <span className="text-muted-foreground block text-[10px] uppercase font-bold">Unit</span>
                    <span className="font-mono font-medium">{selectedVoucherForCorrection.unit}</span>
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-semibold">New Transaction Date (YYYY-MM-DD)</Label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setCorrectionNewDate(new Date().toISOString().split("T")[0])}
                    className="text-[10px] text-muted-foreground hover:underline px-1.5 py-0.5 rounded bg-muted"
                  >
                    Today
                  </button>
                </div>
              </div>
              <Input
                type="date"
                value={correctionNewDate}
                onChange={e => setCorrectionNewDate(e.target.value)}
                className="text-xs"
              />
            </div>

            <div className="space-y-1.5 rounded-lg border border-primary/20 bg-primary/5 p-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold text-foreground flex items-center gap-1.5">
                  <Landmark className="h-3.5 w-3.5 text-primary" />
                  Receiving Bank / Cash Account
                </Label>
                {correctionNewBankCode !== "unchanged" && (
                  <Badge variant="outline" className="text-[10px] bg-primary/10 text-primary border-primary/30">
                    Target: {correctionNewBankCode}
                  </Badge>
                )}
              </div>
              <Select value={correctionNewBankCode} onValueChange={setCorrectionNewBankCode}>
                <SelectTrigger className="h-8 text-xs bg-background">
                  <SelectValue placeholder="Keep existing bank / cash account" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="unchanged">(Keep Existing Bank / Cash Account)</SelectItem>
                  {BANK_CORRECTION_OPTIONS.map(bank => (
                    <SelectItem key={bank.code} value={bank.code}>
                      {bank.code} — {bank.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-[10px] text-muted-foreground">
                Lists the bank and cash accounts in the chart of accounts. Leave as "Keep Existing" to change only the date.
              </p>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Reason for Correction (Required for Audit Trail)</Label>
              <Textarea
                rows={2}
                placeholder="e.g. Cheque was deposited at the bank on the cheque date."
                value={correctionReason}
                onChange={e => setCorrectionReason(e.target.value)}
                className="text-xs"
              />
            </div>

            {/* Recent Date Corrections History */}
            {voucherDateCorrections && Object.keys(voucherDateCorrections).length > 0 && (
              <div className="pt-2 border-t space-y-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground block">
                  Logged Corrections ({Object.keys(voucherDateCorrections).length})
                </span>
                <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] pr-1">
                  {Object.entries(voucherDateCorrections).map(([vNo, corr]) => (
                    <div key={vNo} className="flex items-center justify-between p-1.5 rounded bg-muted/40 border text-[11px]">
                      <div className="truncate max-w-[260px]">
                        <span className="font-mono font-bold block truncate">{vNo}</span>
                        <span className="text-muted-foreground text-[10px] truncate block">{(corr as any)?.reason}</span>
                      </div>
                      <div className="text-right shrink-0 flex flex-col items-end gap-0.5">
                        <Badge variant="outline" className="font-mono text-[10px] bg-emerald-50 text-emerald-700">
                          {(corr as any)?.newDate}
                        </Badge>
                        {(corr as any)?.newBankCode && (
                          <span className="text-[9px] font-mono text-blue-700">
                            {(corr as any)?.newBankCode} ({(corr as any)?.newBankName})
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setDateCorrectionModalOpen(false);
                setSelectedVoucherForCorrection(null);
              }}
              disabled={isSavingCorrection}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={isSavingCorrection || !selectedVoucherForCorrection?.reference}
              onClick={() => void runSave(handleSaveDateCorrection)}
              className="gap-1.5"
            >
              {isSavingCorrection ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle className="h-3.5 w-3.5" />}
              Apply Correction (Date &amp; Bank Account)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CashFlowSubModule() {
  // Computed by the backend from posted voucher lines.
  const emptyCf = { operatingInflow: 0, operatingOutflow: 0, netOperatingCash: 0, investingCash: 0, financingCash: 0, netCashChange: 0, endingCashBalance: 0 };
  const [cf, setCf] = useState<typeof emptyCf>(emptyCf);
  const [isSyncing, setIsSyncing] = useState(false);
  const loadCf = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res: any = await apiRequest("/api/accounting/cash-flow");
      setCf({ ...emptyCf, ...(res?.data || {}) });
    } catch (e: any) {
      toast.error(e?.message || "Could not load the cash flow");
    } finally {
      setIsSyncing(false);
    }
  }, []);
  useEffect(() => {
    void loadCf();
    const onChange = () => { void loadCf(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadCf]);
  const refreshFinanceData = () => { void loadCf(); };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <h3 className="text-sm font-semibold">Cash Flow Statement — Live</h3>
        <Button
          size="sm"
          variant="outline"
          onClick={refreshFinanceData}
          disabled={isSyncing}
          className="h-7 text-xs gap-1.5"
          title="Refresh Cash Flow Statement from DB"
        >
          <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin text-primary" : ""}`} />
          {isSyncing ? "Syncing..." : "Refresh"}
        </Button>
      </div>
      <Card className="p-5 space-y-3 text-xs shadow-sm bg-card">
        <div className="space-y-2 border-b pb-3">
          <div className="flex justify-between font-semibold">
            <span>Operating Cash Inflows (Receipts)</span>
            <span className="text-emerald-600 font-mono">+QR {cf.operatingInflow.toLocaleString()}</span>
          </div>
          <div className="flex justify-between font-semibold">
            <span>Operating Cash Outflows (Payments)</span>
            <span className="text-rose-600 font-mono">-QR {cf.operatingOutflow.toLocaleString()}</span>
          </div>
          <div className="flex justify-between font-bold border-t pt-1.5">
            <span>Net Cash from Operating Activities</span>
            <span className={`font-mono ${cf.netOperatingCash >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>QR {cf.netOperatingCash.toLocaleString()}</span>
          </div>
        </div>

        <div className="flex justify-between font-semibold border-b pb-2">
          <span>Net Cash from Investing Activities (Asset Upgrades)</span>
          <span className="text-rose-600 font-mono">QR {cf.investingCash.toLocaleString()}</span>
        </div>

        <div className="flex justify-between font-semibold border-b pb-2">
          <span>Net Cash from Financing Activities (Capital & Dividends)</span>
          <span className="font-mono text-muted-foreground">QR {cf.financingCash.toLocaleString()}</span>
        </div>

        <div className={`flex justify-between font-bold text-sm p-3 rounded-lg border ${cf.netCashChange >= 0 ? 'bg-emerald-50 border-emerald-200' : 'bg-rose-50 border-rose-200'}`}>
          <span>Net Cash Increase in Period</span>
          <span className={`font-mono ${cf.netCashChange >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>{cf.netCashChange >= 0 ? '+' : ''}QR {cf.netCashChange.toLocaleString()}</span>
        </div>

        <div className="flex justify-between font-bold text-sm bg-blue-50 p-3 rounded-lg border border-blue-200">
          <span className="text-blue-900">Estimated Closing Cash & Bank Balance</span>
          <span className="font-mono text-blue-700">QR {cf.endingCashBalance.toLocaleString()}</span>
        </div>
      </Card>
    </div>
  );
}

interface CashBookEntry {
  id: string;
  date: string;
  voucher: string;
  description: string;
  cash_in: number;
  cash_out: number;
  balance: number;
  computedRunningBal?: number;
}

function CashBookSubModule() {
  // The cash book is read from the backend: every posted movement on the Cash In Hand accounts (12100*).
  const [rows, setRows] = useState<Array<{ id: string; date: string; voucher: string; description: string; cash_in: number; cash_out: number; balance: number }>>([]);
  const [loadingDirect, setLoadingDirect] = useState(true);
  const [cbError, setCbError] = useState<string | null>(null);
  const loadCashBook = useCallback(async () => {
    setLoadingDirect(true);
    try {
      const res: any = await apiRequest("/api/accounting/cash-book");
      setRows(Array.isArray(res?.data) ? res.data : []);
      setCbError(null);
    } catch (e: any) {
      setCbError(e?.message || "Could not load the cash book");
    } finally {
      setLoadingDirect(false);
    }
  }, []);
  useEffect(() => {
    void loadCashBook();
    const onChange = () => { void loadCashBook(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadCashBook]);
  const isSyncing = loadingDirect;
  const refreshFinanceData = () => { void loadCashBook(); };

  const displayRows = rows.map((r) => ({ ...r, computedRunningBal: r.balance }));
  const totalIn = rows.reduce((s, r) => s + (r.cash_in || 0), 0);
  const totalOut = rows.reduce((s, r) => s + (r.cash_out || 0), 0);
  const currentNetBalance = totalIn - totalOut;

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Main Cash Book — Live</h3>
          <p className="text-xs text-muted-foreground">Every posted movement on the Cash In Hand accounts (12100), read from the ledger. Cash is recorded by posting a receipt or payment, not typed in here.</p>
          {cbError && <p className="text-xs text-red-600 mt-1">{cbError}</p>}
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={refreshFinanceData}
            disabled={isSyncing}
            className="h-8 text-xs gap-1.5"
            title="Refresh Cash Book from DB"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            {isSyncing ? "Syncing..." : "Refresh"}
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Card className="p-3 bg-emerald-50 border-emerald-200"><p className="text-xs text-emerald-700 font-semibold">Total Cash In</p><p className="font-mono font-bold text-emerald-800 text-sm">QR {totalIn.toLocaleString()}</p></Card>
        <Card className="p-3 bg-rose-50 border-rose-200"><p className="text-xs text-rose-700 font-semibold">Total Cash Out</p><p className="font-mono font-bold text-rose-800 text-sm">QR {totalOut.toLocaleString()}</p></Card>
        <Card className="p-3 bg-blue-50 border-blue-200"><p className="text-xs text-blue-700 font-semibold">Current Balance</p><p className="font-mono font-bold text-blue-800 text-sm">QR {currentNetBalance.toLocaleString()}</p></Card>
      </div>

      {loadingDirect && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground py-2">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading PDC deposits and cash transactions…
        </div>
      )}

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Date</TableHead>
              <TableHead className="font-bold">Voucher #</TableHead>
              <TableHead className="font-bold">Description</TableHead>
              <TableHead className="text-right font-bold text-emerald-600">Cash In (QAR)</TableHead>
              <TableHead className="text-right font-bold text-rose-600">Cash Out (QAR)</TableHead>
              <TableHead className="text-right font-bold">Running Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {displayRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="text-center py-6 text-muted-foreground">{loadingDirect ? "Loading…" : "No cash entries recorded yet."}</TableCell>
              </TableRow>
            ) : (
              displayRows.map((row) => (
                <TableRow key={row.id} className="hover:bg-muted/30">
                  <TableCell className="font-mono">{showDate(row.date)}</TableCell>
                  <TableCell className="font-mono font-bold text-primary">{row.voucher}</TableCell>
                  <TableCell className="font-medium">{row.description}</TableCell>
                  <TableCell className="text-right font-mono font-semibold text-emerald-600">{(row.cash_in || 0) > 0 ? (row.cash_in || 0).toLocaleString() : "—"}</TableCell>
                  <TableCell className="text-right font-mono font-semibold text-rose-600">{(row.cash_out || 0) > 0 ? (row.cash_out || 0).toLocaleString() : "—"}</TableCell>
                  <TableCell className="text-right font-mono font-bold">{(row as any).computedRunningBal.toLocaleString()} QAR</TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

    </div>
  );
}

function PettyCashBookSubModule() {
  // Petty cash is the ledger on the Petty Cash account (12100002), read from and posted through the backend.
  type PettyRow = { id: string; date: string; voucher: string; expense: string; paid_to: string; amount: number; kind: "expense" | "topup"; balance: number; property?: string | null; cost_center?: string | null };
  const [rows, setRows] = useState<PettyRow[]>([]);
  const [totals, setTotals] = useState({ spent: 0, funded: 0, balance: 0 });
  const [isSyncing, setIsSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [fundOpen, setFundOpen] = useState(false);
  const [expenseAccounts, setExpenseAccounts] = useState<Array<{ account_code: string; account_name: string }>>([]);
  const today = new Date().toISOString().split("T")[0];
  const blankPetty = { date: today, expense: "", paid_to: "", amount: "", account_code: "", property_id: "", cost_center_id: "" };
  const [form, setForm] = useState(blankPetty);
  const [pettyProperties, setPettyProperties] = useState<Array<{ id: string; title: string }>>([]);
  const [pettyCostCenters, setPettyCostCenters] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    db.from("properties").select("id, title").then(({ data }: any) => setPettyProperties((data || []).filter((p: any) => p.title)
      .map((p: any) => ({ id: String(p.id), title: String(p.title) })).sort((a: any, b: any) => a.title.localeCompare(b.title, undefined, { numeric: true }))));
    FinCostCentersApi.fetchAll().then((list: any[]) => setPettyCostCenters((list || []).map((c) => ({ id: String(c.id), name: String(c.name) })))).catch(() => setPettyCostCenters([]));
  }, []);
  const [fundForm, setFundForm] = useState({ date: today, amount: "" });

  const loadPetty = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res: any = await apiRequest("/api/accounting/petty-cash");
      setRows(Array.isArray(res?.data) ? res.data : []);
      setTotals({ spent: 0, funded: 0, balance: 0, ...(res?.totals || {}) });
    } catch (e: any) {
      toast.error(e?.message || "Could not load petty cash");
    } finally {
      setIsSyncing(false);
    }
  }, []);
  useEffect(() => {
    void loadPetty();
    const onChange = () => { void loadPetty(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadPetty]);
  useEffect(() => {
    (async () => {
      try {
        const { data } = await db.from("fin_coa_accounts").select("account_code, account_name, account_type, account_level, is_active").eq("account_type", "Expenditure").eq("account_level", "SL");
        setExpenseAccounts((data || []).filter((x: any) => x.is_active !== false && x.is_active !== 0).map((x: any) => ({ account_code: x.account_code, account_name: x.account_name })).sort((p: any, q: any) => p.account_code.localeCompare(q.account_code)));
      } catch { setExpenseAccounts([]); }
    })();
  }, []);
  const refreshFinanceData = () => { void loadPetty(); };
  const totalPetty = totals.spent;

  async function post(body: any, okMessage: string) {
    setSaving(true);
    try {
      await apiRequest("/api/accounting/post-voucher", { method: "POST", body: JSON.stringify(body) });
      toast.success(okMessage);
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      return true;
    } catch (e: any) {
      toast.error(e?.message || "Posting failed");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleAdd() {
    const amount = parseFloat(form.amount) || 0;
    if (!form.expense.trim() || !form.account_code || amount <= 0) {
      toast.error("Enter the expense, choose its expense account and an amount above zero.");
      return;
    }
    if (!form.property_id) { toast.error("Select the property this expense belongs to, or Head Office."); return; }
    const propertyId = form.property_id === "head-office" ? null : form.property_id;
    const costCenterId = form.cost_center_id || null;
    const text = `${form.expense.trim()} | Paid to: ${form.paid_to.trim() || "-"}`;
    const ok = await post({
      voucher_date: form.date,
      voucher_type: "Payment",
      description: text,
      lines: [
        { account_code: form.account_code, debit: amount, credit: 0, description: text, property_id: propertyId, cost_center_id: costCenterId },
        { account_code: "12100002", debit: 0, credit: amount, description: text },
      ],
    }, "Petty cash expense posted.");
    if (ok) { setOpen(false); setForm(blankPetty); }
  }

  async function handleFund() {
    const amount = parseFloat(fundForm.amount) || 0;
    if (amount <= 0) { toast.error("Enter an amount above zero."); return; }
    const text = "Petty cash float top-up from Cash In Hand";
    const ok = await post({
      voucher_date: fundForm.date,
      voucher_type: "Contra",
      description: text,
      lines: [
        { account_code: "12100002", debit: amount, credit: 0, description: text },
        { account_code: "12100001", debit: 0, credit: amount, description: text },
      ],
    }, "Petty cash float topped up.");
    if (ok) { setFundOpen(false); setFundForm({ date: today, amount: "" }); }
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Petty Cash Custodian Register — Live</h3>
          <p className="text-xs text-muted-foreground">Minor daily expense vouchers and imprest fund tracking — synced with Cash On Hand report.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={refreshFinanceData}
            disabled={isSyncing}
            className="h-8 text-xs gap-1.5"
            title="Refresh Petty Cash from DB"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : ""}`} />
            {isSyncing ? "Syncing..." : "Refresh"}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setFundOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Top Up Float</Button>
          <Button size="sm" onClick={() => setOpen(true)} className="gap-2"><Plus className="h-4 w-4" /> Add Petty Cash Expense</Button>
        </div>
      </div>

      <Card className="p-3 bg-amber-50 border-amber-200 inline-flex gap-3 items-center">
        <p className="text-xs font-semibold text-amber-700">Total Petty Cash Spent</p>
        <p className="font-mono font-bold text-amber-800">QR {totalPetty.toLocaleString()}</p>
        <p className="text-xs font-semibold text-emerald-700 ml-3">Float Balance</p>
        <p className="font-mono font-bold text-emerald-800">QR {totals.balance.toLocaleString()}</p>
      </Card>

      <div className="border rounded-lg overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Date</TableHead>
              <TableHead className="font-bold">Voucher #</TableHead>
              <TableHead className="font-bold">Expense Description</TableHead>
              <TableHead className="font-bold">Property / Cost Center</TableHead>
              <TableHead className="font-bold">Paid To</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
              <TableHead className="text-right font-bold">Float Balance</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {rows.length === 0 && (
              <TableRow><TableCell colSpan={7} className="text-center py-6 text-muted-foreground">No petty cash movements recorded yet.</TableCell></TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.id} className="hover:bg-muted/30">
                <TableCell className="font-mono">{showDate(row.date)}</TableCell>
                <TableCell className="font-mono text-primary">{row.voucher}</TableCell>
                <TableCell className="font-medium">{row.expense}</TableCell>
                <TableCell>{row.kind === "expense" ? [row.property || "Head Office", row.cost_center].filter(Boolean).join(" · ") : ""}</TableCell>
                <TableCell>{row.paid_to}</TableCell>
                <TableCell className={`text-right font-mono font-bold ${row.kind === "expense" ? "text-rose-600" : "text-emerald-600"}`}>{row.kind === "expense" ? "-" : "+"}{row.amount.toLocaleString()}</TableCell>
                <TableCell className="text-right font-mono">{row.balance.toLocaleString()}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add Petty Cash Expense</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Date</Label><Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} /></div>
              <div><Label>Expense Item</Label><Input value={form.expense} onChange={e => setForm({ ...form, expense: e.target.value })} /></div>
              <div><Label>Paid To</Label><Input value={form.paid_to} onChange={e => setForm({ ...form, paid_to: e.target.value })} /></div>
              <div><Label>Amount (QAR)</Label><Input type="number" value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })} /></div>
              <div className="col-span-2">
                <Label>Expense Account *</Label>
                <Select value={form.account_code} onValueChange={(v) => setForm({ ...form, account_code: v })}>
                  <SelectTrigger><SelectValue placeholder="Select expense account" /></SelectTrigger>
                  <SelectContent>
                    {expenseAccounts.length === 0 && <SelectItem value="__none__" disabled>No expense accounts in the chart</SelectItem>}
                    {expenseAccounts.map((x) => <SelectItem key={x.account_code} value={x.account_code}>{x.account_code} — {x.account_name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Property *</Label>
                <SearchableSelect
                  value={form.property_id}
                  onValueChange={(v) => setForm((f) => ({ ...f, property_id: v || "" }))}
                  options={[{ label: "Al Ameen Real Estate Head Office", value: "head-office" }, ...pettyProperties.map((p) => ({ label: p.title, value: p.id }))]}
                  placeholder="Select property..."
                  emptyText="No matching property"
                />
              </div>
              <div>
                <Label>Cost Center</Label>
                <SearchableSelect
                  value={form.cost_center_id || "none"}
                  onValueChange={(v) => setForm((f) => ({ ...f, cost_center_id: !v || v === "none" ? "" : v }))}
                  options={[{ label: "No cost center", value: "none" }, ...pettyCostCenters.map((c) => ({ label: c.name, value: c.id }))]}
                  placeholder="Cost center / vehicle / employee..."
                  emptyText="No matching cost center"
                />
              </div>
            </div>

            {/* Live GL / COA Impact Preview */}
            {parseFloat(form.amount) > 0 && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-50/50 dark:bg-amber-950/20 p-2.5 space-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-300 font-semibold">
                  <ShieldCheck className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>Ledgers / Accounts Updated by this Petty Cash Expense</span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="bg-background p-2 rounded border border-emerald-200">
                    <span className="text-emerald-700 dark:text-emerald-400 font-bold block">Debit (Expense):</span>
                    <span>{form.account_code ? `${form.account_code} - ${expenseAccounts.find((x) => x.account_code === form.account_code)?.account_name ?? ""}` : "Choose an expense account"}</span>
                    <span className="block font-bold text-emerald-600 mt-1">QR {parseFloat(form.amount || '0').toLocaleString()}</span>
                  </div>
                  <div className="bg-background p-2 rounded border border-rose-200">
                    <span className="text-rose-600 dark:text-rose-400 font-bold block">Credit (Asset/Float):</span>
                    <span>12100002 - Petty Cash</span>
                    <span className="block font-bold text-rose-600 mt-1">QR {parseFloat(form.amount || '0').toLocaleString()}</span>
                  </div>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)} disabled={saving}>{saving ? "Posting..." : "Save Expense"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={fundOpen} onOpenChange={setFundOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Top Up Petty Cash Float</DialogTitle></DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Date</Label><Input type="date" value={fundForm.date} onChange={e => setFundForm({ ...fundForm, date: e.target.value })} /></div>
              <div><Label>Amount (QAR)</Label><Input type="number" value={fundForm.amount} onChange={e => setFundForm({ ...fundForm, amount: e.target.value })} /></div>
            </div>
            <p className="text-muted-foreground">Moves cash from Cash In Hand (12100001) to Petty Cash (12100002).</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFundOpen(false)}>Cancel</Button>
            <Button onClick={() => void runSave(handleFund)} disabled={saving}>{saving ? "Posting..." : "Top Up"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CashOnHandSubModule() {
  // Computed by the backend from the Cash In Hand and Petty Cash accounts.
  const [co, setCo] = useState({ vaultCash: 0, pettyCashFloat: 0, siteDesks: 0, totalCashOnHand: 0 });
  const [isSyncing, setIsSyncing] = useState(false);
  const loadCo = useCallback(async () => {
    setIsSyncing(true);
    try {
      const res: any = await apiRequest("/api/accounting/cash-on-hand");
      setCo((prev) => ({ ...prev, ...(res?.data || {}) }));
    } catch (e: any) {
      toast.error(e?.message || "Could not load cash on hand");
    } finally {
      setIsSyncing(false);
    }
  }, []);
  useEffect(() => {
    void loadCo();
    const onChange = () => { void loadCo(); };
    window.addEventListener("finance_vouchers_updated", onChange);
    return () => window.removeEventListener("finance_vouchers_updated", onChange);
  }, [loadCo]);
  const refreshFinanceData = () => { void loadCo(); };

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">Current Physical Cash Position — Live</h3>
          <p className="text-xs text-muted-foreground">Real-time physical cash balances across all custody points — updated whenever Cash Book or Petty Cash entries are added.</p>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={refreshFinanceData}
          disabled={isSyncing}
          className="h-8 text-xs gap-1.5"
          title="Refresh Cash On Hand from DB"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? "animate-spin text-primary" : ""}`} />
          {isSyncing ? "Syncing..." : "Refresh"}
        </Button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="p-4 bg-emerald-50 border-emerald-200 shadow-sm">
          <p className="text-xs font-semibold text-emerald-800 uppercase">Office Safe Vault Cash</p>
          <h4 className="text-2xl font-bold mt-1 font-mono text-emerald-700">QR {co.vaultCash.toLocaleString()}</h4>
          <p className="text-[10px] text-emerald-600 mt-1">Verified physical cash balance</p>
        </Card>
        <Card className="p-4 bg-blue-50 border-blue-200 shadow-sm">
          <p className="text-xs font-semibold text-blue-800 uppercase">Petty Cash Float Imprest</p>
          <h4 className="text-2xl font-bold mt-1 font-mono text-blue-700">QR {co.pettyCashFloat.toLocaleString()}</h4>
          <p className="text-[10px] text-blue-600 mt-1">Held with Head Office Custodian</p>
        </Card>
        <Card className="p-4 bg-purple-50 border-purple-200 shadow-sm">
          <p className="text-xs font-semibold text-purple-800 uppercase">Site Cash Registers</p>
          <h4 className="text-2xl font-bold mt-1 font-mono text-purple-700">QR {co.siteDesks.toLocaleString()}</h4>
          <p className="text-[10px] text-purple-600 mt-1">Al Sadd & Salata Front Desks</p>
        </Card>
      </div>
      <Card className="p-4 bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-lg">
        <p className="text-xs font-semibold uppercase opacity-80">Total Cash On Hand (All Custody Points)</p>
        <h4 className="text-3xl font-bold mt-1 font-mono">QR {co.totalCashOnHand.toLocaleString()}</h4>
        <p className="text-[11px] opacity-70 mt-1">Vault + Petty Cash Float + Site Registers</p>
      </Card>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. CONTRACT MANAGEMENT SUB-MODULES (FIXED MODERN MODAL)
// ─────────────────────────────────────────────────────────────────────────────

function ContractManagementSubModule({ type }: { type: "Expense" | "Revenue" }) {
  const { leases, customers } = useAppData();
  const [data, setData] = useState<FinContract[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({
    contract_number: `CNT-${type === "Expense" ? "EXP" : "REV"}-${Math.floor(100 + Math.random() * 900)}`,
    title: type === "Expense" ? "Annual HVAC & MEP Maintenance Agreement" : "Commercial Tenancy Agreement - GF1",
    party_name: "",
    type,
    total_value: type === "Expense" ? 65000 : 66000,
    start_date: "2026-01-01",
    end_date: "2026-12-31",
    status: "Active"
  });

  useEffect(() => { load(); }, [type]);
  async function load() {
    try {
      const all = await FinContractsApi.fetchAll();
      const filtered = all.filter(c => c.type === type);
      if (filtered.length > 0) {
        setData(filtered);
      } else {
        setData([
          {
            id: "1",
            contract_number: `CNT-${type === "Expense" ? "EXP" : "REV"}-001`,
            title: type === "Expense" ? "Comprehensive Facility Management Agreement" : "Corporate Office Lease Agreement",
            party_name: type === "Expense" ? "Gulf Facility Solutions WLL" : "Al Ameen Logistics WLL",
            type,
            total_value: type === "Expense" ? 48000 : 66000,
            start_date: "2026-01-01",
            end_date: "2026-12-31",
            status: "Active"
          }
        ]);
      }
    } catch {
      setData([
        {
          id: "1",
          contract_number: `CNT-${type === "Expense" ? "EXP" : "REV"}-001`,
          title: type === "Expense" ? "Comprehensive Facility Management Agreement" : "Corporate Office Lease Agreement",
          party_name: type === "Expense" ? "Gulf Facility Solutions WLL" : "Al Ameen Logistics WLL",
          type,
          total_value: type === "Expense" ? 48000 : 66000,
          start_date: "2026-01-01",
          end_date: "2026-12-31",
          status: "Active"
        }
      ]);
    }
  }

  async function handleAdd() {
    if (!form.contract_number || !form.title || !form.party_name) {
      toast.error("Please fill in required fields");
      return;
    }
    try {
      await FinContractsApi.create({ ...form, type });
    } catch { }

    setData(prev => [{ id: String(Date.now()), ...form, type } as FinContract, ...prev]);
    toast.success(`${type} Contract saved successfully!`);
    setOpen(false);
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-between items-center">
        <div>
          <h3 className="text-sm font-semibold">{type} Contracts Register</h3>
          <p className="text-xs text-muted-foreground">
            {type === "Expense"
              ? "Vendor agreements, service contracts, and facility management obligations."
              : "Tenant lease agreements, revenue sharing, and commercial tenancy contracts."}
          </p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)} className="gap-2">
          <Plus className="h-4 w-4" /> Add {type} Contract
        </Button>
      </div>

      <div className="border rounded-lg overflow-hidden bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Entry Date</TableHead>
              <TableHead className="font-bold">Contract #</TableHead>
              <TableHead className="font-bold">Contract Title</TableHead>
              <TableHead className="font-bold">{type === "Expense" ? "Vendor / Contractor" : "Tenant / Customer"}</TableHead>
              <TableHead className="text-right font-bold">Total Value (QAR)</TableHead>
              <TableHead className="font-bold">Contract Period</TableHead>
              <TableHead className="font-bold">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="text-xs">
            {[...data].sort((a, b) => new Date(b.start_date || "").getTime() - new Date(a.start_date || "").getTime()).map(c => (
              <TableRow key={c.id} className="hover:bg-muted/30">
                <TableCell className="font-mono text-muted-foreground">{c.start_date || '2026-08-01'}</TableCell>
                <TableCell className="font-mono font-bold text-primary">{c.contract_number}</TableCell>
                <TableCell className="font-semibold">{c.title}</TableCell>
                <TableCell>{c.party_name}</TableCell>
                <TableCell className="text-right font-mono font-bold text-emerald-600">
                  QR {Number(c.total_value).toLocaleString()}
                </TableCell>
                <TableCell className="text-muted-foreground">{showDate(c.start_date)} to {showDate(c.end_date)}</TableCell>
                <TableCell>
                  <Badge variant={c.status === "Active" ? "default" : "outline"} className="text-[10px]">
                    {c.status}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* FIXED MODERN MODAL */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader className="border-b pb-3">
            <DialogTitle className="flex items-center gap-2 text-primary">
              <FileText className="h-5 w-5" /> Add {type} Contract Agreement
            </DialogTitle>
            <p className="text-xs text-muted-foreground">
              Register a new legally binding {type.toLowerCase()} contract with terms, dates, and commercial valuation.
            </p>
          </DialogHeader>

          <div className="space-y-3.5 py-3 text-xs">
            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Contract Identifier <span className="text-destructive">*</span></Label>
                <Input
                  className="font-mono text-xs"
                  placeholder="CNT-EXP-001"
                  value={form.contract_number}
                  onChange={e => setForm({ ...form, contract_number: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Contract Status</Label>
                <Select value={form.status} onValueChange={v => setForm({ ...form, status: v })}>
                  <SelectTrigger className="text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active & Executed</SelectItem>
                    <SelectItem value="Under Review">Under Legal Review</SelectItem>
                    <SelectItem value="Pending Signature">Pending Landlord Signature</SelectItem>
                    <SelectItem value="Draft">Draft Specification</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold">Contract Title / Description <span className="text-destructive">*</span></Label>
              <Input
                className="text-xs"
                placeholder={type === "Expense" ? "e.g. Annual MEP Maintenance Agreement" : "e.g. 2-Year Commercial Lease Agreement"}
                value={form.title}
                onChange={e => setForm({ ...form, title: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">
                  {type === "Expense" ? "Vendor / Supplier Name" : "Customer / Tenant Name"} <span className="text-destructive">*</span>
                </Label>
                <Input
                  className="text-xs"
                  placeholder={type === "Expense" ? "e.g. Qatar HVAC Solutions WLL" : "e.g. Al Ameen Real Estate"}
                  value={form.party_name}
                  onChange={e => setForm({ ...form, party_name: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <Label className="text-xs font-semibold">Total Contract Value (QAR) <span className="text-destructive">*</span></Label>
                <div className="relative">
                  <Input
                    type="number"
                    className="text-xs font-mono pr-12 font-bold"
                    value={form.total_value}
                    onChange={e => setForm({ ...form, total_value: parseFloat(e.target.value) || 0 })}
                  />
                  <span className="absolute right-3 top-2.5 text-[10px] font-bold text-muted-foreground">QAR</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3.5">
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Effective Start Date</Label>
                <Input
                  type="date"
                  className="text-xs"
                  value={form.start_date}
                  onChange={e => setForm({ ...form, start_date: e.target.value })}
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-semibold">Expiration / End Date</Label>
                <Input
                  type="date"
                  className="text-xs"
                  value={form.end_date}
                  onChange={e => setForm({ ...form, end_date: e.target.value })}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="border-t pt-3">
            <Button variant="outline" onClick={() => setOpen(false)} className="text-xs">Cancel</Button>
            <Button onClick={() => void runSave(handleAdd)} className="text-xs font-semibold">Save Contract</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DEBIT NOTE & CREDIT NOTE COMPONENTS
// Written as patch append — added to finance-module.tsx
// ─────────────────────────────────────────────────────────────────────────────

const VENDOR_DEBIT_REASONS = [
  "Goods Returned to Vendor",
  "Overcharge / Price Discrepancy",
  "Duplicate AP Invoice",
  "Quality Rejection",
  "Short Delivery / Damaged Material",
  "Warranty Replacement Claim",
  "Supplier Penalty / Liquidated Damages",
];

const CUSTOMER_DEBIT_REASONS = [
  "Tenant Direct Damage Recovery",
  "Key / Access Card Loss Charge",
  "Late Vacate Penalty / Overstay Charge",
  "Excess Utility Usage Surcharge",
  "Reinstatement / Repair Chargeable to Tenant",
  "Bounced Cheque Penalty Fee",
];

const VENDOR_CREDIT_REASONS = [
  "Early Settlement Discount from Supplier",
  "Volume Rebate / Supplier Credit",
  "Price Correction in Vendor's Favor",
  "Correction of Under-Billed Item",
];

const CUSTOMER_CREDIT_REASONS = [
  "Tenant Overpayment Refund / Credit",
  "Early Payment Rent Discount",
  "Maintenance Service Disruption Credit",
  "Billing Error Correction / Rental Adjustment",
  "Promotional Concession / Move-in Discount",
  "Lease Amendment Reversal",
  "Security Deposit Partial Settlement",
];

// Common Master Party Presets
// Vendors, customers and the expense / revenue GL options are loaded from the database (see gl-account-options.ts);
// they used to be empty constants, which left the Debit and Credit Note forms impossible to complete.
const DEFAULT_VENDORS = PARTY_VENDORS;
const DEFAULT_CUSTOMERS = PARTY_CUSTOMERS;

type NoteStatus = "DRAFT" | "APPROVED" | "POSTED" | "CANCELLED";

type DebitNote = {
  id: string;
  dn_number: string;
  date: string;
  party_type: "Vendor" | "Customer";
  party_id: string;
  party_name: string;
  linked_agreement: string;
  linked_invoice: string;
  amount: number;
  reason: string;
  expense_gl: string;
  notes: string;
  status: NoteStatus;
  created_at: string;
};

type CreditNote = {
  id: string;
  cn_number: string;
  date: string;
  party_name: string;
  party_type: "Vendor" | "Tenant";
  linked_invoice: string;
  amount: number;
  reason: string;
  revenue_gl: string;
  notes: string;
  status: NoteStatus;
  created_at: string;
};

function NoteStatusBadge({ status }: { status: NoteStatus }) {
  const map: Record<NoteStatus, string> = {
    DRAFT: "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300",
    APPROVED: "bg-blue-100 text-blue-700 border-blue-300 dark:bg-blue-900/30 dark:text-blue-400",
    POSTED: "bg-emerald-100 text-emerald-700 border-emerald-300 dark:bg-emerald-900/30 dark:text-emerald-400",
    CANCELLED: "bg-red-100 text-red-700 border-red-300 dark:bg-red-900/30 dark:text-red-400",
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold border ${map[status]}`}>
      {status}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// DEBIT NOTE SUB-MODULE
// AP-side: Vendor owes us back (goods return, overcharge, etc.)
// GL: Dr. 21000 Trade Payables / Cr. 51xxx Expense (reversal)
// ─────────────────────────────────────────────────────────────────────────────
function mapDbToDebitNote(r: any): DebitNote {
  return {
    id: String(r.id),
    dn_number: String(r.note_number),
    date: String(r.note_date || r.created_at || "").slice(0, 10),
    party_type: r.party_type === "Customer" ? "Customer" : "Vendor",
    party_id: r.party_id || "",
    party_name: String(r.party_name || ""),
    linked_agreement: r.linked_agreement || "",
    linked_invoice: r.linked_invoice || "",
    amount: Number(r.amount) || 0,
    reason: r.reason || "",
    expense_gl: r.account_code || "",
    notes: r.notes || "",
    status: (r.status || "DRAFT") as NoteStatus,
    created_at: r.created_at || new Date().toISOString(),
  };
}

function DebitNoteSubModule() {
  useGlAccountOptions();
  const [notes, setNotes] = useState<DebitNote[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [viewNote, setViewNote] = useState<DebitNote | null>(null);
  const [saving, setSaving] = useState(false);
  const blankNoteForm = () => ({
    party_type: "Vendor" as "Vendor" | "Customer",
    party_id: "",
    party_name: "",
    linked_agreement: "",
    linked_invoice: "",
    amount: 0,
    reason: "",
    expense_gl: "",
    notes: "",
    date: new Date().toISOString().slice(0, 10),
  });
  const [form, setForm] = useState(blankNoteForm);

  useEffect(() => {
    let active = true;
    apiRequest<{ data: any[] }>("/api/accounting/credit-debit-notes?note_type=DEBIT")
      .then((res) => { if (active) setNotes((res?.data || []).map(mapDbToDebitNote)); })
      .catch(() => { if (active) setNotes([]); });
    return () => { active = false; };
  }, []);

  function handlePartyTypeChange(type: "Vendor" | "Customer") {
    setForm({
      ...form,
      party_type: type,
      party_id: "",
      party_name: "",
      linked_agreement: "",
      linked_invoice: "",
      reason: "",
      expense_gl: "",
    });
  }

  function handlePartySelect(name: string) {
    if (form.party_type === "Vendor") {
      const match = DEFAULT_VENDORS.find(v => v.name === name);
      setForm(prev => ({
        ...prev,
        party_name: name,
        party_id: match?.id || "",
        linked_agreement: match?.agreements[0] || prev.linked_agreement,
        linked_invoice: match?.doc || prev.linked_invoice,
      }));
    } else {
      const match = DEFAULT_CUSTOMERS.find(c => c.name === name);
      setForm(prev => ({
        ...prev,
        party_name: name,
        party_id: match?.id || "",
        linked_agreement: match?.agreements[0] || prev.linked_agreement,
        linked_invoice: match?.doc || prev.linked_invoice,
      }));
    }
  }

  async function handleCreate() {
    if (!form.party_name.trim() || !form.amount) return toast.error("Party Name and Amount are required.");
    setSaving(true);
    try {
      const accountCode = form.expense_gl || (form.party_type === "Vendor" ? "51004001" : "41100001");
      const res = await apiRequest<{ data: any }>("/api/accounting/credit-debit-notes", {
        method: "POST",
        body: JSON.stringify({
          note_type: "DEBIT",
          party_type: form.party_type,
          party_id: form.party_id || null,
          party_name: form.party_name,
          linked_agreement: form.linked_agreement || null,
          linked_invoice: form.linked_invoice || null,
          amount: Number(form.amount),
          account_code: accountCode,
          reason: form.reason || null,
          notes: form.notes || null,
          note_date: form.date,
        }),
      });
      const created = mapDbToDebitNote(res.data);
      setNotes(prev => [created, ...prev]);
      setShowModal(false);
      toast.success(`Debit Note ${created.dn_number} created in DRAFT.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to create Debit Note");
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove(dn: DebitNote) {
    try {
      const res = await apiRequest<{ data: any }>(`/api/accounting/credit-debit-notes/${dn.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "approve" }),
      });
      const updatedNote = mapDbToDebitNote(res.data);
      setNotes(prev => prev.map(n => n.id === dn.id ? updatedNote : n));
      toast.success(`${dn.dn_number} approved.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to approve Debit Note");
    }
  }

  async function handlePost(dn: DebitNote) {
    try {
      const res = await apiRequest<{ data: any }>(`/api/accounting/credit-debit-notes/${dn.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "post" }),
      });
      const updatedNote = mapDbToDebitNote(res.data);
      setNotes(prev => prev.map(n => n.id === dn.id ? updatedNote : n));
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      toast.success(`${dn.dn_number} posted to GL.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to post Debit Note to GL");
    }
  }

  async function handleCancel(dn: DebitNote) {
    try {
      const res = await apiRequest<{ data: any }>(`/api/accounting/credit-debit-notes/${dn.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "cancel" }),
      });
      const updatedNote = mapDbToDebitNote(res.data);
      setNotes(prev => prev.map(n => n.id === dn.id ? updatedNote : n));
      toast.info(`${dn.dn_number} cancelled.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to cancel Debit Note");
    }
  }

  const totals = {
    draft: notes.filter(n => n.status === "DRAFT").reduce((s, n) => s + n.amount, 0),
    approved: notes.filter(n => n.status === "APPROVED").reduce((s, n) => s + n.amount, 0),
    posted: notes.filter(n => n.status === "POSTED").reduce((s, n) => s + n.amount, 0),
  };

  const activeReasons = form.party_type === "Vendor" ? VENDOR_DEBIT_REASONS : CUSTOMER_DEBIT_REASONS;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <MinusCircle className="h-6 w-6 text-rose-500" /> Debit Notes
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Issue debit notes to Vendors (goods return/overcharge reduction) or Customers/Tenants (damage recovery/penalty charge).
          </p>
        </div>
        <Button onClick={() => { setForm(blankNoteForm()); setShowModal(true); }} className="gap-1.5 bg-rose-600 hover:bg-rose-700 text-white">
          <Plus className="h-4 w-4" /> New Debit Note
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: "Draft", value: totals.draft, color: "text-slate-600", bg: "bg-slate-50 dark:bg-slate-900/30 border-slate-200" },
          { label: "Approved", value: totals.approved, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-900/20 border-blue-200" },
          { label: "Posted to GL", value: totals.posted, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200" },
        ].map(({ label, value, color, bg }) => (
          <div key={label} className={`p-4 rounded-xl border ${bg}`}>
            <p className="text-xs text-muted-foreground font-medium">{label}</p>
            <p className={`text-xl font-bold font-mono mt-1 ${color}`}>QAR {value.toLocaleString()}</p>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="border rounded-xl overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">DN #</TableHead>
              <TableHead className="font-bold">Date</TableHead>
              <TableHead className="font-bold">Party Type</TableHead>
              <TableHead className="font-bold">Party Name</TableHead>
              <TableHead className="font-bold">Agreement / Lease #</TableHead>
              <TableHead className="font-bold">Linked Ref</TableHead>
              <TableHead className="font-bold">Reason</TableHead>
              <TableHead className="font-bold text-right">Amount (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="font-bold text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {notes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-10 text-muted-foreground text-xs">
                  No debit notes yet. Click "New Debit Note" to create one.
                </TableCell>
              </TableRow>
            ) : notes.map(dn => (
              <TableRow key={dn.id} className="text-xs hover:bg-muted/30">
                <TableCell className="font-mono font-bold text-rose-600">{dn.dn_number}</TableCell>
                <TableCell>{showDate(dn.date)}</TableCell>
                <TableCell>
                  <Badge variant="outline" className={`text-[10px] ${dn.party_type === "Customer" ? "border-cyan-500 text-cyan-600 bg-cyan-50/40" : "border-violet-500 text-violet-600 bg-violet-50/40"}`}>
                    {dn.party_type || "Vendor"}
                  </Badge>
                </TableCell>
                <TableCell className="font-semibold">{dn.party_name}</TableCell>
                <TableCell className="font-mono text-cyan-700 dark:text-cyan-400">{dn.linked_agreement || "—"}</TableCell>
                <TableCell className="font-mono text-muted-foreground">{dn.linked_invoice || "—"}</TableCell>
                <TableCell className="max-w-[150px] truncate" title={dn.reason}>{dn.reason}</TableCell>
                <TableCell className="text-right font-semibold font-mono text-foreground">QAR {dn.amount.toLocaleString()}</TableCell>
                <TableCell><NoteStatusBadge status={dn.status} /></TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1.5 flex-wrap">
                    <Button size="sm" variant="outline" className="h-7 text-[10px] px-2" onClick={() => setViewNote(dn)}>View</Button>
                    {dn.status === "DRAFT" && (
                      <Button size="sm" variant="outline" className="h-7 text-[10px] px-2 text-blue-600 border-blue-300" onClick={() => void runSave(() => handleApprove(dn))}>Approve</Button>
                    )}
                    {dn.status === "APPROVED" && (
                      <Button size="sm" className="h-7 text-[10px] px-2 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => void runSave(() => handlePost(dn))}>Post to GL</Button>
                    )}
                    {(dn.status === "DRAFT" || dn.status === "APPROVED") && (
                      <Button size="sm" variant="destructive" className="h-7 text-[10px] px-2" onClick={() => void runSave(() => handleCancel(dn))}>Cancel</Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Create Modal */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent 
          className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden rounded-xl"
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader className="p-4 pb-2.5 border-b shrink-0 bg-muted/10">
            <DialogTitle className="flex items-center gap-2">
              <MinusCircle className="h-5 w-5 text-rose-500" /> New Debit Note
            </DialogTitle>
            <DialogDescription className="text-xs">
              Issue a debit note for either Vendor (payable reduction) or Customer/Tenant (chargeback/penalty).
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs max-h-[calc(85vh-130px)]">
            {/* Top Row: Date & Party Type Selector */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Date *</label>
                <Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="h-8 text-xs" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5 text-rose-600 dark:text-rose-400">Party Type *</label>
                <Select value={form.party_type} onValueChange={(v: "Vendor" | "Customer") => handlePartyTypeChange(v)}>
                  <SelectTrigger className="h-8 text-xs font-semibold"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Vendor">Vendor / Supplier (AP Reduction)</SelectItem>
                    <SelectItem value="Customer">Customer / Tenant (AR Chargeback)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Second Row: Party Dropdown & Linked Agreement / Lease # */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Select {form.party_type === "Vendor" ? "Vendor" : "Customer / Tenant"} *</label>
                <Select value={form.party_name} onValueChange={handlePartySelect}>
                  <SelectTrigger className="h-8 text-xs font-medium"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {form.party_type === "Vendor" 
                      ? DEFAULT_VENDORS.map(v => <SelectItem key={v.id} value={v.name}>{v.name}</SelectItem>)
                      : DEFAULT_CUSTOMERS.map(c => <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>)
                    }
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Linked Lease / Agreement Number *</label>
                {(() => {
                  const partyList = form.party_type === "Vendor" ? DEFAULT_VENDORS : DEFAULT_CUSTOMERS;
                  const selectedParty = partyList.find(p => p.name === form.party_name);
                  const agreementOptions = selectedParty?.agreements || (form.linked_agreement ? [form.linked_agreement] : []);
                  return agreementOptions.length > 1 ? (
                    <Select value={form.linked_agreement} onValueChange={v => setForm({ ...form, linked_agreement: v })}>
                      <SelectTrigger className="h-8 text-xs font-mono font-semibold text-cyan-600">
                        <SelectValue placeholder="Select agreement / lease" />
                      </SelectTrigger>
                      <SelectContent>
                        {agreementOptions.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={form.linked_agreement}
                      onChange={e => setForm({ ...form, linked_agreement: e.target.value })}
                      placeholder={form.party_type === "Vendor" ? "AGR-VND-2026-001" : "LEASE-2026-00101"}
                      className="h-8 text-xs font-mono font-semibold text-cyan-600"
                    />
                  );
                })()}
              </div>
            </div>

            {/* Third Row: Linked Invoice / Reference & Amount */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Linked AP/AR Invoice #</label>
                <Input 
                  value={form.linked_invoice} 
                  onChange={e => setForm({ ...form, linked_invoice: e.target.value })} 
                  placeholder={form.party_type === "Vendor" ? "APINV-2026-000005" : "INV-AR-2026-001"} 
                  className="h-8 text-xs font-mono" 
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Debit Note Amount (QAR) *</label>
                <Input 
                  type="number" 
                  min="0" 
                  value={form.amount} 
                  onChange={e => setForm({ ...form, amount: Number(e.target.value) })} 
                  className="h-8 text-xs font-mono font-bold text-base" 
                />
              </div>
            </div>

            {/* Fourth Row: Reason & Account */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Reason *</label>
                <Select value={form.reason} onValueChange={v => setForm({ ...form, reason: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {activeReasons.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Expense / Balancing GL Account *</label>
                <Select value={form.expense_gl} onValueChange={v => setForm({ ...form, expense_gl: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(form.party_type === "Vendor" ? EXPENSE_GL_OPTIONS : REVENUE_GL_OPTIONS).map(g => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold block mb-1.5">Notes / Remarks</label>
              <Textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Reference details, batch numbers, inspection observations..." className="text-xs min-h-[55px]" />
            </div>

            {/* Live Double-Entry GL Ledger Impact Preview */}
            <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 space-y-1 text-[11px]">
              <p className="font-semibold text-rose-700 dark:text-rose-400">GL Double-Entry Posting Preview:</p>
              {form.party_type === "Vendor" ? (
                <>
                  <p className="font-mono">• <strong className="text-blue-600">Dr. 21000</strong> Trade Payables - Vendors — QAR {form.amount.toLocaleString()}</p>
                  <p className="font-mono">• <strong className="text-rose-600">Cr. {form.expense_gl}</strong> {EXPENSE_GL_OPTIONS.find(g => g.value === form.expense_gl)?.label.split("–")[1]?.trim() || "Expense Reversal"} — QAR {form.amount.toLocaleString()}</p>
                  <p className="text-muted-foreground italic text-[10px]">Reduces payable liability to vendor and reverses property direct expense.</p>
                </>
              ) : (
                <>
                  <p className="font-mono">• <strong className="text-rose-600">Dr. 12413001</strong> Tenant Receivables (Customer) — QAR {form.amount.toLocaleString()}</p>
                  <p className="font-mono">• <strong className="text-emerald-600">Cr. {form.expense_gl}</strong> {REVENUE_GL_OPTIONS.find(g => g.value === form.expense_gl)?.label.split("–")[1]?.trim() || "Recovery Income"} — QAR {form.amount.toLocaleString()}</p>
                  <p className="text-muted-foreground italic text-[10px]">Recognizes chargeback claim receivable from tenant.</p>
                </>
              )}
            </div>
          </div>

          <DialogFooter className="p-4 border-t bg-muted/20 flex justify-end gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button size="sm" className="bg-rose-600 hover:bg-rose-700 text-white gap-1" onClick={() => void runSave(handleCreate)} disabled={saving}>
              <MinusCircle className="h-4 w-4" /> Create Debit Note (DRAFT)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Modal */}
      <Dialog open={!!viewNote} onOpenChange={() => setViewNote(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <MinusCircle className="h-5 w-5 text-rose-500" /> {viewNote?.dn_number}
            </DialogTitle>
          </DialogHeader>
          {viewNote && (
            <div className="space-y-3 text-xs py-2">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border">
                {[
                  ["Date", viewNote.date],
                  ["Party Type", viewNote.party_type || "Vendor"],
                  ["Party Name", viewNote.party_name],
                  ["Lease / Agreement #", viewNote.linked_agreement || "—"],
                  ["Linked Invoice", viewNote.linked_invoice || "—"],
                  ["Reason", viewNote.reason],
                  ["Amount (QAR)", viewNote.amount.toLocaleString()],
                  ["Status", viewNote.status],
                ].map(([k, v]) => (
                  <div key={k}><p className="text-muted-foreground">{k}</p><p className="font-semibold">{v}</p></div>
                ))}
              </div>
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/20 space-y-1 text-[11px]">
                <p className="font-semibold">GL Journal Entry Impact:</p>
                <p className="font-mono">Dr. {viewNote.party_type === "Customer" ? "12413001 Tenant Receivables" : "Supplier ledger (21000xxx)"} — QAR {viewNote.amount.toLocaleString()}</p>
                <p className="font-mono">Cr. {viewNote.expense_gl} — QAR {viewNote.amount.toLocaleString()}</p>
              </div>
              {viewNote.notes && <p className="text-muted-foreground italic">{viewNote.notes}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setViewNote(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// CREDIT NOTE SUB-MODULE
// AR-side: We credit a tenant/customer or vendor discount
// GL: Dr. 41xxx Revenue (or expense) / Cr. 12413001 Tenant Receivables
// ─────────────────────────────────────────────────────────────────────────────
function mapDbToCreditNote(r: any): CreditNote {
  return {
    id: String(r.id),
    cn_number: String(r.note_number),
    date: String(r.note_date || r.created_at || "").slice(0, 10),
    party_name: String(r.party_name || ""),
    party_type: r.party_type === "Vendor" ? "Vendor" : "Tenant",
    linked_invoice: r.linked_invoice || "",
    amount: Number(r.amount) || 0,
    reason: r.reason || "",
    revenue_gl: r.account_code || "",
    notes: r.notes || "",
    status: (r.status || "DRAFT") as NoteStatus,
    created_at: r.created_at || new Date().toISOString(),
  };
}

function CreditNoteSubModule() {
  useGlAccountOptions();
  const [notes, setNotes] = useState<CreditNote[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [viewNote, setViewNote] = useState<CreditNote | null>(null);
  const [saving, setSaving] = useState(false);
  const blankNoteForm = () => ({
    party_type: "Tenant" as "Vendor" | "Tenant",
    party_name: "",
    linked_agreement: "",
    linked_invoice: "",
    amount: 0,
    reason: "",
    revenue_gl: "",
    notes: "",
    date: new Date().toISOString().slice(0, 10),
  });
  const [form, setForm] = useState(blankNoteForm);

  useEffect(() => {
    let active = true;
    apiRequest<{ data: any[] }>("/api/accounting/credit-debit-notes?note_type=CREDIT")
      .then((res) => { if (active) setNotes((res?.data || []).map(mapDbToCreditNote)); })
      .catch(() => { if (active) setNotes([]); });
    return () => { active = false; };
  }, []);

  function handlePartyTypeChange(type: "Vendor" | "Tenant") {
    setForm({
      ...form,
      party_type: type,
      party_name: "",
      linked_agreement: "",
      linked_invoice: "",
      reason: "",
      revenue_gl: "",
    });
  }

  function handlePartySelect(name: string) {
    if (form.party_type === "Tenant") {
      const match = DEFAULT_CUSTOMERS.find(c => c.name === name);
      setForm(prev => ({
        ...prev,
        party_name: name,
        linked_agreement: match?.agreements[0] || prev.linked_agreement,
        linked_invoice: match?.doc || prev.linked_invoice,
      }));
    } else {
      const match = DEFAULT_VENDORS.find(v => v.name === name);
      setForm(prev => ({
        ...prev,
        party_name: name,
        linked_agreement: match?.agreements[0] || prev.linked_agreement,
        linked_invoice: match?.doc || prev.linked_invoice,
      }));
    }
  }

  async function handleCreate() {
    if (!form.party_name.trim() || !form.amount) return toast.error("Party name and amount are required.");
    setSaving(true);
    try {
      const accountCode = form.revenue_gl || (form.party_type === "Tenant" ? "41100001" : "51004001");
      const res = await apiRequest<{ data: any }>("/api/accounting/credit-debit-notes", {
        method: "POST",
        body: JSON.stringify({
          note_type: "CREDIT",
          party_type: form.party_type,
          party_name: form.party_name,
          linked_agreement: form.linked_agreement || null,
          linked_invoice: form.linked_invoice || null,
          amount: Number(form.amount),
          account_code: accountCode,
          reason: form.reason || null,
          notes: form.notes || null,
          note_date: form.date,
        }),
      });
      const created = mapDbToCreditNote(res.data);
      setNotes(prev => [created, ...prev]);
      setShowModal(false);
      toast.success(`Credit Note ${created.cn_number} created.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to create Credit Note");
    } finally {
      setSaving(false);
    }
  }

  async function handleApprove(cn: CreditNote) {
    try {
      const res = await apiRequest<{ data: any }>(`/api/accounting/credit-debit-notes/${cn.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "approve" }),
      });
      const updatedNote = mapDbToCreditNote(res.data);
      setNotes(prev => prev.map(n => n.id === cn.id ? updatedNote : n));
      toast.success(`${cn.cn_number} approved.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to approve Credit Note");
    }
  }

  async function handlePost(cn: CreditNote) {
    try {
      const res = await apiRequest<{ data: any }>(`/api/accounting/credit-debit-notes/${cn.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "post" }),
      });
      const updatedNote = mapDbToCreditNote(res.data);
      setNotes(prev => prev.map(n => n.id === cn.id ? updatedNote : n));
      window.dispatchEvent(new Event("finance_vouchers_updated"));
      toast.success(`${cn.cn_number} posted to GL.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to post Credit Note to GL");
    }
  }

  async function handleCancel(cn: CreditNote) {
    try {
      const res = await apiRequest<{ data: any }>(`/api/accounting/credit-debit-notes/${cn.id}/action`, {
        method: "POST",
        body: JSON.stringify({ action: "cancel" }),
      });
      const updatedNote = mapDbToCreditNote(res.data);
      setNotes(prev => prev.map(n => n.id === cn.id ? updatedNote : n));
      toast.info(`${cn.cn_number} cancelled.`);
    } catch (e: any) {
      toast.error(e.message || "Failed to cancel Credit Note");
    }
  }

  const totals = {
    draft: notes.filter(n => n.status === "DRAFT").reduce((s, n) => s + n.amount, 0),
    approved: notes.filter(n => n.status === "APPROVED").reduce((s, n) => s + n.amount, 0),
    posted: notes.filter(n => n.status === "POSTED").reduce((s, n) => s + n.amount, 0),
  };

  const activeReasons = form.party_type === "Tenant" ? CUSTOMER_CREDIT_REASONS : VENDOR_CREDIT_REASONS;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <PlusCircle className="h-6 w-6 text-emerald-500" /> Credit Notes
          </h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Issue credit notes to Customer/Tenant (rental concession, overpayment credit) or Vendor (discount/rebate).
          </p>
        </div>
        <Button onClick={() => { setForm(blankNoteForm()); setShowModal(true); }} className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white">
          <Plus className="h-4 w-4" /> New Credit Note
        </Button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[
          { label: "Draft", value: totals.draft, color: "text-slate-600", bg: "bg-slate-50 dark:bg-slate-900/30 border-slate-200" },
          { label: "Approved", value: totals.approved, color: "text-blue-600", bg: "bg-blue-50 dark:bg-blue-900/20 border-blue-200" },
          { label: "Posted to GL", value: totals.posted, color: "text-emerald-600", bg: "bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200" },
        ].map(({ label, value, color, bg }) => (
          <div key={label} className={`p-4 rounded-xl border ${bg}`}>
            <p className="text-xs text-muted-foreground font-medium">{label}</p>
            <p className={`text-xl font-bold font-mono mt-1 ${color}`}>QAR {value.toLocaleString()}</p>
          </div>
        ))}
      </div>

      {/* Table */}
      <div className="border rounded-xl overflow-hidden bg-card">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">CN #</TableHead>
              <TableHead className="font-bold">Date</TableHead>
              <TableHead className="font-bold">Party Type</TableHead>
              <TableHead className="font-bold">Party Name</TableHead>
              <TableHead className="font-bold">Linked Lease / Ref</TableHead>
              <TableHead className="font-bold">Reason</TableHead>
              <TableHead className="font-bold">Revenue GL</TableHead>
              <TableHead className="font-bold text-right">Amount (QAR)</TableHead>
              <TableHead className="font-bold">Status</TableHead>
              <TableHead className="font-bold text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {notes.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-10 text-muted-foreground text-xs">
                  No credit notes yet. Click "New Credit Note" to create one.
                </TableCell>
              </TableRow>
            ) : notes.map(cn => (
              <TableRow key={cn.id} className="text-xs hover:bg-muted/30">
                <TableCell className="font-mono font-bold text-emerald-600">{cn.cn_number}</TableCell>
                <TableCell>{showDate(cn.date)}</TableCell>
                <TableCell>
                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${cn.party_type === "Tenant" ? "bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-900/20 dark:text-cyan-400" : "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-900/20 dark:text-violet-400"}`}>
                    {cn.party_type === "Tenant" ? "Customer / Tenant" : "Vendor"}
                  </span>
                </TableCell>
                <TableCell className="font-semibold">{cn.party_name}</TableCell>
                <TableCell className="font-mono text-cyan-700 dark:text-cyan-400">{cn.linked_invoice || "—"}</TableCell>
                <TableCell className="max-w-[150px] truncate" title={cn.reason}>{cn.reason}</TableCell>
                <TableCell className="font-mono text-[10px]">{cn.revenue_gl}</TableCell>
                <TableCell className="text-right font-semibold font-mono text-foreground">QAR {cn.amount.toLocaleString()}</TableCell>
                <TableCell><NoteStatusBadge status={cn.status} /></TableCell>
                <TableCell className="text-right">
                  <div className="flex justify-end gap-1.5 flex-wrap">
                    <Button size="sm" variant="outline" className="h-7 text-[10px] px-2" onClick={() => setViewNote(cn)}>View</Button>
                    {cn.status === "DRAFT" && (
                      <Button size="sm" variant="outline" className="h-7 text-[10px] px-2 text-blue-600 border-blue-300" onClick={() => void runSave(() => handleApprove(cn))}>Approve</Button>
                    )}
                    {cn.status === "APPROVED" && (
                      <Button size="sm" className="h-7 text-[10px] px-2 bg-emerald-600 hover:bg-emerald-700 text-white" onClick={() => void runSave(() => handlePost(cn))}>Post to GL</Button>
                    )}
                    {(cn.status === "DRAFT" || cn.status === "APPROVED") && (
                      <Button size="sm" variant="destructive" className="h-7 text-[10px] px-2" onClick={() => void runSave(() => handleCancel(cn))}>Cancel</Button>
                    )}
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {/* Create Modal */}
      <Dialog open={showModal} onOpenChange={setShowModal}>
        <DialogContent 
          className="max-w-2xl max-h-[85vh] flex flex-col p-0 overflow-hidden rounded-xl"
          onPointerDownOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
        >
          <DialogHeader className="p-4 pb-2.5 border-b shrink-0 bg-muted/10">
            <DialogTitle className="flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-emerald-500" /> New Credit Note
            </DialogTitle>
            <DialogDescription className="text-xs">
              Issue a credit note to a tenant or vendor for overpayments, discounts, or billing corrections.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto p-5 space-y-4 text-xs max-h-[calc(85vh-130px)]">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Date *</label>
                <Input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} className="h-8 text-xs" />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5 text-emerald-600 dark:text-emerald-400">Party Type *</label>
                <Select value={form.party_type} onValueChange={(v: "Vendor" | "Tenant") => handlePartyTypeChange(v)}>
                  <SelectTrigger className="h-8 text-xs font-semibold"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Tenant">Tenant / Customer (AR Concession / Credit)</SelectItem>
                    <SelectItem value="Vendor">Vendor / Supplier (Supplier Rebate)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Select {form.party_type === "Tenant" ? "Tenant / Customer" : "Vendor"} *</label>
                <Select value={form.party_name} onValueChange={handlePartySelect}>
                  <SelectTrigger className="h-8 text-xs font-medium"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {form.party_type === "Tenant"
                      ? DEFAULT_CUSTOMERS.map(c => <SelectItem key={c.id} value={c.name}>{c.name}</SelectItem>)
                      : DEFAULT_VENDORS.map(v => <SelectItem key={v.id} value={v.name}>{v.name}</SelectItem>)
                    }
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Linked Lease / Agreement Number *</label>
                {(() => {
                  const partyList = form.party_type === "Tenant" ? DEFAULT_CUSTOMERS : DEFAULT_VENDORS;
                  const selectedParty = partyList.find(p => p.name === form.party_name);
                  const agreementOptions = selectedParty?.agreements || (form.linked_agreement ? [form.linked_agreement] : []);
                  return agreementOptions.length > 1 ? (
                    <Select value={form.linked_agreement} onValueChange={v => setForm({ ...form, linked_agreement: v })}>
                      <SelectTrigger className="h-8 text-xs font-mono font-semibold text-cyan-600">
                        <SelectValue placeholder="Select agreement / lease" />
                      </SelectTrigger>
                      <SelectContent>
                        {agreementOptions.map(a => <SelectItem key={a} value={a}>{a}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      value={form.linked_agreement}
                      onChange={e => setForm({ ...form, linked_agreement: e.target.value })}
                      placeholder={form.party_type === "Tenant" ? "LEASE-2026-00101" : "AGR-VND-2026-001"}
                      className="h-8 text-xs font-mono font-semibold text-cyan-600"
                    />
                  );
                })()}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Linked Invoice / Bill Ref</label>
                <Input 
                  value={form.linked_invoice} 
                  onChange={e => setForm({ ...form, linked_invoice: e.target.value })} 
                  placeholder={form.party_type === "Tenant" ? "INV-AR-2026-001" : "APINV-2026-000001"} 
                  className="h-8 text-xs font-mono" 
                />
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Credit Amount (QAR) *</label>
                <Input 
                  type="number" 
                  min="0" 
                  value={form.amount} 
                  onChange={e => setForm({ ...form, amount: Number(e.target.value) })} 
                  className="h-8 text-xs font-mono font-bold text-base" 
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold block mb-1.5">Reason *</label>
                <Select value={form.reason} onValueChange={v => setForm({ ...form, reason: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {activeReasons.map(r => <SelectItem key={r} value={r}>{r}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <label className="text-xs font-semibold block mb-1.5">Revenue / Income GL Account (Debit / Reversal) *</label>
                <Select value={form.revenue_gl} onValueChange={v => setForm({ ...form, revenue_gl: v })}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {REVENUE_GL_OPTIONS.map(g => <SelectItem key={g.value} value={g.value}>{g.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold block mb-1.5">Notes / Remarks</label>
              <Textarea value={form.notes} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="Reference number, concession justification, approval details..." className="text-xs min-h-[55px]" />
            </div>

            {/* GL Preview */}
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 space-y-1 text-[11px]">
              <p className="font-semibold text-emerald-700 dark:text-emerald-400">GL Posting Preview (upon Post to GL):</p>
              <p className="font-mono">• <strong className="text-rose-600">Dr. {form.revenue_gl}</strong> {REVENUE_GL_OPTIONS.find(g => g.value === form.revenue_gl)?.label.split("–")[1]?.trim()} — QAR {form.amount.toLocaleString()}</p>
              <p className="font-mono">• <strong className="text-emerald-600">Cr. 12413001</strong> Tenant Receivables — QAR {form.amount.toLocaleString()}</p>
              <p className="text-muted-foreground italic text-[10px]">Reduces income recognized and clears receivable amount owed by customer.</p>
            </div>
          </div>

          <DialogFooter className="p-4 border-t bg-muted/20 flex justify-end gap-2 shrink-0">
            <Button variant="outline" size="sm" onClick={() => setShowModal(false)}>Cancel</Button>
            <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1" onClick={() => void runSave(handleCreate)} disabled={saving}>
              <PlusCircle className="h-4 w-4" /> Create Credit Note (DRAFT)
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* View Modal */}
      <Dialog open={!!viewNote} onOpenChange={() => setViewNote(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <PlusCircle className="h-5 w-5 text-emerald-500" /> {viewNote?.cn_number}
            </DialogTitle>
          </DialogHeader>
          {viewNote && (
            <div className="space-y-3 text-xs py-2">
              <div className="grid grid-cols-2 gap-3 p-3 rounded-lg bg-muted/40 border">
                {[
                  ["Date", viewNote.date],
                  ["Party Type", viewNote.party_type === "Tenant" ? "Customer / Tenant" : "Vendor"],
                  ["Party Name", viewNote.party_name],
                  ["Linked Ref", viewNote.linked_invoice || "—"],
                  ["Reason", viewNote.reason],
                  ["Amount (QAR)", viewNote.amount.toLocaleString()],
                  ["Status", viewNote.status],
                ].map(([k, v]) => (
                  <div key={k}><p className="text-muted-foreground">{k}</p><p className="font-semibold">{v}</p></div>
                ))}
              </div>
              <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/20 space-y-1 text-[11px]">
                <p className="font-semibold">GL Journal Entry:</p>
                <p className="font-mono">Dr. {viewNote.revenue_gl} Revenue — QAR {viewNote.amount.toLocaleString()}</p>
                <p className="font-mono">Cr. 12413001 Tenant Receivables — QAR {viewNote.amount.toLocaleString()}</p>
              </div>
              {viewNote.notes && <p className="text-muted-foreground italic">{viewNote.notes}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setViewNote(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// VEHICLE-WISE EXPENSE REPORT & COST CENTER ALLOCATION SUB-MODULE
// ─────────────────────────────────────────────────────────────────────────────

function VehicleExpenseReportSubModule() {
  const { journalEntries, payableInvoices: payables, vouchers, addJournalEntry } = useFinanceStore() as any;
  const [selectedVehicleNo, setSelectedVehicleNo] = useState<string>("ALL");
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<string>("ALL");
  const [dateFrom, setDateFrom] = useState<string>("2026-01-01");
  const [dateTo, setDateTo] = useState<string>("2026-12-31");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [allocateOpen, setAllocateOpen] = useState(false);

  const [allocForm, setAllocForm] = useState({
    vehicleNo: COMPANY_VEHICLE_COST_CENTERS[0]?.vehicleNo || "",
    date: new Date().toISOString().slice(0, 10),
    reference: `VEXP-${Date.now().toString().slice(-5)}`,
    expenseGl: "51102002 - Vehicle Fuel, Maintenance & Running Expenses",
    paymentGl: "1010 - Cash on Hand / Petty Cash",
    vendor: "",
    category: "Fuel & Running",
    description: "",
    amount: "",
  });

  // Match any text/property/cost-center string to one of the 11 Company Vehicles by Vehicle No
  const matchVehicleFromText = (rawText?: string): CompanyVehicleCostCenter | undefined => {
    if (!rawText) return undefined;
    const text = String(rawText).trim();
    if (!text) return undefined;
    return COMPANY_VEHICLE_COST_CENTERS.find(v => {
      if (text === v.vehicleNo || text === v.code || text === v.name || text === `CC-VEH-${v.vehicleNo}`) return true;
      // Word-boundary match on the Vehicle No (e.g. "230064 - Pickup (2012 Nissan)" or "Vehicle No: 230064")
      const regex = new RegExp(`\\b${v.vehicleNo}\\b`, "i");
      return regex.test(text);
    });
  };

  interface VehicleExpenseRow {
    id: string;
    date: string;
    reference: string;
    sourceType: "AP Bill" | "Payment Voucher" | "Journal Entry";
    vehicleNo: string;
    vehicleName: string;
    model: string;
    brandName: string;
    costCenterName: string;
    glAccount: string;
    category: string;
    vendorOrPayee: string;
    description: string;
    amount: number;
  }

  const allVehicleExpenses = useMemo<VehicleExpenseRow[]>(() => {
    const rows: VehicleExpenseRow[] = [];
    const seenRefs = new Set<string>();

    // 1. Scan Journal Entries (authoritative double-entry ledger lines)
    (journalEntries || []).forEach((je: any) => {
      if (je.status === "Voided") return;
      (je.lines || []).forEach((line: any, idx: number) => {
        const debitAmt = Number(line.debit ?? line.debit_amount ?? 0);
        if (debitAmt <= 0) return;
        const accCode = String(line.accountCode || line.account_code || "");
        const accName = String(line.accountName || line.account_name || "");
        // Match vehicle cost center from line.property, line.description, je.description, je.narration, or je.reference
        const matchedVeh =
          matchVehicleFromText(line.property || line.property_name) ||
          matchVehicleFromText(line.description) ||
          matchVehicleFromText(je.description || je.narration);
        if (!matchedVeh) return;

        // Ensure it is an expense debit line (5xxxx) or explicitly tagged to a vehicle cost center
        const isCreditSide = accCode.startsWith("10") || accCode.startsWith("21");
        if (isCreditSide) return;

        seenRefs.add(je.reference);

        const descLower = `${accName} ${line.description || je.description || je.narration || ""}`.toLowerCase();
        const cat = descLower.includes("insur")
          ? "Insurance & Istimara"
          : descLower.includes("fuel") || descLower.includes("petrol") || descLower.includes("diesel")
          ? "Fuel & Running"
          : descLower.includes("tyre") || descLower.includes("tire") || descLower.includes("battery") || descLower.includes("oil") || descLower.includes("service") || descLower.includes("repair") || descLower.includes("maint")
          ? "Repair & Maintenance"
          : "Vehicle Expense";

        rows.push({
          id: `je-${je.id}-${idx}`,
          date: je.date || je.posting_date || "",
          reference: je.reference,
          sourceType: String(je.reference || "").startsWith("PV") ? "Payment Voucher" : String(je.reference || "").startsWith("BILL") || String(je.reference || "").startsWith("AP") ? "AP Bill" : "Journal Entry",
          vehicleNo: matchedVeh.vehicleNo,
          vehicleName: matchedVeh.vehicleName,
          model: matchedVeh.model,
          brandName: matchedVeh.brandName,
          costCenterName: matchedVeh.name,
          glAccount: `${accCode} - ${accName}`,
          category: cat,
          vendorOrPayee: je.tenant || je.tenant_name || "Fleet Vendor / Direct",
          description: line.description || je.description || je.narration || "",
          amount: debitAmt,
        });
      });
    });

    // 2. Scan Payable Invoices (if not already captured via JE reference)
    (payables || []).forEach((bill: any) => {
      const refNo = bill.invoice_no || bill.bill_no;
      if (seenRefs.has(refNo)) return;
      const matchedVeh = matchVehicleFromText(bill.property) || matchVehicleFromText(bill.category || bill.account);
      if (!matchedVeh) return;
      rows.push({
        id: `ap-${bill.id}`,
        date: bill.date,
        reference: refNo,
        sourceType: "AP Bill",
        vehicleNo: matchedVeh.vehicleNo,
        vehicleName: matchedVeh.vehicleName,
        model: matchedVeh.model,
        brandName: matchedVeh.brandName,
        costCenterName: matchedVeh.name,
        glAccount: bill.account_code ? `${bill.account_code} - ${bill.category || bill.account || ""}` : (bill.account || bill.category || ""),
        category: bill.category || "Repair & Maintenance",
        vendorOrPayee: bill.vendor,
        description: `Vendor Bill (${bill.vendor}) allocated to Cost Center ${matchedVeh.vehicleNo}`,
        amount: Number(bill.amount || 0),
      });
    });

    // 3. Scan Vouchers (if not already captured via JE reference)
    (vouchers || []).forEach((v: any) => {
      if (v.voucher_type === "Receipt Voucher" || v.type === "Receipt Voucher") return;
      if (seenRefs.has(v.voucher_no)) return;
      const matchedVeh = matchVehicleFromText(v.property_name || v.property) || matchVehicleFromText(v.name || v.description);
      if (!matchedVeh) return;
      rows.push({
        id: `vch-${v.id || v.voucher_no}`,
        date: v.date,
        reference: v.voucher_no,
        sourceType: "Payment Voucher",
        vehicleNo: matchedVeh.vehicleNo,
        vehicleName: matchedVeh.vehicleName,
        model: matchedVeh.model,
        brandName: matchedVeh.brandName,
        costCenterName: matchedVeh.name,
        glAccount: v.debit || v.account || "51102002 - Vehicle Running Expenses",
        category: "Vehicle Expense",
        vendorOrPayee: v.tenant_name || v.party || "Fleet Vendor",
        description: v.name || v.description || "",
        amount: Number(v.amount || 0),
      });
    });

    return rows.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [journalEntries, payables, vouchers]);

  // Filtered expense rows
  const filteredRows = useMemo(() => {
    return allVehicleExpenses.filter(r => {
      if (selectedVehicleNo !== "ALL" && r.vehicleNo !== selectedVehicleNo) return false;
      if (expenseCategoryFilter !== "ALL" && r.category !== expenseCategoryFilter) return false;
      if (dateFrom && r.date < dateFrom) return false;
      if (dateTo && r.date > dateTo) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          r.vehicleNo.toLowerCase().includes(q) ||
          r.vehicleName.toLowerCase().includes(q) ||
          r.brandName.toLowerCase().includes(q) ||
          r.reference.toLowerCase().includes(q) ||
          r.description.toLowerCase().includes(q) ||
          r.vendorOrPayee.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [allVehicleExpenses, selectedVehicleNo, expenseCategoryFilter, dateFrom, dateTo, searchQuery]);

  // Summary per Vehicle Cost Center (all 11 Company Vehicles)
  const vehicleSummaryList = useMemo(() => {
    const totalAll = filteredRows.reduce((s, r) => s + r.amount, 0);
    return COMPANY_VEHICLE_COST_CENTERS.map(v => {
      const vehRows = filteredRows.filter(r => r.vehicleNo === v.vehicleNo);
      const totalExpense = vehRows.reduce((s, r) => s + r.amount, 0);
      const fuelTotal = vehRows.filter(r => r.category === "Fuel & Running").reduce((s, r) => s + r.amount, 0);
      const maintTotal = vehRows.filter(r => r.category === "Repair & Maintenance").reduce((s, r) => s + r.amount, 0);
      const insTotal = vehRows.filter(r => r.category === "Insurance & Istimara").reduce((s, r) => s + r.amount, 0);
      const otherTotal = totalExpense - fuelTotal - maintTotal - insTotal;
      return {
        ...v,
        txCount: vehRows.length,
        fuelTotal,
        maintTotal,
        insTotal,
        otherTotal,
        totalExpense,
        sharePct: totalAll > 0 ? (totalExpense / totalAll) * 100 : 0,
      };
    });
  }, [filteredRows]);

  const grandTotalExpense = useMemo(() => filteredRows.reduce((s, r) => s + r.amount, 0), [filteredRows]);

  function handleAllocateExpense() {
    const amt = parseFloat(allocForm.amount) || 0;
    if (amt <= 0) {
      toast.error("Please enter a valid expense amount greater than 0.");
      return;
    }
    const veh = COMPANY_VEHICLE_COST_CENTERS.find(v => v.vehicleNo === allocForm.vehicleNo);
    if (!veh) {
      toast.error("Please select a valid Company Vehicle Cost Center.");
      return;
    }

    const expCode = allocForm.expenseGl.split(" - ")[0]?.trim() || "51102002";
    const expName = allocForm.expenseGl.split(" - ").slice(1).join(" - ").trim() || "Vehicle Fuel, Maintenance & Running Expenses";
    const payCode = allocForm.paymentGl.split(" - ")[0]?.trim() || "1010";
    const payName = allocForm.paymentGl.split(" - ").slice(1).join(" - ").trim() || "Cash on Hand / Petty Cash";

    const desc = `[Cost Center: ${veh.vehicleNo}] ${allocForm.category}: ${allocForm.description || `${veh.vehicleName} (${veh.brandName})`}`;

    addJournalEntry({
      posting_date: allocForm.date,
      reference: allocForm.reference,
      narration: desc,
      dr_account: `${expCode} - ${expName}`,
      cr_account: `${payCode} - ${payName}`,
      amount: amt,
      property_name: veh.name,
      tenant_name: allocForm.vendor || "Fleet Vendor",
      status: "Posted",
      lines: [
        {
          account_code: expCode,
          account_name: expName,
          debit_amount: amt,
          credit_amount: 0,
          description: desc,
        },
        {
          account_code: payCode,
          account_name: payName,
          debit_amount: 0,
          credit_amount: amt,
          description: `Payment / Payable for Vehicle No ${veh.vehicleNo}`,
        },
      ],
    });

    toast.success(`Allocated QAR ${amt.toLocaleString()} exclusively to Cost Center ${veh.vehicleNo} (${veh.vehicleName} - ${veh.brandName}).`);
    setAllocateOpen(false);
    setAllocForm(prev => ({
      ...prev,
      reference: `VEXP-${Date.now().toString().slice(-5)}`,
      description: "",
      amount: "",
    }));
  }

  function exportVehicleExpenseCsv() {
    const headers = [
      "S No",
      "Vehicle No (Cost Center)",
      "Vehicle Name",
      "Model",
      "Brand Name",
      "Transactions",
      "Fuel & Running (QAR)",
      "Repair & Maintenance (QAR)",
      "Insurance & Istimara (QAR)",
      "Other Expense (QAR)",
      "Total Allocated Expense (QAR)",
    ];
    const summaryCsvRows = vehicleSummaryList
      .filter(v => selectedVehicleNo === "ALL" || v.vehicleNo === selectedVehicleNo)
      .map(v =>
        [
          v.sno,
          `"${v.vehicleNo}"`,
          `"${v.vehicleName}"`,
          `"${v.model}"`,
          `"${v.brandName}"`,
          v.txCount,
          v.fuelTotal.toFixed(2),
          v.maintTotal.toFixed(2),
          v.insTotal.toFixed(2),
          v.otherTotal.toFixed(2),
          v.totalExpense.toFixed(2),
        ].join(",")
      );

    const detailHeaders = [
      "Date",
      "Ref #",
      "Source",
      "Vehicle No (Cost Center)",
      "Vehicle Name",
      "Model",
      "Brand Name",
      "Category",
      "GL Account",
      "Vendor / Payee",
      "Description",
      "Amount (QAR)",
    ];
    const detailCsvRows = filteredRows.map(r =>
      [
        r.date,
        `"${r.reference}"`,
        `"${r.sourceType}"`,
        `"${r.vehicleNo}"`,
        `"${r.vehicleName}"`,
        `"${r.model}"`,
        `"${r.brandName}"`,
        `"${r.category}"`,
        `"${r.glAccount}"`,
        `"${r.vendorOrPayee.replace(/"/g, '""')}"`,
        `"${r.description.replace(/"/g, '""')}"`,
        r.amount.toFixed(2),
      ].join(",")
    );

    const csvContent = [
      "COMPANY VEHICLE-WISE COST CENTER EXPENSE SUMMARY",
      headers.join(","),
      ...summaryCsvRows,
      "",
      "ITEMIZED VEHICLE EXPENSE LEDGER",
      detailHeaders.join(","),
      ...detailCsvRows,
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `vehicle_wise_expense_report_${selectedVehicleNo}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b pb-4">
        <div>
          <div className="flex items-center gap-2">
            <Badge className="bg-blue-600 text-white text-[10px]">Cost Center Expense Report</Badge>
            <h2 className="text-lg font-bold tracking-tight">Company Vehicle-Wise Expense Report</h2>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Dedicated Cost Center tracking by <strong>Vehicle No</strong> for all {COMPANY_VEHICLE_COST_CENTERS.length} company vehicles — allocate expenses per vehicle and generate vehicle-wise expense statements.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={exportVehicleExpenseCsv} className="gap-1.5 text-xs">
            <Download className="h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button variant="outline" size="sm" onClick={() => window.print()} className="gap-1.5 text-xs">
            <Printer className="h-3.5 w-3.5" /> Print Report
          </Button>
          <Button size="sm" onClick={() => setAllocateOpen(true)} className="gap-1.5 text-xs bg-primary">
            <Plus className="h-3.5 w-3.5" /> Allocate Vehicle Expense
          </Button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 p-4 rounded-xl border bg-muted/20 max-md:[&>:last-child:nth-child(odd)]:col-span-2">
        <div>
          <Label className="text-[11px] font-semibold mb-1 block">Vehicle Cost Center (Vehicle No)</Label>
          <Select value={selectedVehicleNo} onValueChange={setSelectedVehicleNo}>
            <SelectTrigger className="h-8 text-xs bg-background">
              <SelectValue placeholder={`All Company Vehicles (${COMPANY_VEHICLE_COST_CENTERS.length})`} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Company Vehicles ({COMPANY_VEHICLE_COST_CENTERS.length} Cost Centers)</SelectItem>
              {COMPANY_VEHICLE_COST_CENTERS.map(v => (
                <SelectItem key={v.vehicleNo} value={v.vehicleNo} className="text-xs">
                  {v.vehicleNo} — {v.vehicleName} ({v.brandName}{v.model !== "—" ? ` ${v.model}` : ""})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="text-[11px] font-semibold mb-1 block">Expense Category</Label>
          <Select value={expenseCategoryFilter} onValueChange={setExpenseCategoryFilter}>
            <SelectTrigger className="h-8 text-xs bg-background">
              <SelectValue placeholder="All Categories" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="ALL">All Categories</SelectItem>
              <SelectItem value="Fuel & Running">Fuel & Running</SelectItem>
              <SelectItem value="Repair & Maintenance">Repair & Maintenance</SelectItem>
              <SelectItem value="Insurance & Istimara">Insurance & Istimara</SelectItem>
              <SelectItem value="Vehicle Expense">General Vehicle Expense</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label className="text-[11px] font-semibold mb-1 block">From Date</Label>
          <Input type="date" className="h-8 text-xs bg-background" value={dateFrom} onChange={e => setDateFrom(e.target.value)} />
        </div>

        <div>
          <Label className="text-[11px] font-semibold mb-1 block">To Date</Label>
          <Input type="date" className="h-8 text-xs bg-background" value={dateTo} onChange={e => setDateTo(e.target.value)} />
        </div>

        <div>
          <Label className="text-[11px] font-semibold mb-1 block">Search Vehicle / Ref / Vendor</Label>
          <Input
            placeholder="Vehicle No, brand, voucher..."
            className="h-8 text-xs bg-background"
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 max-sm:[&>:last-child:nth-child(odd)]:col-span-2">
        <Card className="p-4 border-border/60">
          <p className="text-[11px] font-semibold uppercase text-muted-foreground">Registered Vehicle Cost Centers</p>
          <p className="text-2xl font-bold mt-1">{COMPANY_VEHICLE_COST_CENTERS.length}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Tracked individually by Vehicle No</p>
        </Card>
        <Card className="p-4 border-border/60">
          <p className="text-[11px] font-semibold uppercase text-muted-foreground">Active Filter Scope</p>
          <p className="text-lg font-bold mt-1 text-primary">
            {selectedVehicleNo === "ALL"
              ? `All ${COMPANY_VEHICLE_COST_CENTERS.length} Vehicles`
              : COMPANY_VEHICLE_COST_CENTERS.find(v => v.vehicleNo === selectedVehicleNo)?.name || selectedVehicleNo}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">{filteredRows.length} allocated expense entries</p>
        </Card>
        <Card className="p-4 border-border/60">
          <p className="text-[11px] font-semibold uppercase text-muted-foreground">Fuel & Maintenance Split</p>
          <p className="text-lg font-bold mt-1 text-amber-600">
            QAR{" "}
            {filteredRows
              .filter(r => r.category === "Fuel & Running" || r.category === "Repair & Maintenance")
              .reduce((s, r) => s + r.amount, 0)
              .toLocaleString()}
          </p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Direct fleet operating expenses</p>
        </Card>
        <Card className="p-4 border-rose-500/30 bg-rose-500/5">
          <p className="text-[11px] font-semibold uppercase text-rose-600">Total Vehicle Expenses</p>
          <p className="text-2xl font-bold mt-1 text-rose-600">QAR {grandTotalExpense.toLocaleString()}</p>
          <p className="text-[11px] text-muted-foreground mt-0.5">Period: {dateFrom} to {dateTo}</p>
        </Card>
      </div>

      {/* Vehicle-Wise Cost Center Matrix Table */}
      <div className="border rounded-xl overflow-hidden bg-card shadow-xs">
        <div className="px-4 py-3 border-b bg-muted/30 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">Vehicle-Wise Cost Center Expense Summary</h3>
            <p className="text-[11px] text-muted-foreground">Click any vehicle row to filter its itemized ledger entries below.</p>
          </div>
          {selectedVehicleNo !== "ALL" && (
            <Button variant="ghost" size="sm" onClick={() => setSelectedVehicleNo("ALL")} className="h-7 text-xs">
              Show All {COMPANY_VEHICLE_COST_CENTERS.length} Vehicles
            </Button>
          )}
        </div>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="w-14 font-bold">S No</TableHead>
              <TableHead className="font-bold">Vehicle Name</TableHead>
              <TableHead className="font-bold">Vehicle No (Cost Center)</TableHead>
              <TableHead className="font-bold">Model</TableHead>
              <TableHead className="font-bold">Brand Name</TableHead>
              <TableHead className="text-right font-bold">Entries</TableHead>
              <TableHead className="text-right font-bold">Fuel & Running</TableHead>
              <TableHead className="text-right font-bold">Repair & Maint.</TableHead>
              <TableHead className="text-right font-bold">Insurance / Other</TableHead>
              <TableHead className="text-right font-bold">Total Expense (QAR)</TableHead>
              <TableHead className="text-right font-bold">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {vehicleSummaryList
              .filter(v => selectedVehicleNo === "ALL" || v.vehicleNo === selectedVehicleNo)
              .map(v => {
                const isSelected = selectedVehicleNo === v.vehicleNo;
                return (
                  <TableRow
                    key={v.vehicleNo}
                    className={`text-xs cursor-pointer transition-colors ${isSelected ? "bg-primary/10 font-medium" : "hover:bg-muted/30"}`}
                    onClick={() => setSelectedVehicleNo(isSelected ? "ALL" : v.vehicleNo)}
                  >
                    <TableCell className="font-mono text-muted-foreground">{v.sno}</TableCell>
                    <TableCell className="font-semibold">{v.vehicleName}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-mono font-bold text-primary border-primary/30">
                        {v.vehicleNo}
                      </Badge>
                    </TableCell>
                    <TableCell>{v.model}</TableCell>
                    <TableCell>{v.brandName}</TableCell>
                    <TableCell className="text-right font-mono">{v.txCount}</TableCell>
                    <TableCell className="text-right font-mono">
                      {v.fuelTotal > 0 ? v.fuelTotal.toLocaleString() : "0.00"}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {v.maintTotal > 0 ? v.maintTotal.toLocaleString() : "0.00"}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {v.insTotal + v.otherTotal > 0 ? (v.insTotal + v.otherTotal).toLocaleString() : "0.00"}
                    </TableCell>
                    <TableCell className="text-right font-mono font-bold text-rose-600">
                      QAR {v.totalExpense.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </TableCell>
                    <TableCell className="text-right" onClick={e => e.stopPropagation()}>
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-7 text-[11px]"
                        onClick={() => {
                          setAllocForm(prev => ({ ...prev, vehicleNo: v.vehicleNo }));
                          setAllocateOpen(true);
                        }}
                      >
                        + Add Expense
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            <TableRow className="bg-muted/60 font-bold text-xs border-t-2">
              <TableCell colSpan={5}>TOTAL COMPANY FLEET EXPENSES</TableCell>
              <TableCell className="text-right font-mono">{filteredRows.length}</TableCell>
              <TableCell className="text-right font-mono">
                {vehicleSummaryList
                  .filter(v => selectedVehicleNo === "ALL" || v.vehicleNo === selectedVehicleNo)
                  .reduce((s, v) => s + v.fuelTotal, 0)
                  .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </TableCell>
              <TableCell className="text-right font-mono">
                {vehicleSummaryList
                  .filter(v => selectedVehicleNo === "ALL" || v.vehicleNo === selectedVehicleNo)
                  .reduce((s, v) => s + v.maintTotal, 0)
                  .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </TableCell>
              <TableCell className="text-right font-mono">
                {vehicleSummaryList
                  .filter(v => selectedVehicleNo === "ALL" || v.vehicleNo === selectedVehicleNo)
                  .reduce((s, v) => s + v.insTotal + v.otherTotal, 0)
                  .toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </TableCell>
              <TableCell className="text-right font-mono text-rose-600">
                QAR {grandTotalExpense.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </TableCell>
              <TableCell />
            </TableRow>
          </TableBody>
        </Table>
      </div>

      {/* Itemized Vehicle Expense Ledger */}
      <div className="border rounded-xl overflow-hidden bg-card shadow-xs">
        <div className="px-4 py-3 border-b bg-muted/30 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold">
              Itemized Vehicle Expense Ledger{" "}
              {selectedVehicleNo !== "ALL" && `(Filtered by Vehicle No: ${selectedVehicleNo})`}
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Showing all AP Bills, Payment Vouchers, and Journal Entries allocated to company vehicle cost centers.
            </p>
          </div>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 text-xs">
              <TableHead className="font-bold">Date</TableHead>
              <TableHead className="font-bold">Reference #</TableHead>
              <TableHead className="font-bold">Source</TableHead>
              <TableHead className="font-bold">Vehicle No (Cost Center)</TableHead>
              <TableHead className="font-bold">Vehicle Details</TableHead>
              <TableHead className="font-bold">Category</TableHead>
              <TableHead className="font-bold">GL Account</TableHead>
              <TableHead className="font-bold">Vendor / Payee</TableHead>
              <TableHead className="font-bold">Description</TableHead>
              <TableHead className="text-right font-bold">Amount (QAR)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={10} className="text-center py-8 text-xs text-muted-foreground">
                  No expenses recorded for the selected vehicle cost center / period yet. Click <strong>"Allocate Vehicle Expense"</strong> or select a Vehicle Cost Center in Payable Invoices / Payment Vouchers.
                </TableCell>
              </TableRow>
            ) : (
              filteredRows.map(row => (
                <TableRow key={row.id} className="text-xs hover:bg-muted/30">
                  <TableCell className="font-mono">{showDate(row.date)}</TableCell>
                  <TableCell className="font-mono font-bold text-primary">{row.reference}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-[10px]">{row.sourceType}</Badge>
                  </TableCell>
                  <TableCell className="font-mono font-bold">{row.vehicleNo}</TableCell>
                  <TableCell>
                    {row.vehicleName} ({row.brandName}{row.model !== "—" ? ` ${row.model}` : ""})
                  </TableCell>
                  <TableCell>{row.category}</TableCell>
                  <TableCell className="font-mono text-[11px]">{row.glAccount}</TableCell>
                  <TableCell>{row.vendorOrPayee}</TableCell>
                  <TableCell className="max-w-xs truncate" title={row.description}>{row.description}</TableCell>
                  <TableCell className="text-right font-mono font-bold text-rose-600">
                    QAR {row.amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Allocate Vehicle Expense Modal */}
      <Dialog open={allocateOpen} onOpenChange={setAllocateOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-base">Allocate Expense to Vehicle Cost Center</DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2 text-xs">
            <div>
              <Label className="font-semibold">Company Vehicle Cost Center (by Vehicle No) *</Label>
              <Select
                value={allocForm.vehicleNo}
                onValueChange={v => setAllocForm({ ...allocForm, vehicleNo: v })}
              >
                <SelectTrigger className="h-9 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {COMPANY_VEHICLE_COST_CENTERS.map(v => (
                    <SelectItem key={v.vehicleNo} value={v.vehicleNo} className="text-xs">
                      Vehicle No: {v.vehicleNo} — {v.vehicleName} ({v.brandName}{v.model !== "—" ? ` ${v.model}` : ""})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="font-semibold">Expense Date *</Label>
                <Input
                  type="date"
                  className="h-8 text-xs mt-1"
                  value={allocForm.date}
                  onChange={e => setAllocForm({ ...allocForm, date: e.target.value })}
                />
              </div>
              <div>
                <Label className="font-semibold">Voucher / Bill Reference # *</Label>
                <Input
                  className="h-8 text-xs font-mono mt-1"
                  value={allocForm.reference}
                  onChange={e => setAllocForm({ ...allocForm, reference: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="font-semibold">Expense Category *</Label>
                <Select
                  value={allocForm.category}
                  onValueChange={v => setAllocForm({ ...allocForm, category: v })}
                >
                  <SelectTrigger className="h-8 text-xs mt-1">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Fuel & Running">Fuel & Running</SelectItem>
                    <SelectItem value="Repair & Maintenance">Repair & Maintenance</SelectItem>
                    <SelectItem value="Insurance & Istimara">Insurance & Istimara</SelectItem>
                    <SelectItem value="Vehicle Expense">General Vehicle Expense</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="font-semibold">Amount (QAR) *</Label>
                <Input
                  type="number"
                  step="0.01"
                  placeholder="0.00"
                  className="h-8 text-xs font-mono mt-1"
                  value={allocForm.amount}
                  onChange={e => setAllocForm({ ...allocForm, amount: e.target.value })}
                />
              </div>
            </div>

            <div>
              <Label className="font-semibold">Expense GL Account (Debit) *</Label>
              <Select
                value={allocForm.expenseGl}
                onValueChange={v => setAllocForm({ ...allocForm, expenseGl: v })}
              >
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="51102002 - Vehicle Fuel, Maintenance & Running Expenses">
                    51102002 - Vehicle Fuel, Maintenance & Running Expenses
                  </SelectItem>
                  <SelectItem value="51102001 - Vehicles & Other Insurance Expenses">
                    51102001 - Vehicles & Other Insurance Expenses
                  </SelectItem>
                  <SelectItem value="51004001 - Repair and Maintenance Cost">
                    51004001 - Repair and Maintenance Cost
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="font-semibold">Payment / Payable Account (Credit) *</Label>
              <Select
                value={allocForm.paymentGl}
                onValueChange={v => setAllocForm({ ...allocForm, paymentGl: v })}
              >
                <SelectTrigger className="h-8 text-xs mt-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1010 - Cash on Hand / Petty Cash">1010 - Cash on Hand / Petty Cash</SelectItem>
                  <SelectItem value="1020 - Main Operating Bank Account">1020 - Main Operating Bank Account</SelectItem>
                  <SelectItem value="21100 - Trade Accounts Payable">21100 - Trade Accounts Payable</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="font-semibold">Vendor / Workshop / Station</Label>
              <Input
                placeholder="e.g. Woqod Fuel Station / Nissan Service Center"
                className="h-8 text-xs mt-1"
                value={allocForm.vendor}
                onChange={e => setAllocForm({ ...allocForm, vendor: e.target.value })}
              />
            </div>

            <div>
              <Label className="font-semibold">Description / Particulars</Label>
              <Input
                placeholder="e.g. Full tank petrol, periodic oil change, brake pads..."
                className="h-8 text-xs mt-1"
                value={allocForm.description}
                onChange={e => setAllocForm({ ...allocForm, description: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAllocateOpen(false)}>Cancel</Button>
            <Button size="sm" onClick={handleAllocateExpense}>Post to Vehicle Cost Center</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
